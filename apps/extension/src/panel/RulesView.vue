<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { FieldSelection, InspectionSelection } from '@zfs-boe-inspector/shared-types';
import PanelFrame from './PanelFrame.vue';
import TablePager from './TablePager.vue';
import { useTablePage } from './useTablePage';
import { ruleCategories, type PresentedRuleItem, type RuleCategoryFilter, type RuleStateFilter } from './rulesView';

const props = defineProps<{ items: PresentedRuleItem[]; canLocatePage: boolean; partial: boolean }>();
const emit = defineEmits<{
  selectField: [selection: FieldSelection]; selectArea: [areaCode: string]; locate: [selection: FieldSelection];
  openDetail: [item: PresentedRuleItem]; analyze: [selection: InspectionSelection];
}>();
const category = ref<RuleCategoryFilter>('');
const state = ref<RuleStateFilter>('');
const area = ref('');
const query = ref('');
const areaOptions = computed(() => new Map(props.items.filter((item) => item.areaCode).map((item) => [item.areaCode, item.areaName])));
watch(areaOptions, (values) => { if (area.value && !values.has(area.value)) area.value = ''; });
const matches = computed(() => {
  const text = query.value.trim().toLowerCase();
  return props.items.filter((item) => (!state.value || item.state === state.value) && (!area.value || item.areaCode === area.value)
    && (!text || item.search.includes(text)));
});
const tabs = computed(() => {
  const counts = new Map<string, number>();
  for (const item of matches.value) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  return [{ key: '' as RuleCategoryFilter, label: '全部', count: matches.value.length },
    ...Object.entries(ruleCategories).map(([key, label]) => ({ key: key as RuleCategoryFilter, label, count: counts.get(key) ?? 0 }))];
});
const filtered = computed(() => matches.value.filter((item) => !category.value || item.category === category.value));
const paging = useTablePage(() => filtered.value, computed(() => JSON.stringify([category.value, state.value, area.value, query.value])));
</script>

<template>
  <section class="section">
    <div class="boe-section-header">
      <h2 class="boe-section-title">
        规则清单
      </h2>
      <span class="muted boe-mono">{{ filtered.length }} 项</span>
    </div>
    <p class="muted">
      展示当前快照中的规则配置与已采集状态。静态解析不代表规则已执行，已观测也不代表校验通过。
    </p>
    <p v-if="partial" class="warnings">
      部分明细仅展示已分析的行，不能据此判断未覆盖行的结果。
    </p>
    <div class="boe-filter-pills" role="group" aria-label="规则分类">
      <button v-for="tab in tabs" :key="tab.key" type="button" class="boe-filter-pill" :class="{ active: category === tab.key }" :aria-pressed="category === tab.key" @click="category = tab.key">
        {{ tab.label }} <span class="boe-filter-pill-count">{{ tab.count }}</span>
      </button>
    </div>
    <div class="tool-actions issue-filters">
      <select v-model="state" aria-label="规则状态">
        <option value="">
          全部状态
        </option><option value="issue">
          仅异常
        </option><option value="ok">
          已观测
        </option><option value="unverified">
          静态解析
        </option>
      </select>
      <select v-model="area" aria-label="规则区域">
        <option value="">
          全部区域
        </option><option v-for="[code, name] in areaOptions" :key="code" :value="code">
          {{ name }} · {{ code }}
        </option>
      </select>
      <input v-model="query" class="boe-issue-search" type="search" aria-label="搜索规则" placeholder="搜索名称、字段、依赖或规则编号">
    </div>
    <div v-if="paging.rows.value.length" class="boe-rule-list">
      <PanelFrame v-for="item in paging.rows.value" :key="item.key">
        <div class="boe-issue-head">
          <span class="boe-issue-severity" :class="item.state === 'issue' ? 'error' : item.state === 'ok' ? 'info' : 'skipped'">{{ item.stateLabel }}</span>
          <span class="boe-badge">{{ item.categoryLabel }}</span>
          <strong class="boe-issue-headline">{{ item.title }}</strong>
        </div>
        <p v-if="item.areaName || item.fieldName" class="muted">
          {{ [item.areaName, item.fieldName].filter(Boolean).join(' · ') }}<span v-if="item.rowCount > 1"> · 覆盖 {{ item.rowCount }} 行</span>
        </p>
        <p class="boe-issue-summary">
          {{ item.detail }}
        </p>
        <div v-if="item.dependencies.length" class="tool-actions" aria-label="依赖字段">
          <template v-for="part in item.dependencies" :key="part.reference">
            <button v-if="part.selection" type="button" class="boe-btn boe-btn-secondary" :title="part.reference" @click="emit('selectField', part.selection)">
              {{ part.label }}：{{ part.summary }}
            </button>
            <span v-else class="boe-badge" :title="part.reference">{{ part.label }}：{{ part.summary }}</span>
          </template>
        </div>
        <div class="boe-issue-actions">
          <button v-if="item.configAreaCode" type="button" class="boe-btn boe-btn-secondary" @click="emit('selectArea', item.configAreaCode)">
            区域配置
          </button>
          <button v-else-if="item.selection" type="button" class="boe-btn boe-btn-secondary" @click="emit('selectField', item.selection)">
            配置
          </button>
          <button v-if="canLocatePage && item.selection" type="button" class="boe-btn boe-btn-ghost" @click="emit('locate', item.selection)">
            页面高亮
          </button>
          <button type="button" class="boe-btn boe-btn-ghost" @click="emit('openDetail', item)">
            技术详情
          </button>
          <button v-if="item.aiSelection" type="button" class="boe-btn boe-btn-ghost" @click="emit('analyze', item.aiSelection)">
            AI 分析
          </button>
        </div>
      </PanelFrame>
    </div>
    <p v-else class="placeholder">
      当前没有符合筛选条件的规则。
    </p>
    <TablePager v-model="paging.page.value" :total="filtered.length" />
  </section>
</template>
