<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowLeft, Braces, Sparkles } from 'lucide-vue-next';
import { buildFieldLineageIndex, type LineageEdge } from '@zfs-boe-inspector/core';
import type { AreaDetail, BoeInspectionSnapshot, FieldDetail, FieldSelection, InspectionSelection, JsonValue } from '@zfs-boe-inspector/shared-types';
import DismissibleNotice from './DismissibleNotice.vue';
import CalculationRules from './CalculationRules.vue';
import ValidationRules from './ValidationRules.vue';
import PropertyJsonView from './PropertyJsonView.vue';
import { hasPropertyJson } from './propertyJsonView';
import { displayValue, fieldAreas, record, structured } from './inspectionView';

type PropertyTab = 'base' | 'advance' | 'data' | 'lineage';
const props = defineProps<{
  snapshot?: BoeInspectionSnapshot | undefined; allAreas: ReturnType<typeof fieldAreas>;
  selectedArea?: AreaDetail | undefined; selectedField?: FieldDetail | undefined;
  pickerActive: boolean; pickerMode: 'field' | 'area'; canLocatePage: boolean;
}>();
const emit = defineEmits<{
  selectArea: [areaCode: string]; selectField: [selection: FieldSelection]; changeRow: [index: number];
  clear: []; analyze: [selection: InspectionSelection, append: boolean]; openJson: []; locate: [selection: FieldSelection];
}>();
const propertyTab = ref<PropertyTab>('base');
const fieldSearch = ref('');
defineExpose({ resetSearch: () => { fieldSearch.value = ''; } });
watch(() => JSON.stringify([props.snapshot?.instanceId, props.selectedArea?.areaCode, props.selectedField?.selection.areaCode,
  props.selectedField?.selection.fieldCode, props.selectedField?.selection.fieldIndex]), () => { propertyTab.value = 'base'; });

const fieldTabs: Array<{ key: PropertyTab; label: string }> = [
  { key: 'base', label: '基本' },
  { key: 'advance', label: '高级' },
  { key: 'data', label: '数据源' },
];

const areaTabs: Array<{ key: PropertyTab; label: string }> = [
  { key: 'base', label: '基本' },
  { key: 'advance', label: '高级' },
];

const areas = computed(() => {
  const keyword = fieldSearch.value.trim().toLowerCase();
  return props.allAreas.flatMap((area) => {
    const areaMatch = `${area.areaName} ${area.areaCode}`.toLowerCase().includes(keyword);
    const fields = area.fields.filter((field) => areaMatch || [field.fieldCode, field.fieldName, field.labelCode, field.fieldType]
      .some((value) => String(value ?? '').toLowerCase().includes(keyword)));
    return fields.length || areaMatch ? [{ ...area, fields }] : [];
  });
});
const selectedDuplicate = computed(() => {
  const selection = props.selectedField?.selection;
  return props.allAreas.find((area) => area.areaCode === selection?.areaCode)?.fields.find((field) => field.fieldIndex === selection?.fieldIndex);
});
const propertyGroups = computed(() => props.selectedArea?.groups ?? props.selectedField?.groups ?? []);
const propertyTabs = computed(() => [
  ...(props.selectedArea ? areaTabs : fieldTabs).filter(({ key }) =>
    key === 'base' || propertyGroups.value.some((group) => group.key === key && group.items.length > 0)),
  ...(props.selectedField ? [{ key: 'lineage' as const, label: '依赖与影响' }] : []),
]);
watch(propertyTabs, (tabs) => {
  if (!tabs.some(({ key }) => key === propertyTab.value)) propertyTab.value = tabs[0]?.key ?? 'base';
});
const activePropertyGroup = computed(() => propertyGroups.value.find(({ key }) => key === propertyTab.value));
const modernFieldProperties = computed(() => {
  const version = props.snapshot?.meta.zfsPackages?.['@zfs/boe'];
  const major = typeof version === 'string' ? /^(\d+)\./.exec(version)?.[1] : undefined;
  return !!props.selectedField && major !== undefined && Number(major) >= 4;
});
const readableCalculation = computed(() => {
  if (!modernFieldProperties.value) return false;
  const { value } = structured(activePropertyGroup.value?.items.find((item) => item.code === 'calculate')?.value);
  if (value == null || (typeof value === 'string' && !value.trim())) return false;
  return !Array.isArray(value) || value.length > 0;
});
const jsonProperties = computed(() => new Set(modernFieldProperties.value
  ? activePropertyGroup.value?.items.filter((item) => hasPropertyJson(item.code, item.value)).map((item) => item.code) : []));
const propertyFieldNames = computed(() => {
  const names = new Map<string, string>();
  for (const area of props.allAreas) {
    for (const field of area.fields) {
      if (field.fieldCode && field.fieldName && field.duplicateCount === 1) {
        names.set(`${area.areaCode}.${field.fieldCode}`, `${area.areaName} - ${field.fieldName}`);
      }
    }
  }
  return names;
});
const selectedRows = computed(() => {
  const areaCode = props.selectedField?.selection.areaCode;
  const rows = areaCode ? record(props.snapshot?.runtime.rawBillData)[areaCode] : undefined;
  if (!Array.isArray(rows)) return [];
  const tail = record(rows.at(-1));
  return tail.__kind === 'truncated' && (tail.reason === 'max-array-length' || tail.reason === 'max-nodes') ? rows.slice(0, -1) : rows;
});
const areaRowCount = computed(() => selectedRows.value.length);
const labelValue = computed(() => {
  const field = props.selectedField;
  const key = record(field?.field).labelCode;
  return field && typeof key === 'string' && key !== field.selection.fieldCode ? record(selectedRows.value[field.selection.rowIndex])[key] : undefined;
});
const lineage = computed(() => props.snapshot ? buildFieldLineageIndex(props.snapshot) : undefined);
const relations = computed(() => {
  const selection = props.selectedField?.selection;
  return selection ? lineage.value?.get(`${selection.areaCode}.${selection.fieldCode}`) : undefined;
});
const relationCount = computed(() => (relations.value?.upstream.length ?? 0) + (relations.value?.downstream.length ?? 0));
const relationGroups = computed(() => [
  { label: '上游依赖（谁影响我）', items: (relations.value?.upstream ?? []).map(describeEdge) },
  { label: '下游影响（我影响谁）', items: (relations.value?.downstream ?? []).map(describeEdge) },
]);

function describeEdge(edge: LineageEdge) {
  const areaCode = edge.peerAreaCode;
  const fieldCode = edge.peerFieldCode;
  const selected = props.selectedField?.selection;
  if (!edge.exists || !areaCode || !fieldCode || !selected) return { ...edge, preview: '', selection: undefined };
  const rows = record(props.snapshot?.runtime.rawBillData)[areaCode];
  const singleton = areaCode === 'boeHeader' || areaCode === 'boeHeaderChild';
  const rowIndex = singleton ? 0 : areaCode === selected.areaCode ? selected.rowIndex : undefined;
  const value = rowIndex === undefined || !Array.isArray(rows) ? undefined : record(rows[rowIndex])[fieldCode];
  const areaFields = props.allAreas.find((area) => area.areaCode === areaCode)?.fields ?? [];
  const directMatches = areaFields.filter((field) => field.fieldCode === fieldCode);
  const fields = directMatches.length ? directMatches : areaFields.filter((field) =>
    field.labelCode === fieldCode || record(structured(field.dataSource).value).labelCode === fieldCode);
  const field = fields.length === 1 ? fields[0] : undefined;
  const valueLabel = displayValue(value);
  return { ...edge, preview: rowIndex === undefined ? '跨区域引用：执行行未确认' : `第 ${rowIndex + 1} 行快照值：${valueLabel.length > 100 ? `${valueLabel.slice(0, 100)}…` : valueLabel}`,
    selection: field ? { areaCode, fieldCode: String(field.fieldCode ?? fieldCode), rowIndex: rowIndex ?? 0, fieldIndex: field.fieldIndex } : undefined };
}

function moveRow(next: number) {
  if (areaRowCount.value && Number.isFinite(next)) emit('changeRow', Math.min(areaRowCount.value - 1, Math.max(0, Math.trunc(next))));
}
function changeRow(event: InstanceType<typeof window.Event>) {
  const input = event.target;
  if (!(input instanceof window.HTMLInputElement)) return;
  if (Number.isFinite(input.valueAsNumber) && areaRowCount.value) {
    const next = Math.min(areaRowCount.value - 1, Math.max(0, Math.trunc(input.valueAsNumber - 1)));
    moveRow(next);
    input.value = String(next + 1);
  } else input.value = String((props.selectedField?.selection.rowIndex ?? 0) + 1);
}
function flag(value: boolean | undefined) {
  return value === undefined ? '未采集' : value ? '是' : '否';
}
function analyze(append = false) {
  if (props.selectedField) emit('analyze', { kind: 'field', ...props.selectedField.selection }, append);
  else if (props.selectedArea) emit('analyze', { kind: 'area', areaCode: props.selectedArea.areaCode }, append);
}

function propertyValue(value: JsonValue | undefined) {
  if (value === undefined) return '未采集';
  if (value === '') return '""（空字符串）';
  if (value === null) return 'null';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

</script>

<template>
  <section class="field-layout" :class="{ 'has-selection': Boolean(selectedArea || selectedField) }">
    <aside class="field-tree">
      <input v-model="fieldSearch" placeholder="搜索字段编码、名称或类型">
      <div v-for="area in areas" :key="area.areaIndex" class="area-group">
        <button
          class="area-item"
          :class="{ active: selectedArea?.areaCode === area.areaCode }"
          @click="emit('selectArea', area.areaCode)"
        >
          <span>{{ area.areaName }}</span>
          <small>{{ area.areaCode }}</small>
        </button>
        <button
          v-for="field in area.fields"
          :key="field.fieldIndex"
          class="field-item"
          :data-area-code="area.areaCode"
          :data-field-code="field.fieldCode"
          :data-field-index="field.fieldIndex"
          :class="{ active: selectedField?.selection.areaCode === area.areaCode && selectedField?.selection.fieldIndex === field.fieldIndex }"
          @click="emit('selectField', { areaCode: area.areaCode, fieldCode: String(field.fieldCode ?? ''), fieldIndex: field.fieldIndex, rowIndex: 0 })"
        >
          <span>{{ field.fieldName || field.fieldCode || '未命名字段' }}</span>
          <small v-if="field.duplicateCount > 1" class="duplicate-badge">重复 · {{ field.duplicateOrdinal }}/{{ field.duplicateCount }}</small>
          <small>{{ field.fieldCode }} · {{ field.fieldType }}</small>
        </button>
      </div>
    </aside>
    <section class="property-panel">
      <button
        v-if="selectedArea || selectedField"
        type="button"
        class="boe-btn boe-btn-secondary boe-field-back"
        @click="emit('clear')"
      >
        <ArrowLeft :size="14" :stroke-width="1.75" />
        <span>返回字段列表</span>
      </button>
      <DismissibleNotice v-if="pickerActive" :notice-key="pickerMode" class="picker-tip">
        请在被检查页面中点击一个 BOE {{ pickerMode === 'area' ? '区域' : '字段' }}，按 Esc 可取消。
      </DismissibleNotice>
      <div v-if="!selectedArea && !selectedField" class="placeholder">
        从左侧列表选择区域或字段，也可以使用页面选择工具。
      </div>
      <template v-else-if="selectedField">
        <h2>{{ (selectedField.field as any).fieldName || selectedField.selection.fieldCode }}</h2>
        <p class="muted boe-mono">
          {{ selectedField.selection.areaCode }}.{{ selectedField.selection.fieldCode }} · 第 {{ selectedField.selection.rowIndex + 1 }} 行
        </p>
        <p v-if="selectedDuplicate && selectedDuplicate.duplicateCount > 1" class="duplicate-notice">
          重复配置 {{ selectedDuplicate.duplicateOrdinal }}/{{ selectedDuplicate.duplicateCount }} · 配置项独立展示，运行时值与状态按同一字段编码采集。
        </p>
        <div v-if="areaRowCount > 1" class="boe-runtime-row-picker">
          <button type="button" class="boe-btn boe-btn-secondary" :disabled="selectedField.selection.rowIndex <= 0" @click="moveRow(selectedField.selection.rowIndex - 1)">
            上一行
          </button>
          <label class="boe-runtime-row-label">
            第 <input type="number" min="1" :max="areaRowCount" :value="selectedField.selection.rowIndex + 1" aria-label="字段数据行号" @change="changeRow"> / {{ areaRowCount }} 行
          </label>
          <button type="button" class="boe-btn boe-btn-secondary" :disabled="selectedField.selection.rowIndex >= areaRowCount - 1" @click="moveRow(selectedField.selection.rowIndex + 1)">
            下一行
          </button>
        </div>
        <div class="runtime-flags boe-field-runtime-summary">
          <span>当前值：<code>{{ displayValue(selectedField.value) }}</code></span>
          <span v-if="labelValue !== undefined">显示值：<code>{{ displayValue(labelValue) }}</code></span>
          <template v-if="selectedField.runtimeState">
            <span>显示：{{ flag(selectedField.runtimeState.visible) }}</span>
            <span>编辑：{{ flag(selectedField.runtimeState.editable) }}</span>
            <span>必填：{{ flag(selectedField.runtimeState.required) }}</span>
          </template>
          <span v-else class="muted">当前行未采集运行态</span>
        </div>
      </template>
      <template v-else-if="selectedArea">
        <h2>{{ (selectedArea.area as any).areaName || selectedArea.areaCode }}</h2>
        <p class="muted boe-mono">
          {{ selectedArea.areaCode }} · 区域配置
        </p>
      </template>
      <template v-if="selectedArea || selectedField">
        <div class="boe-toolbar">
          <button
            type="button"
            class="boe-btn boe-btn-secondary"
            @click="analyze()"
          >
            <Sparkles :size="13" :stroke-width="1.75" />
            <span>新建 AI 分析</span>
          </button>
          <button
            type="button"
            class="boe-btn boe-btn-secondary"
            @click="analyze(true)"
          >
            <span>追加到当前 AI 分析</span>
          </button>
          <button
            type="button"
            class="boe-btn boe-btn-ghost"
            @click="emit('openJson')"
          >
            <Braces :size="13" :stroke-width="1.75" />
            <span>查看原始 JSON</span>
          </button>
          <button v-if="canLocatePage && selectedField" type="button" class="boe-btn boe-btn-ghost" @click="emit('locate', selectedField.selection)">
            页面高亮
          </button>
        </div>
        <div class="property-tabs" role="tablist" :aria-label="selectedArea ? '区域配置分类' : '字段配置分类'">
          <button
            v-for="tab in propertyTabs"
            :key="tab.key"
            role="tab"
            :aria-selected="propertyTab === tab.key"
            :class="{ active: propertyTab === tab.key }"
            @click="propertyTab = tab.key"
          >
            {{ tab.label }}<span v-if="tab.key === 'lineage' && relationCount" class="boe-badge">{{ relationCount }}</span>
          </button>
        </div>
        <section v-if="propertyTab === 'lineage'" class="boe-rule-list boe-lineage">
          <p class="muted">
            这里只展示模板声明的一阶关系，不代表运行时已触发。重复编码的配置按编码合并，不推断实际执行项。
          </p>
          <section v-for="group in relationGroups" :key="group.label">
            <h3>{{ group.label }} · {{ group.items.length }}</h3>
            <p v-if="!group.items.length" class="muted">
              未识别到直接关系。
            </p>
            <ul v-else class="boe-lineage-list">
              <li v-for="item in group.items" :key="JSON.stringify([item.kind, item.peerKey, item.detail])" class="boe-lineage-item">
                <div class="boe-issue-head">
                  <span class="boe-badge">{{ item.kindLabel }}</span>
                  <strong>{{ item.peerFieldName || item.detail || item.peerKey }}</strong>
                  <code v-if="item.kind !== 'validation'">{{ item.peerKey }}</code>
                </div>
                <p v-if="item.kind === 'apply-boe'" class="muted">
                  申请侧源字段：{{ item.detail }}
                </p>
                <p v-if="!item.exists" class="text-error">
                  模板中不存在
                </p>
                <p v-else-if="item.kind !== 'validation'" class="muted">
                  {{ item.preview }}
                </p>
                <div class="boe-issue-actions">
                  <button v-if="item.selection" type="button" class="boe-btn boe-btn-secondary" @click="emit('selectField', item.selection)">
                    查看字段
                  </button>
                  <button v-else-if="item.exists && item.peerAreaCode" type="button" class="boe-btn boe-btn-secondary" @click="emit('selectArea', item.peerAreaCode)">
                    区域配置
                  </button>
                  <span class="muted" :title="item.evidencePath"><code>{{ item.evidencePath }}</code></span>
                </div>
              </li>
            </ul>
          </section>
        </section>
        <article v-else-if="activePropertyGroup" class="property-group">
          <h3>{{ activePropertyGroup.label }}</h3>
          <dl>
            <template v-for="item in activePropertyGroup.items" :key="item.code">
              <dt :title="item.tips" :class="{ 'full-property': (selectedArea && item.code === 'validateRules') || (readableCalculation && item.code === 'calculate') }">
                {{ item.label }}
              </dt>
              <dd :class="{ 'full-property': (selectedArea && item.code === 'validateRules') || (readableCalculation && item.code === 'calculate'), 'structured-property': jsonProperties.has(item.code) }">
                <ValidationRules v-if="selectedArea && item.code === 'validateRules'" :key="selectedArea.areaCode" :value="item.value" />
                <CalculationRules v-else-if="readableCalculation && item.code === 'calculate'" :value="item.value" />
                <PropertyJsonView v-else-if="selectedField && jsonProperties.has(item.code)" :code="item.code" :value="item.value" :area-code="selectedField.selection.areaCode" :names="propertyFieldNames" />
                <template v-else>
                  {{ propertyValue(item.value) }}
                </template>
              </dd>
            </template>
          </dl>
        </article>
        <p v-else class="tab-empty">
          当前{{ selectedArea ? '区域' : '字段' }}没有此分类配置。
        </p>
      </template>
    </section>
  </section>
</template>
