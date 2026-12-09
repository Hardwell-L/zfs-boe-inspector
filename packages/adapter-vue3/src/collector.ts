import {
  SNAPSHOT_SCHEMA_VERSION,
  type ApplyBoeEvidenceSnapshot,
  type BillContextOverview,
  type BillCountsOverview,
  type BillHealthOverview,
  type BillOverviewSnapshot,
  type BillWorkflowOverview,
  type BoeInspectionSnapshot,
  type CompatibilityMetadata,
  type FieldPropertyDescriptor,
  type FieldRuntimeState,
  type JsonValue,
  type RuntimeMetadata,
  type TravelInspectionData,
} from '@zfs-boe-inspector/shared-types';
import { toSerializable, type SerializeOptions } from './serialize';
import { collectMultiTravel } from './multiTravel';
import { isMultiTravelOwner } from './travelOwner';
import type { TraceConditionResolver } from './trace';

export interface AdapterOptions {
  projectCode: string;
  environment: string;
  adapterVersion?: string;
  zfsPackages?: Record<string, string>;
  vueVersion?: string;
  compatibility?: CompatibilityMetadata;
  traceSupported?: boolean;
  legacyMode?: boolean;
  serialization?: SerializeOptions;
}

export interface CollectorContribution {
  meta?: Partial<RuntimeMetadata>;
  runtime?: Partial<BoeInspectionSnapshot['runtime']>;
  config?: Partial<BoeInspectionSnapshot['config']>;
  overview?: BillOverviewSnapshot;
  travel?: TravelInspectionData;
  applyBoe?: ApplyBoeEvidenceSnapshot;
  warnings?: string[];
}

export interface RuntimeCollector {
  source: 'bill-template' | 'travel';
  getInstanceId(): string;
  getBoeTypeCode?(): string | undefined;
  collect(): CollectorContribution;
  getTraceConditions?: TraceConditionResolver;
}

export interface BillTemplateComponentLike {
  $parent?: BillTemplateComponentLike | null;
  $children?: BillTemplateComponentLike[];
  $el?: unknown;
  $options?: {
    name?: string;
    _base?: { version?: string };
  };
  $?: {
    type?: {
      name?: string;
    };
  };
  $root?: BillTemplateComponentLike;
  template?: unknown[];
  data?: Record<string, unknown>;
  billInfo?: Record<string, unknown>;
  billStatus?: string | number;
  billEdit?: boolean;
  boeStatusName?: string;
  flow?: unknown[];
  boePaymentCurrency?: string;
  billSummaryField?: unknown[];
  summary?: unknown;
  submitStatus?: { success?: boolean; warning?: boolean; danger?: boolean };
  complianceObj?: Record<string, unknown>;
  riskFields?: unknown[];
  buttons?: unknown[];
  invoiceConfig?: { invoiceCode?: string };
  $route?: { path?: string };
  $refs?: Record<string, unknown>;
  pageMode?: string;
  operationTypeCode?: string;
  sourceSystemCode?: string;
  shareNode?: boolean;
}

export const DEFAULT_MAX_RUNTIME_STATE_ROWS = 50;

export interface BillTemplateCollectorOptions {
  maxRuntimeStateRows?: number;
  getInstanceId?: () => string;
  areaConfig?: Record<string, unknown[]>;
  fieldConfig?: Record<string, unknown[]>;
  warningRules?: Record<string, unknown>;
  getFormattedBoeDto?: () => unknown;
  getDynamicConfig?: (args: Record<string, unknown>) => boolean | Record<string, unknown> | void;
  getApplySnapshot?: (
    component: BillTemplateComponentLike,
  ) => ApplyBoeEvidenceSnapshot | undefined;
  getTraceConditions?: TraceConditionResolver;
  compatibility?: CompatibilityMetadata;
  serialization?: SerializeOptions;
  legacyMode?: boolean;
}

export interface TravelComponentLike extends BillTemplateComponentLike {
  personList?: Record<string, unknown>[];
  $refs?: Record<string, TravelComponentLike | TravelComponentLike[]>;
  standardParams?: Record<string, unknown>;
  calendarData?: unknown[];
  person?: Record<string, unknown>;
  standardAmount?: Record<string, unknown>;
  standardAmountParamsObj?: Record<string, unknown[]>;
  standardDates?: unknown[];
  standardSummary?: unknown;
  summary?: unknown;
  travelList?: unknown[];
}

export interface TravelCollectorOptions {
  getInstanceId?: () => string;
  getTrips?: () => unknown[];
  getTravelerNames?: () => string[];
  getClaimantNames?: () => string[];
  compatibility?: CompatibilityMetadata;
  serialization?: SerializeOptions;
  legacyMode?: boolean;
}

function header(component: BillTemplateComponentLike): Record<string, any> {
  const data = component.data ?? {};
  const rows = data.boeHeader;
  return Array.isArray(rows) && rows[0] && typeof rows[0] === 'object'
    ? rows[0] as Record<string, any>
    : {};
}

const fallbackIds = new WeakMap<object, string>();
let fallbackSequence = 0;

const runtimeInstanceKeys = new WeakMap<object, string>();
let runtimeInstanceSequence = 0;

function runtimeInstanceKey(component: BillTemplateComponentLike): string {
  const existing = runtimeInstanceKeys.get(component);
  if (existing) return existing;
  const key = `inst-${++runtimeInstanceSequence}`;
  runtimeInstanceKeys.set(component, key);
  return key;
}

export function deriveInstanceId(component: BillTemplateComponentLike, legacyMode = false): string {
  const info = component.billInfo ?? {};
  const row = header(component);
  const boeTypeCode = String(info.boeTypeCode ?? row.boeTypeCode ?? 'UNKNOWN');
  if (!legacyMode) return `${boeTypeCode}:${String(row.boeId ?? row.id ?? row.billId ?? row.boeNo ?? 'active')}`;
  const billId = info.boeHeaderId ?? info.boeId ?? info.boeNo ?? row.boeId ?? row.id ?? row.billId ?? row.boeNo ?? row.boeHeaderId;
  if (billId === undefined || billId === null || String(billId).trim() === '') {
    const existing = fallbackIds.get(component);
    if (existing) return existing;
    const generated = `${boeTypeCode}:instance-${++fallbackSequence}`;
    fallbackIds.set(component, generated);
    return generated;
  }
  return `${boeTypeCode}:${String(billId)}`;
}

function getMeta(component: BillTemplateComponentLike): Partial<RuntimeMetadata> {
  const info = component.billInfo ?? {};
  const row = header(component);
  const result: Partial<RuntimeMetadata> = {};
  type StringMetaKey = 'boeTypeCode' | 'boeStatus' | 'operationTypeCode' | 'sourceSystemCode' | 'pageMode';
  const values: Array<[StringMetaKey, unknown]> = [
    ['boeTypeCode', info.boeTypeCode ?? row.boeTypeCode],
    ['boeStatus', component.billStatus ?? row.boeStatus],
    ['operationTypeCode', component.operationTypeCode ?? info.operationTypeCode ?? row.operationTypeCode],
    ['sourceSystemCode', component.sourceSystemCode ?? info.sourceSystemCode ?? row.sourceSystemCode],
    ['pageMode', component.pageMode],
  ];
  for (const [key, value] of values) {
    if (value !== undefined && value !== null) result[key] = String(value);
  }
  return result;
}

function readOverviewValue<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    // 宿主可选属性读取失败时，不影响其余快照采集。
    return undefined;
  }
}

function overviewText(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function overviewRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

const ACTIVE_NODE_STATES = new Set(['Created', 'Ready', 'Reserved', 'InProgress']);
const UNAVAILABLE_NODE_KINDS = new Set(['truncated', 'circular', 'unreadable']);

function collectWorkflow(component: BillTemplateComponentLike): BillWorkflowOverview | undefined {
  const ref = readOverviewValue(() => component.$refs?.billInfo);
  const billInfoRef = overviewRecord(Array.isArray(ref) ? ref[0] : ref);
  const templateName = overviewText(readOverviewValue(() => billInfoRef?.fmcTemplateName));
  const workflow: BillWorkflowOverview = templateName ? { templateName } : {};
  const auditList = readOverviewValue(() => billInfoRef?.auditList);
  const candidates = [auditList, readOverviewValue(() => component.flow), readOverviewValue(() => component.data?.wfHisTaskVDTOs)];
  const list = candidates.find((value): value is unknown[] => Array.isArray(value) && value.length > 0);
  if (!list) return templateName ? workflow : undefined;

  const nodes: Record<string, unknown>[] = [];
  let incomplete = false;
  for (const value of list) {
    const row = overviewRecord(value);
    if (row?.needDelete === 'Y') continue;
    if (!row || row.__truncated__ || UNAVAILABLE_NODE_KINDS.has(String(row.__kind))
      || UNAVAILABLE_NODE_KINDS.has(String(overviewRecord(row.state)?.__kind))) {
      incomplete = true;
      continue;
    }
    nodes.push(row);
  }
  if (!nodes.length) return templateName ? workflow : undefined;
  if (!incomplete) workflow.totalNodes = nodes.length;
  const index = list === auditList ? readOverviewValue(() => billInfoRef?.currentNode) : undefined;
  const currentIndex = typeof index === 'number' && Number.isInteger(index) && nodes.length === list.length
    && index >= 0 && index < nodes.length && nodes[index]?.state !== 'End'
    ? index
    : nodes.findIndex(({ state }) => !state || overviewRecord(state)?.__kind === 'undefined' || ACTIVE_NODE_STATES.has(String(state)));
  const current = nodes[currentIndex];
  if (!current) {
    if (!incomplete && nodes.some(({ state }) => state === 'End')) workflow.ended = true;
    return Object.keys(workflow).length ? workflow : undefined;
  }

  if (!incomplete) workflow.currentNodeIndex = currentIndex;
  const nodeName = overviewText(current.nodeName);
  if (nodeName) workflow.currentNodeName = nodeName;
  if (current.isFssc === 'Y' || current.isFssc === 'N') workflow.isFsscNode = current.isFssc === 'Y';
  const tasks = Array.isArray(current.hisTaskVList) ? current.hisTaskVList : [];
  const names = new Set<string>();
  for (const task of tasks) {
    const assignees = overviewRecord(task)?.assigneeList;
    if (!Array.isArray(assignees)) continue;
    for (const assignee of assignees) {
      const name = overviewText(overviewRecord(assignee)?.assigneeName);
      if (name) names.add(name);
    }
  }
  if (!names.size && typeof current.assigneeName === 'string') {
    for (const value of current.assigneeName.split(';')) {
      const slash = value.indexOf('/');
      const name = overviewText(slash < 0 ? value : value.slice(slash + 1));
      if (name) names.add(name);
    }
  }
  if (names.size) workflow.currentAssignees = [...names];
  return Object.keys(workflow).length ? workflow : undefined;
}

function isOverviewMarker(value: unknown): boolean {
  return UNAVAILABLE_NODE_KINDS.has(String(overviewRecord(value)?.__kind));
}

function exactArrayLength(value: unknown): number | undefined {
  return Array.isArray(value) && !value.some(isOverviewMarker) ? value.length : undefined;
}

function collectContext(component: BillTemplateComponentLike, row: Record<string, unknown> | undefined): BillContextOverview | undefined {
  const context: BillContextOverview = {};
  const values: Array<[Exclude<keyof BillContextOverview, 'summaryAmounts'>, unknown]> = [
    ['employeeName', row?.employeeName],
    ['deptName', overviewText(row?.employeeDeptName) ?? row?.deptName],
    ['leName', row?.leName], ['leCode', row?.leCode],
    ['operationTypeName', row?.operationTypeName],
    ['currency', overviewText(readOverviewValue(() => component.boePaymentCurrency)) ?? row?.paymentCurrency],
  ];
  for (const [key, value] of values) {
    const label = overviewText(value);
    if (label !== undefined) context[key] = label;
  }
  const fields = readOverviewValue(() => component.billSummaryField);
  const summary = overviewRecord(readOverviewValue(() => component.summary));
  if (Array.isArray(fields) && summary) {
    const amounts = fields.flatMap((field) => {
      const descriptor = overviewRecord(field);
      const code = overviewText(descriptor?.fieldCode);
      if (!code || !Object.hasOwn(summary, code)) return [];
      const sourceValue = summary[code];
      const value = typeof sourceValue === 'number' && Number.isFinite(sourceValue) ? sourceValue : overviewText(sourceValue);
      return value === undefined ? [] : [{ code, label: overviewText(descriptor?.fieldName) ?? code, value }];
    });
    if (amounts.length) context.summaryAmounts = amounts;
  }
  return Object.keys(context).length ? context : undefined;
}

function collectHealth(component: BillTemplateComponentLike): BillHealthOverview | undefined {
  const health: BillHealthOverview = {};
  const status = readOverviewValue(() => component.submitStatus);
  if (status?.danger === true) health.submitStatus = 'danger';
  else if (status?.warning === true) health.submitStatus = 'warning';
  else if (status?.success === true) health.submitStatus = 'success';

  const compliance = overviewRecord(readOverviewValue(() => component.complianceObj));
  if (compliance && !isOverviewMarker(compliance) && !compliance.__truncated__) {
    const entries = Object.values(compliance);
    if (!entries.some(isOverviewMarker)) {
      health.complianceFieldCount = entries.filter((entry) => {
        if (Array.isArray(entry)) return entry.length > 0;
        const object = overviewRecord(entry);
        return object ? Object.keys(object).length > 0 : Boolean(entry);
      }).length;
    }
  }
  const riskCount = readOverviewValue(() => exactArrayLength(component.riskFields));
  if (riskCount !== undefined) health.riskFieldCount = riskCount;

  // buttonReviews 会执行宿主按钮回调，仅取静态登记的按钮名称。
  const buttons = readOverviewValue(() => component.buttons);
  if (Array.isArray(buttons) && !buttons.some(isOverviewMarker)) {
    const names = buttons.flatMap((value) => {
      const button = overviewRecord(value);
      const name = overviewText(button?.name) ?? overviewText(button?.code);
      return name ? [name] : [];
    });
    if (names.length) health.buttons = [...new Set(names)];
  }
  return Object.keys(health).length ? health : undefined;
}

function collectCounts(component: BillTemplateComponentLike): BillCountsOverview | undefined {
  const counts: BillCountsOverview = {};
  const areaCount = readOverviewValue(() => exactArrayLength(component.template));
  if (areaCount !== undefined) counts.areaCount = areaCount;
  const data = readOverviewValue(() => component.data);
  const invoiceCode = overviewText(readOverviewValue(() => component.invoiceConfig?.invoiceCode));
  const invoiceCount = readOverviewValue(() => {
    const configured = invoiceCode ? data?.[invoiceCode] : undefined;
    return exactArrayLength(Array.isArray(configured) || isOverviewMarker(configured) ? configured : data?.invoiceDTOS);
  });
  const attachmentCount = readOverviewValue(() => {
    const files = data?.fileList;
    return exactArrayLength(Array.isArray(files) || isOverviewMarker(files) ? files : data?.zfsAttachmentDtos);
  });
  if (invoiceCount !== undefined) counts.invoiceCount = invoiceCount;
  if (attachmentCount !== undefined) counts.attachmentCount = attachmentCount;
  return Object.keys(counts).length ? counts : undefined;
}

export function collectBillOverview(component: BillTemplateComponentLike): BillOverviewSnapshot | undefined {
  const info = readOverviewValue(() => component.billInfo);
  const row = readOverviewValue(() => header(component));
  const overview: BillOverviewSnapshot = {};
  const values: Array<[Exclude<keyof BillOverviewSnapshot, 'editable' | 'shareNode' | 'workflow' | 'context' | 'health' | 'counts'>, string | undefined]> = [
    ['boeNo', overviewText(readOverviewValue(() => info?.boeNo)) ?? overviewText(readOverviewValue(() => row?.boeNo))],
    ['boeId', overviewText(readOverviewValue(() => row?.boeId ?? row?.id ?? row?.billId ?? info?.boeHeaderId ?? info?.boeId))],
    ['boeTypeName', overviewText(readOverviewValue(() => info?.boeTypeName)) ?? overviewText(readOverviewValue(() => row?.boeTypeName))],
    ['boeTemplateCode', overviewText(readOverviewValue(() => info?.boeTemplateCode)) ?? overviewText(readOverviewValue(() => row?.boeTemplateCode))],
    ['boeDate', overviewText(readOverviewValue(() => info?.boeDate)) ?? overviewText(readOverviewValue(() => row?.boeDate))],
    ['businessStatus', overviewText(readOverviewValue(() => row?.boeStatus))],
    ['businessStatusName', overviewText(readOverviewValue(() => component.boeStatusName)) ?? overviewText(readOverviewValue(() => row?.boeStatusName))],
    ['pageStatus', overviewText(readOverviewValue(() => component.billStatus))],
    ['routePath', overviewText(readOverviewValue(() => component.$route?.path))],
  ];
  for (const [key, value] of values) {
    if (value !== undefined) overview[key] = key === 'boeDate' ? value.replace(/^(\d{4}-\d{2}-\d{2})[T ].*$/, '$1') : value;
  }
  const editable = readOverviewValue(() => component.billEdit);
  const shareNode = readOverviewValue(() => component.shareNode);
  if (typeof editable === 'boolean') overview.editable = editable;
  if (typeof shareNode === 'boolean') overview.shareNode = shareNode;
  const workflow = readOverviewValue(() => collectWorkflow(component));
  if (workflow) overview.workflow = workflow;
  const context = readOverviewValue(() => collectContext(component, row));
  if (context) overview.context = context;
  const health = readOverviewValue(() => collectHealth(component));
  if (health) overview.health = health;
  const counts = collectCounts(component);
  if (counts) overview.counts = counts;
  return Object.keys(overview).length ? overview : undefined;
}

function normalizeDescriptors(fieldConfig?: Record<string, unknown[]>): Record<string, FieldPropertyDescriptor[]> | undefined {
  if (!fieldConfig) return undefined;
  const result: Record<string, FieldPropertyDescriptor[]> = {};
  for (const [fieldType, descriptors] of Object.entries(fieldConfig)) {
    result[fieldType] = descriptors.flatMap((descriptor) => {
      if (!descriptor || typeof descriptor !== 'object') return [];
      const record = descriptor as Record<string, unknown>;
      if (!record.code) return [];
      const item: FieldPropertyDescriptor = {
        code: String(record.code),
        label: String(record.label ?? record.name ?? record.code),
        classify: String(record.classify ?? 'base'),
      };
      if (record.type !== undefined) item.type = String(record.type);
      if (record.tips !== undefined) item.tips = String(record.tips);
      return [item];
    });
  }
  return result;
}

function collectRuntimeStates(
  component: BillTemplateComponentLike,
  getDynamicConfig: BillTemplateCollectorOptions['getDynamicConfig'],
  maxRows: number | undefined,
) {
  if (!getDynamicConfig || !Array.isArray(component.template)) return undefined;
  const limit = maxRows !== undefined && Number.isInteger(maxRows) && maxRows > 0 ? maxRows : DEFAULT_MAX_RUNTIME_STATE_ROWS;
  const states: FieldRuntimeState[] = [];
  const truncatedAreas: Array<{ areaCode: string; totalRows: number; collectedRows: number }> = [];
  for (const areaValue of component.template) {
    if (!areaValue || typeof areaValue !== 'object') continue;
    const area = areaValue as Record<string, any>;
    const areaCode = String(area.areaCode ?? '');
    const rows = Array.isArray(component.data?.[areaCode]) ? component.data?.[areaCode] as unknown[] : [];
    const fields = Array.isArray(area.areaFields) ? area.areaFields : [];
    const rowCount = Math.min(Math.max(rows.length, 1), limit);
    if (rows.length > limit) truncatedAreas.push({ areaCode, totalRows: rows.length, collectedRows: rowCount });
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
      for (let fieldIndex = 0; fieldIndex < fields.length; fieldIndex += 1) {
        const fieldValue = fields[fieldIndex];
        if (!fieldValue || typeof fieldValue !== 'object') continue;
        const field = { ...(fieldValue as Record<string, unknown>) };
        const fieldCode = String(field.fieldCode ?? '');
        if (!fieldCode) continue;
        const state: FieldRuntimeState = { areaCode, fieldCode, rowIndex, fieldIndex };
        const errors: string[] = [];
        const evaluateControl = (controlName: 'show' | 'edit' | 'require') => {
          try {
            const result = getDynamicConfig({
              billData: {
                data: component.data ?? {},
                billInfo: component.billInfo ?? {},
                billStatus: component.billStatus,
                shareNode: component.shareNode,
              },
              sourceType: 'pc',
              controlName,
              field,
              areaCode,
              rowIndex,
              out: {},
            });
            if (typeof result === 'boolean') return result;
            if (result && typeof result === 'object') {
              const flag = (result as Record<string, unknown>)[`_${controlName}Flag`];
              if (flag === 'on') return true;
              if (flag === 'off') return false;
            }
            return Boolean(result);
          } catch (error) {
            errors.push(`${controlName}: ${error instanceof Error ? error.message : String(error)}`);
            return undefined;
          }
        };
        const visible = evaluateControl('show');
        const editable = evaluateControl('edit');
        const required = evaluateControl('require');
        if (visible !== undefined) state.visible = visible;
        if (editable !== undefined) state.editable = editable;
        if (required !== undefined) state.required = required;
        if (errors.length > 0) {
          state.evaluationError = errors.join('; ');
        }
        states.push(state);
      }
    }
  }
  return { states, truncatedAreas };
}

export function createBillTemplateCollector(
  component: BillTemplateComponentLike,
  options: BillTemplateCollectorOptions = {},
): RuntimeCollector {
  const areaDescriptors = normalizeDescriptors(options.areaConfig);
  const fieldDescriptors = normalizeDescriptors(options.fieldConfig);
  return {
    source: 'bill-template',
    getInstanceId: () => options.getInstanceId?.() ?? deriveInstanceId(component, options.legacyMode),
    getBoeTypeCode: () => getMeta(component).boeTypeCode,
    ...(options.getTraceConditions ? { getTraceConditions: options.getTraceConditions } : {}),
    collect: () => {
      const warnings: string[] = [];
      let compatibility = options.compatibility;
      if (options.legacyMode && !Array.isArray(component.template)) {
        warnings.push('bill template 尚未加载，字段配置与字段运行时状态暂不可用');
        const reasons = [
          ...(options.compatibility?.collection?.reasons ?? []),
          'template-not-ready',
        ];
        compatibility = {
          ...(options.compatibility ?? {}),
          fieldRuntime: 'unavailable',
          collection: { status: 'unavailable', reasons },
        };
      }
      let formattedBoeDto: JsonValue | undefined;
      let formattedDtoStatus: 'available' | 'unavailable' | 'skipped' = 'skipped';
      if (options.getFormattedBoeDto) {
        try {
          formattedBoeDto = toSerializable(options.getFormattedBoeDto(), options.serialization);
          formattedDtoStatus = 'available';
        } catch (error) {
          formattedDtoStatus = 'unavailable';
          warnings.push(`格式化 DTO 读取失败：${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const runtime: CollectorContribution['runtime'] = {
        rawBillData: toSerializable(component.data ?? {}, options.serialization),
        formattedDtoStatus,
      };
      if (formattedBoeDto !== undefined) runtime.formattedBoeDto = formattedBoeDto;
      const config: CollectorContribution['config'] = {
        template: toSerializable(component.template ?? [], options.serialization) as JsonValue[],
      };
      if (areaDescriptors) config.areaDescriptors = areaDescriptors;
      if (fieldDescriptors) config.fieldDescriptors = fieldDescriptors;
      if (options.warningRules) {
        config.warningRuleNames = Object.keys(options.warningRules).filter((name) => Boolean(options.warningRules?.[name]));
      }
      const runtimeStates = options.legacyMode ? undefined : collectRuntimeStates(component, options.getDynamicConfig, options.maxRuntimeStateRows);
      if (runtimeStates) {
        config.fieldRuntimeStates = runtimeStates.states;
        if (runtimeStates.truncatedAreas.length > 0) {
          for (const { areaCode, totalRows, collectedRows } of runtimeStates.truncatedAreas) {
            warnings.push(`区域 ${areaCode} 共 ${totalRows} 行，仅采集前 ${collectedRows} 行字段运行态`);
          }
          const reasons = [...new Set([...(compatibility?.collection?.reasons ?? []), 'runtime-states-row-limit'])];
          compatibility = { ...compatibility, fieldRuntime: 'partial', collection: { status: 'partial', reasons } };
        }
      }
      let applyBoe: ApplyBoeEvidenceSnapshot | undefined;
      if (options.getApplySnapshot) {
        try {
          const snapshot = options.getApplySnapshot(component);
          if (snapshot) {
            applyBoe = toSerializable(snapshot, options.serialization) as unknown as ApplyBoeEvidenceSnapshot;
          }
        } catch (error) {
          warnings.push(`关联申请快照读取失败：${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const overview = collectBillOverview(component);
      return {
        meta: { ...getMeta(component), runtimeInstanceKey: runtimeInstanceKey(component), ...(compatibility ? { compatibility } : {}) },
        runtime,
        config,
        ...(overview ? { overview } : {}),
        ...(applyBoe ? { applyBoe } : {}),
        warnings,
      };
    },
  };
}

function requestMetadata(component: TravelComponentLike) {
  const requests: Array<{ cacheKey?: string; boeDate?: string; schemeCode?: string; status: 'unknown' }> = [];
  for (const [cacheKey, items] of Object.entries(component.standardAmountParamsObj ?? {})) {
    if (!Array.isArray(items)) continue;
    for (const value of items) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Record<string, unknown>;
      const request: { cacheKey?: string; boeDate?: string; schemeCode?: string; status: 'unknown' } = { cacheKey, status: 'unknown' };
      if (item.boeDate !== undefined) request.boeDate = String(item.boeDate).slice(0, 10);
      if (item.schemeCode !== undefined) request.schemeCode = String(item.schemeCode);
      requests.push(request);
    }
  }
  return requests;
}

function cacheMode(value: unknown): CompatibilityMetadata['travelCacheMode'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'unknown';
  const keys = Object.keys(value);
  if (!keys.length) return 'unknown';
  const dated = keys.filter((key) => /\d{4}-\d{2}-\d{2}/.test(key));
  if (dated.length === keys.length) return 'date-site';
  if (dated.length === 0) return 'site';
  return 'mixed';
}

function defaultNames(component: TravelComponentLike, keys: string[]): string[] {
  const row = header(component);
  return keys.flatMap((key) => {
    const value = row[key];
    if (Array.isArray(value)) return value.map(String);
    if (typeof value === 'string') return value.split(/[,，]/).map((item) => item.trim()).filter(Boolean);
    return [];
  });
}

function currentPerson(component: TravelComponentLike): TravelInspectionData['currentPerson'] | undefined {
  const person = component.person ?? {};
  const row = header(component);
  const read = (keys: string[]) => {
    for (const key of keys) {
      const value = person[key] ?? row[key];
      if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) return String(value).trim();
    }
    return undefined;
  };
  const result: NonNullable<TravelInspectionData['currentPerson']> = {};
  const employeeId = read(['employeeId', 'empId', 'travelerId']);
  const employeeName = read(['employeeName', 'empName', 'travelerName', 'name']);
  const postId = read(['postId', 'employeePostId', 'employeePost', 'postCode']);
  const postName = read(['postName', 'employeePostName']);
  if (employeeId) result.employeeId = employeeId;
  if (employeeName) result.employeeName = employeeName;
  if (postId) result.postId = postId;
  if (postName) result.postName = postName;
  return Object.keys(result).length > 0 ? result : undefined;
}

function transportInvoiceEmployeeId(component: TravelComponentLike): string | undefined {
  const personId = component.person?.employeeId;
  if (personId) return String(personId);
  // 已确认的单人差旅组件使用报账人查询标准；其他组件不推断多人归属。
  const name = component.$options?.name ?? component.$?.type?.name;
  if (name === 'NEWTRAVELBOE') return currentPerson(component)?.employeeId;
  return undefined;
}

export function createTravelCollector(
  component: TravelComponentLike,
  options: TravelCollectorOptions = {},
): RuntimeCollector {
  return {
    source: 'travel',
    getInstanceId: () => options.getInstanceId?.() ?? deriveInstanceId(component, options.legacyMode),
    getBoeTypeCode: () => getMeta(component).boeTypeCode,
    collect: () => {
      if (isMultiTravelOwner(component)) return { meta: getMeta(component), travel: collectMultiTravel(component, options) };
      if (options.legacyMode) return collectLegacyTravel(component, options);
      const requests = requestMetadata(component);
      const invoiceEmployeeId = transportInvoiceEmployeeId(component);
      const travel: TravelInspectionData = {
        ...(Array.isArray(component.data?.cost) ? { transportInvoices: toSerializable(component.data.cost, options.serialization) as JsonValue[] } : {}),
        ...(invoiceEmployeeId ? { transportInvoiceEmployeeId: invoiceEmployeeId } : {}),
        trips: toSerializable(options.getTrips?.() ?? component.travelList ?? []) as JsonValue[],
        calendarData: toSerializable(component.calendarData ?? []) as JsonValue[],
        standardRequests: requests,
        standardResults: toSerializable(component.standardAmount ?? {}, { ...options.serialization, expandSharedReferences: true }) as Record<string, JsonValue>,
        standardDates: toSerializable(component.standardDates ?? []) as JsonValue[],
        standardSummary: toSerializable(component.standardSummary ?? component.summary ?? {}),
        travelerNames: options.getTravelerNames?.() ?? defaultNames(component, ['travelerName', 'travelerNames', 'empName', 'employeeName']),
        claimantNames: options.getClaimantNames?.() ?? defaultNames(component, ['claimantName', 'claimantNames', 'empName', 'employeeName']),
      };
      const person = currentPerson(component);
      if (person) travel.currentPerson = person;
      return { meta: getMeta(component), travel };
    },
  };
}

function collectLegacyTravel(component: TravelComponentLike, options: TravelCollectorOptions): CollectorContribution {
  const serialize = (value: unknown) => toSerializable(value, options.serialization);
  const warnings = ['低版本差旅展示现有日历、查询条件与候选标准；请求历史和最终超标结论未验证'];
  const readOptional = <T>(label: string, read: () => T): T | undefined => {
    try { return read(); } catch {
      warnings.push(`${label}读取失败，其余差旅数据仍可查看`);
      return undefined;
    }
  };
  // 行程保留原始明细；逐日金额另从宿主只读计算结果提取。
  const calendar = readOptional('日历', () => component.data?.zfsBoeCalendarDTOS ?? component.calendarData);
  const conditions = readOptional('标准查询条件', () => component.standardParams);
  // 仅在低版本读取宿主已有的逐日计算结果，不调用会改写单据的校验方法。
  const calculatedCalendar = Array.isArray(component.data?.zfsBoeCalendarDTOS) && component.standardAmount && conditions
    ? readOptional('页面逐日标准', () => component.calendarData)
    : undefined;
  const calculatedCalendarStandards = Array.isArray(calculatedCalendar) ? calculatedCalendar.flatMap((day) => {
    if (!day || typeof day !== 'object' || Array.isArray(day)) return [];
    const record = day as Record<string, unknown>;
    const amounts = Object.fromEntries(Object.entries(record).filter(([key, value]) =>
      key.endsWith('_standard') && (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)))));
    if (!Object.keys(amounts).length) return [];
    return [{ expenseDate: record.expenseDate, travelSite: record.travelSite, ...amounts }];
  }) : [];
  const travel: TravelInspectionData = {
    inspectionMode: 'legacy',
    ...(Array.isArray(component.data?.cost) ? { transportInvoices: serialize(component.data.cost) as JsonValue[] } : {}),
    ...(conditions ? { queryConditions: serialize(conditions) } : {}),
    ...(component.travelList != null || options.getTrips ? { trips: serialize(options.getTrips?.() ?? component.travelList) as JsonValue[] } : {}),
    ...(Array.isArray(calendar) ? { calendarData: serialize(calendar) as JsonValue[] } : {}),
    ...(calculatedCalendarStandards.length ? { calculatedCalendarStandards: serialize(calculatedCalendarStandards) as JsonValue[] } : {}),
    ...(component.standardAmount != null ? { standardResults: toSerializable(component.standardAmount, { ...options.serialization, expandSharedReferences: true }) as Record<string, JsonValue> } : {}),
    ...(component.standardDates != null ? { standardDates: serialize(component.standardDates) as JsonValue[] } : {}),
    ...(component.standardSummary != null ? { standardSummary: serialize(component.standardSummary) } : {}),
    ...(component.data?.zfsBoeSumAmounts != null ? { billSummary: serialize(component.data.zfsBoeSumAmounts) } : {}),
  };
  const person = readOptional('人员', () => currentPerson(component));
  if (person) travel.currentPerson = person;
  return {
    meta: {
      ...getMeta(component),
      compatibility: {
        travelRequestHistory: 'unavailable',
        travelCacheMode: cacheMode(travel.standardResults) ?? 'unknown',
      },
    },
    travel,
    warnings,
  };
}

export function mergeContributions(
  instanceId: string,
  options: Required<Pick<AdapterOptions, 'projectCode' | 'environment' | 'adapterVersion'>> & AdapterOptions,
  collectors: RuntimeCollector[],
): BoeInspectionSnapshot {
  const snapshot: BoeInspectionSnapshot = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    instanceId,
    capturedAt: new Date().toISOString(),
    meta: {
      projectCode: options.projectCode,
      environment: options.environment,
      adapterVersion: options.adapterVersion,
    },
    runtime: {
      rawBillData: {},
      formattedDtoStatus: 'skipped',
    },
    config: { template: [] },
  };
  if (options.zfsPackages) snapshot.meta.zfsPackages = options.zfsPackages;
  if (options.vueVersion) snapshot.meta.vueVersion = options.vueVersion;
  if (options.compatibility) snapshot.meta.compatibility = options.compatibility;
  for (const collector of collectors) {
    const contribution = collector.collect();
    const compatibility = contribution.meta?.compatibility
      ? { ...snapshot.meta.compatibility, ...contribution.meta.compatibility }
      : snapshot.meta.compatibility;
    Object.assign(snapshot.meta, contribution.meta);
    if (compatibility) snapshot.meta.compatibility = compatibility;
    Object.assign(snapshot.runtime, contribution.runtime);
    Object.assign(snapshot.config, contribution.config);
    if (contribution.overview) snapshot.overview = contribution.overview;
    if (contribution.travel) snapshot.travel = contribution.travel;
    if (contribution.applyBoe) snapshot.applyBoe = contribution.applyBoe;
    if (contribution.warnings?.length) {
      snapshot.warnings = [...(snapshot.warnings ?? []), ...contribution.warnings];
    }
  }
  return snapshot;
}
