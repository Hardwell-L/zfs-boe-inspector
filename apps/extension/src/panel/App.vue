<script setup lang="ts">
import DismissibleNotice from './DismissibleNotice.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { Check, Copy, Sparkles } from 'lucide-vue-next';
import {
  buildRuleDiagnostics,
  collectTemplateStaticEndpoints,
  getAreaDetail,
  getFieldDetail,
  runInspection,
  type RuleDiagnostics,
} from '@zfs-boe-inspector/core';
import { diagnosticEvaluators, evaluateFieldRules, evaluateTravelRules } from '@zfs-boe-inspector/rule-base';
import type {
  AreaDetail,
  PickerState,
  BoeInspectionSnapshot,
  BridgeStatus,
  FieldDetail,
  FieldSelection,
  InspectionReport,
  InspectionSelection,
  TraceSession,
} from '@zfs-boe-inspector/shared-types';
import { pageBridge } from './bridge';
import { scopeIdentity } from './aiContext';
import { useAiWorkspace, sourceIdentity, type AiSession } from './useAiWorkspace';
import AiPanel from './AiPanel.vue';
import PanelHeader from './PanelHeader.vue';
import PanelNav from './PanelNav.vue';
import PanelSheet from './PanelSheet.vue';
import EmptyState from './EmptyState.vue';
import OverviewView from './OverviewView.vue';
import IssuesView from './IssuesView.vue';
import RuntimeDataView from './RuntimeDataView.vue';
import TracePanel from './TracePanel.vue';
import FieldsView from './FieldsView.vue';
import TravelView from './TravelView.vue';
import RulesView from './RulesView.vue';
import { buildRulesList, type PresentedRuleItem } from './rulesView';
import { fieldAreas, indexedFieldDetail } from './inspectionView';
import { presentIssues, type IssueFact, type PresentedIssue } from './issuePresenter';

type ViewKey = 'overview' | 'fields' | 'issues' | 'rules' | 'travel' | 'runtime' | 'trace' | 'ai';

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
const boundPageId = ref('');
const snapshotStale = ref(false);
const snapshotStaleReason = ref('');
const autoRefreshOnPageChange = ref(false);
let prefsChanged = false;
let pendingAutoRefresh = false;
let autoRefreshTimer: number | undefined;
let watchedTabId: number | undefined;
let activationRun = 0;
let refreshRun = 0;
let disposed = false;
const report = shallowRef<InspectionReport>();
const selectedArea = ref<AreaDetail>();
const selectedField = ref<FieldDetail>();
const fieldsView = ref<InstanceType<typeof FieldsView>>();
const activeInstanceId = ref('');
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
const traceSession = shallowRef<TraceSession>();
let tracePageId = '';
let pickerPageId = '';
let pickerSessionId = 0;
let pageEpoch = 0;
let pickerTimer: number | undefined;
let pickerVisibilityChange: (() => void) | undefined;

const allAreas = computed(() => fieldAreas(snapshot.value));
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

const ruleDiagnostics = shallowRef<RuleDiagnostics>();
const ruleItems = computed(() => snapshot.value && ruleDiagnostics.value ? buildRulesList(snapshot.value, ruleDiagnostics.value) : []);
const ruleListPartial = computed(() => snapshot.value?.meta.compatibility?.collection?.status === 'partial'
  || Object.values(ruleDiagnostics.value ?? {}).some((model) => model.truncatedAreas.length));
const canLocatePage = computed(() => !snapshotStale.value && Boolean(status.value?.capabilities?.includes('locate-selection')));

function pretty(value: unknown) {
  return JSON.stringify(value, null, 2);
}

async function refresh() {
  const epoch = pageEpoch;
  const run = ++refreshRun;
  const current = () => !disposed && run === refreshRun && epoch === pageEpoch;
  pendingAutoRefresh = false;
  window.clearTimeout(autoRefreshTimer);
  loading.value = true;
  error.value = '';
  try {
    const nextStatus = await pageBridge.getStatus();
    if (!current()) return;
    status.value = nextStatus;
    if (!status.value.connected) {
      resetSelection();
      clearPageBinding();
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
    if (!current()) return;
    if (snapshot.value && (boundPageId.value !== pageId || snapshot.value.instanceId !== next.instanceId
      || snapshot.value.meta.projectCode !== next.meta.projectCode)) resetSelection();
    snapshot.value = next;
    ruleDiagnostics.value = buildRuleDiagnostics(next);
    activeInstanceId.value = next.instanceId;
    boundPageId.value = pageId;
    watchedTabId = pageTabId(pageId);
    snapshotStale.value = false;
    snapshotStaleReason.value = '';
    updateInspectionReport();
    if (selectedArea.value) {
      selectedArea.value = getAreaDetail(next, selectedArea.value.areaCode);
    }
    if (selectedField.value) {
      selectedField.value = getFieldDetail(next, selectedField.value.selection);
    }
  } catch (reason) {
    if (!current()) return;
    clearPageBinding();
    status.value = undefined;
    resetSelection();
    snapshot.value = undefined;
    report.value = undefined;
    ruleDiagnostics.value = undefined;
    aiWorkspace.setSource(undefined);
    error.value = reason instanceof Error ? reason.message : String(reason);
  } finally {
    if (run === refreshRun) loading.value = false;
  }
}

function resetSelection() {
  fieldRequest += 1;
  traceSession.value = undefined;
  tracePageId = '';
  selectedArea.value = undefined;
  selectedField.value = undefined;
  detailSheet.value = undefined;
}

async function changeInstance() {
  try {
    if (pickerActive.value) await cancelPicker(false);
    if (traceSession.value?.active) await pageBridge.stopTrace(boundPageId.value);
  } catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason); }
  finally { resetSelection(); await refresh(); }
}

async function selectArea(areaCode: string, navigate = false) {
  const request = ++fieldRequest;
  try {
    const detail = snapshotStale.value && snapshot.value ? getAreaDetail(snapshot.value, areaCode) : await pageBridge.getAreaDetail(areaCode, activeInstanceId.value);
    if (request !== fieldRequest) return;
    if (!detail) throw new Error(`未找到区域配置：${areaCode}`);
    selectedArea.value = detail;
    selectedField.value = undefined;
    if (navigate) view.value = 'fields';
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
    let detail = snapshotStale.value && snapshot.value ? getFieldDetail(snapshot.value, selection)
      : await pageBridge.getFieldDetail(selection, activeInstanceId.value, boundPageId.value);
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
    if (navigate) {
      fieldsView.value?.resetSearch();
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

function clearFieldSelection() {
  fieldRequest += 1;
  selectedArea.value = undefined;
  selectedField.value = undefined;
}

function changeFieldRow(rowIndex: number) {
  if (!snapshot.value || !selectedField.value) return;
  const { areaCode, fieldCode, fieldIndex } = selectedField.value.selection;
  const detail = getFieldDetail(snapshot.value, { areaCode, fieldCode, rowIndex, ...(fieldIndex === undefined ? {} : { fieldIndex }) });
  if (detail) {
    fieldRequest += 1;
    selectedField.value = detail;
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

function stopPickerPolling() {
  window.clearTimeout(pickerTimer);
  pickerTimer = undefined;
  if (pickerVisibilityChange) document.removeEventListener('visibilitychange', pickerVisibilityChange);
  pickerVisibilityChange = undefined;
}

function pollPicker(run: number, destination: 'fields' | 'ai', pageId: string) {
  stopPickerPolling();
  let reading = false;
  const active = () => run === pickerRun && pickerActive.value && !disposed;
  const schedule = (delay = document.hidden ? 1000 : 220) => {
    window.clearTimeout(pickerTimer);
    if (active() && !reading) pickerTimer = window.setTimeout(() => void read(), delay);
  };
  async function read() {
    if (!active() || reading) return;
    reading = true;
    try {
      const state = await pageBridge.getFieldPickerState(pageId);
      if (!active()) return;
      if (destination === 'ai') await acceptAiTargets(state, run);
      if (!active()) return;
      if (!state.active) {
        stopPickerPolling();
        pickerActive.value = false;
        aiWorkspace.state.pickerSessionId = 0;
        const target = state.target ?? (state.selection ? { kind: 'field' as const, ...state.selection } : undefined);
        if (destination === 'fields' && target?.kind === 'field') await selectField(target, true);
        else if (destination === 'fields' && target?.kind === 'area') await selectArea(target.areaCode, true);
        if (run === pickerRun && state.error) error.value = state.error;
      }
    } catch (reason) {
      if (!active()) return;
      await pageBridge.cancelFieldPicker(pageId).catch(() => {});
      if (!active()) return;
      stopPickerPolling();
      pickerActive.value = false;
      aiWorkspace.state.pickerSessionId = 0;
      error.value = reason instanceof Error ? reason.message : String(reason);
    } finally {
      reading = false;
      if (active()) schedule();
    }
  }
  pickerVisibilityChange = () => schedule(document.hidden ? 1000 : 0);
  document.addEventListener('visibilitychange', pickerVisibilityChange);
  schedule();
}

async function startPicker(mode: 'field' | 'area', destination: 'fields' | 'ai' = 'fields') {
  if (aiBusy.value || loading.value || snapshotStale.value) return;
  if (pickerActive.value) await cancelPicker();
  const run = ++pickerRun;
  try {
    error.value = '';
    pickerMode.value = mode;
    pickerDestination.value = destination;
    pickerInstanceId = activeInstanceId.value;
    pickerAccepted = new Set();
    pickerPageId = boundPageId.value;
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
    pickerActive.value = true;
    if (modern) await pageBridge.startPicker(mode, pickerInstanceId, {
      continuous: destination === 'ai' && Boolean(status.value?.capabilities?.includes('continuous-picker')),
    }, pickerPageId);
    else await pageBridge.startFieldPicker(pickerPageId);
    if (run !== pickerRun) return;
    pollPicker(run, destination, pickerPageId);
  } catch (reason) {
    if (run !== pickerRun) return;
    pickerActive.value = false;
    aiWorkspace.state.pickerSessionId = 0;
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}

async function cancelPicker(keepAiScopes = true) {
  const run = ++pickerRun;
  stopPickerPolling();
  try {
    const state = await pageBridge.cancelFieldPicker(pickerPageId);
    if (keepAiScopes && pickerDestination.value === 'ai') await acceptAiTargets(state, run);
  } finally {
    if (run === pickerRun) { pickerActive.value = false; aiWorkspace.state.pickerSessionId = 0; }
  }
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
  const analyzed = withTraceNetwork(next, pageId);
  const nextReport = runInspection(analyzed, [evaluateFieldRules, evaluateTravelRules, ...diagnosticEvaluators(diagnostics)]);
  return { snapshot: analyzed, evaluations: nextReport.evaluations, diagnostics, pageId };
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

function withTraceNetwork(next: BoeInspectionSnapshot, pageId: string): BoeInspectionSnapshot {
  const trace = traceSession.value;
  if (!trace?.networkEvents?.length || trace.networkEventsOmitted || snapshotStale.value || pageId !== tracePageId
    || trace.instanceId !== next.instanceId || trace.startSnapshot.meta.projectCode !== next.meta.projectCode
    || trace.startSnapshot.meta.environment !== next.meta.environment) return next;
  const startKey = trace.startSnapshot.meta.runtimeInstanceKey;
  if (startKey !== next.meta.runtimeInstanceKey || !startKey && next.instanceId.endsWith(':active')) return next;
  let origin: string;
  try { origin = new URL((JSON.parse(pageId) as [number, number, string, number])[2]).origin; } catch { return next; }
  const startEndpoints = collectTemplateStaticEndpoints(trace.startSnapshot, origin);
  const currentEndpoints = collectTemplateStaticEndpoints(next, origin);
  const networkEvidence = trace.networkEvents.filter((event) => {
    const started = startEndpoints.get(event.urlPath);
    const current = currentEndpoints.get(event.urlPath);
    return started?.length === 1 && current?.length === 1 && JSON.stringify(started) === JSON.stringify(current);
  });
  return networkEvidence.length ? { ...next, networkEvidence } : next;
}

function updateInspectionReport() {
  if (!snapshot.value || !ruleDiagnostics.value || !boundPageId.value || snapshotStale.value) return;
  const analyzed = withTraceNetwork(snapshot.value, boundPageId.value);
  report.value = runInspection(analyzed, [evaluateFieldRules, evaluateTravelRules, ...diagnosticEvaluators(ruleDiagnostics.value)]);
  aiWorkspace.setSource({ snapshot: analyzed, evaluations: report.value.evaluations, diagnostics: ruleDiagnostics.value, pageId: boundPageId.value });
}

function updateTrace(session: TraceSession | undefined, pageId: string) {
  const previous = traceSession.value;
  traceSession.value = pageId && boundPageId.value === pageId ? session : undefined;
  tracePageId = traceSession.value ? pageId : '';
  if (previous?.networkEvents !== traceSession.value?.networkEvents
    || previous?.networkEventsOmitted !== traceSession.value?.networkEventsOmitted) updateInspectionReport();
}

function analyzeTrace(eventId: string, selection?: InspectionSelection) {
  if (aiBusy.value) return;
  void openAiConversation(selection, false, eventId);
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

function openRuleSheet(item: PresentedRuleItem) {
  sheetCopied.value = false;
  detailSheet.value = {
    title: item.title,
    subtitle: `${item.categoryLabel} · ${item.id}`,
    severity: item.stateLabel,
    severityTone: item.state === 'issue' ? 'error' : item.state === 'ok' ? 'info' : 'skipped',
    summary: item.detail,
    evidencePaths: item.entry.evidencePaths,
    jsonText: pretty(item.entry),
    aiSelection: item.aiSelection,
  };
}

async function locatePageField(selection: FieldSelection) {
  if (!canLocatePage.value) return;
  try {
    const found = await pageBridge.locateAiSelection({ kind: 'field', ...selection }, activeInstanceId.value, boundPageId.value);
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

function openAiHistory() {
  aiWorkspace.state.tab = 'history';
  view.value = 'ai';
}

function pageTabId(pageId: string): number | undefined {
  try {
    const parts: unknown = JSON.parse(pageId);
    return Array.isArray(parts) && Number.isInteger(parts[0]) ? parts[0] as number : undefined;
  } catch { return undefined; }
}

function clearPageBinding() {
  boundPageId.value = '';
  snapshotStale.value = false;
  snapshotStaleReason.value = '';
}

function invalidateAiPage(reason: string) {
  pageEpoch += 1;
  fieldRequest += 1;
  aiWorkspace.setSource(undefined);
  if (pickerActive.value) void cancelPicker(false).catch(() => { /* 原页面可能已不可达，适配器会自行超时清理。 */ });
  if (snapshot.value) {
    snapshotStale.value = true;
    snapshotStaleReason.value = reason;
  }
}

function scheduleAutoRefresh() {
  window.clearTimeout(autoRefreshTimer);
  pendingAutoRefresh = autoRefreshOnPageChange.value;
  if (!pendingAutoRefresh || disposed) return;
  autoRefreshTimer = window.setTimeout(() => {
    if (!pendingAutoRefresh || disposed || loading.value || aiBusy.value || pickerActive.value) return;
    void refresh();
  }, 350);
}
watch([loading, aiBusy, pickerActive], () => { if (pendingAutoRefresh) scheduleAutoRefresh(); });

async function loadPagePreferences() {
  try {
    const stored = await chrome.storage?.local.get('boeInspectorPrefs');
    const prefs = stored?.boeInspectorPrefs;
    if (!prefsChanged && !disposed && prefs && typeof prefs === 'object' && 'autoRefreshOnPageChange' in prefs) {
      autoRefreshOnPageChange.value = prefs.autoRefreshOnPageChange === true;
    }
  } catch { /* 未能读取偏好时保持手动刷新。 */ }
}

function setAutoRefresh(event: InstanceType<typeof window.Event>) {
  if (!(event.target instanceof window.HTMLInputElement)) return;
  prefsChanged = true;
  autoRefreshOnPageChange.value = event.target.checked;
  scheduleAutoRefresh();
  void chrome.storage?.local.set({ boeInspectorPrefs: { autoRefreshOnPageChange: autoRefreshOnPageChange.value } }).catch(() => {
    error.value = '无法保存自动刷新偏好，本面板仍可使用';
  });
}

async function onTabActivated(info: chrome.tabs.OnActivatedInfo) {
  if (chrome.devtools?.inspectedWindow) return;
  const run = ++activationRun;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (disposed || run !== activationRun || !tab || tab.id !== info.tabId || tab.windowId !== info.windowId) return;
    const boundTab = pageTabId(boundPageId.value || aiWorkspace.state.source?.pageId || '');
    watchedTabId = tab.id;
    if (tab.id === boundTab && !snapshotStale.value) return;
    invalidateAiPage(tab.id === boundTab ? '当前页面需要重新采集' : '已切换到其他标签页');
    if (tab.status === 'loading') {
      pendingAutoRefresh = false;
      window.clearTimeout(autoRefreshTimer);
    } else scheduleAutoRefresh();
  } catch { /* 查询活动标签页失败时不切换已绑定的页面。 */ }
}

function onTabChanged(tabId: number, info: chrome.tabs.OnUpdatedInfo) {
  if (chrome.devtools?.inspectedWindow) return;
  const watched = watchedTabId ?? pageTabId(boundPageId.value || aiWorkspace.state.source?.pageId || '');
  if (tabId !== watched) return;
  if (info.status === 'loading' || info.url) {
    pendingAutoRefresh = false;
    window.clearTimeout(autoRefreshTimer);
    invalidateAiPage('当前页面已导航或刷新');
  }
  if (info.status === 'complete' && (snapshotStale.value || !snapshot.value)) scheduleAutoRefresh();
}

function onDevToolsNavigated() {
  invalidateAiPage('当前页面已导航或刷新');
  scheduleAutoRefresh();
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
  void loadPagePreferences();
  void refresh();
  window.addEventListener('keydown', onGlobalKeydown);
  chrome.tabs.onActivated.addListener(onTabActivated);
  chrome.tabs.onUpdated.addListener(onTabChanged);
  chrome.devtools?.network?.onNavigated.addListener(onDevToolsNavigated);
});
onBeforeUnmount(() => {
  disposed = true;
  window.clearTimeout(autoRefreshTimer);
  window.removeEventListener('keydown', onGlobalKeydown);
  chrome.tabs.onActivated.removeListener(onTabActivated);
  chrome.tabs.onUpdated.removeListener(onTabChanged);
  chrome.devtools?.network?.onNavigated.removeListener(onDevToolsNavigated);
  window.clearTimeout(copyTimer);
  pickerRun += 1;
  stopPickerPolling();
  if (pickerActive.value) void pageBridge.cancelFieldPicker(pickerPageId).catch(() => {});
});
</script>

<template>
  <div class="boe-shell">
    <PanelHeader
      v-model:active-instance-id="activeInstanceId"
      :connected="!snapshotStale && Boolean(status?.connected)"
      :instances="snapshotStale ? [] : (status?.instances ?? [])"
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

    <div v-if="snapshotStale" class="warnings" role="status">
      <strong>快照已过期</strong> · {{ snapshotStaleReason }}。当前内容来自上一次采集。
      <div class="tool-actions">
        <button type="button" class="boe-btn boe-btn-secondary" :disabled="loading || pickerActive || aiBusy" @click="refresh">
          立即刷新
        </button>
        <label><input type="checkbox" :checked="autoRefreshOnPageChange" @change="setAutoRefresh"> 切页自动刷新</label>
      </div>
    </div>
    <DismissibleNotice v-if="error" :notice-key="error" class="error-banner" role="alert" @close="error = ''">
      {{ error }}
    </DismissibleNotice>
    <div class="boe-body">
      <PanelNav v-model="view" :issue-count="report?.summary.issues" :rule-count="view === 'rules' ? ruleItems.length : undefined" />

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

        <FieldsView
          v-show="view === 'fields'"
          ref="fieldsView"
          :snapshot="snapshot"
          :all-areas="allAreas"
          :selected-field="selectedField"
          :selected-area="selectedArea"
          :picker-active="pickerActive"
          :picker-mode="pickerMode"
          :can-locate-page="canLocatePage"
          @select-area="selectArea"
          @select-field="selectField"
          @change-row="changeFieldRow"
          @clear="clearFieldSelection"
          @open-json="openSelectionJsonSheet"
          @analyze="openAiConversation"
          @locate="locatePageField"
        />

        <IssuesView
          v-if="view === 'issues'"
          :items="presentedIssues"
          :areas="allAreas"
          :can-locate-page="canLocatePage"
          @select-field="selectField($event, true)"
          @locate-page="locatePageField"
          @open-detail="openIssueSheet"
        />

        <RulesView
          v-if="view === 'rules' && snapshot"
          :items="ruleItems"
          :partial="ruleListPartial"
          :can-locate-page="canLocatePage"
          @select-field="selectField($event, true)"
          @select-area="selectArea($event, true)"
          @locate="locatePageField"
          @open-detail="openRuleSheet"
          @analyze="openAiConversation($event)"
        />

        <TravelView :snapshot="snapshot" :active="view === 'travel'" />

        <RuntimeDataView
          v-if="view === 'runtime' && snapshot"
          :key="snapshot.instanceId"
          :snapshot="snapshot"
          :can-locate-page="canLocatePage"
          @select-field="selectField($event, true)"
          @locate-page="locatePageField"
        />

        <TracePanel
          v-show="view === 'trace'"
          :active="view === 'trace'"
          :incremental="status?.capabilities?.includes('trace-incremental') ?? false"
          :values-supported="status?.capabilities?.includes('trace-values') ?? false"
          :network-supported="status?.capabilities?.includes('trace-network') ?? false"
          :single-instance="status?.instances.length === 1"
          :instance-id="activeInstanceId"
          :page-id="snapshotStale ? '' : boundPageId"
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
