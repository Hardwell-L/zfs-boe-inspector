import type { BoeInspectionSnapshot } from '@zfs-boe-inspector/shared-types';
import { asRecord, extractFieldReferences as references, normalizeFieldReference as reference, parseStructuredJson } from './templateUtils';

const labels = {
  calculate: '计算公式', computed: '计算表达式', 'dynamic-show': '动态显示', 'dynamic-edit': '动态编辑',
  'dynamic-require': '动态必填', prev: '前置依赖', next: '后置联动', trans: '数据源回填',
  'apply-boe': '关联申请', validation: '单据校验',
} as const;

export type LineageRelationKind = keyof typeof labels;
export interface LineageEdge {
  kind: LineageRelationKind;
  kindLabel: string;
  direction: 'upstream' | 'downstream';
  peerKey: string;
  peerAreaCode?: string;
  peerAreaName?: string;
  peerFieldCode?: string;
  peerFieldName?: string;
  detail?: string;
  exists: boolean;
  evidencePath: string;
}
export interface FieldLineage {
  identity: string;
  upstream: LineageEdge[];
  downstream: LineageEdge[];
}

const parsed = (value: unknown) => parseStructuredJson(value).value;
function mappedTargets(value: unknown): Array<{ target: unknown; index?: string }> {
  const data = parsed(value);
  if (Array.isArray(data)) return data.map((entry, index) => ({ target: asRecord(entry)?.to, index: String(index) }));
  const record = asRecord(data);
  if (!record || record.__kind) return [];
  return Object.hasOwn(record, 'to') || Object.hasOwn(record, 'from') ? [{ target: record.to }]
    : Object.entries(record).map(([index, target]) => ({ target, index }));
}

export function fieldDataSourceTransTargets(config: Record<string, unknown>) {
  const dataSource = asRecord(parsed(config.dataSource));
  const extend = asRecord(parsed(config.extendConfig));
  const sources: Array<[unknown, string]> = [[config.trans, 'trans'], [dataSource?.trans, 'dataSource.trans'], [extend?.trans, 'extendConfig.trans']];
  for (const [input, key] of [[config.tabs, 'tabs'], [extend?.tabs, 'extendConfig.tabs'], [dataSource?.tabs, 'dataSource.tabs']] as const) {
    const tabs = parsed(input);
    if (Array.isArray(tabs)) tabs.forEach((tab, index) => sources.push([asRecord(tab)?.trans, `${key}.${index}.trans`]));
  }
  return sources.flatMap(([input, key]) => mappedTargets(input).map(({ target, index }) => ({
    target, key: index === undefined ? key : `${key}.${index}`,
  })));
}

function applyMappings(value: unknown, path: string, add: (target: string, path: string, detail: string) => void) {
  const node = parsed(value);
  if (Array.isArray(node)) { node.forEach((item, index) => applyMappings(item, `${path}.${index}`, add)); return; }
  const record = asRecord(node);
  if (!record || record.__kind) return;
  for (const [key, value] of Object.entries(record)) {
    const keyPath = `${path}.${key}`;
    if (key !== 'applyBoeConfig') {
      if (typeof value === 'object' || ['dataSource', 'extendConfig', 'tabs'].includes(key)) applyMappings(value, keyPath, add);
      continue;
    }
    const mappings = parsed(asRecord(parsed(value))?.dataTrans);
    if (!Array.isArray(mappings)) continue;
    mappings.forEach((value, i) => {
      const outer = asRecord(value);
      if (!outer) return;
      const children = Array.isArray(outer.assignData) ? outer.assignData as unknown[] : [outer];
      children.forEach((child, j) => {
        const item = asRecord(child);
        const area = item?.toAreaCode ?? outer.assignArea;
        const code = item?.toFieldCode ?? item?.to;
        if (typeof area !== 'string' || !area || typeof code !== 'string' || !code) return;
        const fromArea = item?.fromAreaCode;
        const fromField = item?.fromFieldCode ?? item?.from;
        const source = typeof fromArea === 'string' && typeof fromField === 'string' ? `${fromArea}.${fromField}` : '源字段未配置';
        add(`${area}.${code}`, `${keyPath}.dataTrans.${i}${children[0] === outer ? '' : `.assignData.${j}`}`, source);
      });
    });
  }
}

const emptyLineage = (identity: string): FieldLineage => ({ identity, upstream: [], downstream: [] });

export function buildFieldLineageIndex(snapshot: BoeInspectionSnapshot): Map<string, FieldLineage> {
  const results = new Map<string, FieldLineage>();
  const known = new Map<string, { areaCode: string; areaName: string; fieldCode: string; fieldName: string }>();
  const areaNames = new Map<string, string>();
  const aliasToCanonical = new Map<string, string>();
  const fields: Array<{ area: string; identity: string; config: Record<string, unknown>; path: string }> = [];
  const validations: Array<{ rules: unknown[]; path: string; areaName: string }> = [];
  snapshot.config.template.forEach((item, areaIndex) => {
    const area = asRecord(item);
    if (!area || typeof area.areaCode !== 'string' || !area.areaCode) return;
    const areaCode = area.areaCode;
    const areaName = String(area.areaName ?? area.areaLabel ?? areaCode);
    if (!areaNames.has(areaCode)) areaNames.set(areaCode, areaName);
    const path = `config.template.${areaIndex}`;
    if (areaCode === 'boeHeader') {
      const rules = parsed(area.validateRules);
      if (Array.isArray(rules)) validations.push({ rules, path: `${path}.validateRules`, areaName });
    }
    if (!Array.isArray(area.areaFields)) return;
    area.areaFields.forEach((value: unknown, index: number) => {
      const config = asRecord(value);
      const fieldCode = config?.fieldCode ?? config?.code;
      if (!config || typeof fieldCode !== 'string' || !fieldCode) return;
      const identity = `${areaCode}.${fieldCode}`;
      if (!known.has(identity)) {
        known.set(identity, { areaCode, areaName, fieldCode, fieldName: String(config.fieldName ?? config.label ?? fieldCode) });
        results.set(identity, emptyLineage(identity));
      }
      fields.push({ area: areaCode, identity, config, path: `${path}.areaFields.${index}` });
    });
  });

  const registerDataField = (key: string, name: string) => {
    const dot = key.lastIndexOf('.');
    const areaCode = key.slice(0, dot);
    known.set(key, { areaCode, areaName: areaNames.get(areaCode) ?? areaCode, fieldCode: key.slice(dot + 1), fieldName: name });
  };
  for (const { area, identity, config } of fields) {
    const dataSource = asRecord(parsed(config.dataSource));
    for (const value of [config.labelCode, dataSource?.labelCode]) {
      const label = reference(value, area, true);
      if (!label || known.has(label)) continue;
      registerDataField(label, known.get(identity)!.fieldName);
      aliasToCanonical.set(label, identity);
    }
  }
  for (const { area, identity, config } of fields) {
    for (const { target } of fieldDataSourceTransTargets(config)) {
      const key = reference(target, area, true);
      if (key && !known.has(key)) registerDataField(key, `${known.get(identity)!.fieldName}（数据源回填）`);
    }
  }

  const seen = new Map<LineageEdge[], Set<string>>();
  const push = (owner: string, edge: LineageEdge) => {
    const entries = results.get(aliasToCanonical.get(owner) ?? owner)?.[edge.direction];
    if (!entries) return;
    const keys = seen.get(entries) ?? new Set<string>();
    const key = JSON.stringify([edge.kind, edge.peerKey, edge.detail ?? '']);
    if (keys.has(key)) return;
    keys.add(key); seen.set(entries, keys); entries.push(edge);
  };
  const link = (source: string, target: string, kind: LineageRelationKind, evidencePath: string, detail?: string) => {
    if ((aliasToCanonical.get(source) ?? source) === (aliasToCanonical.get(target) ?? target)) return;
    const add = (owner: string, peerKey: string, direction: LineageEdge['direction']) => {
      const peer = known.get(peerKey);
      const dot = peerKey.lastIndexOf('.');
      push(owner, { kind, kindLabel: labels[kind], direction, peerKey, exists: Boolean(peer), evidencePath,
        peerAreaCode: peer?.areaCode ?? peerKey.slice(0, dot), peerFieldCode: peer?.fieldCode ?? peerKey.slice(dot + 1),
        ...(peer ? { peerAreaName: peer.areaName, peerFieldName: peer.fieldName } : {}),
        ...(detail === undefined ? {} : { detail }),
      });
    };
    add(target, source, 'upstream'); add(source, target, 'downstream');
  };

  for (const { area, identity, config, path } of fields) {
    const dataSource = asRecord(parsed(config.dataSource));
    const extend = asRecord(parsed(config.extendConfig));
    for (const key of ['calculate', 'computed'] as const) {
      for (const ref of references(config[key], area)) link(ref, identity, key, `${path}.${key}`);
    }
    for (const [kind, keys] of [
      ['dynamic-show', ['show', 'formShow']], ['dynamic-edit', ['edit', 'formEdit']], ['dynamic-require', ['requireSet', 'formRequire']],
    ] as const) {
      for (const key of keys) {
        for (const ref of references(config[key], area)) link(ref, identity, kind, `${path}.${key}`);
        for (const ref of references(extend?.[key], area)) link(ref, identity, kind, `${path}.extendConfig.${key}`);
      }
    }
    for (const [input, key] of [[config.prev, 'prev'], [config.prevField, 'prevField'], [dataSource?.prev, 'dataSource.prev']] as const) {
      for (const ref of references(input, area, { acceptBare: true })) link(ref, identity, 'prev', `${path}.${key}`);
    }
    for (const ref of references(config.nextField, area, { acceptBare: true })) link(identity, ref, 'next', `${path}.nextField`);
    for (const { target, key } of fieldDataSourceTransTargets(config)) {
      const ref = reference(target, area, true);
      if (ref) link(identity, ref, 'trans', `${path}.${key}`);
    }
    applyMappings(config, path, (target, path, detail) => link(identity, target, 'apply-boe', path, detail));
  }
  for (const { rules, path, areaName } of validations) {
    rules.forEach((value, i) => {
      const rule = asRecord(value);
      if (!rule) return;
      const title = parsed(rule.remindTitle ?? rule.title);
      const detail = typeof title === 'string' && title.trim() ? title : String(asRecord(title)?.content || `校验规则 ${i + 1}`);
      for (const key of ['triggerCondition', 'checkContent'] as const) {
        for (const field of references(rule[key], 'boeHeader')) push(field, { kind: 'validation', kindLabel: labels.validation,
          direction: 'downstream', peerKey: `validation:${i}`, peerAreaCode: 'boeHeader', peerAreaName: areaName,
          detail, exists: true, evidencePath: `${path}.${i}.${key}`,
        });
      }
    });
  }
  return results;
}

export function getFieldLineage(snapshot: BoeInspectionSnapshot, areaCode: string, fieldCode: string): FieldLineage {
  const identity = `${areaCode}.${fieldCode}`;
  return buildFieldLineageIndex(snapshot).get(identity) ?? emptyLineage(identity);
}
