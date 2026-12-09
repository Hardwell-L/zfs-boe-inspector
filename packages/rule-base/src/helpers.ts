import { asRecord, extractFieldReferences } from '@zfs-boe-inspector/core';
import type {
  BoeInspectionSnapshot,
  JsonValue,
  RuleCategory,
  RuleEvaluation,
  RuleSeverity,
} from '@zfs-boe-inspector/shared-types';

export { asRecord, parseStructuredJson as parseMaybeJson, findDependencyCycle as hasCycle } from '@zfs-boe-inspector/core';

export interface FieldRecord {
  area: Record<string, any>;
  areaIndex: number;
  field: Record<string, any>;
  fieldIndex: number;
  areaCode: string;
  fieldCode: string;
  path: string;
}

export function collectFields(snapshot: BoeInspectionSnapshot): FieldRecord[] {
  const fields: FieldRecord[] = [];
  snapshot.config.template.forEach((areaValue, areaIndex) => {
    const area = asRecord(areaValue);
    if (!area) return;
    const areaCode = String(area.areaCode ?? '');
    const areaFields = Array.isArray(area.areaFields) ? area.areaFields : [];
    areaFields.forEach((fieldValue: unknown, fieldIndex: number) => {
      const field = asRecord(fieldValue);
      if (!field) return;
      const fieldCode = String(field.fieldCode ?? '');
      fields.push({
        area,
        areaIndex,
        field,
        fieldIndex,
        areaCode,
        fieldCode,
        path: `config.template.${areaIndex}.areaFields.${fieldIndex}`,
      });
    });
  });
  return fields;
}

export function issue(
  ruleId: string,
  category: RuleCategory,
  severity: RuleSeverity,
  summary: string,
  evidencePaths: string[],
  extra: Partial<RuleEvaluation> = {},
): RuleEvaluation {
  return {
    ruleId,
    category,
    status: 'issue',
    severity,
    summary,
    evidencePaths,
    ...extra,
  };
}

export function passed(ruleId: string, category: RuleCategory, summary: string): RuleEvaluation {
  return { ruleId, category, status: 'passed', summary, evidencePaths: [] };
}

export function skipped(
  ruleId: string,
  category: RuleCategory,
  summary: string,
  evidencePaths: string[] = [],
): RuleEvaluation {
  return { ruleId, category, status: 'skipped', summary, evidencePaths };
}

export function jsonValue(value: unknown): JsonValue {
  if (value === undefined) return null;
  return value as JsonValue;
}

export function extractReferenceTokens(input: unknown, currentArea: string): string[] {
  return extractFieldReferences(input, currentArea);
}
