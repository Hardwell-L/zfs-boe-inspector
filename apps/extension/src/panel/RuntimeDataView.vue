<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Check, Copy, Crosshair } from 'lucide-vue-next';
import type { BoeInspectionSnapshot, FieldSelection, JsonValue } from '@zfs-boe-inspector/shared-types';
import PanelFrame from './PanelFrame.vue';
import RuntimeJsonTree from './RuntimeJsonTree.vue';
import { displayValue } from './inspectionView';
import { buildRuntimeSections, buildSectionFieldRows, countSectionMatches, filterSectionFieldRows } from './runtimeDataView';

const props = defineProps<{ snapshot: BoeInspectionSnapshot; canLocatePage: boolean }>();
const emit = defineEmits<{ selectField: [selection: FieldSelection]; locatePage: [selection: FieldSelection] }>();

const source = ref<'raw' | 'dto'>('raw');
const mode = ref<'table' | 'tree' | 'json'>('table');
const dtoMode = ref<'tree' | 'json'>('tree');
const sectionId = ref('');
const rowIndex = ref(0);
const keyword = ref('');
const hideEmpty = ref(false);
const expandSignal = ref<{ mode: 'expand' | 'collapse'; tick: number }>();
const clipboard = ref<{ key: string; succeeded: boolean }>();
let clipboardTimer = 0;

const modes = [{ key: 'table', label: '字段表格' }, { key: 'tree', label: 'JSON 树' }, { key: 'json', label: '原始 JSON' }] as const;
const groups = [{ key: 'area', label: '单据区域' }, { key: 'other', label: '其他数据' }] as const;
const dtoLabels = { available: '已采集', skipped: '未采集', unavailable: '不可用' } as const;
const dto = computed(() => props.snapshot.runtime.formattedBoeDto);
const dtoStatus = computed(() => {
  const status = props.snapshot.runtime.formattedDtoStatus;
  return status ? dtoLabels[status] : dto.value === undefined ? '未采集' : '已采集';
});
const sections = computed(() => buildRuntimeSections(props.snapshot));
const query = computed(() => keyword.value.trim());
const navigation = computed(() => sections.value.map((section) => ({
  section,
  count: query.value ? countSectionMatches(section, query.value, hideEmpty.value) : undefined,
})));
const activeSection = computed(() => sections.value.find((section) => section.id === sectionId.value));
const visibleRows = computed(() => activeSection.value
  ? filterSectionFieldRows(buildSectionFieldRows(activeSection.value, rowIndex.value), query.value, hideEmpty.value)
  : []);
const treeKey = computed(() => source.value === 'dto' ? 'dto' : `${sectionId.value}:${mode.value}`);

watch(sections, (items) => {
  if (!items.some((item) => item.id === sectionId.value)) {
    sectionId.value = (items.find((item) => item.group === 'area' && item.rowCount) ?? items[0])?.id ?? '';
    rowIndex.value = 0;
  }
}, { immediate: true });
watch(activeSection, (section) => {
  rowIndex.value = Math.min(rowIndex.value, Math.max(0, (section?.rows.length ?? 1) - 1));
});
watch(treeKey, () => { expandSignal.value = undefined; });

function chooseSection(id: string) {
  sectionId.value = id;
  rowIndex.value = 0;
  if (!query.value || !activeSection.value) return;
  const section = activeSection.value;
  const first = section.rows.findIndex((_, index) => filterSectionFieldRows(buildSectionFieldRows(section, index), query.value, hideEmpty.value).length > 0);
  if (first >= 0) rowIndex.value = first;
}

watch([query, hideEmpty], ([text]) => {
  if (!text) return;
  const match = navigation.value.find(({ section, count }) => section.id === sectionId.value && count)
    ?? navigation.value.find(({ count }) => count);
  if (match && (match.section.id !== sectionId.value || !visibleRows.value.length)) chooseSection(match.section.id);
});

function moveRow(next: number) {
  const last = (activeSection.value?.rows.length ?? 1) - 1;
  if (Number.isFinite(next)) rowIndex.value = Math.min(Math.max(0, Math.trunc(next)), Math.max(0, last));
}

function changeRow(event: { target: unknown }) {
  const input = event.target as { value: string; valueAsNumber: number } | null;
  if (!input) return;
  moveRow(input.valueAsNumber - 1);
  input.value = String(rowIndex.value + 1);
}

function setTreeExpansion(mode: 'expand' | 'collapse') {
  expandSignal.value = { mode, tick: (expandSignal.value?.tick ?? 0) + 1 };
}

async function copyJson(value: JsonValue | undefined, key: string) {
  if (value === undefined) return;
  try {
    await window.navigator.clipboard.writeText(JSON.stringify(value, null, 2));
    clipboard.value = { key, succeeded: true };
  } catch {
    clipboard.value = { key, succeeded: false };
  }
  window.clearTimeout(clipboardTimer);
  clipboardTimer = window.setTimeout(() => { clipboard.value = undefined; }, 1800);
}
function copyLabel(key: string, normal: string) {
  return clipboard.value?.key === key ? clipboard.value.succeeded ? '已复制' : '复制失败' : normal;
}
onBeforeUnmount(() => window.clearTimeout(clipboardTimer));
</script>

<template>
  <section class="section boe-runtime">
    <div class="boe-section-header boe-runtime-titlebar">
      <h2 class="boe-section-title">
        运行时数据
      </h2>
      <div class="boe-filter-pills" role="group" aria-label="运行时数据来源">
        <button type="button" class="boe-filter-pill" :class="{ active: source === 'raw' }" :aria-pressed="source === 'raw'" @click="source = 'raw'">
          原始单据 <span class="boe-mono">rawBillData</span>
        </button>
        <button type="button" class="boe-filter-pill" :class="{ active: source === 'dto' }" :aria-pressed="source === 'dto'" @click="source = 'dto'">
          格式化 DTO <span class="boe-filter-pill-count">{{ dtoStatus }}</span>
        </button>
      </div>
    </div>

    <template v-if="source === 'raw'">
      <div class="boe-runtime-toolbar tool-actions" role="group" aria-label="原始数据工具">
        <input v-model="keyword" type="search" placeholder="搜索区域、中文字段、编码或值" aria-label="搜索运行时数据">
        <button type="button" class="boe-btn" :class="hideEmpty ? 'boe-btn-primary' : 'boe-btn-secondary'" :aria-pressed="hideEmpty" @click="hideEmpty = !hideEmpty">
          隐藏空值
        </button>
        <button type="button" class="boe-btn boe-btn-secondary" @click="copyJson(snapshot.runtime.rawBillData, 'all')">
          <Check v-if="clipboard?.key === 'all' && clipboard.succeeded" :size="13" aria-hidden="true" />
          <Copy v-else :size="13" aria-hidden="true" />
          {{ copyLabel('all', '复制全部 JSON') }}
        </button>
      </div>
      <div v-if="sections.length" class="boe-runtime-layout">
        <nav class="boe-runtime-sidebar" aria-label="运行时数据区域">
          <template v-for="group in groups" :key="group.key">
            <div v-if="navigation.some(({ section }) => section.group === group.key)" class="boe-runtime-nav-group">
              <div class="boe-runtime-nav-label">
                {{ group.label }}
              </div>
              <div class="boe-runtime-nav-items">
                <template v-for="entry in navigation" :key="entry.section.id">
                  <button
                    v-if="entry.section.group === group.key"
                    type="button"
                    class="boe-runtime-nav-item"
                    :class="{ active: entry.section.id === sectionId, quiet: entry.count === 0 || entry.section.rowCount === 0 }"
                    :aria-current="entry.section.id === sectionId ? 'true' : undefined"
                    :title="entry.section.code || entry.section.title"
                    @click="chooseSection(entry.section.id)"
                  >
                    <span class="boe-runtime-nav-name">
                      <strong>{{ entry.section.title }}</strong>
                      <small v-if="entry.section.code && entry.section.code !== entry.section.title" class="boe-mono">{{ entry.section.code }}</small>
                    </span>
                    <span class="boe-badge">{{ entry.count === undefined ? entry.section.badgeText : `${entry.count} 命中` }}</span>
                  </button>
                </template>
              </div>
            </div>
          </template>
        </nav>

        <PanelFrame v-if="activeSection" class="boe-runtime-detail">
          <div class="boe-runtime-card-header">
            <div class="boe-runtime-card-title">
              <strong>{{ activeSection.title }}</strong>
              <span v-if="activeSection.code && activeSection.code !== activeSection.title" class="boe-badge">{{ activeSection.code }}</span>
              <span class="boe-badge">{{ activeSection.badgeText }}</span>
            </div>
            <div class="boe-runtime-actions">
              <div class="boe-btn-group" role="group" aria-label="区域视图模式">
                <button v-for="item in modes" :key="item.key" type="button" class="boe-btn" :class="mode === item.key ? 'boe-btn-primary' : 'boe-btn-secondary'" :aria-pressed="mode === item.key" @click="mode = item.key">
                  {{ item.label }}
                </button>
              </div>
              <button type="button" class="boe-btn boe-btn-secondary" :disabled="activeSection.rawValue === undefined" @click="copyJson(activeSection.rawValue, activeSection.id)">
                <Copy :size="13" aria-hidden="true" /> {{ copyLabel(activeSection.id, '复制区域 JSON') }}
              </button>
            </div>
          </div>

          <p v-if="activeSection.rawValue === undefined" class="boe-runtime-note">
            快照中没有此区域的运行时数据。
          </p>
          <template v-else-if="mode === 'table' && activeSection.kind !== 'array'">
            <div v-if="activeSection.kind === 'rows' && activeSection.rowCount > 1" class="boe-runtime-row-picker">
              <button type="button" class="boe-btn boe-btn-secondary" :disabled="rowIndex === 0" @click="moveRow(rowIndex - 1)">
                上一行
              </button>
              <label class="boe-runtime-row-label">
                第 <input type="number" min="1" :max="activeSection.rowCount" :value="rowIndex + 1" aria-label="行号" @change="changeRow"> / {{ activeSection.rowCount }} 行
              </label>
              <button type="button" class="boe-btn boe-btn-secondary" :disabled="rowIndex + 1 >= activeSection.rowCount" @click="moveRow(rowIndex + 1)">
                下一行
              </button>
            </div>
            <div v-if="visibleRows.length" class="boe-runtime-table-scroll">
              <table class="boe-runtime-table">
                <thead>
                  <tr>
                    <th scope="col">
                      字段
                    </th><th scope="col">
                      当前值
                    </th><th scope="col">
                      来源 / 操作
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="field in visibleRows" :key="field.key">
                    <th scope="row">
                      <span v-if="field.fieldName && field.fieldName !== field.key" class="boe-runtime-field-name">{{ field.fieldName }}</span>
                      <code class="boe-runtime-field-code">{{ field.key }}</code>
                    </th>
                    <td>
                      <RuntimeJsonTree v-if="field.isComplex" :key="`${activeSection.id}:${rowIndex}:${field.key}`" :value="field.value" :default-expand-depth="0" />
                      <code v-else :class="{ muted: field.isEmpty }">{{ displayValue(field.value) }}</code>
                      <span v-if="field.labelValue !== undefined" class="boe-runtime-label-value" :title="field.labelCode">{{ displayValue(field.labelValue) }}</span>
                    </td>
                    <td>
                      <div class="boe-runtime-field-actions">
                        <button v-if="field.selection" type="button" class="boe-btn boe-btn-secondary" @click="emit('selectField', field.selection)">
                          配置
                        </button>
                        <span v-else class="boe-badge">{{ field.source === 'extend' ? '扩展' : field.source === 'template' ? '模板字段' : '仅运行时' }}</span>
                        <button v-if="canLocatePage && field.selection" type="button" class="boe-btn boe-btn-ghost" title="页面高亮" aria-label="页面高亮" @click="emit('locatePage', field.selection)">
                          <Crosshair :size="13" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="boe-runtime-note">
              {{ query || hideEmpty ? '当前行没有符合筛选条件的字段。' : '此区域暂无字段数据。' }}
            </p>
          </template>
          <template v-else-if="mode !== 'json'">
            <div class="boe-runtime-row-picker">
              <span v-if="mode === 'table'" class="muted">此数组不是单据行，使用 JSON 树展示。</span>
              <button type="button" class="boe-btn boe-btn-ghost" @click="setTreeExpansion('expand')">
                展开全部
              </button>
              <button type="button" class="boe-btn boe-btn-ghost" @click="setTreeExpansion('collapse')">
                收起全部
              </button>
            </div>
            <RuntimeJsonTree :key="treeKey" class="boe-runtime-tree-body" :value="activeSection.rawValue" :expand-signal="expandSignal" />
          </template>
          <pre v-else class="boe-runtime-pre">{{ JSON.stringify(activeSection.rawValue, null, 2) }}</pre>
        </PanelFrame>
      </div>
      <p v-else class="boe-runtime-note">
        快照中暂无运行时数据。
      </p>
    </template>

    <PanelFrame v-else>
      <div class="boe-runtime-card-header">
        <div class="boe-runtime-card-title">
          <span class="boe-mono">formattedBoeDto</span><span class="boe-badge">{{ dtoStatus }}</span>
        </div>
        <div v-if="dto !== undefined" class="boe-runtime-actions">
          <div class="boe-btn-group" role="group" aria-label="DTO 视图模式">
            <button v-for="item in modes.slice(1)" :key="item.key" type="button" class="boe-btn" :class="dtoMode === item.key ? 'boe-btn-primary' : 'boe-btn-secondary'" :aria-pressed="dtoMode === item.key" @click="dtoMode = item.key === 'json' ? 'json' : 'tree'">
              {{ item.label }}
            </button>
          </div>
          <button type="button" class="boe-btn boe-btn-secondary" @click="copyJson(dto, 'dto')">
            <Copy :size="13" aria-hidden="true" /> {{ copyLabel('dto', '复制 DTO JSON') }}
          </button>
        </div>
      </div>
      <p v-if="dto === undefined" class="boe-runtime-note">
        当前快照未提供格式化提交数据。
      </p>
      <RuntimeJsonTree v-else-if="dtoMode === 'tree'" class="boe-runtime-tree-body" :value="dto" />
      <pre v-else class="boe-runtime-pre">{{ JSON.stringify(dto, null, 2) }}</pre>
    </PanelFrame>
  </section>
</template>
