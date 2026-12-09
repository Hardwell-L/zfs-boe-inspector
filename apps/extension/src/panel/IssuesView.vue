<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Crosshair, FileText } from 'lucide-vue-next';
import type { FieldSelection } from '@zfs-boe-inspector/shared-types';
import type { PresentedIssue } from './issuePresenter';

const props = defineProps<{
  items: PresentedIssue[];
  areas: Array<{ areaCode: string; areaName: string }>;
  canLocatePage: boolean;
}>();

const emit = defineEmits<{
  selectField: [selection: FieldSelection];
  locatePage: [selection: FieldSelection];
  openDetail: [item: PresentedIssue];
}>();

type FilterKey = 'all' | 'error' | 'warning' | 'info' | 'skipped';

const issueFilter = ref<FilterKey>('all');
const issueArea = ref('');
const issueType = ref('');
const issueSearch = ref('');
const issuePage = ref(1);
const issuePageSize = 50;

const SEVERITY_ORDER: Record<PresentedIssue['displaySeverity'], number> = {
  error: 0,
  warning: 1,
  info: 2,
  skipped: 3,
};

const baseFiltered = computed(() => {
  const keyword = issueSearch.value.trim().toLowerCase();
  return props.items.filter((item) => {
    if (issueType.value && item.type !== issueType.value) return false;
    if (issueArea.value && !(issueArea.value === '__global' ? !item.areaCodes.length : item.areaCodes.includes(issueArea.value))) return false;
    return !keyword || item.search.includes(keyword);
  });
});

const statusCounts = computed(() => {
  let all = 0;
  let error = 0;
  let warning = 0;
  let info = 0;
  let skipped = 0;
  for (const item of baseFiltered.value) {
    if (item.evaluation.status === 'skipped') {
      skipped += 1;
      continue;
    }
    if (item.evaluation.status === 'issue') {
      all += 1;
      if (item.displaySeverity === 'error') error += 1;
      else if (item.displaySeverity === 'warning') warning += 1;
      else if (item.displaySeverity === 'info') info += 1;
    }
  }
  return { all, error, warning, info, skipped };
});

const hasAnySkipped = computed(() => props.items.some((item) => item.evaluation.status === 'skipped'));
const filterTabs = computed<Array<{ key: FilterKey; label: string; count: number }>>(() => [
  { key: 'all', label: '全部问题', count: statusCounts.value.all },
  { key: 'error', label: '错误', count: statusCounts.value.error },
  { key: 'warning', label: '警告', count: statusCounts.value.warning },
  { key: 'info', label: '提示', count: statusCounts.value.info },
  ...(hasAnySkipped.value ? [{ key: 'skipped' as const, label: '未验证', count: statusCounts.value.skipped }] : []),
]);
watch(hasAnySkipped, (hasSkipped) => {
  if (!hasSkipped && issueFilter.value === 'skipped') issueFilter.value = 'all';
});

const filteredIssues = computed(() => baseFiltered.value
  .filter((item) => {
    if (issueFilter.value === 'skipped') return item.evaluation.status === 'skipped';
    if (item.evaluation.status !== 'issue') return false;
    return issueFilter.value === 'all' || item.displaySeverity === issueFilter.value;
  })
  .sort((a, b) => (SEVERITY_ORDER[a.displaySeverity] - SEVERITY_ORDER[b.displaySeverity]) || (a.id - b.id)));

const issuePageCount = computed(() => Math.max(1, Math.ceil(filteredIssues.value.length / issuePageSize)));
const visibleIssues = computed(() => filteredIssues.value.slice((issuePage.value - 1) * issuePageSize, issuePage.value * issuePageSize));
watch([issueArea, issueType, issueFilter, issueSearch, () => props.items], () => { issuePage.value = 1; });

const uniqueAreas = computed(() => {
  const namesByCode = new Map<string, Set<string>>();
  for (const { areaCode, areaName } of props.areas) {
    const names = namesByCode.get(areaCode) ?? new Set<string>();
    names.add(areaName);
    namesByCode.set(areaCode, names);
  }
  return [...namesByCode].map(([code, names]) => ({ code, name: [...names].join(' / ') }));
});
const issueGroups = computed(() => [
  ...uniqueAreas.value,
  { code: '__global', name: '全局／未定位' },
]
  .filter((area) => !issueArea.value || area.code === issueArea.value)
  .map((area) => ({
    ...area,
    items: visibleIssues.value.filter((item) => area.code === '__global' ? !item.areaCodes.length : item.areaCodes.includes(area.code)),
  }))
  .filter((area) => area.items.length));
</script>

<template>
  <section class="section issues-panel">
    <div class="boe-section-header">
      <h2 class="boe-section-title">
        问题列表
      </h2>
      <span class="muted boe-mono">{{ filteredIssues.length }} 条（跨区域去重）</span>
    </div>

    <div class="boe-filter-pills" role="tablist" aria-label="问题级别筛选">
      <button
        v-for="tab in filterTabs"
        :key="tab.key"
        type="button"
        role="tab"
        class="boe-filter-pill"
        :class="[tab.key, { active: issueFilter === tab.key }]"
        :aria-selected="issueFilter === tab.key"
        @click="issueFilter = tab.key"
      >
        <span>{{ tab.label }}</span>
        <span class="boe-filter-pill-count boe-mono">{{ tab.count }}</span>
      </button>
    </div>

    <div class="tool-actions issue-filters">
      <select v-model="issueArea" aria-label="问题区域">
        <option value="">
          全部区域
        </option>
        <option v-for="area in uniqueAreas" :key="area.code" :value="area.code">
          {{ area.name }} · {{ area.code }}
        </option>
        <option value="__global">
          全局／未定位
        </option>
      </select>
      <select v-model="issueType" aria-label="问题类型">
        <option value="">
          全部类型
        </option>
        <option value="field">
          字段问题
        </option>
        <option value="rule">
          规则问题
        </option>
      </select>
      <input
        v-model="issueSearch"
        class="boe-issue-search"
        placeholder="搜索中文字段、问题、设计器位置或规则编码"
        aria-label="搜索问题"
      >
    </div>

    <details v-for="group in issueGroups" :key="group.code" class="diagnostic-area" open>
      <summary>
        <strong>{{ group.name }} <small class="boe-mono">{{ group.code === '__global' ? '' : group.code }}</small></strong>
        <span class="boe-mono">{{ group.items.length }} 条</span>
      </summary>
      <div class="issue-group-content">
        <article
          v-for="item in group.items"
          :key="item.id"
          class="issue-card"
          :class="item.displaySeverity"
        >
          <div class="boe-issue-head">
            <span class="boe-issue-severity" :class="item.displaySeverity">{{ item.severityLabel }}</span>
            <strong class="boe-issue-headline">{{ item.headline }}</strong>
            <span class="boe-issue-loc boe-truncate" :title="item.designerLocation">{{ item.designerLocation }}</span>
          </div>

          <p class="boe-issue-summary">
            {{ item.plainSummary }}
          </p>

          <div v-if="item.facts.length" class="boe-issue-facts">
            <span
              v-for="(fact, idx) in item.facts"
              :key="`${fact.label}-${idx}`"
              class="boe-issue-fact"
            >
              <b>{{ fact.label }}</b>
              <i>{{ fact.value }}</i>
            </span>
          </div>

          <div class="boe-issue-actions">
            <button
              v-for="target in item.targets"
              :key="JSON.stringify(target.selection)"
              type="button"
              class="boe-btn boe-btn-secondary"
              :title="`${target.fullLabel} (${target.selection.areaCode}.${target.selection.fieldCode})`"
              @click="emit('selectField', target.selection)"
            >
              配置：{{ target.shortLabel }}
            </button>
            <button
              v-if="canLocatePage && item.targets.length"
              type="button"
              class="boe-btn boe-btn-ghost"
              title="在当前 BOE 页面中滚动并高亮定位"
              @click="emit('locatePage', item.targets[0]!.selection)"
            >
              <Crosshair :size="12" :stroke-width="1.75" />
              <span>页面高亮</span>
            </button>
            <button
              type="button"
              class="boe-btn boe-btn-ghost boe-issue-detail-btn"
              @click="emit('openDetail', item)"
            >
              <FileText :size="12" :stroke-width="1.75" />
              <span>技术详情</span>
            </button>
          </div>
        </article>
      </div>
    </details>

    <div v-if="filteredIssues.length > issuePageSize" class="list-pagination">
      <button type="button" class="boe-btn boe-btn-secondary" :disabled="issuePage === 1" @click="issuePage -= 1">
        上一页
      </button>
      <span class="boe-mono">第 {{ issuePage }} / {{ issuePageCount }} 页 · 每页最多 {{ issuePageSize }} 条</span>
      <button type="button" class="boe-btn boe-btn-secondary" :disabled="issuePage === issuePageCount" @click="issuePage += 1">
        下一页
      </button>
    </div>

    <p v-if="!filteredIssues.length" class="placeholder">
      {{ issueFilter === 'skipped' ? '当前筛选条件下没有未验证项。' : '当前筛选条件下没有问题。' }}
    </p>
  </section>
</template>
