<script setup lang="ts">
import DismissibleNotice from './DismissibleNotice.vue';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { Play, Square, Trash2 } from 'lucide-vue-next';
import { collectTemplateStaticEndpoints, httpFailureCategory, MAX_NETWORK_EVENTS, MAX_NETWORK_RESPONSE_CHARS, normalizeSameOriginStaticPath, summarizeJsonResponse } from '@zfs-boe-inspector/core';
import type { InspectionSelection, ObservedNetworkRequest, TraceSession } from '@zfs-boe-inspector/shared-types';
import { pageBridge } from './bridge';
import { formatLocalDateTime } from './time';
import { TraceViewCache, mergeTraceUpdate, traceCursor, traceGroups, traceTime } from './traceView';
import TraceEventCard from './TraceEventCard.vue';

const props = defineProps<{ active: boolean; instanceId: string; supported: boolean; pageId: string; incremental: boolean; valuesSupported: boolean; networkSupported: boolean; singleInstance: boolean; legacyTraceUnavailable?: boolean }>();
const unsupportedMessage = computed(() => props.legacyTraceUnavailable
  ? '当前项目处于低版本兼容模式，默认不支持过程记录。'
  : '当前 Adapter 不支持过程记录，请升级 Adapter。');
const emit = defineEmits<{
  update: [session: TraceSession | undefined, pageId: string];
  analyze: [eventId: string, selection?: InspectionSelection];
}>();
const session = shallowRef<TraceSession>();
const observeNetwork = ref(false);
const devtoolEvents = shallowRef<ObservedNetworkRequest[]>([]);
const devtoolOmitted = ref(0);
const devtoolSessionId = ref('');
const devtoolNetwork = chrome.devtools?.network?.onRequestFinished;
let networkListener: ((request: chrome.devtools.network.Request) => void) | undefined;
let networkGeneration = 0;
const canObserveNetwork = computed(() => props.singleInstance && (Boolean(devtoolNetwork) || props.networkSupported));
const networkEvents = computed(() => devtoolSessionId.value && devtoolSessionId.value === session.value?.id
  ? devtoolEvents.value : session.value?.networkEvents ?? []);
const networkOmitted = computed(() => devtoolSessionId.value && devtoolSessionId.value === session.value?.id
  ? devtoolOmitted.value : session.value?.networkEventsOmitted ?? 0);
const networkEnabled = computed(() => Boolean(devtoolSessionId.value && devtoolSessionId.value === session.value?.id) || session.value?.networkObserveEnabled);
const sourceLabels = { 'devtools': 'DevTools', 'adapter-xhr': 'XHR', 'adapter-perf': 'Fetch 元数据' } as const;
const shapeLabels = { array: '数组', 'paged-list': '分页列表', object: '对象', 'empty-list': '空列表', unknown: '未识别' } as const;
const failureLabels = { 'http-4xx': 'HTTP 4xx', 'http-5xx': 'HTTP 5xx', 'network-error': '网络错误',
  'business-failed': '业务失败', 'response-too-large': '体积超限', 'non-json': '非 JSON' } as const;
const views = shallowRef<ReturnType<TraceViewCache['read']>>([]);
const cache = new TraceViewCache();
const conditionPageSize = 50;
const conditionPages = ref<Record<string, number>>({});
const snapshotsOpen = ref(false);
const snapshots = shallowRef<{ start: TraceSession['startSnapshot']; end?: TraceSession['endSnapshot'] }>();
const snapshotJson = computed(() => snapshotsOpen.value ? JSON.stringify(snapshots.value, null, 2) : '');
let generation = 0;
const error = ref('');
const busy = ref(false);
const filter = ref('');
const filterInput = ref('');
let filterTimer: ReturnType<typeof window.setTimeout> | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let reading = false;
let disposed = false;
const conditionSearch = computed(() => new Map((session.value?.conditionDefinitions ?? []).map((definition) => [
  definition.key,
  `${definition.key} ${definition.ruleId ?? ''} ${definition.label ?? ''} ${definition.expression === undefined ? '' : JSON.stringify(definition.expression)}`.toLowerCase(),
])));
const events = computed(() => {
  const keyword = filter.value.trim().toLowerCase();
  return views.value.filter((event) => `${event.search} ${(event.event.conditions ?? []).map((condition) => conditionSearch.value.get(condition.key) ?? condition.key).join(' ')}`.includes(keyword));
});
const groups = computed(() => traceGroups(events.value, session.value?.conditionDefinitions));
const visibleGroups = computed(() => groups.value.map((group) => ({
  ...group,
  conditions: group.conditions.map((condition) => {
    const paginationKey = `${group.key}:${condition.key}`;
    const pageCount = Math.max(1, Math.ceil(condition.events.length / conditionPageSize));
    const page = Math.min(conditionPages.value[paginationKey] ?? 1, pageCount);
    return {
      ...condition,
      paginationKey,
      page,
      pageCount,
      events: condition.events.slice((page - 1) * conditionPageSize, page * conditionPageSize),
    };
  }).filter((condition) => condition.events.length),
})).filter((group) => group.conditions.length));
watch(filterInput, (value) => {
  if (filterTimer) window.clearTimeout(filterTimer);
  filterTimer = window.setTimeout(() => { filter.value = value; }, 150);
});
watch(filter, () => { conditionPages.value = {}; });

function setConditionPage(paginationKey: string, page: number) {
  conditionPages.value = { ...conditionPages.value, [paginationKey]: Math.max(1, page) };
}

function publish() {
  const trace = session.value;
  emit('update', trace && devtoolSessionId.value === trace.id
    ? { ...trace, networkObserveEnabled: true, networkEvents: devtoolEvents.value, networkEventsOmitted: devtoolOmitted.value } : trace, props.pageId);
}

function stopDevtoolNetwork(clear = false) {
  networkGeneration += 1;
  if (networkListener) devtoolNetwork?.removeListener(networkListener);
  networkListener = undefined;
  if (clear) { devtoolSessionId.value = ''; devtoolEvents.value = []; devtoolOmitted.value = 0; }
}

function startDevtoolNetwork(trace: TraceSession, pageId: string) {
  stopDevtoolNetwork(true);
  if (!devtoolNetwork) return;
  let base: string;
  try {
    const [, , href] = JSON.parse(pageId) as [number, number, string, number];
    base = new URL(href).origin;
  } catch { return; }
  const paths = collectTemplateStaticEndpoints(trace.startSnapshot, base);
  if (!paths.size) { error.value = '当前单据未配置可观测的同源静态接口'; return; }
  const run = networkGeneration;
  let sequence = 0;
  let pending = 0;
  const start = Date.parse(trace.startedAt);
  devtoolSessionId.value = trace.id;
  const live = () => !disposed && run === networkGeneration && props.singleInstance && props.pageId === pageId && session.value?.id === trace.id;
  const append = (event: ObservedNetworkRequest) => {
    if (!live()) return;
    if (devtoolEvents.value.length >= MAX_NETWORK_EVENTS) devtoolOmitted.value += 1;
    else devtoolEvents.value = [...devtoolEvents.value, event];
  };
  networkListener = (entry) => {
    if (!live() || !(Date.parse(entry.startedDateTime) >= start)) return;
    const path = normalizeSameOriginStaticPath(entry.request.url, base);
    if (!path || !paths.has(path)) return;
    if (devtoolEvents.value.length + pending >= MAX_NETWORK_EVENTS) { devtoolOmitted.value += 1; return; }
    const method = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(entry.request.method) ? entry.request.method : '—';
    const status = entry.response.status;
    const failureCategory = httpFailureCategory(status);
    const event: ObservedNetworkRequest = { id: `devtools-net-${++sequence}`, at: new Date().toISOString(), source: 'devtools',
      method, urlPath: path, status, ok: status >= 200 && status < 300,
      ...(Number.isFinite(entry.time) && entry.time >= 0 ? { durationMs: Math.round(entry.time) } : {}),
      ...(failureCategory ? { failureCategory } : {}),
    };
    const content = entry.response.content;
    if (!event.ok || !/\bjson\b/i.test(content.mimeType)) { append(event); return; }
    // 内容尺寸未知或超限时，不请求正文；保留状态与耗时作为元数据。
    if (!(content.size >= 0 && content.size <= MAX_NETWORK_RESPONSE_CHARS)) {
      append({ ...event, ...(content.size > MAX_NETWORK_RESPONSE_CHARS ? { failureCategory: 'response-too-large' as const } : {}) });
      return;
    }
    if (pending >= 24) { append(event); return; }
    pending += 1;
    try {
      entry.getContent((body, encoding) => {
        pending -= 1;
        if (!live()) return;
        const summary = encoding ? { responseShape: 'unknown' as const } : summarizeJsonResponse(body, status);
        append({ ...event, ...summary, ok: !('failureCategory' in summary && summary.failureCategory) });
      });
    } catch { pending -= 1; append(event); }
  };
  devtoolNetwork.addListener(networkListener);
}
watch([devtoolEvents, devtoolOmitted], publish);

function accept(result: TraceSession | undefined, reset = false) {
  const next = result?.instanceId === props.instanceId ? result : undefined;
  const previous = session.value;
  if (reset || previous?.id !== next?.id) { cache.clear(); conditionPages.value = {}; snapshotsOpen.value = false; }
  if (reset || previous?.id !== next?.id || previous?.events.length !== next?.events.length) views.value = cache.read(next);
  if (previous?.startSnapshot !== next?.startSnapshot || previous?.endSnapshot !== next?.endSnapshot) {
    snapshots.value = next ? { start: next.startSnapshot, ...(next.endSnapshot ? { end: next.endSnapshot } : {}) } : undefined;
  }
  if (devtoolSessionId.value && devtoolSessionId.value !== next?.id) stopDevtoolNetwork(true);
  else if (!next?.active && networkListener) stopDevtoolNetwork();
  session.value = next;
  publish();
}

async function read() {
  if (reading || busy.value || !props.active || !props.supported || !props.pageId || disposed) return;
  reading = true;
  const run = generation;
  const instanceId = props.instanceId;
  const pageId = props.pageId;
  try {
    const previous = session.value;
    const result = props.incremental
      ? mergeTraceUpdate(previous, await pageBridge.getTraceUpdate(traceCursor(previous), pageId))
      : await pageBridge.getTrace(pageId);
    if (disposed || run !== generation || props.instanceId !== instanceId || props.pageId !== pageId) return;
    accept(result);
  } catch (reason) {
    if (run === generation && !disposed) error.value = reason instanceof Error ? reason.message : String(reason);
  } finally {
    reading = false;
    if (run !== generation && !busy.value && !disposed) void read();
  }
}

async function action(kind: 'start' | 'stop' | 'clear') {
  if (!props.pageId || busy.value) return;
  const pageId = props.pageId;
  const run = ++generation;
  busy.value = true;
  error.value = '';
  try {
    if (kind === 'start') {
      stopDevtoolNetwork(true);
      const selected = observeNetwork.value && canObserveNetwork.value;
      const result = await pageBridge.startTrace(props.instanceId, pageId, selected && !devtoolNetwork ? { observeNetwork: true } : undefined);
      if (!disposed && run === generation && pageId === props.pageId) {
        accept(result, true);
        if (selected && devtoolNetwork && result.active && result.instanceId === props.instanceId) startDevtoolNetwork(result, pageId);
      }
    } else if (kind === 'stop') {
      stopDevtoolNetwork();
      const result = await pageBridge.stopTrace(pageId, props.incremental);
      if (!disposed && run === generation) {
        if (props.incremental) {
          const next = mergeTraceUpdate(session.value, await pageBridge.getTraceUpdate(traceCursor(session.value), pageId));
          if (!disposed && run === generation) accept(next);
        } else accept(result);
      }
    } else {
      stopDevtoolNetwork(true);
      await pageBridge.clearTrace(pageId);
      if (!disposed && run === generation) accept(undefined);
    }
  } catch (reason) { if (!disposed && run === generation) error.value = reason instanceof Error ? reason.message : String(reason); }
  finally { busy.value = false; if (run !== generation && !disposed) void read(); }
}

function syncPolling() {
  if (timer) clearInterval(timer);
  if (props.active && props.supported && props.pageId) {
    void read();
    timer = setInterval(() => { if (session.value?.active) void read(); }, 1000);
  }
}
watch(() => [props.instanceId, props.supported, props.pageId], () => {
  generation += 1;
  stopDevtoolNetwork(true);
  observeNetwork.value = false;
  accept(undefined);
  syncPolling();
}, { immediate: true });
// 隐藏时停止拉取，保留会话和游标，重新打开只取增量。
watch(() => props.active, syncPolling);
onBeforeUnmount(() => {
  if (session.value?.active && session.value.networkObserveEnabled && props.pageId) void pageBridge.stopTrace(props.pageId, true).catch(() => {});
  disposed = true; generation += 1; stopDevtoolNetwork(); cache.clear();
  if (timer) clearInterval(timer);
  if (filterTimer) window.clearTimeout(filterTimer);
});
</script>

<template>
  <section class="section trace-panel">
    <h2 class="boe-section-title">
      过程记录
    </h2>
    <p class="muted">
      开始记录后，在页面手动复现问题，再停止记录并分析。只观察已接入的方法和页面异常。
    </p>
    <DismissibleNotice v-if="!supported" :notice-key="unsupportedMessage" class="warnings">
      {{ unsupportedMessage }}
    </DismissibleNotice>
    <DismissibleNotice v-if="supported && !valuesSupported" class="warnings">
      当前 Adapter 未声明触发值采集能力。若记录只包含字段名称，请更新业务侧 Adapter、重启业务服务并刷新页面后重新录制；仅更新扩展不会升级页面中的 Adapter。
    </DismissibleNotice>
    <label class="tool-actions">
      <input v-model="observeNetwork" type="checkbox" :disabled="!supported || !canObserveNetwork || busy || Boolean(session?.active)">
      录制接口结构摘要（默认关闭，仅匹配当前单据配置的同源静态接口）
    </label>
    <p class="muted">
      不保存接口正文、查询参数或原始报错。{{ devtoolNetwork ? 'DevTools 可获取符合预算的 JSON 键名。' : 'Side Panel 中 Fetch 仅提供浏览器性能元数据；XHR 可获取符合条件的 JSON 键名。' }}
    </p>
    <p v-if="supported && !canObserveNetwork" class="muted">
      {{ !singleInstance ? '当前页面未能确认唯一单据实例，不启用接口摘要。' : '请从 DevTools 打开或升级 Adapter 后录制接口摘要。' }}
    </p>
    <div class="tool-actions">
      <button
        type="button"
        class="boe-btn boe-btn-primary"
        :disabled="!supported || busy || session?.active"
        @click="action('start')"
      >
        <Play :size="13" :stroke-width="1.75" />
        <span>开始新记录</span>
      </button>
      <button
        type="button"
        class="boe-btn boe-btn-danger"
        :disabled="busy || !session?.active"
        @click="action('stop')"
      >
        <Square :size="13" :stroke-width="1.75" />
        <span>停止记录</span>
      </button>
      <button
        type="button"
        class="boe-btn boe-btn-secondary"
        :disabled="busy || !session"
        @click="action('clear')"
      >
        <Trash2 :size="13" :stroke-width="1.75" />
        <span>清空</span>
      </button>
      <input v-model="filterInput" placeholder="筛选字段、值、区域、过程或报错">
    </div>
    <DismissibleNotice v-if="error" :notice-key="error" class="error-banner" role="alert" @close="error = ''">
      {{ error }}
    </DismissibleNotice>
    <template v-if="session">
      <p>
        {{ session.active ? '记录中' : '已停止' }} · {{ session.events.length }} 条 · 开始 {{ formatLocalDateTime(session.startedAt) }}<template v-if="session.stoppedAt">
          · 结束 {{ formatLocalDateTime(session.stoppedAt) }}
        </template> · {{ session.reason }}
      </p>
      <DismissibleNotice v-if="session.stopDetail && !['user', 'instance-changed'].includes(session.stopDetail.code)" :notice-key="`${session.id}:${session.stopDetail.code}`" class="warnings">
        记录因{{ session.stopDetail.code === 'recursion-depth' ? '同步调用深度过高' : session.stopDetail.code === 'event-storm' ? '事件速率过高' : session.stopDetail.code === 'event-limit' ? '事件数量达到上限' : session.stopDetail.code === 'size-limit' ? '记录容量达到上限' : '采集保护' }}停止；已保留 {{ session.events.length }} 条事件。
      </DismissibleNotice>
      <details>
        <summary>追踪覆盖与证据缺口</summary>
        <p v-for="capability in session.coverage" :key="capability.method">
          {{ capability.method }}：{{ capability.supported ? '可观察入口（部分覆盖）' : '未支持' }}
        </p>
        <p v-for="limitation in session.limitations" :key="limitation">
          {{ limitation }}
        </p>
      </details>
      <p v-if="!events.length" class="muted">
        {{ session.events.length ? '当前筛选条件下没有记录。' : '尚未记录到事件。' }}
      </p>
      <details v-for="group in visibleGroups" :key="`${session.id}:${group.key}`" class="trace-area-group" open>
        <summary>
          <span class="trace-area-summary">
            <span class="trace-area-label">区域名称：</span>
            <strong>{{ group.areaName }}</strong>
            <span class="trace-group-count">{{ group.total }} 条</span>
            <span class="trace-group-time">· {{ traceTime(group.firstAt) }}—{{ traceTime(group.lastAt) }}</span>
          </span>
        </summary>
        <details v-for="condition in group.conditions" :key="`${group.key}:${condition.key}`" class="trace-condition-group">
          <summary><span class="trace-condition-summary"><strong>{{ condition.label }}</strong><span class="muted">{{ condition.total }} 条</span></span></summary>
          <TraceEventCard v-for="item in condition.events" :key="`${session.id}:${item.event.id}`" :item="item" :active="session.active" @analyze="(id, selection) => emit('analyze', id, selection)" />
          <div v-if="condition.pageCount > 1" class="list-pagination trace-condition-pagination">
            <button :disabled="condition.page === 1" @click.stop="setConditionPage(condition.paginationKey, condition.page - 1)">
              上一页
            </button>
            <span>第 {{ condition.page }} / {{ condition.pageCount }} 页 · {{ condition.total }} 条记录</span>
            <button :disabled="condition.page === condition.pageCount" @click.stop="setConditionPage(condition.paginationKey, condition.page + 1)">
              下一页
            </button>
          </div>
        </details>
      </details>
      <details v-if="networkEnabled" class="diagnostic-area">
        <summary>接口结构摘要（{{ networkEvents.length }}）</summary>
        <p v-if="networkOmitted" class="warnings">
          还有 {{ networkOmitted }} 条摘要因达到采集上限而省略；不使用不完整记录核验规则。
        </p>
        <p v-if="!networkEvents.length" class="muted">
          尚未记录到匹配的接口。
        </p>
        <ul v-else class="boe-lineage-list">
          <li v-for="entry in networkEvents" :key="entry.id" class="boe-lineage-item">
            <strong>{{ entry.method }} <code>{{ entry.urlPath }}</code></strong>
            <p class="muted">
              {{ sourceLabels[entry.source] }} · HTTP {{ entry.status ?? '未采集' }} · {{ entry.durationMs === undefined ? '耗时未知' : `${entry.durationMs} ms` }}
              · {{ entry.responseShape ? shapeLabels[entry.responseShape] : '仅元数据' }}<template v-if="entry.failureCategory">
                · {{ failureLabels[entry.failureCategory] }}
              </template>
            </p>
            <p v-if="entry.responseRowKeys?.length">
              响应行字段：<code>{{ entry.responseRowKeys.join('、') }}</code>
            </p>
            <p v-if="entry.responseTopKeys?.length" class="muted">
              顶层键名：<code>{{ entry.responseTopKeys.join('、') }}</code>
            </p>
            <p v-if="entry.keysTruncated" class="muted">
              键名证据不完整或行结构不一致，仅供查看。
            </p>
          </li>
        </ul>
      </details>
      <details @toggle="snapshotsOpen = ($event.target as HTMLDetailsElement).open">
        <summary>记录前后快照 · 原始数据</summary><pre v-if="snapshotsOpen">{{ snapshotJson }}</pre>
      </details>
    </template>
  </section>
</template>
