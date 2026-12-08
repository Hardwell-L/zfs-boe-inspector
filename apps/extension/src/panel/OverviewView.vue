<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ArrowUpRight, Check, Copy } from 'lucide-vue-next';
import type { BoeInspectionSnapshot } from '@zfs-boe-inspector/shared-types';
import DismissibleNotice from './DismissibleNotice.vue';
import PanelFrame from './PanelFrame.vue';
import { buildOverviewModel } from './overviewView';

const props = defineProps<{
  snapshot: BoeInspectionSnapshot;
  fieldCount: number;
  issueCount: number;
  versionRows: Array<{ name: string; version?: string | number | undefined }>;
}>();

const emit = defineEmits<{ openIssues: [] }>();
const model = computed(() => buildOverviewModel(props.snapshot, props.fieldCount, props.issueCount));
const infoSections = computed(() => [
  { title: '业务上下文', rows: model.value.contextRows },
  { title: '流程与节点', rows: model.value.workflowRows },
  { title: '提单与合规', rows: model.value.healthRows },
  { title: '单据信息', rows: model.value.identityRows },
].filter(({ rows }) => rows.length));
const environmentRows = computed(() => [
  { name: '项目', version: props.snapshot.meta.projectCode },
  { name: '环境', version: props.snapshot.meta.environment },
  ...props.versionRows,
]);
const copyState = ref<'idle' | 'copied' | 'failed'>('idle');
let copyTimer: number | undefined;
let copyRun = 0;
function resetCopy() {
  copyRun += 1;
  window.clearTimeout(copyTimer);
  copyState.value = 'idle';
}
watch([() => props.snapshot.instanceId, () => model.value.header.boeNo], resetCopy);
onBeforeUnmount(resetCopy);

async function copyBillNo() {
  const value = model.value.header.boeNo;
  if (!value) return;
  const run = ++copyRun;
  let result: 'copied' | 'failed' = 'copied';
  try {
    await window.navigator.clipboard.writeText(value);
  } catch {
    result = 'failed';
  }
  if (run !== copyRun) return;
  window.clearTimeout(copyTimer);
  copyState.value = result;
  copyTimer = window.setTimeout(() => { copyState.value = 'idle'; }, 1800);
}
</script>

<template>
  <section class="section boe-overview">
    <h2 class="boe-section-title">
      单据概览
    </h2>

    <PanelFrame>
      <div class="boe-overview-hero">
        <div class="boe-overview-title-row">
          <strong class="boe-overview-title">{{ model.header.title }}</strong>
          <span v-if="model.header.boeTypeCode && model.header.boeTypeCode !== model.header.title" class="boe-badge">{{ model.header.boeTypeCode }}</span>
        </div>
        <div v-if="model.header.boeNo" class="boe-overview-bill-no">
          <span class="muted">单据编号</span>
          <span class="boe-mono">{{ model.header.boeNo }}</span>
          <button type="button" class="boe-btn boe-btn-ghost" aria-label="复制单据编号" @click="copyBillNo">
            <Check v-if="copyState === 'copied'" :size="13" aria-hidden="true" />
            <Copy v-else :size="13" aria-hidden="true" />
            <span aria-live="polite">{{ copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败' : '复制' }}</span>
          </button>
        </div>
        <div v-if="model.header.businessStatusText || model.header.pageStatusText || model.header.shareNode" class="boe-overview-badges">
          <span v-if="model.header.businessStatusText" class="boe-badge">{{ model.header.businessStatusText }}</span>
          <span v-if="model.header.pageStatusText" class="boe-badge">{{ model.header.pageStatusText }}</span>
          <span v-if="model.header.shareNode" class="boe-badge">共享节点</span>
        </div>
      </div>
      <div class="boe-metrics-grid">
        <div v-for="metric in model.metrics" :key="metric.label" class="boe-metric-cell">
          <span class="boe-metric-label">{{ metric.label }}</span>
          <strong class="boe-metric-value boe-truncate" :title="metric.value">{{ metric.value }}</strong>
        </div>
        <button type="button" class="boe-metric-cell boe-metric-action" title="点击查看问题列表" @click="emit('openIssues')">
          <span class="boe-metric-label-row">
            <span class="boe-metric-label">诊断问题</span>
            <ArrowUpRight :size="12" :stroke-width="1.75" class="boe-metric-arrow" />
          </span>
          <strong class="boe-metric-value boe-mono" :class="{ 'is-error': model.issueCount > 0 }">{{ model.issueCount }}</strong>
        </button>
      </div>
    </PanelFrame>

    <template v-for="section in infoSections" :key="section.title">
      <h3 class="boe-section-subtitle">
        {{ section.title }}
      </h3>
      <PanelFrame>
        <dl class="boe-kv-list boe-overview-identity">
          <div v-for="(row, index) in section.rows" :key="`${row.label}-${index}`" class="boe-kv-row">
            <dt class="boe-kv-key">
              {{ row.label }}
            </dt>
            <dd class="boe-kv-val" :class="row.tone ? `tone-${row.tone}` : undefined">
              {{ row.value }}
            </dd>
          </div>
        </dl>
      </PanelFrame>
    </template>

    <h3 class="boe-section-subtitle">
      环境与版本信息
    </h3>
    <PanelFrame>
      <div class="boe-kv-list">
        <div v-for="row in environmentRows" :key="row.name" class="boe-kv-row">
          <span class="boe-kv-key boe-truncate" :title="row.name">{{ row.name }}</span>
          <span class="boe-kv-val boe-mono boe-truncate" :class="{ muted: row.version === undefined || row.version === '' }" :title="row.version !== undefined && row.version !== '' ? String(row.version) : '未采集'">
            {{ row.version !== undefined && row.version !== '' ? row.version : '未采集' }}
          </span>
        </div>
      </div>
    </PanelFrame>

    <DismissibleNotice v-if="snapshot.warnings?.length" :notice-key="`${snapshot.instanceId}:${snapshot.warnings.join()}`" class="boe-overview-warnings">
      <p v-for="warning in snapshot.warnings" :key="warning">
        {{ warning }}
      </p>
    </DismissibleNotice>
  </section>
</template>
