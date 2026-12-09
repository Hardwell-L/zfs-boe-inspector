import { getByPath, isEmpty, type RuleDiagnosticEntry } from '@zfs-boe-inspector/core';
import type { BoeInspectionSnapshot, FieldSelection, RuleEvaluation } from '@zfs-boe-inspector/shared-types';
import { affectedRowIndexes, displayValue, fieldAreas, issueItems, record, structured } from './inspectionView';

export interface IssueFact {
  label: string;
  value: string;
  tone?: 'neutral' | 'error' | 'warning' | 'success' | undefined;
}

export interface PresentedIssueTarget {
  selection: FieldSelection;
  shortLabel: string;
  fullLabel: string;
  fieldType?: string | undefined;
  visibilityText?: string | undefined;
}

export interface PresentedIssue {
  id: number;
  evaluation: RuleEvaluation;
  displaySeverity: 'error' | 'warning' | 'info' | 'skipped';
  severityLabel: string;
  headline: string;
  designerLocation: string;
  impact: string;
  actionGuide: string;
  plainSummary: string;
  facts: IssueFact[];
  areaCodes: string[];
  targets: PresentedIssueTarget[];
  type: 'field' | 'rule';
  categoryLabel: string;
  search: string;
}

type AreaModel = ReturnType<typeof fieldAreas>[number];
type FieldModel = AreaModel['fields'][number];

const SEVERITY_LABELS: Record<PresentedIssue['displaySeverity'], string> = {
  error: '错误',
  warning: '警告',
  info: '提示',
  skipped: '未验证',
};

const TYPE_NAMES: Record<string, string> = {
  array: '数组',
  number: '数字',
  boolean: '布尔',
  string: '文本',
  object: '对象',
  undefined: '未定义',
  null: 'null',
};

const FIELD_TYPE_NAMES: Record<string, string> = {
  text: '文本框', input: '文本框', textarea: '多行文本',
  table: '弹窗选择', 'table-search': '弹窗选择', 'multi-table': '多选弹窗',
  select: '下拉框', 'multi-select': '多选框', checkbox: '多选框', radio: '单选框',
  switch: '开关', amount: '金额', money: '金额', num: '数字', number: '数字',
  date: '日期', datetime: '日期时间', tabs: '多页签选择', tree: '树形选择',
  asyncTree: '树形选择', label: '只读文本', hidden: '隐藏字段',
};

function fieldTypeLabel(value: unknown): string {
  return typeof value === 'string' && Object.hasOwn(FIELD_TYPE_NAMES, value) ? FIELD_TYPE_NAMES[value]! : '其他控件';
}

const PROPERTY_NAMES: Record<string, string> = {
  show: '动态显示(show)',
  edit: '动态编辑(edit)',
  requireSet: '动态必填(requireSet)',
  formShow: '联动显示(formShow)',
  formEdit: '联动编辑(formEdit)',
  formRequire: '联动必填(formRequire)',
  computed: '计算表达式(computed)',
  calculate: '计算公式(calculate)',
  trans: '字段转换(trans)',
  prev: '前置字段(prev)',
  nextField: '后置字段(nextField)',
  config: '弹窗配置(config)',
  staticConfig: '静态过滤(staticConfig)',
  relateScheme: '关联方案(relateScheme)',
  dataMappingConfig: '数据映射(dataMappingConfig)',
  rules: '校验规则(rules)',
  warning: '警告规则(warning)',
  extendConfig: '扩展配置(extendConfig)',
  colorSet: '变色规则(colorSet)',
};

const DEFAULT_LOCATIONS: Record<RuleEvaluation['category'], string> = {
  'field-config': '字段属性',
  'validation-rule': '表单属性 · 校验规则',
  'calculation-rule': '高级属性 · 计算公式',
  'dynamic-rule': '高级属性 · 动态条件',
  'apply-boe': '关联申请 · 字段映射',
  'travel-standard': '差旅标准与行程',
};

function toBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (value === 1) return true;
  if (value === 0) return false;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['1', 'true', 'on', 'y'].includes(normalized)) return true;
    if (['0', 'false', 'off', 'n'].includes(normalized)) return false;
  }
  return undefined;
}

type FieldRuntimeState = NonNullable<BoeInspectionSnapshot['config']['fieldRuntimeStates']>[number];

function resolveFieldRuntimeState(
  states: FieldRuntimeState[] | undefined,
  areaCode: string,
  fieldCode: string,
  rowIndex: number,
  fieldIndex: number | undefined,
  duplicateOrdinal: number,
  duplicateCount: number,
): FieldRuntimeState | undefined {
  const matching = (states ?? []).filter(
    (state) => state.areaCode === areaCode && state.fieldCode === fieldCode && state.rowIndex === rowIndex,
  );
  if (matching.length === 0) return undefined;
  if (matching.some((state) => state.fieldIndex !== undefined)) {
    return fieldIndex === undefined
      ? undefined
      : matching.find((state) => state.fieldIndex === fieldIndex);
  }
  if (duplicateCount > 1) {
    return matching.length === duplicateCount ? matching[duplicateOrdinal - 1] : undefined;
  }
  return matching[0];
}

function hasDynamicShowRule(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  if (toBoolean(value) !== undefined) return false;
  if (typeof value === 'string') {
    const parsed = structured(value);
    if (parsed.error) return true;
    if (parsed.value !== value) return hasDynamicShowRule(parsed.value);
    return value.trim() !== '';
  }
  if (Array.isArray(value)) return value.length > 0;
  const obj = record(value);
  if (obj.__kind === 'undefined' || Object.keys(obj).length === 0) return false;
  if (Array.isArray(obj.conditions)) return obj.conditions.length > 0;
  return true;
}

function fieldVisibility(snapshot: BoeInspectionSnapshot | undefined, areaCode: string, fieldCode: string, field: FieldModel, rowIndex = 0) {
  const runtimeStateAvailable = snapshot?.meta.compatibility?.fieldRuntime !== 'unavailable';
  const runtimeState = resolveFieldRuntimeState(
    snapshot?.config.fieldRuntimeStates,
    areaCode,
    fieldCode,
    rowIndex,
    field.fieldIndex,
    field.duplicateOrdinal,
    field.duplicateCount,
  );
  const parsedExtend = structured(field.extendConfig);
  const extendObj = parsedExtend.error ? undefined : record(parsedExtend.value);
  const hasDynamicCondition = hasDynamicShowRule(field.show)
    || hasDynamicShowRule(field.formShow)
    || hasDynamicShowRule(extendObj?.show)
    || hasDynamicShowRule(extendObj?.formShow);
  const templateHidden = String(field.fieldType ?? '').toLowerCase() === 'hidden'
    || toBoolean(field.hidden) === true
    || toBoolean(field.isHidden) === true;
  const staticFallbackVisible = templateHidden
    ? false
    : (toBoolean(extendObj?.isShow)
      ?? toBoolean(field.isShow)
      ?? toBoolean(extendObj?.show)
      ?? toBoolean(field.show));
  const templateVisible = templateHidden
    ? false
    : (toBoolean(field._showFlag)
      ?? toBoolean(field.currentShow)
      ?? toBoolean(extendObj?.isShow)
      ?? toBoolean(field.isShow)
      ?? toBoolean(extendObj?.show)
      ?? toBoolean(field.show));
  const visible = runtimeState?.visible ?? (rowIndex === 0
    ? (runtimeStateAvailable ? templateVisible : staticFallbackVisible)
    : (hasDynamicCondition ? undefined : staticFallbackVisible));

  let text = '显示（默认）';
  if (hasDynamicCondition) {
    if (visible === false) text = '隐藏（动态显隐）';
    else if (visible === true) text = '显示（动态显隐）';
    else text = '条件显隐';
  } else if (visible === false) {
    text = '隐藏';
  } else if (visible === true) {
    text = '显示';
  }

  return {
    text,
    explicitVisible: visible !== false && !hasDynamicCondition,
    isHidden: visible === false,
    hasDynamicCondition,
  };
}

function currentFieldValue(snapshot: BoeInspectionSnapshot | undefined, areaCode: string, fieldCode: string, rowIndex = 0, fieldIndex?: number): unknown {
  const runtimeState = snapshot?.config.fieldRuntimeStates?.find(
    (state) => state.areaCode === areaCode && state.fieldCode === fieldCode && state.rowIndex === rowIndex
      && (fieldIndex === undefined || state.fieldIndex === fieldIndex),
  );
  if (runtimeState?.value != null) return runtimeState.value;
  return getByPath(snapshot?.runtime.rawBillData, `${areaCode}.${rowIndex}.${fieldCode}`);
}

function fieldDisplayName(field: FieldModel | undefined, fallbackCode = ''): string {
  return String(field?.fieldName || field?.fieldCode || fallbackCode || '未命名字段');
}

function propertyName(key: string): string {
  return PROPERTY_NAMES[key] ?? key;
}

function typeName(value: unknown): string {
  const text = String(value ?? '');
  return TYPE_NAMES[text] ?? (text || '未知');
}

function extractConfigAttr(evidencePaths: string[]): string | undefined {
  for (const path of evidencePaths) {
    const match = /^config\.template\.\d+\.areaFields\.\d+\.([^.]+)/.exec(path);
    if (match?.[1]) return match[1];
  }
  return undefined;
}

function formatReference(
  ref: string,
  areaByCode: Map<string, AreaModel>,
  fieldsByIdentity: Map<string, FieldModel[]>,
): string {
  const dot = ref.indexOf('.');
  if (dot < 0) return ref;
  const areaCode = ref.slice(0, dot);
  const fieldCode = ref.slice(dot + 1);
  const area = areaByCode.get(areaCode);
  const field = fieldsByIdentity.get(ref)?.[0];
  if (area && field) return `${area.areaName}「${fieldDisplayName(field, fieldCode)}」(${ref})`;
  if (area) return `${area.areaName}.${fieldCode}`;
  return ref;
}

function shortFieldLabel(
  areaCode: string,
  fieldCode: string,
  contextAreaCode: string,
  areaByCode: Map<string, AreaModel>,
  fieldsByIdentity: Map<string, FieldModel[]>,
  field = fieldsByIdentity.get(`${areaCode}.${fieldCode}`)?.[0],
): string {
  const area = areaCode !== contextAreaCode ? areaByCode.get(areaCode)?.areaName ?? areaCode : '';
  return `${area}「${fieldDisplayName(field, fieldCode)}」`;
}

function replaceRefsInText(
  text: string,
  areaByCode: Map<string, AreaModel>,
  fieldsByIdentity: Map<string, FieldModel[]>,
): string {
  return text.replace(/\b([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)\b/g, (full, areaCode: string, fieldCode: string) => {
    if (!areaByCode.has(areaCode)) return full;
    const field = fieldsByIdentity.get(`${areaCode}.${fieldCode}`)?.[0];
    if (!field) return `${areaByCode.get(areaCode)!.areaName}.${fieldCode}`;
    return `${areaByCode.get(areaCode)!.areaName}「${fieldDisplayName(field, fieldCode)}」`;
  });
}

function joinNames(names: string[]): string {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return '相关字段';
  if (unique.length === 1) return `「${unique[0]}」`;
  if (unique.length === 2) return `「${unique[0]}」与「${unique[1]}」`;
  return `「${unique.slice(0, 2).join('」「')}」等 ${unique.length} 个字段`;
}

function isRoutineUnverifiedEvaluation(evaluation: RuleEvaluation): boolean {
  return evaluation.status === 'skipped' && (
    ['FIELD_ROW_KEY_MISSING', 'FIELD_TRANS_SOURCE_UNVERIFIED'].includes(evaluation.ruleId)
    || ['validation-rule', 'calculation-rule', 'dynamic-rule', 'apply-boe'].includes(evaluation.category)
  );
}

export function presentIssues(
  snapshot: BoeInspectionSnapshot | undefined,
  evaluations: RuleEvaluation[],
  diagnostics: RuleDiagnosticEntry[] = [],
): PresentedIssue[] {
  const rawItems = issueItems(snapshot, evaluations.filter((item) => !isRoutineUnverifiedEvaluation(item)), diagnostics);
  const areas = fieldAreas(snapshot);
  const areaByCode = new Map(areas.map((area) => [area.areaCode, area]));
  const fieldsByIdentity = new Map<string, FieldModel[]>();
  for (const area of areas) {
    for (const field of area.fields) {
      const code = String(field.fieldCode ?? '');
      if (!code) continue;
      const key = `${area.areaCode}.${code}`;
      const list = fieldsByIdentity.get(key) ?? [];
      list.push(field);
      fieldsByIdentity.set(key, list);
    }
  }

  return rawItems.map((raw) => {
    const evaluation = raw.evaluation;
    const baseSeverity: PresentedIssue['displaySeverity'] = evaluation.status === 'skipped'
      ? 'skipped'
      : evaluation.severity ?? 'info';

    const targets: PresentedIssueTarget[] = raw.targets.map((target) => {
      const area = areaByCode.get(target.selection.areaCode);
      const field = target.selection.fieldIndex !== undefined
        ? area?.fields[target.selection.fieldIndex]
        : fieldsByIdentity.get(`${target.selection.areaCode}.${target.selection.fieldCode}`)?.[0];
      const baseName = fieldDisplayName(field, target.selection.fieldCode);
      const dupTag = field && field.duplicateCount > 1 ? ` #${field.duplicateOrdinal}` : '';
      const rowTag = target.selection.rowIndex > 0 ? ` · 第 ${target.selection.rowIndex + 1} 行` : '';
      const fieldType = field?.fieldType ? String(field.fieldType) : undefined;
      const vis = field ? fieldVisibility(snapshot, target.selection.areaCode, target.selection.fieldCode, field, target.selection.rowIndex) : undefined;
      return {
        selection: target.selection,
        shortLabel: `${baseName}${dupTag}${rowTag}`,
        fullLabel: `${target.label}${rowTag}`,
        ...(fieldType ? { fieldType } : {}),
        ...(vis ? { visibilityText: vis.text } : {}),
      };
    });

    const primaryTarget = targets[0];
    const primaryArea = primaryTarget ? areaByCode.get(primaryTarget.selection.areaCode) : undefined;
    const primaryField = primaryTarget
      ? (primaryTarget.selection.fieldIndex !== undefined
          ? primaryArea?.fields[primaryTarget.selection.fieldIndex]
          : fieldsByIdentity.get(`${primaryTarget.selection.areaCode}.${primaryTarget.selection.fieldCode}`)?.[0])
      : undefined;
    const primaryName = primaryField ? fieldDisplayName(primaryField, primaryTarget?.selection.fieldCode) : (primaryTarget?.shortLabel ?? '');
    const primaryCode = primaryTarget?.selection.fieldCode ?? '';
    const primaryAreaCode = primaryTarget?.selection.areaCode ?? raw.areaCodes[0] ?? '';
    const primaryAreaName = areaByCode.get(primaryAreaCode)?.areaName ?? primaryAreaCode;

    let displaySeverity = baseSeverity;
    let headline = replaceRefsInText(evaluation.summary, areaByCode, fieldsByIdentity);
    let designerLocation = DEFAULT_LOCATIONS[evaluation.category];
    let impact: string;
    let actionGuide: string;
    let plainSummary = '';
    const facts: IssueFact[] = [];

    const ruleId = evaluation.ruleId;
    const rowAware = ['FIELD_REQUIRED_READONLY_EMPTY', 'FIELD_REQUIRED_HIDDEN', 'FIELD_RUNTIME_TYPE_MISMATCH', 'FIELD_DYNAMIC_CONFIG_INVALID'].includes(ruleId);
    const affectedRows = rowAware && primaryCode ? affectedRowIndexes(evaluation.evidencePaths, primaryAreaCode, primaryCode) : [];
    const firstAffectedRow = affectedRows[0] ?? 0;

    if (ruleId === 'FIELD_DUPLICATE_IN_AREA') {
      const fieldItems = raw.targets.map((target, idx) => {
        const area = areaByCode.get(target.selection.areaCode);
        const field = target.selection.fieldIndex !== undefined ? area?.fields[target.selection.fieldIndex] : undefined;
        const name = fieldDisplayName(field, target.selection.fieldCode);
        const fType = fieldTypeLabel(field?.fieldType);
        const vis = field
          ? fieldVisibility(snapshot, target.selection.areaCode, target.selection.fieldCode, field)
          : { text: '未知', explicitVisible: true, isHidden: false, hasDynamicCondition: false };
        return { name, fType, vis, index: idx + 1 };
      });

      const explicitVisibleCount = fieldItems.filter((item) => item.vis.explicitVisible).length;
      const hasHiddenOrDynamic = fieldItems.some((item) => item.vis.isHidden || item.vis.hasDynamicCondition);
      if (explicitVisibleCount < 2) {
        displaySeverity = 'warning';
      }

      const namesText = joinNames(fieldItems.map((item) => item.name));
      const allHidden = fieldItems.length > 0 && fieldItems.every((item) => item.vis.isHidden);
      const context = allHidden ? '（当前均隐藏）' : hasHiddenOrDynamic ? '（含隐藏或条件显示项）' : '，且都会显示';
      if (fieldItems.length) headline = `${namesText} 重复配了 ${fieldItems.length} 个${context}`;
      designerLocation = '基本属性 · 字段编码';
      for (const item of fieldItems) {
        facts.push({
          label: `#${item.index} ${item.name}`,
          value: `${item.fType} · ${item.vis.text}`,
        });
      }
      if (primaryCode) facts.push({ label: '编码', value: primaryCode });
      if (displaySeverity === 'warning') {
        plainSummary = '如果这些字段只在不同条件下轮流显示，可以保留；否则请删掉多余项或改用备用字段。';
        impact = '同区域多个控件绑定同一字段编码，若同时生效会导致赋值或提交互相覆盖；当前检测到其中存在隐藏或动态显隐项，常见于“视图/编辑拆分”或按条件互斥展示。';
        actionGuide = '请确认这几项是否仅在不同条件下互斥显示；若确认不会同时生效可忽略，若属冗余配置请删除多余项或改用备用字段。';
      } else {
        plainSummary = '这些字段共用一个编码，填写或自动带出的值会互相覆盖；请只保留一个，或给其他字段换编码。';
        impact = '同区域多个可见控件同时绑定同一字段编码，用户填写、联动赋值（billCommon#updateBoeData / trans）或保存提交时写入同一属性字段，后写入的值会覆盖先写入的值。';
        actionGuide = '请在单据设计器中检查这些字段的字段编码，保留唯一生效项，其余改为对应备用编码或设置互斥显隐条件。';
      }
    } else if (ruleId === 'AREA_DUPLICATE') {
      designerLocation = '区域配置 · 区域编码';
      plainSummary = '两个区域用了同一个编码，页面可能只认第一个；请合并区域或改掉其中一个编码。';
      impact = '同一区域编码在模板中重复出现；按 billTemplate#getAreaByAreaCode 逻辑仅匹配首个区域，其余同名区域的定位与配置取值不会命中。';
      actionGuide = '检查模板中的重复区域，合并或修改其中之一的区域编码。';
    } else if (ruleId === 'FIELD_CODE_MISSING') {
      designerLocation = '基本属性 · 字段编码';
      headline = `${primaryAreaName ? `${primaryAreaName}存在` : ''}未配置字段编码(fieldCode)的字段`;
      plainSummary = '这个字段没有编码，无法正常取值或保存；请补上编码，或删除占位字段。';
      impact = '缺少字段编码(fieldCode)时，运行时行数据、表单校验绑定（prop）及字段联动规则均无法识别该字段。';
      actionGuide = '在单据设计器中为该字段补充有效的字段编码，或删除无效占位字段。';
    } else if (ruleId === 'FIELD_REQUIRED_HIDDEN') {
      const value = currentFieldValue(snapshot, primaryAreaCode, primaryCode, firstAffectedRow, firstAffectedRow > 0 ? primaryTarget?.selection.fieldIndex : undefined);
      const emptyVal = isEmpty(value);
      const hasDynamicShow = primaryField
        ? fieldVisibility(snapshot, primaryAreaCode, primaryCode, primaryField).hasDynamicCondition
        : false;
      displaySeverity = 'info';
      headline = `「${primaryName}」设为必填，但当前隐藏`;
      plainSummary = '当前隐藏不检查必填；如果之后显示出来仍是空的，单据提交时会被拦住。';
      designerLocation = '基本/高级属性 · 显隐与必填';
      facts.push(
        { label: '字段编码', value: primaryCode },
        { label: '当前显隐', value: hasDynamicShow ? '隐藏（动态显隐）' : '隐藏', tone: 'neutral' },
        { label: '当前提交', value: '不检查此字段的必填' },
        {
          label: '当前值',
          value: emptyVal ? '空' : displayValue(value),
          tone: 'neutral',
        },
      );
      impact = '按 BOE 前端逻辑（billValid#requiredValidate 与 areaRow#initRules），隐藏字段不参与前端必填校验，当前状态不会在前端提交时拦截；若后续满足动态显隐条件变为显示且值仍为空，则会触发必填校验拦截。后端审批节点组件权限（requiredState）独立于模板显隐，不在前端快照观测范围内。';
      actionGuide = '确认该字段动态显示后可由用户填写或由公式/联动自动带出；若业务上无需必填，请取消必填或改用动态必填(requireSet)仅在显示时开启必填。';
    } else if (ruleId === 'FIELD_REQUIRED_READONLY_EMPTY') {
      const value = currentFieldValue(snapshot, primaryAreaCode, primaryCode, firstAffectedRow, firstAffectedRow > 0 ? primaryTarget?.selection.fieldIndex : undefined);
      headline = `「${primaryName}」必填但改不了，且目前是空的`;
      plainSummary = '当前提交会被拦住；请检查联动或公式能否带出值，或确认是否应允许填写、取消必填。';
      designerLocation = '基本/高级属性 · 只读与必填';
      facts.push(
        { label: '字段编码', value: primaryCode },
        { label: '当前显隐', value: '显示' },
        { label: '编辑状态', value: '只读', tone: 'error' },
        { label: '是否必填', value: '是', tone: 'error' },
        { label: '当前值', value: isEmpty(value) ? '空' : displayValue(value), tone: 'error' },
      );
      impact = '该字段当前在界面可见、设为必填且不可编辑，同时当前值为空；按 BOE 前端校验逻辑（billValid#requiredValidate），以当前状态提交或审批保存会被直接阻断并提示必填字段未填。';
      actionGuide = '请检查带出该字段的前置联动/数据源转换(trans)/计算公式是否未触发，或确认该字段是否应放开编辑 / 取消必填。';
    } else if (ruleId === 'FIELD_RELATION_CONFIG_INVALID') {
      const prevField = primaryField?.prevField;
      const prev = primaryField?.prev;
      const scheme = primaryField?.dataMappingSchemeId || primaryField?.relateScheme;
      headline = `「${primaryName}」勾了级联，但没选上级字段`;
      plainSummary = '上级变化时不会带动本字段更新选项；请补选上级，不需要联动就关闭级联。';
      designerLocation = '数据源 · 前置字段 / 级联方案';
      facts.push(
        { label: '字段编码', value: primaryCode },
        { label: '是否级联', value: '是', tone: 'warning' },
        { label: '前置字段', value: prev ? displayValue(prev) : '未配置', tone: 'warning' },
        { label: '级联方案/上级', value: scheme || prevField ? displayValue(scheme || prevField) : '未配置', tone: 'warning' },
      );
      impact = '勾选了“是否级联”但未配置上级字段或数据映射方案，上级字段变化时不会触发本字段联动过滤或清空。';
      actionGuide = '若需级联联动，请在“数据源 → 前置字段(prev)”或“数据映射方案”中配置上级字段；若无需级联，取消勾选“是否级联”。';
    } else if (ruleId === 'FIELD_DATASOURCE_INCOMPLETE') {
      const dsType = String(primaryField?.dataSourceType ?? evaluation.actual ?? '未采集');
      headline = `「${primaryName}」已设置数据源类型（${dsType}），但未采集到数据源明细`;
      designerLocation = '数据源 · 数据源与请求配置';
      facts.push(
        { label: '字段编码', value: primaryCode },
        { label: '数据源类型', value: dsType },
        { label: 'LOV/请求/字典', value: '均未配置', tone: 'warning' },
      );
      plainSummary = '未看到选项从哪里读取，请在设计器的「数据源」里核对，并试一次下拉或弹窗。';
      impact = '模板中该字段配置了数据源类型但未采集到弹窗或请求明细；前端快照未包含实际选项请求响应或组件默认值逻辑，点击该字段触发弹窗/下拉时需以实际接口加载结果为准。';
      actionGuide = '在单据设计器“数据源”页签检查是否漏选了 LOV 编码(lovKey)、请求地址(requestUrl/ajax)、字典(fastCode)或关联数据源。';
    } else if (ruleId === 'FIELD_LINK_CONFIG_INCOMPLETE') {
      const isOutLink = String(primaryField?.linkType ?? '') === '1';
      headline = isOutLink
        ? `「${primaryName}」启用了外链模式（linkType=1），但缺少 linkRuleConfig.code`
        : `「${primaryName}」启用了超链接，但缺少有效跳转 URL`;
      designerLocation = '高级属性 · 链接配置';
      facts.push(
        { label: '字段编码', value: primaryCode },
        { label: '链接模式', value: isOutLink ? '外链（linkType=1）' : 'URL 模板' },
        { label: isOutLink ? 'linkRuleConfig' : 'link 地址', value: '缺失或无效', tone: 'warning' },
      );
      plainSummary = '点击后可能打不开链接；请补上跳转地址，不需要跳转就关闭链接。';
      impact = '按 BOE 前端链接逻辑（link.js#handlerLink），linkType 为 "1" 时读取 JSON.parse(field.linkRuleConfig).code，其余模式将 field.link 作为 URL 模板字符串执行 replace；当前配置缺失跳转目标，点击该字段时无法跳转或会在解析时报错。';
      actionGuide = '若需点击跳转，请在属性中为外链模式补全合法的 linkRuleConfig（含 code 字段），或将 link 设为有效 URL 模板字符串；不需要跳转时关闭链接开关。';
    } else if (ruleId === 'FIELD_DEFAULT_TYPE_MISMATCH') {
      const defVal = primaryField?.defaultValue ?? primaryField?.default;
      headline = `「${primaryName}」的默认值类型与控件类型不匹配`;
      designerLocation = '基本属性 · 默认值与控件类型';
      facts.push(
        { label: '控件类型', value: fieldTypeLabel(primaryField?.fieldType) },
        { label: '期望数据类型', value: typeName(evaluation.expected) },
        { label: '当前默认值类型', value: typeName(evaluation.actual), tone: 'warning' },
        ...(defVal !== undefined ? [{ label: '默认值', value: displayValue(defVal) }] : []),
      );
      plainSummary = '单据打开时可能填不进默认值；请核对默认值是否符合字段要求。';
      impact = '单据初始化回填默认值时，默认值的数据类型与该控件期望类型不一致，控件绑定或格式校验（rules#dataType）无法按期望类型处理该默认值。';
      actionGuide = '核对字段默认值格式，使其与控件类型一致（例如多选应为数组，开关应为布尔值）。';
    } else if (ruleId === 'FIELD_RUNTIME_TYPE_MISMATCH') {
      headline = `「${primaryName}」当前填写值的类型与控件类型不匹配`;
      designerLocation = '基本属性 · 控件类型';
      facts.push(
        { label: '控件类型', value: fieldTypeLabel(primaryField?.fieldType) },
        { label: '期望数据类型', value: typeName(evaluation.expected) },
        { label: '实际值类型', value: typeName(evaluation.actual), tone: 'warning' },
      );
      plainSummary = '该值可能显示不对；请检查是谁给它赋值，以及填入的是数字、文本还是其他格式。';
      impact = '当前行数据中该字段的实际值类型与控件期望类型不一致，控件绑定展示及格式化逻辑无法按目标类型正常处理。';
      actionGuide = '检查赋值来源（接口返回、trans 转换或计算公式）是否写入了正确数据类型。';
    } else if (ruleId === 'FIELD_RUNTIME_PATH_MISSING') {
      headline = `「${primaryName}」在当前单据运行时数据中缺少对应字段`;
      designerLocation = '基本属性 · 字段编码与数据模型';
      facts.push({ label: '缺失路径', value: `${primaryAreaCode}.${primaryCode}`, tone: 'warning' });
      plainSummary = '旧单据可能还没有这个字段；如果新单据也没有，请核对字段编码和初始化配置。';
      impact = '当前已加载单据行数据对象中不包含该字段编码（常见于历史单据缺少新字段，或字段归属扩展缓存 extendMap），界面读取该行属性时取值为空。';
      actionGuide = '若为新增字段在历史单据查看时出现属正常现象；若为新开单据，请检查字段分类(存入缓存/备用/主表)或后端初始化 DTO。';
    } else if (ruleId === 'FIELD_PREV_REFERENCE_MISSING' || ruleId === 'FIELD_NEXT_REFERENCE_MISSING') {
      const isPrev = ruleId === 'FIELD_PREV_REFERENCE_MISSING';
      headline = `「${primaryName}」的${isPrev ? '前置字段(prev)' : '后置字段(nextField)'}引用了模板中不存在的字段`;
      designerLocation = isPrev ? '数据源 · 前置字段(prev)' : '数据源 · 后置字段(nextField)';
      facts.push({ label: '字段编码', value: primaryCode });
      plainSummary = isPrev ? '查询选项时找不到所需的上级字段；请核对前置字段是否改名或移了位置。' : '选中数据后找不到要带出的目标字段；请核对后置字段是否改名或移了位置。';
      impact = isPrev ? '查询数据源入参无法取到正确前置值，导致下拉/弹窗数据过滤失效或报错。' : '选中数据后无法把值正确写回目标字段，导致联动带出失效。';
      actionGuide = `检查${isPrev ? '前置字段' : '后置字段'}映射中的字段编码是否拼写错误，或目标字段已被删除/移至其他区域。`;
    } else if (ruleId === 'FIELD_TRANS_MULTI_SOURCE_CONFLICT') {
      const actual = record(evaluation.actual);
      const target = typeof actual.target === 'string' ? actual.target : `${primaryAreaCode}.${primaryCode}`;
      const dot = target.indexOf('.');
      const targetAreaCode = dot < 0 ? primaryAreaCode : target.slice(0, dot);
      const targetFieldCode = dot < 0 ? target : target.slice(dot + 1);
      const sources = Array.isArray(actual.sources) ? actual.sources.map(record) : [];
      designerLocation = '数据源 · 字段转换(trans)';
      if (targetFieldCode) {
        const name = shortFieldLabel(targetAreaCode, targetFieldCode, targetAreaCode, areaByCode, fieldsByIdentity);
        headline = `${name} 可由 ${sources.length ? `${sources.length} 个` : '多个'}字段自动带出`;
      }
      plainSummary = '后触发的来源可能覆盖先带出的值；请在「数据源 → 字段转换」确认是否需要保留这些来源。';
      for (const [index, source] of sources.entries()) {
        const areaCode = String(source.areaCode ?? '');
        const fieldCode = String(source.fieldCode ?? '');
        const ref = `${areaCode}.${fieldCode}`;
        const configPath = /^config\.template\.(\d+)\.areaFields\.(\d+)$/.exec(String(source.path ?? ''));
        const field = configPath ? areas[Number(configPath[1])]?.fields[Number(configPath[2])] : fieldsByIdentity.get(ref)?.[0];
        const name = shortFieldLabel(areaCode, fieldCode, targetAreaCode, areaByCode, fieldsByIdentity, field);
        const visibility = field ? ` · ${fieldVisibility(snapshot, areaCode, fieldCode, field).text}` : '';
        facts.push({ label: `来源 #${index + 1}`, value: `${name}${visibility}` });
      }
      impact = '多个字段的数据源转换可写入同一目标字段。若用户操作或级联联动先后触发写入，后写入的值可能覆盖先写入的值。';
      actionGuide = '核对上述写入源的字段转换(trans)，确认覆盖顺序是否符合预期；如非预期，请移除多余目标映射。';
    } else if (ruleId === 'FIELD_TRANS_INVALID' || ruleId === 'FIELD_TRANS_TARGET_MISSING' || ruleId === 'FIELD_TRANS_TARGET_CONFLICT') {
      designerLocation = '数据源 · 字段转换(trans)';
      if (ruleId === 'FIELD_TRANS_INVALID') {
        headline = `「${primaryName}」的字段转换(trans)配置格式无法解析`;
        plainSummary = '选中数据后可能带不出关联字段；请在「数据源 → 字段转换」重新核对映射。';
        impact = '选择数据源数据后无法自动带出关联字段。';
        actionGuide = '检查 trans 配置是否为合法 JSON 或标准映射数组。';
      } else if (ruleId === 'FIELD_TRANS_TARGET_MISSING') {
        headline = `「${primaryName}」的字段转换(trans)存在缺少目标字段(to)的条目`;
        plainSummary = '有一条映射没选要带出的字段；请补上目标字段，或删除该条映射。';
        impact = '对应转换条目在运行时不会生效。';
        actionGuide = '为该 trans 条目补全目标字段编码(to)，或删除多余空映射。';
      } else {
        headline = `「${primaryName}」有多条字段转换(trans)写入同一目标字段`;
        plainSummary = '同一来源配置了多次赋值，后面的值可能覆盖前面的；请删掉重复映射。';
        impact = '按前端赋值顺序遍历 trans 数组时，后写入的条目会覆盖先写入的字段值。';
        actionGuide = '核对 trans 列表，移除重复写入同一目标字段的配置。';
      }
      facts.push({ label: '字段编码', value: primaryCode });
    } else if (ruleId === 'FIELD_COMPUTE_CYCLE' || ruleId === 'FIELD_CASCADE_CYCLE') {
      const isCompute = ruleId === 'FIELD_COMPUTE_CYCLE';
      const rawChain = evaluation.summary.split('：')[1] ?? '';
      const chainParts = rawChain.split('→').map((part) => part.trim()).filter(Boolean);
      const isSelfLoop = chainParts.length === 2 && chainParts[0] === chainParts[1];
      const formattedChain = chainParts.map((part) => formatReference(part, areaByCode, fieldsByIdentity)).join(' → ');
      headline = isSelfLoop
        ? `${formatReference(chainParts[0]!, areaByCode, fieldsByIdentity)} 的${isCompute ? '计算公式' : '级联关系'}引用了自身`
        : `${primaryAreaName ? `${primaryAreaName}中的` : ''}${isCompute ? '计算字段' : '级联字段'}存在循环依赖`;
      designerLocation = isCompute ? '高级属性 · 计算公式' : '数据源 · 级联关系';
      if (formattedChain) facts.push({ label: '依赖环路', value: formattedChain, tone: 'error' });
      plainSummary = isCompute ? '这些公式相互依赖，可能反复计算；请移除不必要的引用。' : '这些字段可能互相触发刷新；请断开多余的联动。';
      impact = isCompute
        ? '字段值变化会触发死循环重算或页面卡死，导致计算结果异常。'
        : '前置/级联字段相互触发清空或重查，按 billPrevField#handlePrevFieldsMixin 会持续循环触发数据源请求与清空。';
      actionGuide = isSelfLoop
        ? '在公式或级联配置中移除对该字段自身的引用（例如检查是否误把目标字段写进了计算表达式）。'
        : '理顺依赖方向，断开环路中多余的反向引用。';
    } else if (ruleId === 'FIELD_DYNAMIC_REFERENCE_MISSING' || ruleId === 'FIELD_COMPUTE_REFERENCE_MISSING') {
      const isDynamic = ruleId === 'FIELD_DYNAMIC_REFERENCE_MISSING';
      const attr = extractConfigAttr(evaluation.evidencePaths);
      const missingRef = /不存在的字段\s+([A-Za-z0-9_.]+)/.exec(evaluation.summary)?.[1];
      headline = `「${primaryName}」的${isDynamic ? '动态规则' : '计算公式'}引用了不存在的字段`;
      designerLocation = isDynamic ? '高级属性 · 动态显示/编辑/必填' : '高级属性 · 计算公式';
      if (attr) facts.push({ label: '配置属性', value: propertyName(attr) });
      if (missingRef) facts.push({ label: '无效引用', value: missingRef, tone: 'error' });
      plainSummary = isDynamic ? '条件取不到需要的字段值；请核对显示、编辑或必填条件中的引用。' : '公式找不到需要的字段，结果可能不对；请核对引用字段是否改名或移了位置。';
      impact = isDynamic ? '动态显隐/编辑/必填条件始终取不到该字段值，条件判断会偏离预期。' : '公式求值时该变量为空或报错，导致计算金额不准。';
      actionGuide = '核对模板中是否已删除或重命名被引用字段，或检查区域编码前缀是否写错。';
    } else if (ruleId === 'FIELD_DYNAMIC_CONFIG_INVALID' && evaluation.evidencePaths.includes('config.fieldRuntimeStates')) {
      headline = primaryName ? `「${primaryName}」的动态状态采集失败` : evaluation.summary;
      plainSummary = '无法确认相关字段的显示、编辑或必填状态。';
      impact = evaluation.reason || plainSummary;
      actionGuide = '检查宿主动态配置及运行时错误后重新采集。';
    } else if (ruleId === 'FIELD_DYNAMIC_CONFIG_INVALID' || ruleId === 'FIELD_COMPUTE_CONFIG_INVALID' || ruleId === 'FIELD_CONFIG_PARSE_ERROR' || ruleId === 'FIELD_DATASOURCE_CONFIG_INVALID') {
      const attr = extractConfigAttr(evaluation.evidencePaths);
      headline = `「${primaryName}」的${attr ? propertyName(attr) : '配置项'}格式损坏（非有效 JSON）`;
      designerLocation = attr ? `字段属性 · ${propertyName(attr)}` : '字段属性';
      if (attr) facts.push({ label: '损坏属性', value: propertyName(attr), tone: 'error' });
      if (evaluation.reason) facts.push({ label: '解析错误', value: evaluation.reason, tone: 'error' });
      plainSummary = '这项配置无法正常读取；请在设计器重新编辑并保存。';
      impact = '前端无法解析该段 JSON 配置，相关显示、计算或数据源功能将直接失效。';
      actionGuide = '在设计器中重新编辑保存该配置项，或检查历史导出的 JSON 字符串是否被截断/多出非法字符。';
    } else if (ruleId === 'FIELD_COLOR_SET_VALUE_MISSING' || ruleId === 'FIELD_COLOR_SET_INVALID') {
      headline = `「${primaryName}」的变色规则配置异常，运行时触发报错风险`;
      designerLocation = '高级属性 · 变色规则(colorSet)';
      facts.push({ label: '字段编码', value: primaryCode, tone: 'error' });
      plainSummary = '页面可能无法按条件变色；请在「变色规则」检查条件字段和填写的值。';
      impact = 'BOE 渲染该字段颜色时读取条件键值并执行 split("^")，当前配置缺少对应条件键或类型不是字符串，会导致脚本运行报错。';
      actionGuide = evaluation.suggestion || '检查变色规则(colorSet)条件键是否与当前字段编码/labelCode 一致。';
    } else if (ruleId === 'FIELD_WARNING_RULE_MISSING') {
      headline = `「${primaryName}」引用了项目未注册的警告规则（${String(evaluation.actual ?? '')}）`;
      designerLocation = '高级属性 · 警告规则(warning)';
      if (evaluation.actual !== undefined) facts.push({ label: '配置规则名', value: String(evaluation.actual), tone: 'error' });
      plainSummary = '这个字段的警告不会弹出；请选用项目里已有的规则，不需要时清空。';
      impact = '运行时找不到对应的警告规则实现（常见于把字段编码误填到 warning 属性），警告提示不会生效。';
      actionGuide = evaluation.suggestion || '改为当前项目已注册的警告规则名，无需警告时请清空。';
    } else if (ruleId === 'FIELD_IMPORT_CONFIG_CONFLICT') {
      headline = `「${primaryName}」允许导入，但当前被隐藏或设为只读`;
      designerLocation = '基本/高级属性 · 导入与编辑权限';
      facts.push({ label: '字段编码', value: primaryCode, tone: 'warning' });
      plainSummary = '导入后用户可能看不到或改不了这个值；请确认是否需要调整显示、编辑或导入设置。';
      impact = 'Excel 导入时数据可写入行数据，但当前界面设置下用户无法查看或手动修改该字段值。';
      actionGuide = '确认该字段是否需要随模板导入，若需用户核对请放开显示/编辑，否则取消导入配置。';
    } else if (ruleId === 'FIELD_FUNCTION_UNINSPECTABLE') {
      const attr = extractConfigAttr(evaluation.evidencePaths);
      headline = `「${primaryName}」包含自定义脚本函数，需在页面实际触发验证`;
      designerLocation = attr ? `字段属性 · ${propertyName(attr)}` : '字段属性 · 自定义函数';
      facts.push({ label: '包含函数的属性', value: attr ? propertyName(attr) : '配置内嵌函数' });
      plainSummary = '暂不能判断脚本是否有效；请在单据页面实际操作一次。';
      impact = '快照仅采集了函数签名而非代码实现，插件不会主动执行该函数，不代表配置错误。';
      actionGuide = '请在业务页面手动触发对应操作，确认页面表现符合预期。';
    } else if (ruleId === 'FIELD_TRANS_SOURCE_MISSING' || ruleId === 'FIELD_ROW_KEY_MISSING' && evaluation.status === 'issue') {
      designerLocation = '数据源 · 主键与字段转换';
      headline = ruleId === 'FIELD_ROW_KEY_MISSING'
        ? `「${primaryName || primaryCode}」的接口样本缺少默认行主键`
        : `「${primaryName || primaryCode}」的接口样本缺少回填源字段`;
      plainSummary = '这是当前录制样本的结果，不表示所有查询条件下都缺少该字段。';
      impact = evaluation.reason || plainSummary;
      actionGuide = evaluation.suggestion || '核对 BOE 数据源的字段键名与设计器配置。';
    } else if (ruleId === 'FIELD_ROW_KEY_MISSING' || ruleId === 'FIELD_TRANS_SOURCE_UNVERIFIED') {
      designerLocation = '数据源 · 主键与字段转换';
      impact = evaluation.summary;
      actionGuide = '若运行时弹窗回显或赋值异常，再结合接口实际返回结构核对即可。';
    } else if (evaluation.category === 'validation-rule') {
      designerLocation = '表单属性 · 校验规则';
      headline = evaluation.summary.startsWith('校验规则')
        ? evaluation.summary
        : `单据校验规则「${evaluation.summary}」配置异常`;
      plainSummary = '这条检查可能不会按预期拦截单据；请核对表单里的触发条件和校验内容。';
      impact = evaluation.reason || '按 BOE 前端校验逻辑（validateRules.js#validateRuleByDoCalculate），规则解析或执行异常时会被捕获并直接置为通过（isValid = true）跳过，不会拦截提单但规则本身未生效。';
      actionGuide = '在单据设计器“表单属性 → 校验规则”中找到对应条目，检查触发条件、校验表达式与提示语配置。';
    } else if (evaluation.category === 'calculation-rule' || evaluation.category === 'dynamic-rule') {
      designerLocation = evaluation.category === 'calculation-rule' ? '高级属性 · 计算公式' : '高级属性 · 动态条件';
      if (primaryName) headline = `「${primaryName}」：${evaluation.reason || evaluation.summary}`;
      plainSummary = evaluation.category === 'calculation-rule' ? '请核对计算公式和它用到的字段。' : '请核对显示、编辑或必填条件及其引用的字段。';
      impact = evaluation.reason || '规则配置解析异常或缺乏运行时上下文验证。';
      actionGuide = evaluation.suggestion || '打开对应字段的配置面板，检查计算公式/动态条件表达式与依赖字段是否存在。';
    } else if (evaluation.category === 'apply-boe') {
      designerLocation = '关联申请 · 字段映射(dataTrans)';
      if (primaryName && !headline.includes(primaryName)) headline = `「${primaryName}」：${headline}`;
      plainSummary = '选择申请单后可能没带出预期的值；请核对申请单来源字段和本单目标字段。';
      impact = evaluation.reason || '关联申请单执行 dataTrans 映射时存在字段配置缺失、源目标不一致或同目标覆盖。';
      actionGuide = '检查该字段关联申请配置中的 dataTrans 源字段与目标字段映射。';
    } else if (evaluation.category === 'travel-standard') {
      designerLocation = '差旅标准与行程数据';
      plainSummary = '请到「差旅标准」核对相关人员、行程及适用的标准。';
      impact = evaluation.reason || '差旅标准匹配、日程顺序或汇总计算存在不一致，导致超标提示与控费判定结果与行程数据不符。';
      actionGuide = evaluation.suggestion || '切到“差旅标准”页签查看对应人员的行程、标准条目与请求缓存核对详情。';
    } else {
      impact = evaluation.reason || '请结合字段配置与技术详情进一步核对。';
      actionGuide = evaluation.suggestion || '点击查看关联字段配置或查看技术详情中的证据路径。';
    }

    if (!impact) impact = evaluation.reason || '请结合对应字段配置核对业务表现。';
    if (!actionGuide) actionGuide = evaluation.suggestion || '点击下方字段配置按钮查看具体属性设置。';

    if (evaluation.status === 'skipped') {
      displaySeverity = 'skipped';
      headline = replaceRefsInText(evaluation.summary, areaByCode, fieldsByIdentity);
      plainSummary = '这项没有足够的数据来判断，不代表配置有问题；可在技术详情查看缺少的依据。';
      facts.length = 0;
      impact = evaluation.reason || evaluation.summary;
    }
    if (affectedRows.some((row) => row > 0)) {
      const label = /（(第 [\d、]+ 行)）$/.exec(evaluation.summary)?.[1]
        ?? `第 ${affectedRows.map((row) => row + 1).join('、')} 行`;
      facts.push({ label: '受影响行', value: label });
      if (!headline.endsWith(`（${label}）`)) headline += `（${label}）`;
    }
    plainSummary ||= actionGuide || impact;

    const severityLabel = SEVERITY_LABELS[displaySeverity];
    const search = [
      headline,
      severityLabel,
      designerLocation,
      impact,
      actionGuide,
      plainSummary,
      evaluation.summary,
      evaluation.ruleId,
      evaluation.reason ?? '',
      ...facts.map((fact) => `${fact.label} ${fact.value}`),
      ...targets.map((target) => `${target.shortLabel} ${target.fullLabel} ${target.selection.fieldCode}`),
      ...evaluation.evidencePaths,
    ].join(' ').toLowerCase();

    return {
      id: raw.id,
      evaluation,
      displaySeverity,
      severityLabel,
      headline,
      designerLocation,
      impact,
      actionGuide,
      plainSummary,
      facts,
      areaCodes: raw.areaCodes,
      targets,
      type: raw.type === 'field' ? 'field' : 'rule',
      categoryLabel: raw.categoryLabel,
      search,
    };
  });
}
