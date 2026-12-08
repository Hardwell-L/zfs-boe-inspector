<script setup lang="ts">
import DismissibleNotice from './DismissibleNotice.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { ArrowLeft, Braces, Check, Copy, Sparkles } from 'lucide-vue-next';
import {
  buildRuleDiagnostics,
  buildTravelView,
  runInspection,
  type RuleDiagnostics,
} from '@zfs-boe-inspector/core';
import { diagnosticEvaluators, evaluateFieldRules, evaluateTravelRules } from '@zfs-boe-inspector/rule-base';
import { getAreaDetail, getFieldDetail } from '../../../../packages/adapter-vue3/src/fieldInspector';
import type {
  AreaDetail,
  PickerState,
  BoeInspectionSnapshot,
  BridgeStatus,
  FieldDetail,
  FieldSelection,
  InspectionReport,
  JsonValue,
  InspectionSelection,
  TraceSession,
} from '@zfs-boe-inspector/shared-types';
import { pageBridge } from './bridge';
import { scopeIdentity } from './aiContext';
import { useAiWorkspace, sourceIdentity, type AiSession } from './useAiWorkspace';
import AiPanel from './AiPanel.vue';
import PanelFrame from './PanelFrame.vue';
import PanelHeader from './PanelHeader.vue';
import PanelNav from './PanelNav.vue';
import PanelSheet from './PanelSheet.vue';
import EmptyState from './EmptyState.vue';
import OverviewView from './OverviewView.vue';
import IssuesView from './IssuesView.vue';
import RuntimeDataView from './RuntimeDataView.vue';
import TracePanel from './TracePanel.vue';
import TablePager from './TablePager.vue';
import { useTablePage } from './useTablePage';
import TravelStandards from './TravelStandards.vue';
import LazyDetails from './LazyDetails.vue';
import TransportInvoiceTable from './TransportInvoiceTable.vue';
import ValidationRules from './ValidationRules.vue';
import CalculationRules from './CalculationRules.vue';
import PropertyJsonView from './PropertyJsonView.vue';
import { hasPropertyJson } from './propertyJsonView';
import { fieldAreas, indexedFieldDetail, structured } from './inspectionView';
import { presentIssues, type IssueFact, type PresentedIssue } from './issuePresenter';

type ViewKey = 'overview' | 'fields' | 'issues' | 'travel' | 'runtime' | 'trace' | 'ai';
type PropertyTab = 'base' | 'advance' | 'data';

interface DetailSheetState {
  title: string;
  subtitle?: string | undefined;
  severity?: string | undefined;
  severityTone?: 'error' | 'warning' | 'info' | 'skipped' | undefined;
  designerLocation?: string | undefined;
  summary?: string | undefined;
  impact?: string | undefined;
  actionGuide?: string | undefined;
  facts?: IssueFact[] | undefined;
  evidencePaths?: string[] | undefined;
  jsonText: string;
  aiSelection?: InspectionSelection | undefined;
}

const view = ref<ViewKey>('overview');
const loading = ref(false);
const error = ref('');
const status = ref<BridgeStatus>();
// 快照和检查结果整份替换，不为只读的大对象创建深层响应式代理。
const snapshot = shallowRef<BoeInspectionSnapshot>();
const report = shallowRef<InspectionReport>();
const selectedArea = ref<AreaDetail>();
const selectedField = ref<FieldDetail>();
const propertyTab = ref<PropertyTab>('base');
const activeInstanceId = ref('');
const fieldSearch = ref('');
let fieldRequest = 0;
const pickerActive = ref(false);
const detailSheet = ref<DetailSheetState>();
const sheetCopied = ref(false);
let copyTimer: number | undefined;
const aiWorkspace = useAiWorkspace(refreshAiSnapshot);
const aiBusy = computed(() => aiWorkspace.busy);
watch(view, (value) => { if (value === 'ai') aiWorkspace.activate(); });
const pickerDestination = ref<'fields' | 'ai'>('fields');
let pickerRun = 0;
let pickerInstanceId = '';
let pickerAccepted = new Set<string>();
const pickerMode = ref<'field' | 'area'>('field');
const traceSession = ref<TraceSession>();
let pickerPageId = '';
let pickerSessionId = 0;
let pageEpoch = 0;
let pickerTimer: ReturnType<typeof setInterval> | undefined;

const fieldTabs: Array<{ key: PropertyTab; label: string }> = [
  { key: 'base', label: '基本' },
  { key: 'advance', label: '高级' },
  { key: 'data', label: '数据源' },
];

const areaTabs: Array<{ key: PropertyTab; label: string }> = [
  { key: 'base', label: '基本' },
  { key: 'advance', label: '高级' },
];

const allAreas = computed(() => fieldAreas(snapshot.value));
const areas = computed(() => {
  const keyword = fieldSearch.value.trim().toLowerCase();
  return allAreas.value.flatMap((area) => {
    const areaMatch = `${area.areaName} ${area.areaCode}`.toLowerCase().includes(keyword);
    const fields = area.fields.filter((field) => areaMatch || [field.fieldCode, field.fieldName, field.labelCode, field.fieldType]
      .some((value) => String(value ?? '').toLowerCase().includes(keyword)));
    return fields.length || areaMatch ? [{ ...area, fields }] : [];
  });
});
const selectedDuplicate = computed(() => {
  const selection = selectedField.value?.selection;
  return allAreas.value.find((area) => area.areaCode === selection?.areaCode)?.fields.find((field) => field.fieldIndex === selection?.fieldIndex);
});
const versionRows = computed(() => snapshot.value ? [
  { name: 'Adapter', version: snapshot.value.meta.adapterVersion },
  { name: 'Vue', version: snapshot.value.meta.vueVersion },
  ...Object.entries(snapshot.value.meta.zfsPackages ?? {}).map(([name, version]) => ({ name, version })),
  { name: 'Snapshot Schema', version: snapshot.value.schemaVersion },
] : []);
const totalFieldCount = computed(() => allAreas.value.reduce((sum, area) => sum + area.fields.length, 0));
const presentedIssues = computed(() => presentIssues(
  snapshot.value,
  report.value?.evaluations ?? [],
  Object.values(ruleDiagnostics.value ?? {}).flatMap((model) => model.entries),
));

const propertyGroups = computed(() => selectedArea.value?.groups ?? selectedField.value?.groups ?? []);
const propertyTabs = computed(() => (selectedArea.value ? areaTabs : fieldTabs).filter(({ key }) =>
  key === 'base' || propertyGroups.value.some((group) => group.key === key && group.items.length > 0)));
watch(propertyTabs, (tabs) => {
  if (!tabs.some(({ key }) => key === propertyTab.value)) propertyTab.value = tabs[0]?.key ?? 'base';
});
const activePropertyGroup = computed(() => propertyGroups.value.find(({ key }) => key === propertyTab.value));
const modernFieldProperties = computed(() => {
  const version = snapshot.value?.meta.zfsPackages?.['@zfs/boe'];
  const major = typeof version === 'string' ? /^(\d+)\./.exec(version)?.[1] : undefined;
  return !!selectedField.value && major !== undefined && Number(major) >= 4;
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
  for (const area of allAreas.value) {
    for (const field of area.fields) {
      if (field.fieldCode && field.fieldName && field.duplicateCount === 1) {
        names.set(`${area.areaCode}.${field.fieldCode}`, `${area.areaName} - ${field.fieldName}`);
      }
    }
  }
  return names;
});
const travelPersonKey = ref('');
const travelPersons = computed(() => snapshot.value?.travel?.persons ?? []);
watch(() => [snapshot.value?.instanceId, snapshot.value?.meta.projectCode, travelPersons.value] as const, (value, previous) => {
  if (!previous || value[0] !== previous[0] || value[1] !== previous[1] || !travelPersons.value.some((person) => person.key === travelPersonKey.value)) {
    travelPersonKey.value = travelPersons.value[0]?.key ?? '';
  }
}, { immediate: true });
const selectedTravelPerson = computed(() => travelPersons.value.find((person) => person.key === travelPersonKey.value));
const activeTravel = computed(() => snapshot.value?.travel?.mode === 'multi' ? selectedTravelPerson.value?.data : snapshot.value?.travel);
const activeTravelKey = computed(() => `${snapshot.value?.instanceId}:${travelPersonKey.value}:${activeTravel.value?.currentPerson?.employeeId}`);
// 分页观察器也会访问展示模型；非差旅页不展开和匹配人员的整份标准。
const travelView = computed(() => buildTravelView(view.value === 'travel' ? activeTravel.value : undefined));
const calendarPage = useTablePage(() => travelView.value.calendar, activeTravelKey);
const requestPage = useTablePage(() => travelView.value.requests, activeTravelKey);
const legacyPersonRows = computed(() => travelView.value.legacy && travelView.value.person.employeeId
  ? travelView.value.calendar.filter((row) => row.employeeId === travelView.value.person.employeeId)
  : []);
const legacyPage = useTablePage(() => legacyPersonRows.value, activeTravelKey);
const ruleDiagnostics = shallowRef<RuleDiagnostics>();

function pretty(value: unknown) {
  return JSON.stringify(value, null, 2);
}

async function refresh() {
  const epoch = pageEpoch;
  loading.value = true;
  error.value = '';
  try {
    const nextStatus = await pageBridge.getStatus();
    if (epoch !== pageEpoch) return;
    status.value = nextStatus;
    if (!status.value.connected) {
      resetSelection();
      snapshot.value = undefined;
      report.value = undefined;
      ruleDiagnostics.value = undefined;
      aiWorkspace.setSource(undefined);
      return;
    }
    if (!status.value.instances.some((instance) => instance.instanceId === activeInstanceId.value)) {
      activeInstanceId.value = status.value.activeInstanceId || status.value.instances[0]?.instanceId || '';
    }
    const { snapshot: next, pageId } = await pageBridge.getAiSnapshot(activeInstanceId.value || undefined);
    if (epoch !== pageEpoch) return;
    if (snapshot.value && (snapshot.value.instanceId !== next.instanceId || snapshot.value.meta.projectCode !== next.meta.projectCode)) resetSelection();
    snapshot.value = next;
    ruleDiagnostics.value = buildRuleDiagnostics(next);
    report.value = runInspection(next, [evaluateFieldRules, evaluateTravelRules, ...diagnosticEvaluators(ruleDiagnostics.value)]);
    activeInstanceId.value = next.instanceId;
    aiWorkspace.setSource({ snapshot: next, evaluations: report.value.evaluations, diagnostics: ruleDiagnostics.value, pageId });
    if (selectedArea.value) {
      selectedArea.value = getAreaDetail(next, selectedArea.value.areaCode);
    }
    if (selectedField.value) {
      selectedField.value = getFieldDetail(next, selectedField.value.selection);
    }
  } catch (reason) {
    snapshot.value = undefined;
    report.value = undefined;
    ruleDiagnostics.value = undefined;
    aiWorkspace.setSource(undefined);
    error.value = reason instanceof Error ? reason.message : String(reason);
  } finally {
    loading.value = false;
  }
}

function resetSelection() {
  fieldRequest += 1;
  traceSession.value = undefined;
  selectedArea.value = undefined;
  selectedField.value = undefined;
  detailSheet.value = undefined;
  propertyTab.value = 'base';
}

async function changeInstance() {
  try {
    if (pickerActive.value) await cancelPicker(false);
    if (traceSession.value?.active) await pageBridge.stopTrace();
  } catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason); }
  finally { resetSelection(); await refresh(); }
}

async function selectArea(areaCode: string) {
  const request = ++fieldRequest;
  try {
    const detail = await pageBridge.getAreaDetail(areaCode, activeInstanceId.value);
    if (request !== fieldRequest) return;
    if (!detail) throw new Error(`未找到区域配置：${areaCode}`);
    selectedArea.value = detail;
    selectedField.value = undefined;
    propertyTab.value = 'base';
    await nextTick();
    document.querySelector('.property-panel')?.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (reason) {
    if (request !== fieldRequest) return;
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}

async function selectField(selection: FieldSelection, navigate = false) {
  const request = ++fieldRequest;
  try {
    let detail = await pageBridge.getFieldDetail(selection, activeInstanceId.value);
    if (request !== fieldRequest) return;
    if (selection.fieldIndex !== undefined && detail?.selection.fieldIndex !== selection.fieldIndex && snapshot.value) {
      detail = indexedFieldDetail(snapshot.value, selection);
    }
    if (!detail) throw new Error(`未找到字段配置：${selection.areaCode}.${selection.fieldCode}，请刷新后重新选择`);
    if (detail.selection.fieldIndex === undefined) {
      const field = allAreas.value.find((area) => area.areaCode === detail.selection.areaCode)?.fields.find((item) => item.fieldCode === detail.selection.fieldCode);
      if (field) detail.selection = { ...detail.selection, fieldIndex: field.fieldIndex };
    }
    selectedArea.value = undefined;
    selectedField.value = detail;
    propertyTab.value = 'base';
    if (navigate) {
      fieldSearch.value = '';
      view.value = 'fields';
      await nextTick();
      window.requestAnimationFrame(() => {
        if (request !== fieldRequest) return;
        const fieldItem = Array.from(document.querySelectorAll('.field-item')).find((element) => (
          element instanceof window.HTMLElement
          && element.dataset.areaCode === detail.selection.areaCode
          && element.dataset.fieldCode === detail.selection.fieldCode
          && (detail.selection.fieldIndex === undefined || element.dataset.fieldIndex === String(detail.selection.fieldIndex))
        ));
        fieldItem?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const propertyPanel = document.querySelector('.property-panel');
        if (propertyPanel instanceof window.HTMLElement) {
          propertyPanel.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    }
    return detail;
  } catch (reason) {
    if (request !== fieldRequest) return;
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}

async function acceptAiTargets(state: PickerState, run: number) {
  const targets = state.targets ?? (state.target ? [state.target] : state.selection ? [{ kind: 'field' as const, ...state.selection }] : []);
  for (const target of targets) {
    if (run !== pickerRun || aiWorkspace.current?.id !== pickerSessionId || !aiWorkspace.current || !aiWorkspace.available(aiWorkspace.current)) return;
    if (pickerAccepted.has(scopeIdentity(target))) continue;
    if (target.kind === 'field') {
      const detail = await pageBridge.getFieldDetail(target, pickerInstanceId, pickerPageId);
      if (run !== pickerRun) return;
      if (detail) aiWorkspace.addScope({ kind: 'field', ...detail.selection }, pickerSessionId, true);
    } else aiWorkspace.addScope(target, pickerSessionId, true);
    pickerAccepted.add(scopeIdentity(target));
  }
}

async function startPicker(mode: 'field' | 'area', destination: 'fields' | 'ai' = 'fields') {
  if (aiBusy.value) return;
  if (pickerActive.value) await cancelPicker();
  const run = ++pickerRun;
  let polling = false;
  try {
    error.value = '';
    pickerMode.value = mode;
    pickerDestination.value = destination;
    pickerInstanceId = activeInstanceId.value;
    pickerAccepted = new Set();
    pickerPageId = '';
    pickerSessionId = 0;
    if (destination === 'ai') {
      const session = aiWorkspace.current;
      if (!session || !aiWorkspace.available(session)) throw new Error('请返回对应单据后选择范围');
      pickerSessionId = session.id;
      pickerPageId = session.source.pageId;
      aiWorkspace.state.pickerSessionId = session.id;
      pickerActive.value = true;
      const source = await refreshAiSnapshot(session, true);
      if (run !== pickerRun) return;
      if (sourceIdentity(source) !== session.binding) throw new Error('单据已变化，请新建会话');
      view.value = 'ai';
    }
    if (run !== pickerRun) return;
    const modern = status.value?.capabilities?.includes('area-picker');
    if (!modern && mode === 'area') throw new Error('当前 Adapter 不支持页面区域选择，请升级 Adapter 或从配置列表选择区域');
    if (modern) await pageBridge.startPicker(mode, pickerInstanceId, {
      continuous: destination === 'ai' && Boolean(status.value?.capabilities?.includes('continuous-picker')),
    }, pickerPageId);
    else await pageBridge.startFieldPicker(pickerPageId);
    if (run !== pickerRun) return;
    pickerActive.value = true;
    if (pickerTimer) clearInterval(pickerTimer);
    pickerTimer = setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const state = await pageBridge.getFieldPickerState(pickerPageId);
        if (run !== pickerRun) return;
        if (destination === 'ai') await acceptAiTargets(state, run);
        if (run !== pickerRun) return;
        pickerActive.value = state.active;
        if (!state.active) {
          aiWorkspace.state.pickerSessionId = 0;
          if (pickerTimer) clearInterval(pickerTimer);
          pickerTimer = undefined;
          const target = state.target ?? (state.selection ? { kind: 'field' as const, ...state.selection } : undefined);
          if (destination === 'fields' && target?.kind === 'field') {
            await selectField(target, true);
          } else if (destination === 'fields' && target?.kind === 'area') {
            await selectArea(target.areaCode);
            view.value = 'fields';
          }
          if (state.error) error.value = state.error;
        }
      } catch (reason) {
        if (run !== pickerRun) return;
        await pageBridge.cancelFieldPicker(pickerPageId).catch(() => {});
        pickerActive.value = false;
        aiWorkspace.state.pickerSessionId = 0;
        if (pickerTimer) clearInterval(pickerTimer);
        pickerTimer = undefined;
        error.value = reason instanceof Error ? reason.message : String(reason);
      } finally { polling = false; }
    }, 180);
  } catch (reason) {
    if (run !== pickerRun) return;
    pickerActive.value = false;
    aiWorkspace.state.pickerSessionId = 0;
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}

async function cancelPicker(keepAiScopes = true) {
  const run = ++pickerRun;
  if (pickerTimer) clearInterval(pickerTimer);
  pickerTimer = undefined;
  try {
    const state = await pageBridge.cancelFieldPicker(pickerPageId);
    if (keepAiScopes && pickerDestination.value === 'ai') await acceptAiTargets(state, run);
  } finally { pickerActive.value = false; aiWorkspace.state.pickerSessionId = 0; }
}

function exportReport() {
  if (!report.value) return;
  const blob = new Blob([pretty(report.value)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `zfs-boe-inspection-${snapshot.value?.instanceId.replace(/[^A-Za-z0-9_-]/g, '_') ?? 'report'}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

async function openAiConversation(selection?: InspectionSelection, append = false, eventId = '') {
  if (aiBusy.value || loading.value) return;
  if (pickerActive.value) {
    try { await cancelPicker(false); }
    catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason); return; }
  }
  const current = aiWorkspace.current;
  if (append && current && aiWorkspace.available(current)) {
    if (selection) aiWorkspace.addScope(selection);
    aiWorkspace.select(current.id);
  } else aiWorkspace.create(selection ? [selection] : [], eventId ? traceSession.value : undefined, eventId);
  view.value = 'ai';
}

async function refreshAiSnapshot(session: AiSession, forPicker = false) {
  if (loading.value || (pickerActive.value && !forPicker)) throw new Error('请等待当前读取或页面选择结束');
  const { snapshot: next, pageId } = await pageBridge.getAiSnapshot(session.source.snapshot.instanceId, session.source.pageId);
  const diagnostics = buildRuleDiagnostics(next);
  const nextReport = runInspection(next, [evaluateFieldRules, evaluateTravelRules, ...diagnosticEvaluators(diagnostics)]);
  return { snapshot: next, evaluations: nextReport.evaluations, diagnostics, pageId };
}

async function locateAiSelection(selection: InspectionSelection) {
  const session = aiWorkspace.current;
  if (!session || !aiWorkspace.mutable(session)) return;
  try {
    const source = await refreshAiSnapshot(session);
    if (sourceIdentity(source) !== session.binding) throw new Error('单据已变化，请返回原单据');
    const found = await pageBridge.locateAiSelection(selection, session.source.snapshot.instanceId, session.source.pageId);
    if (!found) session.error = '当前字段或区域在页面中不可见';
  } catch (reason) { session.error = reason instanceof Error ? reason.message : String(reason); }
}

function updateTrace(session: TraceSession | undefined) {
  traceSession.value = session;
}

function analyzeTrace(eventId: string, selection?: InspectionSelection) {
  if (aiBusy.value) return;
  void openAiConversation(selection, false, eventId);
}

function propertyValue(value: JsonValue | undefined) {
  if (value === undefined) return '未采集';
  if (value === '') return '""（空字符串）';
  if (value === null) return 'null';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function openIssueSheet(item: PresentedIssue) {
  sheetCopied.value = false;
  detailSheet.value = {
    title: item.headline,
    subtitle: `${item.categoryLabel} · ${item.evaluation.ruleId}`,
    severity: item.severityLabel,
    severityTone: item.displaySeverity,
    designerLocation: item.designerLocation,
    impact: item.impact,
    actionGuide: item.actionGuide,
    facts: item.facts,
    evidencePaths: item.evaluation.evidencePaths,
    jsonText: pretty(item.evaluation),
    aiSelection: item.targets[0] ? { kind: 'field', ...item.targets[0].selection } : undefined,
  };
}

async function locatePageField(selection: FieldSelection) {
  if (!status.value?.capabilities?.includes('locate-selection')) return;
  try {
    const found = await pageBridge.locateSelection({ kind: 'field', ...selection }, activeInstanceId.value);
    if (!found) error.value = '当前字段在页面中不可见，可直接点击“配置”查看模板属性';
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}

function openSelectionJsonSheet() {
  if (!selectedField.value && !selectedArea.value) return;
  sheetCopied.value = false;
  if (selectedField.value) {
    const sel = selectedField.value.selection;
    detailSheet.value = {
      title: String((selectedField.value.field as Record<string, unknown>).fieldName || sel.fieldCode || '字段原始配置'),
      subtitle: `${sel.areaCode}.${sel.fieldCode}`,
      jsonText: pretty(selectedField.value.field),
      aiSelection: { kind: 'field', ...sel },
    };
    return;
  }
  if (selectedArea.value) {
    detailSheet.value = {
      title: String((selectedArea.value.area as Record<string, unknown>).areaName || selectedArea.value.areaCode || '区域原始配置'),
      subtitle: selectedArea.value.areaCode,
      jsonText: pretty(selectedArea.value.area),
      aiSelection: { kind: 'area', areaCode: selectedArea.value.areaCode },
    };
  }
}

async function copyText(text: string) {
  try {
    await window.navigator.clipboard.writeText(text);
    sheetCopied.value = true;
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => { sheetCopied.value = false; }, 1800);
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '复制失败，请手动选择内容复制';
  }
}

function sendSheetToAi() {
  const selection = detailSheet.value?.aiSelection;
  detailSheet.value = undefined;
  void openAiConversation(selection);
}

function amountValue(value: number | string | undefined, currency = '') {
  if (value === undefined || value === '') return '—';
  return `${value}${currency && currency !== '—' ? ` ${currency}` : ''}`;
}

function openAiHistory() {
  aiWorkspace.state.tab = 'history';
  view.value = 'ai';
}

function invalidateAiPage() { pageEpoch += 1; aiWorkspace.setSource(undefined); }
async function onTabActivated() {
  if (chrome.devtools?.inspectedWindow) return;
  const source = aiWorkspace.state.source;
  if (!source) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (aiWorkspace.state.source === source && tab?.id !== (JSON.parse(source.pageId) as [number])[0]) invalidateAiPage();
}
function onTabChanged(tabId: number, info: chrome.tabs.OnUpdatedInfo) {
  const pageId = aiWorkspace.state.source?.pageId;
  const boundTab = pageId ? (JSON.parse(pageId) as [number])[0] : undefined;
  if (tabId === boundTab && (info.status === 'loading' || info.url)) invalidateAiPage();
}
function onGlobalKeydown(event: InstanceType<typeof window.KeyboardEvent>) {
  if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  if (event.target instanceof window.HTMLElement) {
    if (event.target.isContentEditable || event.target.closest('input, textarea, select, [contenteditable]')) return;
  }
  if (event.key.toLowerCase() === 'r' && !loading.value && !aiBusy.value && !pickerActive.value) {
    event.preventDefault();
    void refresh();
  }
}
onMounted(() => {
  void aiWorkspace.load();
  void refresh();
  window.addEventListener('keydown', onGlobalKeydown);
  chrome.tabs.onActivated.addListener(onTabActivated);
  chrome.tabs.onUpdated.addListener(onTabChanged);
  chrome.devtools?.network?.onNavigated.addListener(invalidateAiPage);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeydown);
  chrome.tabs.onActivated.removeListener(onTabActivated);
  chrome.tabs.onUpdated.removeListener(onTabChanged);
  chrome.devtools?.network?.onNavigated.removeListener(invalidateAiPage);
  window.clearTimeout(copyTimer);
  pickerRun += 1;
  if (pickerTimer) clearInterval(pickerTimer);
  if (pickerActive.value) void pageBridge.cancelFieldPicker(pickerPageId);
});
</script>

<template>
  <div class="boe-shell">
    <PanelHeader
      v-model:active-instance-id="activeInstanceId"
      :connected="Boolean(status?.connected)"
      :instances="status?.instances ?? []"
      :boe-type-code="snapshot?.meta.boeTypeCode"
      :boe-status="snapshot?.meta.boeStatus"
      :loading="loading"
      :ai-busy="aiBusy"
      :picker-active="pickerActive"
      :picker-destination="pickerDestination"
      :has-report="Boolean(report)"
      @change-instance="changeInstance"
      @refresh="refresh"
      @start-picker="startPicker"
      @cancel-picker="cancelPicker()"
      @export-report="exportReport"
    />

    <DismissibleNotice v-if="error" :notice-key="error" class="error-banner" role="alert" @close="error = ''">
      {{ error }}
    </DismissibleNotice>
    <div class="boe-body">
      <PanelNav v-model="view" :issue-count="report?.summary.issues" />

      <main class="boe-main content" :class="{ 'content-ai': view === 'ai' }">
        <EmptyState
          v-if="!snapshot && !loading && view !== 'ai'"
          :loading="loading"
          :ai-busy="aiBusy"
          @refresh="refresh"
          @open-ai-history="openAiHistory"
        />
        <OverviewView
          v-if="view === 'overview' && snapshot"
          :snapshot="snapshot"
          :field-count="totalFieldCount"
          :issue-count="report?.summary.issues ?? 0"
          :version-rows="versionRows"
          @open-issues="view = 'issues'"
        />

        <section v-if="view === 'fields'" class="field-layout" :class="{ 'has-selection': Boolean(selectedArea || selectedField) }">
          <aside class="field-tree">
            <input v-model="fieldSearch" placeholder="搜索字段编码、名称或类型">
            <div v-for="area in areas" :key="area.areaCode" class="area-group">
              <button
                class="area-item"
                :class="{ active: selectedArea?.areaCode === area.areaCode }"
                @click="selectArea(area.areaCode)"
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
                @click="selectField({ areaCode: area.areaCode, fieldCode: String(field.fieldCode ?? ''), fieldIndex: field.fieldIndex, rowIndex: 0 })"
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
              @click="selectedArea = undefined; selectedField = undefined"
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
              <div v-if="selectedField.runtimeState" class="runtime-flags">
                <span>显示：{{ selectedField.runtimeState.visible }}</span>
                <span>编辑：{{ selectedField.runtimeState.editable }}</span>
                <span>必填：{{ selectedField.runtimeState.required }}</span>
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
                  @click="selectedField ? openAiConversation({ kind: 'field', ...selectedField.selection }) : selectedArea && openAiConversation({ kind: 'area', areaCode: selectedArea.areaCode })"
                >
                  <Sparkles :size="13" :stroke-width="1.75" />
                  <span>新建 AI 分析</span>
                </button>
                <button
                  type="button"
                  class="boe-btn boe-btn-secondary"
                  @click="selectedField ? openAiConversation({ kind: 'field', ...selectedField.selection }, true) : selectedArea && openAiConversation({ kind: 'area', areaCode: selectedArea.areaCode }, true)"
                >
                  <span>追加到当前 AI 分析</span>
                </button>
                <button
                  type="button"
                  class="boe-btn boe-btn-ghost"
                  @click="openSelectionJsonSheet"
                >
                  <Braces :size="13" :stroke-width="1.75" />
                  <span>查看原始 JSON</span>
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
                  {{ tab.label }}
                </button>
              </div>
              <article v-if="activePropertyGroup" class="property-group">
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

        <IssuesView
          v-if="view === 'issues'"
          :items="presentedIssues"
          :areas="allAreas"
          :can-locate-page="Boolean(status?.capabilities?.includes('locate-selection'))"
          @select-field="selectField($event, true)"
          @locate-page="locatePageField"
          @open-detail="openIssueSheet"
        />

        <section v-if="view === 'travel'" class="section">
          <h2 class="boe-section-title">
            差旅标准
          </h2>
          <div v-if="!snapshot?.travel" class="placeholder">
            当前实例未注册差旅 Collector。
          </div>
          <template v-else>
            <template v-if="snapshot.travel.mode === 'multi'">
              <div class="travel-person-toolbar">
                <label for="travel-person-select">出行人员</label>
                <select id="travel-person-select" v-model="travelPersonKey" :disabled="!travelPersons.length">
                  <option v-for="(person, index) in travelPersons" :key="person.key" :value="person.key">
                    {{ index + 1 }}. {{ person.person.employeeName || '未命名人员' }}{{ person.person.postName ? ` · ${person.person.postName}` : '' }}
                  </option>
                </select>
                <span class="travel-person-count">共 {{ travelPersons.length }} 人</span>
              </div>
              <p v-if="!travelPersons.length" class="tab-empty">
                未识别到出行人员。
              </p>
              <p v-if="snapshot.travel.collection?.status !== 'complete'" class="warnings">
                多人差旅结果不完整，问题数量仅覆盖已采集数据。{{ snapshot.travel.collection?.reasons.join('；') }}
              </p>
              <p v-if="selectedTravelPerson?.collection.status !== 'complete'" class="warnings">
                {{ selectedTravelPerson?.collection.reasons.join('；') }}
              </p>
            </template>
            <template v-if="activeTravel">
              <PanelFrame style="margin-bottom: 16px;">
                <article class="travel-business-summary">
                  <div class="travel-summary-heading">
                    <h3>业务摘要</h3>
                    <span v-if="travelView.person.postName" class="travel-person-post">{{ travelView.person.postName }}</span>
                  </div>
                  <p class="travel-summary-conclusion">
                    {{ travelView.businessSummary.conclusion }}
                  </p>
                  <div class="prerequisite-grid" :class="{ legacy: travelView.legacy }">
                    <div v-for="item in travelView.businessSummary.prerequisites" :key="item.label" :class="{ missing: !item.satisfied }">
                      <span>{{ item.label === '日期' ? '行程天数' : item.label }}</span><strong class="boe-mono" :title="item.value">{{ item.value }}</strong>
                    </div>
                    <div v-if="!travelView.legacy">
                      <span>标准条目</span><strong class="boe-mono">{{ travelView.metrics.standardCount }} 条</strong>
                    </div>
                  </div>
                  <div class="travel-summary-status">
                    <p v-if="!travelView.legacy" class="travel-match-counts">
                      <span>已匹配 <strong class="boe-mono">{{ travelView.businessSummary.matchedRows }}</strong> 行</span>
                      <span :class="{ 'text-error': travelView.businessSummary.unmatchedRows > 0 }">未匹配 <strong class="boe-mono">{{ travelView.businessSummary.unmatchedRows }}</strong> 行</span>
                      <span :class="{ 'text-error': travelView.businessSummary.exceededRows > 0 }">超标准 <strong class="boe-mono">{{ travelView.businessSummary.exceededRows }}</strong> 行</span>
                    </p>
                    <p class="travel-cache-count">
                      {{ activeTravel.requestEvidence === 'cache' ? '缓存结果关联' : '请求命中' }}：
                      <strong v-if="travelView.legacy">未采集历史</strong>
                      <strong v-else-if="snapshot.travel.mode === 'multi' && !activeTravel.standardRequests">未采集缓存</strong>
                      <strong v-else class="boe-mono">{{ travelView.metrics.matchedRequestCount }}/{{ travelView.metrics.requestCount }}</strong>
                    </p>
                  </div>
                  <LazyDetails :key="activeTravelKey" class="travel-person-details" summary="人员详情 · 查看完整身份信息">
                    <dl>
                      <div><dt>姓名</dt><dd>{{ travelView.person.employeeName || '—' }}</dd></div>
                      <div><dt>岗位</dt><dd>{{ travelView.person.postName || '—' }}</dd></div>
                      <div><dt>人员 ID</dt><dd>{{ travelView.person.employeeId || '—' }}</dd></div>
                      <div><dt>岗位 ID</dt><dd>{{ travelView.person.postId || '—' }}</dd></div>
                    </dl>
                  </LazyDetails>
                </article>
              </PanelFrame>

              <template v-if="travelView.legacy">
                <h3>当前人员逐行差旅标准</h3>
                <p class="muted">
                  仅展示行内人员 ID 与当前人员一致的记录。页面计算金额来自宿主当前缓存，请求历史及最终超标结论仍待核验。
                </p>
                <div v-if="legacyPersonRows.length" class="table-scroll">
                  <table class="data-table">
                    <thead><tr><th>日期</th><th>地点</th><th>业务类型</th><th>已填金额</th><th>页面计算标准</th><th>依据</th></tr></thead>
                    <tbody>
                      <tr v-for="(row, index) in legacyPage.rows.value" :key="`${row.date}-${index}`">
                        <td>{{ row.date }}</td><td>{{ row.travelSite }}</td><td>{{ row.businessType || '—' }}</td>
                        <td>{{ amountValue(row.amount) }}</td><td>{{ amountValue(row.pageStandardAmount) }}</td>
                        <td>{{ row.pageStandardAmount !== undefined ? '宿主逐日计算，缓存来源待核验' : row.candidateCount ? `${row.candidateCount} 条候选，条件未完整核验` : '暂无可用标准' }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p v-else class="tab-empty">
                  当前行程未提供与当前人员 ID 一致的记录。
                </p>

                <TablePager v-model="legacyPage.page.value" :total="legacyPersonRows.length" />
                <h3>当前标准查询条件</h3>
                <p class="muted">
                  这些是当前页面条件，不代表历史请求参数，也不能证明缓存仍与当前人员一致。
                </p>
                <pre v-if="activeTravel.queryConditions">{{ pretty(activeTravel.queryConditions) }}</pre>
                <p v-else class="tab-empty">
                  当前项目未提供标准查询条件。
                </p>
              </template>

              <h3>{{ travelView.legacy ? '已采集的候选标准缓存' : '当前人员差旅标准' }}</h3>
              <TravelStandards :rows="travelView.standards" :legacy="Boolean(travelView.legacy)" :person-key="activeTravelKey" :format-amount="amountValue" />

              <h3>交通发票坐席核对</h3>
              <p class="muted">
                依据已采集数据展示本项坐席标准的提交校验：警告需确认，禁止会拦截；允许或未命中规则时不拦截，不代表整张单据可提交。
              </p>
              <p v-if="!travelView.transportInvoicesCollected" class="tab-empty">
                未采集交通发票数据，请更新采集端并重新采集。
              </p>
              <TransportInvoiceTable v-else-if="travelView.transportInvoices.length" :rows="travelView.transportInvoices" :person-key="activeTravelKey" />
              <p v-else class="tab-empty">
                已采集的发票中暂无适用交通坐席核对的记录。
              </p>

              <h3>{{ travelView.legacy ? '已采集的行程明细' : '当前人员行程' }}</h3>
              <div v-if="travelView.calendar.length" class="table-scroll">
                <table class="data-table">
                  <thead><tr><th>日期</th><th>人员</th><th>出差地点</th><th>住宿地点</th><th>金额/补贴</th><th>标准匹配</th><th>超标准</th></tr></thead>
                  <tbody>
                    <tr v-for="(row, index) in calendarPage.rows.value" :key="`${row.date}-${index}`">
                      <td>{{ row.date }}</td><td>{{ row.employeeName }}</td><td>{{ row.travelSite }}</td><td>{{ row.staySite }}</td><td>{{ amountValue(row.amount) }}</td>
                      <td>{{ row.pageStandardAmount !== undefined ? `页面计算 ${amountValue(row.pageStandardAmount)}，待核验` : row.matchStatus === 'candidate' ? `${row.candidateCount} 条候选，待核验` : row.matchStatus === 'matched' ? amountValue(row.matchedStandardAmount) : row.matchStatus === 'unmatched' ? '未匹配' : '未验证' }}</td>
                      <td :class="{ 'text-error': (row.overAmount ?? 0) > 0 }">
                        {{ row.overAmount === undefined ? '—' : amountValue(row.overAmount) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p v-else class="tab-empty">
                当前人员尚未采集到行程数据。
              </p>

              <TablePager v-model="calendarPage.page.value" :total="travelView.calendar.length" />
              <h3>{{ activeTravel.requestEvidence === 'cache' ? '标准请求缓存' : '标准请求状态' }}</h3>
              <p v-if="activeTravel.requestEvidence === 'cache'" class="muted">
                仅按缓存日期关联结果，不代表 HTTP 请求次数或成功率；方案复用可能没有当日请求缓存。
              </p>
              <div v-if="travelView.requests.length" class="table-scroll">
                <table class="data-table">
                  <thead><tr><th>日期</th><th>方案</th><th>缓存键</th><th>结果</th></tr></thead>
                  <tbody>
                    <tr v-for="(request, index) in requestPage.rows.value" :key="`${request.cacheKey}-${request.boeDate}-${index}`">
                      <td>{{ request.boeDate || '—' }}</td><td>{{ request.schemeCode || '—' }}</td><td>{{ request.cacheKey || '—' }}</td>
                      <td><span class="request-status" :class="{ matched: request.matched }">{{ activeTravel.requestEvidence === 'cache' ? (request.matched ? '存在同日结果' : '未关联同日结果') : (request.matched ? '已命中' : '未命中') }}</span></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p v-else class="tab-empty">
                {{ travelView.legacy ? '低版本未提供标准请求历史，无法核对请求次数、请求日期和命中情况。' : '尚未采集到标准请求。' }}
              </p>

              <TablePager v-model="requestPage.page.value" :total="travelView.requests.length" />
              <LazyDetails v-if="travelView.legacy && activeTravel.standardDates?.length" class="raw-travel-data" summary="查看已有逐日标准结果（仅覆盖页面已计算的日期）">
                <pre>{{ pretty(activeTravel.standardDates) }}</pre>
              </LazyDetails>

              <LazyDetails class="raw-travel-data" summary="查看原始差旅数据">
                <pre>{{ pretty(activeTravel) }}</pre>
              </LazyDetails>
            </template>
          </template>
        </section>

        <RuntimeDataView
          v-if="view === 'runtime' && snapshot"
          :key="snapshot.instanceId"
          :snapshot="snapshot"
          :can-locate-page="Boolean(status?.capabilities?.includes('locate-selection'))"
          @select-field="selectField($event, true)"
          @locate-page="locatePageField"
        />

        <TracePanel
          v-show="view === 'trace'"
          :active="view === 'trace'"
          :incremental="status?.capabilities?.includes('trace-incremental') ?? false"
          :values-supported="status?.capabilities?.includes('trace-values') ?? false"
          :instance-id="activeInstanceId"
          :page-id="aiWorkspace.state.source?.pageId || ''"
          :supported="Boolean(status?.capabilities?.includes('trace'))"
          :legacy-trace-unavailable="snapshot?.instanceId === activeInstanceId && snapshot?.meta.compatibility?.trace === 'unavailable'"
          @update="updateTrace"
          @analyze="analyzeTrace"
        />

        <AiPanel
          v-show="view === 'ai'"
          :active="view === 'ai'"
          :workspace="aiWorkspace"
          :refreshing="loading"
          :picker-active="pickerActive && pickerDestination === 'ai'"
          :continuous-picker="Boolean(status?.capabilities?.includes('continuous-picker'))"
          :area-picker="Boolean(status?.capabilities?.includes('area-picker'))"
          @pick="startPicker($event, 'ai')"
          @finish-picker="cancelPicker()"
          @locate="locateAiSelection"
        />
      </main>
    </div>

    <PanelSheet
      :open="Boolean(detailSheet)"
      :title="detailSheet?.title ?? ''"
      :subtitle="detailSheet?.subtitle"
      @close="detailSheet = undefined"
    >
      <template v-if="detailSheet">
        <div v-if="detailSheet.severity || detailSheet.designerLocation" class="boe-sheet-meta">
          <span v-if="detailSheet.severity" class="boe-issue-severity" :class="detailSheet.severityTone">{{ detailSheet.severity }}</span>
          <span v-if="detailSheet.designerLocation" class="boe-badge">{{ detailSheet.designerLocation }}</span>
        </div>
        <p v-if="detailSheet.summary">
          {{ detailSheet.summary }}
        </p>
        <div v-if="detailSheet.facts?.length" class="boe-sheet-block">
          <h4>对照事实</h4>
          <div class="boe-issue-facts">
            <span
              v-for="(fact, idx) in detailSheet.facts"
              :key="`${fact.label}-${idx}`"
              class="boe-issue-fact"
              :class="fact.tone ? `tone-${fact.tone}` : undefined"
            >
              <b>{{ fact.label }}</b>
              <i>{{ fact.value }}</i>
            </span>
          </div>
        </div>
        <div v-if="detailSheet.impact || detailSheet.actionGuide" class="boe-sheet-block boe-issue-guide">
          <h4>业务影响与修改建议</h4>
          <p v-if="detailSheet.impact">
            <span>影响：</span>{{ detailSheet.impact }}
          </p>
          <p v-if="detailSheet.actionGuide">
            <span>建议：</span>{{ detailSheet.actionGuide }}
          </p>
        </div>
        <div v-if="detailSheet.evidencePaths?.length" class="boe-sheet-block">
          <h4>证据路径</h4>
          <div class="boe-sheet-code-list">
            <code v-for="path in detailSheet.evidencePaths" :key="path">{{ path }}</code>
          </div>
        </div>
        <div class="boe-sheet-block">
          <h4>完整 JSON</h4>
          <pre>{{ detailSheet.jsonText }}</pre>
        </div>
      </template>

      <template #footer>
        <button
          type="button"
          class="boe-btn boe-btn-secondary"
          @click="detailSheet && copyText(detailSheet.jsonText)"
        >
          <Check v-if="sheetCopied" :size="13" :stroke-width="1.75" />
          <Copy v-else :size="13" :stroke-width="1.75" />
          <span>{{ sheetCopied ? '已复制' : '复制 JSON' }}</span>
        </button>
        <button
          type="button"
          class="boe-btn boe-btn-primary"
          :disabled="aiBusy || loading"
          @click="sendSheetToAi"
        >
          <Sparkles :size="13" :stroke-width="1.75" />
          <span>发送至 AI 分析</span>
        </button>
      </template>
    </PanelSheet>
  </div>
</template>
