import { collectTemplateStaticEndpoints, getByPath, isEmpty } from '@zfs-boe-inspector/core';
import type { BoeInspectionSnapshot, RuleEvaluation } from '@zfs-boe-inspector/shared-types';
import {
  asRecord,
  collectFields,
  extractReferenceTokens,
  hasCycle,
  issue,
  jsonValue,
  parseMaybeJson,
  passed,
  skipped,
} from './helpers';

const FIELD_RULE_IDS = [
  'AREA_DUPLICATE',
  'FIELD_COLOR_SET_INVALID',
  'FIELD_COLOR_SET_VALUE_MISSING',
  'FIELD_CODE_MISSING',
  'FIELD_DUPLICATE_IN_AREA',
  'FIELD_RUNTIME_PATH_MISSING',
  'FIELD_CONFIG_PARSE_ERROR',
  'FIELD_WARNING_RULE_MISSING',
  'FIELD_REQUIRED_HIDDEN',
  'FIELD_REQUIRED_READONLY_EMPTY',
  'FIELD_DYNAMIC_CONFIG_INVALID',
  'FIELD_DYNAMIC_REFERENCE_MISSING',
  'FIELD_RUNTIME_TYPE_MISMATCH',
  'FIELD_DATASOURCE_INCOMPLETE',
  'FIELD_DATASOURCE_CONFIG_INVALID',
  'FIELD_ROW_KEY_MISSING',
  'FIELD_TRANS_INVALID',
  'FIELD_TRANS_TARGET_MISSING',
  'FIELD_TRANS_SOURCE_MISSING',
  'FIELD_TRANS_TARGET_CONFLICT',
  'FIELD_TRANS_MULTI_SOURCE_CONFLICT',
  'FIELD_PREV_REFERENCE_MISSING',
  'FIELD_NEXT_REFERENCE_MISSING',
  'FIELD_CASCADE_CYCLE',
  'FIELD_RELATION_CONFIG_INVALID',
  'FIELD_DEFAULT_TYPE_MISMATCH',
  'FIELD_COMPUTE_CONFIG_INVALID',
  'FIELD_COMPUTE_REFERENCE_MISSING',
  'FIELD_COMPUTE_CYCLE',
  'FIELD_LINK_CONFIG_INCOMPLETE',
  'FIELD_IMPORT_CONFIG_CONFLICT',
  'FIELD_FUNCTION_UNINSPECTABLE',
] as const;

const PARSEABLE_KEYS = [
  'show', 'edit', 'requireSet', 'rules', 'warning', 'computed', 'calculate',
  'config', 'staticConfig', 'trans', 'prev', 'nextField', 'extendConfig',
  'relateScheme', 'dataMappingConfig',
];

const DYNAMIC_KEYS = ['show', 'edit', 'requireSet', 'formShow', 'formRequire'];
const COMPUTE_KEYS = ['computed', 'calculate'];
const MAX_FIELD_RULE_ROWS = 50;
const SERIALIZED_VALUE_KINDS = new Set(['truncated', 'circular', 'unreadable', 'undefined', 'bigint', 'symbol', 'function', 'error', 'promise', 'map', 'set']);

function booleanValue(value: unknown): boolean | undefined {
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
  if (booleanValue(value) !== undefined) return false;
  if (typeof value === 'string') {
    const parsed = parseMaybeJson(value);
    if (parsed.error) return true;
    if (parsed.value !== value) return hasDynamicShowRule(parsed.value);
    return value.trim() !== '';
  }
  if (Array.isArray(value)) return value.length > 0;
  const rec = asRecord(value);
  if (!rec || rec.__kind === 'undefined') return false;
  if (Array.isArray(rec.conditions)) return rec.conditions.length > 0;
  return Object.keys(rec).length > 0;
}

function inspectFieldVisibility(
  field: Record<string, unknown>,
  runtimeState: FieldRuntimeState | undefined,
  runtimeStateAvailable: boolean,
  useTemplateRuntime = true,
) {
  const parsedExtend = parseMaybeJson(field.extendConfig);
  const extendObj = parsedExtend.error ? undefined : asRecord(parsedExtend.value);
  const hasDynamicCondition = hasDynamicShowRule(field.show)
    || hasDynamicShowRule(field.formShow)
    || hasDynamicShowRule(extendObj?.show)
    || hasDynamicShowRule(extendObj?.formShow);
  const templateHidden = String(field.fieldType ?? '').toLowerCase() === 'hidden'
    || booleanValue(field.hidden) === true
    || booleanValue(field.isHidden) === true;
  const staticFallbackVisible = templateHidden
    ? false
    : (booleanValue(extendObj?.isShow)
      ?? booleanValue(field.isShow)
      ?? booleanValue(extendObj?.show)
      ?? booleanValue(field.show));
  const templateVisible = !useTemplateRuntime ? (hasDynamicCondition ? undefined : staticFallbackVisible) : templateHidden
    ? false
    : (booleanValue(field._showFlag)
      ?? booleanValue(field.currentShow)
      ?? booleanValue(extendObj?.isShow)
      ?? booleanValue(field.isShow)
      ?? booleanValue(extendObj?.show)
      ?? booleanValue(field.show));
  const visible = runtimeState?.visible ?? (useTemplateRuntime && !runtimeStateAvailable ? staticFallbackVisible : templateVisible);
  return {
    visible,
    explicitVisible: visible !== false && !hasDynamicCondition,
    isHidden: visible === false,
    hasDynamicCondition,
  };
}

function fieldValue(snapshot: BoeInspectionSnapshot, areaCode: string, fieldCode: string, rowIndex = 0): unknown {
  return getByPath(snapshot.runtime.rawBillData, `${areaCode}.${rowIndex}.${fieldCode}`);
}

function expectedRuntimeType(fieldType: unknown): 'array' | 'number' | 'boolean' | 'string' | undefined {
  const type = String(fieldType ?? '').toLowerCase();
  if (/(multi|checkbox|multiple)/.test(type)) return 'array';
  if (/(amount|number|money|rate|percent)/.test(type)) return 'number';
  if (/(switch|boolean)/.test(type)) return 'boolean';
  if (/(input|text|date|time|radio|select|picker)/.test(type)) return 'string';
  return undefined;
}

function actualType(value: unknown): string {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  return typeof value;
}

function hasConfiguredValue(value: unknown): boolean {
  if (isEmpty(value)) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  const record = asRecord(value);
  if (record) {
    if (record.__kind === 'undefined') return false;
    return Object.keys(record).length > 0;
  }
  return true;
}

function hasNonEmptyStructuredConfig(value: unknown): boolean {
  if (!hasConfiguredValue(value)) return false;
  const parsed = parseMaybeJson(value);
  if (parsed.error) return true;
  return hasConfiguredValue(parsed.value);
}

function transEntries(value: unknown): Array<{ from?: string; to?: string }> | undefined {
  const parsed = parseMaybeJson(value);
  if (parsed.error) return undefined;
  if (Array.isArray(parsed.value)) return parsed.value.filter(asRecord);
  const record = asRecord(parsed.value);
  if (!record) return undefined;
  if ('from' in record || 'to' in record) return [record];
  return Object.entries(record).map(([from, to]) => ({
    from,
    ...(typeof to === 'string' ? { to } : {}),
  }));
}

interface TransTargetWriter {
  sourceAreaCode: string;
  sourceFieldCode: string;
  sourceFieldName: string;
  sourcePath: string;
  evidencePaths: string[];
}

function normalizeTransTarget(to: unknown, areaCode: string): string | undefined {
  const target = typeof to === 'string' ? to.trim() : '';
  if (!target) return undefined;
  return target.includes('.') ? target : areaCode ? `${areaCode}.${target}` : undefined;
}

function collectFieldTransSources(field: Record<string, unknown>, path: string) {
  const dataSource = asRecord(parseMaybeJson(field.dataSource).value);
  const extendConfig = asRecord(parseMaybeJson(field.extendConfig).value);
  const hasExtendedTabs = Array.isArray(extendConfig?.tabs);
  const tabs = hasExtendedTabs ? extendConfig?.tabs : parseMaybeJson(field.tabs).value;
  const tabsPath = hasExtendedTabs ? `${path}.extendConfig.tabs` : `${path}.tabs`;
  return [
    { value: field.trans, evidencePath: `${path}.trans` },
    { value: dataSource?.trans, evidencePath: `${path}.dataSource.trans` },
    { value: extendConfig?.trans, evidencePath: `${path}.extendConfig.trans` },
    ...(Array.isArray(tabs) ? tabs.map((tab: unknown, index: number) => ({
      value: asRecord(tab)?.trans,
      evidencePath: `${tabsPath}.${index}.trans`,
    })) : []),
  ];
}

function functionMetadataPaths(value: unknown, path = '', seen = new Set<unknown>()): string[] {
  if (!value || typeof value !== 'object' || seen.has(value)) return [];
  if (asRecord(value)?.__kind === 'function') return [path];
  seen.add(value);
  const paths = Object.entries(value).flatMap(([key, child]) => (
    functionMetadataPaths(child, path ? `${path}.${key}` : key, seen)
  ));
  seen.delete(value);
  return paths;
}

function addPassedResults(results: RuleEvaluation[], allTransVerified: boolean): RuleEvaluation[] {
  for (const ruleId of FIELD_RULE_IDS) {
    if (ruleId === 'FIELD_TRANS_SOURCE_MISSING' && !allTransVerified) continue;
    if (!results.some((result) => result.ruleId === ruleId)) {
      results.push(passed(ruleId, 'field-config', `${ruleId} 未发现问题`));
    }
  }
  if (!allTransVerified) {
    results.push(skipped('FIELD_TRANS_SOURCE_UNVERIFIED', 'field-config',
      '缺少可唯一关联到配置字段的完整接口结构摘要，无法核验部分或全部 trans 源字段'));
  }
  return results;
}

function networkEvidenceIndex(snapshot: BoeInspectionSnapshot) {
  const byOwner = new Map<string, { path: string; keys: Set<string>; evidencePaths: string[] }>();
  if (!snapshot.networkEvidence?.length) return byOwner;
  const paths = collectTemplateStaticEndpoints(snapshot);
  const ownerCounts = new Map<string, number>();
  for (const owners of paths.values()) for (const owner of owners) ownerCounts.set(owner.path, (ownerCounts.get(owner.path) ?? 0) + 1);
  const events = new Map<string, Array<{ index: number; event: NonNullable<BoeInspectionSnapshot['networkEvidence']>[number] }>>();
  snapshot.networkEvidence.forEach((event, index) => {
    const matches = events.get(event.urlPath) ?? [];
    matches.push({ event, index }); events.set(event.urlPath, matches);
  });
  for (const [path, owners] of paths) {
    const owner = owners.length === 1 ? owners[0] : undefined;
    if (!owner || ownerCounts.get(owner.path) !== 1) continue;
    const matches = events.get(path);
    if (!matches?.length || !matches.every(({ event }) => event.ok === true && !event.failureCategory && !event.keysTruncated
      && ['array', 'paged-list', 'object'].includes(event.responseShape ?? '') && event.responseRowKeys?.length)) continue;
    // 同路径的不同结构可能是另一种接口用途；不把不一致的样本合并成确定结论。
    const keys = new Set(matches[0]!.event.responseRowKeys);
    if (matches.some(({ event }) => event.responseRowKeys!.length !== keys.size || event.responseRowKeys!.some((key) => !keys.has(key)))) continue;
    byOwner.set(owner.path, { path, keys, evidencePaths: matches.slice(0, 5).map(({ index }) => `networkEvidence.${index}`) });
  }
  return byOwner;
}

function skipUnavailableRules(reason: string): RuleEvaluation[] {
  return [
    ...FIELD_RULE_IDS.map((ruleId) => skipped(ruleId, 'field-config', reason)),
    skipped(
      'FIELD_TRANS_SOURCE_UNVERIFIED',
      'field-config',
      'Snapshot 不包含可用的模板配置，无法确认 trans 是否遗漏源字段',
    ),
  ];
}

function evaluateColorSet(field: Record<string, unknown>, path: string, identity: string): RuleEvaluation[] {
  const results: RuleEvaluation[] = [];
  const configPath = `${path}.colorSet`;
  if (field.colorSet === undefined || field.colorSet === null || field.colorSet === ''
    || asRecord(field.colorSet)?.__kind === 'undefined') return results;
  const unavailable = (value: unknown) => {
    const kind = asRecord(value)?.__kind;
    return ['truncated', 'circular', 'unreadable'].includes(kind);
  };
  const skip = (evidencePath: string) => {
    for (const id of ['FIELD_COLOR_SET_INVALID', 'FIELD_COLOR_SET_VALUE_MISSING']) {
      results.push(skipped(id, 'field-config', `字段 ${identity} 的变色规则采集不完整，暂不判定`, [evidencePath]));
    }
  };
  if (unavailable(field.colorSet)) {
    skip(configPath);
    return results;
  }
  const parsed = parseMaybeJson(field.colorSet);
  if (parsed.error || !Array.isArray(parsed.value)) {
    return [issue('FIELD_COLOR_SET_INVALID', 'field-config', 'error',
      `字段 ${identity} 的 colorSet 必须是规则数组`, [configPath])];
  }
  parsed.value.forEach((value: unknown, index: number) => {
    const rulePath = `${configPath}.${index}`;
    if (unavailable(value)) {
      skip(rulePath);
      return;
    }
    const rule = asRecord(value);
    if (!rule) {
      results.push(issue('FIELD_COLOR_SET_INVALID', 'field-config', 'error',
        `字段 ${identity} 的第 ${index + 1} 条变色规则不是对象`, [rulePath]));
      return;
    }
    // BOE 3.7 / 4.2 的日期与金额范围允许缺省边界，不走 split 分支。
    if (['date', 'datetime', 'num', 'amount'].includes(String(field.fieldType))) return;
    const textField = ['label', 'text', 'textarea'].includes(String(field.fieldType));
    if (!textField && rule.operator !== 'in' && rule.operator !== 'notIn') return;
    const code = field.fieldType === 'table-search' ? field.labelCode : field.fieldCode;
    if (unavailable(code) || unavailable(rule.__truncated__)) {
      skip(rulePath);
      return;
    }
    if (typeof code !== 'string' || !code) {
      results.push(issue('FIELD_COLOR_SET_VALUE_MISSING', 'field-config', 'error',
        `字段 ${identity} 的变色规则缺少有效 labelCode`, [`${path}.labelCode`, rulePath]));
      return;
    }
    const condition = rule[code];
    if (unavailable(condition)) {
      skip(`${rulePath}.${code}`);
      return;
    }
    const missing = !Object.hasOwn(rule, code) || condition === null || condition === undefined
      || asRecord(condition)?.__kind === 'undefined';
    if (missing || typeof condition !== 'string') {
      results.push(issue(missing ? 'FIELD_COLOR_SET_VALUE_MISSING' : 'FIELD_COLOR_SET_INVALID',
        'field-config', 'error',
        `字段 ${identity} 的第 ${index + 1} 条变色规则${missing ? '缺少条件字段' : '条件字段不是字符串'} ${code}`,
        [`${rulePath}.${code}`, `${path}.${field.fieldType === 'table-search' ? 'labelCode' : 'fieldCode'}`],
        {
          reason: `BOE 3.7 / 4.2 在此分支读取 item[${JSON.stringify(code)}] 并调用 split('^')，该配置存在运行时报错风险。`,
          suggestion: `检查字段编码是否变更，并在变色规则中配置字符串类型的 ${code}；del 是设计器删除按钮占位，不能代替条件字段。`,
        }));
    }
  });
  return results;
}

export function evaluateFieldRules(snapshot: BoeInspectionSnapshot): RuleEvaluation[] {
  if (snapshot.meta.compatibility?.collection?.status === 'unavailable') {
    return skipUnavailableRules(
      '当前项目未提供可用的 bill template，字段规则暂不判定，避免将数据未加载误报为配置缺陷',
    );
  }
  const results: RuleEvaluation[] = [];
  const fields = collectFields(snapshot);
  const observedByOwner = networkEvidenceIndex(snapshot);
  let hasTrans = false;
  let allTransVerified = true;
  const warningRuleNames = snapshot.config.warningRuleNames;
  const warningRules = warningRuleNames === undefined ? undefined : new Set(warningRuleNames);
  const knownFields = new Set<string>();
  for (const { areaCode, fieldCode, field, path } of fields) {
    if (!areaCode || !fieldCode) continue;
    knownFields.add(`${areaCode}.${fieldCode}`);
    const dataSource = asRecord(parseMaybeJson(field.dataSource).value);
    for (const label of [field.labelCode, dataSource?.labelCode]) {
      const target = normalizeTransTarget(label, areaCode);
      if (target) knownFields.add(target);
    }
    // 展示值和回填值可由业务控件写入，不要求额外配置一个表单控件。
    for (const { value } of collectFieldTransSources(field, path)) {
      if (asRecord(parseMaybeJson(value).value)?.__kind) continue;
      for (const entry of transEntries(value) ?? []) {
        const target = normalizeTransTarget(entry.to, areaCode);
        if (target) knownFields.add(target);
      }
    }
  }
  const computeGraph = new Map<string, Set<string>>();
  const cascadeGraph = new Map<string, Set<string>>();
  const fieldPathsByIdentity = new Map<string, string[]>();
  const writersByTarget = new Map<string, Map<string, TransTargetWriter>>();

  const areas = new Map<string, string[]>();
  snapshot.config.template.forEach((value, index) => {
    const area = asRecord(value);
    if (typeof area?.areaCode !== 'string' || !area.areaCode) return;
    const paths = areas.get(area.areaCode) ?? [];
    paths.push(`config.template.${index}.areaCode`);
    areas.set(area.areaCode, paths);
  });
  for (const [code, paths] of areas) {
    if (paths.length > 1) results.push(issue(
      'AREA_DUPLICATE', 'field-config', 'error', `区域编码 ${code} 重复，共 ${paths.length} 个区域`, paths,
    ));
  }

  const duplicatesByField = new Map<string, typeof fields>();
  for (const item of fields) {
    const key = JSON.stringify([item.areaIndex, item.fieldCode]);
    const group = duplicatesByField.get(key) ?? [];
    group.push(item); duplicatesByField.set(key, group);
  }
  const statesByField = new Map<string, Map<number, FieldRuntimeState[]>>();
  for (const state of snapshot.config.fieldRuntimeStates ?? []) {
    if (state.rowIndex < 0 || state.rowIndex >= MAX_FIELD_RULE_ROWS) continue;
    const key = JSON.stringify([state.areaCode, state.fieldCode]);
    const rows = statesByField.get(key) ?? new Map<number, FieldRuntimeState[]>();
    const list = rows.get(state.rowIndex) ?? [];
    list.push(state);
    rows.set(state.rowIndex, list);
    statesByField.set(key, rows);
  }
  const runtimeStateAvailable = snapshot.meta.compatibility?.fieldRuntime !== 'unavailable';
  const pageStatus = snapshot.overview?.pageStatus ?? snapshot.meta.boeStatus;
  const isViewStatus = pageStatus === 'view' || pageStatus === 'print';

  for (const item of fields) {
    const { areaCode, fieldCode, field, path } = item;
    const areaHidden = booleanValue(item.area.currentShow) === false;
    const identity = `${areaCode}.${fieldCode}`;
    if (!fieldCode) {
      results.push(issue('FIELD_CODE_MISSING', 'field-config', 'error', '字段配置缺少 fieldCode', [path]));
      continue;
    }
    const identityPaths = fieldPathsByIdentity.get(identity) ?? [];
    identityPaths.push(path);
    fieldPathsByIdentity.set(identity, identityPaths);

    const addTransWriter = (target: string, evidencePath: string) => {
      const writers = writersByTarget.get(target) ?? new Map<string, TransTargetWriter>();
      // 同一逻辑字段的多个页签或同编码控件只计为一个来源。
      const writer = writers.get(identity) ?? {
        sourceAreaCode: areaCode,
        sourceFieldCode: fieldCode,
        sourceFieldName: String(field.fieldName || field.label || fieldCode),
        sourcePath: path,
        evidencePaths: [],
      };
      if (!writer.evidencePaths.includes(evidencePath)) writer.evidencePaths.push(evidencePath);
      writers.set(identity, writer);
      writersByTarget.set(target, writers);
    };
    const observed = observedByOwner.get(path);
    for (const { value, evidencePath } of collectFieldTransSources(field, path)) {
      if (hasNonEmptyStructuredConfig(value)) {
        hasTrans = true;
        const mappings = transEntries(value);
        // 页签可能有自己的数据源；不拿字段级接口的形状核验页签回填。
        const isFieldEndpoint = !evidencePath.includes('.tabs.');
        if (!observed || !isFieldEndpoint || !mappings?.length
          || !mappings.every(({ from }) => typeof from === 'string' && /^[A-Za-z_][\w$-]*$/.test(from))) allTransVerified = false;
        else {
          const missing = [...new Set(mappings.flatMap(({ from }) => from && !observed.keys.has(from) ? [from] : []))];
          if (missing.length) results.push(issue('FIELD_TRANS_SOURCE_MISSING', 'field-config', 'warning',
            `字段 ${identity} 的接口样本未包含 trans 源字段 ${missing.join('、')}`,
            [evidencePath, ...observed.evidencePaths], { actual: { urlPath: observed.path, missing },
              reason: '该静态接口唯一对应当前配置字段；这是本次采集样本，不代表接口在其他条件下的结果。',
              suggestion: '核对数据源返回键名与 trans 的 from 配置。',
            }));
        }
      }
      if (asRecord(value)?.__kind) continue;
      for (const entry of transEntries(value) ?? []) {
        const target = normalizeTransTarget(entry.to, areaCode);
        if (target && target !== identity) addTransWriter(target, evidencePath);
      }
    }

    results.push(...evaluateColorSet(field, path, identity));

    const duplicates = duplicatesByField.get(JSON.stringify([item.areaIndex, fieldCode]))!;
    const areaFieldStates = statesByField.get(JSON.stringify([areaCode, fieldCode]));
    if (duplicates.length > 1 && duplicates[0]?.path === path) {
      const visibilityStates = duplicates.map((duplicate, index) => {
        const dupRuntime = resolveFieldRuntimeState(
          areaFieldStates?.get(0),
          areaCode,
          fieldCode,
          0,
          duplicate.fieldIndex,
          index + 1,
          duplicates.length,
        );
        return inspectFieldVisibility(duplicate.field, dupRuntime, runtimeStateAvailable);
      });
      const explicitVisibleCount = visibilityStates.filter((state) => state.explicitVisible).length;
      const duplicateSeverity = explicitVisibleCount < 2 ? 'warning' : 'error';
      results.push(issue(
        'FIELD_DUPLICATE_IN_AREA',
        'field-config',
        duplicateSeverity,
        `区域 ${areaCode} 中字段 ${fieldCode} 重复`,
        duplicates.map(({ path: duplicatePath }) => `${duplicatePath}.fieldCode`),
        duplicateSeverity === 'warning'
          ? {
              reason: '同区域存在多个同编码字段，其中包含隐藏项或动态显隐条件（常见于一显一隐或条件互斥配置），请确认不会同时生效。',
            }
          : {},
      ));
    }

    const areaRows = getByPath(snapshot.runtime.rawBillData, areaCode);
    const hasAreaRows = Array.isArray(areaRows) && areaRows.length > 0;
    if (hasAreaRows) {
      const exists = areaRows.some((row) => asRecord(row) && Object.hasOwn(row, fieldCode));
      if (!exists) {
        results.push(issue(
          'FIELD_RUNTIME_PATH_MISSING',
          'field-config',
          'warning',
          `字段 ${identity} 在运行时数据中不存在`,
          [`${path}.fieldCode`, `runtime.rawBillData.${areaCode}`],
        ));
      }
    }

    for (const key of PARSEABLE_KEYS) {
      if (!(key in field) || field[key] === '' || field[key] === undefined) continue;
      const parsed = parseMaybeJson(field[key]);
      if (parsed.error) {
        const ruleId = DYNAMIC_KEYS.includes(key)
          ? 'FIELD_DYNAMIC_CONFIG_INVALID'
          : COMPUTE_KEYS.includes(key)
            ? 'FIELD_COMPUTE_CONFIG_INVALID'
            : key === 'trans'
              ? 'FIELD_TRANS_INVALID'
              : ['relateScheme', 'dataMappingConfig'].includes(key)
                ? 'FIELD_RELATION_CONFIG_INVALID'
                : 'FIELD_CONFIG_PARSE_ERROR';
        results.push(issue(
          ruleId,
          'field-config',
          'error',
          `字段 ${identity} 的 ${key} 配置不是有效 JSON`,
          [`${path}.${key}`],
          { actual: jsonValue(field[key]), reason: parsed.error },
        ));
      }
    }

    if (typeof field.warning === 'string' && field.warning !== '') {
      const warningPath = `${path}.warning`;
      if (!warningRules) {
        results.push(skipped(
          'FIELD_WARNING_RULE_MISSING',
          'field-config',
          `字段 ${identity} 的警告规则 ${field.warning} 未验证：未采集宿主 warning 规则表`,
          [warningPath],
        ));
      } else if (!warningRules.has(field.warning)) {
        results.push(issue(
          'FIELD_WARNING_RULE_MISSING',
          'field-config',
          'error',
          `字段 ${identity}（${String(field.fieldName ?? field.label ?? fieldCode)}）引用了不存在的警告规则 ${field.warning}`,
          [warningPath, 'config.warningRuleNames'],
          {
            actual: field.warning,
            expected: [...warningRules],
            reason: '字段 warning 必须引用宿主项目已注册的警告规则；字段编码本身不代表规则已注册。',
            suggestion: `检查 ${identity} 的 warning 配置，改为项目已注册的规则名；不需要警告时清空该配置。`,
          },
        ));
      }
    }

    const duplicateOrdinal = duplicates.findIndex((duplicate) => duplicate.fieldIndex === item.fieldIndex) + 1;
    const errors = new Map<number, string>();
    const hiddenRows: number[] = [];
    const readonlyEmptyRows: number[] = [];
    const mismatches = new Map<number, string>();
    const expectedType = expectedRuntimeType(field.fieldType);
    const rowCount = hasAreaRows ? Math.min(areaRows.length, MAX_FIELD_RULE_ROWS) : 1;
    const extended = asRecord(parseMaybeJson(field.extendConfig).value);
    const hasDynamicEdit = [field.edit, field.formEdit, extended?.edit, extended?.formEdit].some(hasDynamicShowRule);
    const hasDynamicRequired = [field.requireSet, field.formRequire, extended?.requireSet, extended?.formRequire].some(hasDynamicShowRule);
    const firstVisibility = inspectFieldVisibility(field, undefined, runtimeStateAvailable);
    const laterVisibility = inspectFieldVisibility(field, undefined, runtimeStateAvailable, false);
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
      const runtimeState = resolveFieldRuntimeState(
        areaFieldStates?.get(rowIndex), areaCode, fieldCode, rowIndex, item.fieldIndex, duplicateOrdinal || 1, duplicates.length,
      );
      if (runtimeState?.evaluationError) errors.set(rowIndex, runtimeState.evaluationError);
      const first = rowIndex === 0;
      const required = isViewStatus ? false : runtimeState?.required ?? (runtimeStateAvailable && (first || !hasDynamicRequired)
        ? (first ? booleanValue(field._requireFlag) : undefined) ?? booleanValue(field.require) ?? booleanValue(field.required)
        : undefined);
      const fallbackVisibility = first ? firstVisibility : laterVisibility;
      const visible = runtimeState?.visible ?? fallbackVisibility.visible;
      const hasDynamicCondition = fallbackVisibility.hasDynamicCondition;
      const editable = runtimeState?.editable ?? (runtimeStateAvailable && (first || !hasDynamicEdit)
        ? (first ? booleanValue(field._editFlag) ?? booleanValue(field.currentEdit) : undefined) ?? booleanValue(field.editable) ?? booleanValue(field.isEdit)
        : undefined);
      const currentValue = runtimeState?.value ?? fieldValue(snapshot, areaCode, fieldCode, rowIndex);
      const row = asRecord(hasAreaRows ? areaRows[rowIndex] : undefined);
      const valueKind = asRecord(currentValue)?.__kind;
      const valueUnavailable = (valueKind !== undefined && valueKind !== 'undefined' && SERIALIZED_VALUE_KINDS.has(valueKind))
        || (runtimeState?.value == null && Boolean(row?.__kind || (row?.__truncated__ && !Object.hasOwn(row, fieldCode))));
      if (!isViewStatus && !areaHidden && required === true && visible === false && hasDynamicCondition) hiddenRows.push(rowIndex);
      // 空区域的占位行不参与提交必填校验；截断的值不能当作空值。
      if (!isViewStatus && !areaHidden && hasAreaRows && required === true && visible === true && editable === false
        && !valueUnavailable && isEmpty(currentValue) && isEmpty(field.defaultValue)) readonlyEmptyRows.push(rowIndex);
      if (expectedType && !valueUnavailable && !isEmpty(currentValue) && actualType(currentValue) !== expectedType) {
        mismatches.set(rowIndex, actualType(currentValue));
      }
    }
    const rowPaths = (rows: number[]) => rows.slice(0, 5).map((rowIndex) => `runtime.rawBillData.${areaCode}.${rowIndex}.${fieldCode}`);
    const hasRowContext = (rows: number[]) => rows.length > 1 || rows[0] !== 0;
    const rowSuffix = (rows: number[]) => hasRowContext(rows) ? `（第 ${rows.map((rowIndex) => rowIndex + 1).join('、')} 行）` : '';
    if (errors.size) {
      const rows = [...errors.keys()];
      const reason = hasRowContext(rows)
        ? rows.slice(0, 5).map((rowIndex) => `第 ${rowIndex + 1} 行：${errors.get(rowIndex)}`).join('；')
        : errors.get(0)!;
      results.push(issue('FIELD_DYNAMIC_CONFIG_INVALID', 'field-config', 'warning',
        `字段 ${identity} 的动态配置计算失败${rowSuffix(rows)}`,
        hasRowContext(rows) ? [path, 'config.fieldRuntimeStates', ...rowPaths(rows)] : ['config.fieldRuntimeStates'], { reason }));
    }
    if (hiddenRows.length) {
      results.push(issue('FIELD_REQUIRED_HIDDEN', 'field-config', 'info',
        `动态显隐字段 ${identity} 当前隐藏，前端提交校验已跳过必填${rowSuffix(hiddenRows)}`,
        [path, ...rowPaths(hiddenRows)], {
          reason: '按 BOE 前端逻辑（billValid#requiredValidate 与 areaRow#initRules），隐藏字段不参与前端必填校验；仅当动态显隐条件满足、字段变为显示且值仍为空时才会触发必填拦截。',
          suggestion: '确认该字段动态显示后可由用户填写或由公式/联动自动带出；若无需必填，请取消必填或改用动态必填(requireSet)。',
        }));
    }
    if (readonlyEmptyRows.length) {
      results.push(issue('FIELD_REQUIRED_READONLY_EMPTY', 'field-config', 'error',
        `必填字段 ${identity} 不可编辑且没有值${rowSuffix(readonlyEmptyRows)}`,
        [path, ...rowPaths(readonlyEmptyRows)], {
          reason: '当前字段在界面可见、必填且只读，同时当前行数据为空（非 0）；按 BOE 前端校验逻辑（billValid#requiredValidate），以当前状态提交或审批保存会直接触发必填拦截。',
        }));
    }
    if (mismatches.size && expectedType) {
      const rows = [...mismatches.keys()];
      results.push(issue('FIELD_RUNTIME_TYPE_MISMATCH', 'field-config', 'warning',
        `字段 ${identity} 的运行时值类型与控件类型不一致${rowSuffix(rows)}`,
        [`${path}.fieldType`, ...rowPaths(rows)], { expected: expectedType, actual: mismatches.get(rows[0]!)! }));
    }

    for (const key of DYNAMIC_KEYS) {
      if (!field[key]) continue;
      for (const reference of extractReferenceTokens(field[key], areaCode)) {
        if (!knownFields.has(reference)) {
          results.push(issue(
            'FIELD_DYNAMIC_REFERENCE_MISSING',
            'field-config',
            'error',
            `字段 ${identity} 的动态配置引用了不存在的字段 ${reference}`,
            [`${path}.${key}`],
          ));
        }
      }
    }

    for (const key of COMPUTE_KEYS) {
      if (!field[key]) continue;
      const dependencies = new Set(extractReferenceTokens(field[key], areaCode));
      computeGraph.set(identity, dependencies);
      for (const reference of dependencies) {
        if (!knownFields.has(reference)) {
          results.push(issue(
            'FIELD_COMPUTE_REFERENCE_MISSING',
            'field-config',
            'error',
            `字段 ${identity} 的计算配置引用了不存在的字段 ${reference}`,
            [`${path}.${key}`],
          ));
        }
      }
    }

    const dataSourceType = field.dataSourceType;
    const hasDataSource = !isEmpty(dataSourceType) || !isEmpty(field.service) || !isEmpty(field.requestUrl);
    const hasConfiguredDataSource = [
      field.lovKey,
      field.config,
      field.staticConfig,
      field.requestUrl,
      field.service,
      field.dataSource,
      field.dataSourceId,
      field.ajax,
      field.tabs,
      field.fastCode,
      field.applyBoeConfig,
      field.contractConfig,
      field.mainDataConfig,
    ].some(hasConfiguredValue) || hasNonEmptyStructuredConfig(field.extendConfig);
    // select 从 options、ajax 或 fastCode 获取选项，不要求提供 LOV 配置。
    if (field.fieldType !== 'select' && hasDataSource && !hasConfiguredDataSource) {
      results.push(issue(
        'FIELD_DATASOURCE_INCOMPLETE',
        'field-config',
        'warning',
        `字段 ${identity} 配置了数据源类型 ${String(dataSourceType)}，但快照中未发现数据源配置`,
        ['dataSourceType', 'lovKey', 'config', 'staticConfig', 'requestUrl', 'service'].map((key) => `${path}.${key}`),
        {
          reason: '当前字段未配置非空 lovKey，且 config、staticConfig、requestUrl、service 均为空。请检查该字段的数据源设置；若选项由组件默认值或运行时逻辑提供，需结合实际选项加载情况确认，不能仅据此认定数据源失效。',
          actual: jsonValue(dataSourceType),
        },
      ));
    }
    if (['multi-table', 'table'].includes(String(field.fieldType)) && !field.rowKey) {
      const evidencePaths = [`${path}.rowKey`, `${path}.fieldCode`, `${path}.fieldType`];
      if (!observed) results.push(skipped('FIELD_ROW_KEY_MISSING', 'field-config',
        `字段 ${identity} 未显式配置 rowKey，BOE 默认使用 fieldCode（${fieldCode}）；缺少可核验的接口行字段摘要`, evidencePaths));
      else if (!observed.keys.has(fieldCode)) results.push(issue('FIELD_ROW_KEY_MISSING', 'field-config', 'warning',
        `字段 ${identity} 的接口样本未包含默认行主键 ${fieldCode}`,
        [...evidencePaths, ...observed.evidencePaths], { actual: observed.path, expected: fieldCode,
          reason: '本次观察到的返回记录未提供默认行主键，不能据此判断所有服务响应。',
          suggestion: '确认接口返回的唯一行主键，并按需显式配置 rowKey。',
        }));
    }
    for (const key of ['config', 'staticConfig']) {
      const parsed = parseMaybeJson(field[key]);
      if (field[key] && parsed.error) {
        results.push(issue(
          'FIELD_DATASOURCE_CONFIG_INVALID',
          'field-config',
          'error',
          `字段 ${identity} 的 ${key} 数据源配置无效`,
          [`${path}.${key}`],
          { reason: parsed.error },
        ));
      }
    }

    if (field.trans) {
      const entries = transEntries(field.trans);
      if (!entries) {
        results.push(issue('FIELD_TRANS_INVALID', 'field-config', 'error', `字段 ${identity} 的 trans 格式无法识别`, [`${path}.trans`]));
      } else {
        const targets = new Map<string, number>();
        for (const entry of entries) {
          if (!entry.to) {
            results.push(issue('FIELD_TRANS_TARGET_MISSING', 'field-config', 'error', `字段 ${identity} 的 trans 条目缺少 to`, [`${path}.trans`]));
            continue;
          }
          targets.set(entry.to, (targets.get(entry.to) ?? 0) + 1);
        }
        for (const [target, count] of targets) {
          if (count > 1) {
            results.push(issue('FIELD_TRANS_TARGET_CONFLICT', 'field-config', 'warning', `字段 ${identity} 有 ${count} 个 trans 源写入 ${target}`, [`${path}.trans`]));
          }
        }
      }
    }

    for (const [key, ruleId] of [['prev', 'FIELD_PREV_REFERENCE_MISSING'], ['nextField', 'FIELD_NEXT_REFERENCE_MISSING']] as const) {
      if (!field[key]) continue;
      for (const reference of extractReferenceTokens(field[key], areaCode)) {
        if (!knownFields.has(reference)) {
          results.push(issue(ruleId, 'field-config', 'error', `字段 ${identity} 的 ${key} 引用了不存在的字段 ${reference}`, [`${path}.${key}`]));
        }
      }
    }

    const cascadeDependencies = new Set<string>();
    if (field.prevField) {
      const reference = String(field.prevField).includes('.') ? String(field.prevField) : `${areaCode}.${field.prevField}`;
      cascadeDependencies.add(reference);
    }
    for (const reference of extractReferenceTokens(field.prev, areaCode)) cascadeDependencies.add(reference);
    if (cascadeDependencies.size > 0) cascadeGraph.set(identity, cascadeDependencies);

    if (booleanValue(field.isCascade) === true && ![
      field.prevField,
      field.prev,
      field.beforeFieldRelation,
      field.dataMappingSchemeId,
      field.relateScheme,
    ].some(hasConfiguredValue)) {
      results.push(issue('FIELD_RELATION_CONFIG_INVALID', 'field-config', 'warning', `级联字段 ${identity} 缺少上级字段配置`, [path]));
    }

    const defaultValue = field.defaultValue ?? field.default;
    const defaultExpectedType = expectedRuntimeType(field.fieldType);
    const validNumericString = defaultExpectedType === 'number'
      && typeof defaultValue === 'string'
      && defaultValue.trim() !== ''
      && Number.isFinite(Number(defaultValue));
    if (defaultExpectedType && !isEmpty(defaultValue) && !validNumericString && actualType(defaultValue) !== defaultExpectedType) {
      results.push(issue(
        'FIELD_DEFAULT_TYPE_MISMATCH',
        'field-config',
        'warning',
        `字段 ${identity} 的默认值类型与控件类型不一致`,
        [`${path}.defaultValue`, `${path}.fieldType`],
        { expected: defaultExpectedType, actual: actualType(defaultValue) },
      ));
    }

    if (String(field.linkType ?? '') === '1') {
      const parsedRuleConfig = parseMaybeJson(field.linkRuleConfig);
      const ruleObj = parsedRuleConfig.error ? undefined : asRecord(parsedRuleConfig.value);
      if (!hasConfiguredValue(ruleObj?.code)) {
        results.push(issue(
          'FIELD_LINK_CONFIG_INCOMPLETE',
          'field-config',
          'warning',
          `字段 ${identity} 启用了外链模式（linkType=1）但缺少有效的 linkRuleConfig.code`,
          [`${path}.linkType`, `${path}.linkRuleConfig`],
          {
            reason: '按 BOE 前端逻辑（link.js#handlerLink），linkType 为 "1" 时读取 JSON.parse(field.linkRuleConfig).code 作为跳转链接；缺少或损坏会导致点击链接无法跳转。',
          },
        ));
      }
    } else {
      const linkRecord = asRecord(field.link);
      const linkEnabled = booleanValue(field.link) === true || linkRecord !== undefined;
      const hasLinkTarget = [
        field.linkUrl,
        linkRecord?.url,
        linkRecord?.href,
        field.linkType,
        field.linkParams,
      ].some(hasConfiguredValue);
      if (linkEnabled && !hasLinkTarget) {
        results.push(issue(
          'FIELD_LINK_CONFIG_INCOMPLETE',
          'field-config',
          'warning',
          `字段 ${identity} 启用了链接但缺少 URL`,
          [`${path}.link`],
          {
            reason: '按 BOE 前端逻辑（link.js#handlerLink），field.link 应为 URL 模板字符串（执行 url.replace）；非字符串布尔值无法生成有效跳转地址。',
          },
        ));
      }
    }
    const firstState = resolveFieldRuntimeState(areaFieldStates?.get(0), areaCode, fieldCode, 0, item.fieldIndex, duplicateOrdinal || 1, duplicates.length);
    const importVisible = firstState?.visible ?? firstVisibility.visible;
    const importEditable = firstState?.editable ?? (runtimeStateAvailable
      ? booleanValue(field._editFlag) ?? booleanValue(field.currentEdit) ?? booleanValue(field.editable) ?? booleanValue(field.isEdit)
      : undefined);
    if (booleanValue(field.import) === true && (importVisible === false || importEditable === false)) {
      results.push(issue('FIELD_IMPORT_CONFIG_CONFLICT', 'field-config', 'warning', `字段 ${identity} 可导入但当前隐藏或不可编辑`, [`${path}.import`]));
    }
    const functionPaths = functionMetadataPaths(field);
    if (functionPaths.length > 0) {
      results.push(issue(
        'FIELD_FUNCTION_UNINSPECTABLE',
        'field-config',
        'info',
        `字段 ${identity} 的 ${functionPaths.join('、')} 包含函数，执行结果尚未验证`,
        functionPaths.map((functionPath) => `${path}.${functionPath}`),
        {
          reason: '快照仅保留函数名称和参数个数，不包含函数实现或执行结果。此提示不表示配置有误；请在业务页面触发对应操作，检查实际结果。Inspector 不会主动执行这些函数。',
          suggestion: '查看证据路径对应的函数配置，并在业务页面验证其实际行为。',
        },
      ));
    }
  }

  for (const [target, writersBySource] of writersByTarget) {
    if (writersBySource.size < 2) continue;
    const writers = [...writersBySource.values()];
    const sources = writers.map((writer) => ({
      areaCode: writer.sourceAreaCode,
      fieldCode: writer.sourceFieldCode,
      fieldName: writer.sourceFieldName,
      path: writer.sourcePath,
      evidencePaths: writer.evidencePaths,
    }));
    const sourceLabels = sources.map(({ areaCode, fieldCode }) => `${areaCode}.${fieldCode}`);
    results.push(issue(
      'FIELD_TRANS_MULTI_SOURCE_CONFLICT', 'field-config', 'warning',
      `目标字段 ${target} 被 ${sources.length} 个字段的数据源 trans 写入（${sourceLabels.join('、')}）`,
      [...new Set([...(fieldPathsByIdentity.get(target) ?? []), ...sources.flatMap(({ evidencePaths }) => evidencePaths)])],
      {
        actual: { target, sources },
        reason: '当前单据内多个字段的数据源 trans 可写入同一目标字段；若多个写入源先后触发，后写入的值可能覆盖先写入的值。',
        suggestion: '核对各来源字段的数据源转换(trans)，确认覆盖顺序是否符合预期；如非预期，请移除多余目标映射。',
      },
    ));
  }

  const cycleEvidencePaths = (cycle: string[]) => {
    const paths = [...new Set(cycle.flatMap((node) => fieldPathsByIdentity.get(node) ?? []))];
    return paths.length > 0 ? paths : ['config.template'];
  };

  const computeCycle = hasCycle(computeGraph);
  if (computeCycle) {
    results.push(issue('FIELD_COMPUTE_CYCLE', 'field-config', 'error', `计算字段存在循环依赖：${computeCycle.join(' → ')}`, cycleEvidencePaths(computeCycle)));
  }
  const cascadeCycle = hasCycle(cascadeGraph);
  if (cascadeCycle) {
    results.push(issue('FIELD_CASCADE_CYCLE', 'field-config', 'error', `级联字段存在循环依赖：${cascadeCycle.join(' → ')}`, cycleEvidencePaths(cascadeCycle)));
  }

  return addPassedResults(results, hasTrans && allTransVerified);
}
