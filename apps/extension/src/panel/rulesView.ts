import type { RuleDiagnosticEntry, RuleDiagnosticModel, RuleDiagnostics } from '@zfs-boe-inspector/core';
import type { BoeInspectionSnapshot, FieldSelection, InspectionSelection } from '@zfs-boe-inspector/shared-types';
import { displayValue, fieldAreas } from './inspectionView';

export const ruleCategories = {
  'validation-rule': '校验规则', 'calculation-rule': '计算公式', 'dynamic-rule': '动态条件', 'apply-boe': '关联申请',
} satisfies Record<RuleDiagnosticEntry['category'], string>;
const states = { issue: '异常', ok: '已观测', unverified: '静态解析' } as const;
export type RuleCategoryFilter = '' | RuleDiagnosticEntry['category'];
export type RuleStateFilter = '' | RuleDiagnosticEntry['state'];
export interface PresentedRuleItem {
  id: string;
  key: string;
  category: RuleDiagnosticEntry['category'];
  categoryLabel: string;
  state: RuleDiagnosticEntry['state'];
  stateLabel: string;
  title: string;
  detail: string;
  areaCode: string;
  areaName: string;
  fieldCode: string;
  fieldName: string;
  rowIndex: number;
  rowCount: number;
  dependencies: Array<{ reference: string; label: string; summary: string; selection?: FieldSelection }>;
  selection?: FieldSelection;
  configAreaCode?: string;
  aiSelection?: InspectionSelection;
  entry: RuleDiagnosticEntry;
  search: string;
}

function shortValue(value: unknown): string {
  const text = displayValue(value);
  return text.length > 100 ? `${text.slice(0, 100)}…` : text;
}

export function buildRulesList(snapshot: BoeInspectionSnapshot, diagnostics: RuleDiagnostics): PresentedRuleItem[] {
  const areas = fieldAreas(snapshot);
  const byCode = new Map(areas.map((area) => [area.areaCode, area]));
  const fields = new Map<string, typeof areas[number]['fields']>();
  for (const area of areas) {
    for (const field of area.fields) {
      const key = JSON.stringify([area.areaCode, field.fieldCode]);
      const options = fields.get(key) ?? [];
      options.push(field); fields.set(key, options);
    }
  }
  const selectField = (areaCode: string, fieldCode: string, rowIndex: number, fieldIndex?: number): FieldSelection | undefined => {
    const choices = fields.get(JSON.stringify([areaCode, fieldCode])) ?? [];
    const field = fieldIndex === undefined ? (choices.length === 1 ? choices[0] : undefined) : choices.find((item) => item.fieldIndex === fieldIndex);
    return field ? { areaCode, fieldCode, rowIndex, fieldIndex: field.fieldIndex } : undefined;
  };
  const groups = new Map<string, { entry: RuleDiagnosticEntry; rows: Set<number> }>();
  const models: RuleDiagnosticModel[] = [diagnostics.validation, diagnostics.calculation, diagnostics.dynamic, diagnostics.applyBoe];
  for (const model of models) {
    for (const entry of model.entries) {
      const configPath = entry.evidencePaths.find((path) => path.startsWith('config.template.')) ?? '';
      const aggregate = (entry.category === 'calculation-rule' || entry.category === 'dynamic-rule') && entry.rowIndex !== undefined;
      const key = aggregate ? JSON.stringify([entry.category, entry.areaCode, entry.fieldCode, entry.id, configPath]) : `${entry.category}:${groups.size}`;
      const group = groups.get(key) ?? { entry, rows: new Set<number>() };
      if (entry.rowIndex !== undefined) group.rows.add(entry.rowIndex);
      if (group.entry.state !== 'issue' && (entry.state === 'issue' || entry.rowIndex === 0)) group.entry = entry;
      groups.set(key, group);
    }
  }
  return [...groups].map(([key, { entry, rows }]) => {
    const areaCode = entry.areaCode ?? '';
    const fieldCode = entry.fieldCode ?? '';
    const rowIndex = entry.rowIndex ?? 0;
    const ownerPath = entry.evidencePaths.map((path) => /^config\.template\.(\d+)\.areaFields\.(\d+)(?:\.|$)/.exec(path))
      .find((match) => match && areas[Number(match[1])]?.areaCode === areaCode && areas[Number(match[1])]?.fields[Number(match[2])]?.fieldCode === fieldCode);
    const selection = selectField(areaCode, fieldCode, rowIndex, ownerPath ? Number(ownerPath[2]) : undefined);
    const dependencies: PresentedRuleItem['dependencies'] = (entry.dependencyDetails ?? []).map((item) => {
      const first = item.values[0];
      const target = first ? selectField(item.areaCode, item.fieldCode, first.rowIndex) : undefined;
      const represented = item.values.length + item.omittedRows;
      const sample = first ? (first.status === 'value' ? shortValue(first.description ?? first.value)
        : { missing: '字段无值', unavailable: '未采集', truncated: '已截断' }[first.status]) : '未采集';
      return { reference: item.reference, label: `${item.areaName} · ${item.fieldName}`,
        summary: represented > 1 ? `${sample}（首个候选 / ${represented} 行）` : sample, ...(target ? { selection: target } : {}) };
    });
    const configAreaCode = entry.category === 'validation-rule' && byCode.has('boeHeader') ? 'boeHeader'
      : !selection && byCode.has(areaCode) ? areaCode : undefined;
    const areaName = byCode.get(areaCode)?.areaName ?? entry.areaName ?? areaCode;
    const fieldName = entry.fieldName ?? fieldCode;
    const title = rows.size > 1 ? entry.summary.replace(/ · 第 \d+ 行$/, '') : entry.summary;
    const aiSelection: InspectionSelection | undefined = selection ? { kind: 'field', ...selection }
      : configAreaCode ? { kind: 'area', areaCode: configAreaCode } : undefined;
    return {
      id: entry.id, key, category: entry.category, categoryLabel: ruleCategories[entry.category], state: entry.state, stateLabel: states[entry.state],
      title, detail: entry.detail, areaCode, areaName, fieldCode, fieldName, rowIndex, rowCount: rows.size,
      dependencies, ...(selection ? { selection } : {}), ...(configAreaCode ? { configAreaCode } : {}), ...(aiSelection ? { aiSelection } : {}), entry,
      search: [title, entry.detail, entry.id, ruleCategories[entry.category], areaCode, areaName, fieldCode, fieldName,
        ...dependencies.map((item) => `${item.reference} ${item.label} ${item.summary}`)].join(' ').toLowerCase(),
    };
  });
}
