import type { BoeInspectionSnapshot, FieldSelection, JsonValue } from '@zfs-boe-inspector/shared-types';
import { displayValue, fieldAreas, record } from './inspectionView';

interface RuntimeTemplateField {
  fieldName: string;
  labelCode?: string;
  fieldIndex: number;
  fieldCode: string;
  locatable: boolean;
}

export interface RuntimeSection {
  id: string;
  group: 'area' | 'other';
  code: string;
  title: string;
  kind: 'rows' | 'object' | 'scalar-group' | 'array';
  rowCount: number;
  badgeText: string;
  rawValue: JsonValue | undefined;
  rows: Array<Record<string, JsonValue>>;
  templateFields: Map<string, RuntimeTemplateField>;
}

export interface RuntimeFieldRow {
  key: string;
  fieldName?: string;
  labelCode?: string;
  labelValue?: JsonValue;
  value: JsonValue;
  isEmpty: boolean;
  isComplex: boolean;
  source: 'template' | 'extend' | 'runtime';
  selection?: FieldSelection;
  searchText: string;
}

function isObject(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function rowsOf(rawValue: JsonValue | undefined, code: string): Pick<RuntimeSection, 'kind' | 'badgeText' | 'rowCount' | 'rows'> {
  if (rawValue === undefined) return { kind: 'rows', rowCount: 0, badgeText: '0 行', rows: [] };
  if (Array.isArray(rawValue)) {
    const rowCount = rawValue.length;
    return rawValue.every(isObject)
      ? { kind: 'rows', rowCount, badgeText: `${rowCount} 行`, rows: rawValue.map(record) }
      : { kind: 'array', rowCount, badgeText: `${rowCount} 项`, rows: [] };
  }
  const row = isObject(rawValue) ? record(rawValue) : { [code]: rawValue };
  const rowCount = Object.keys(row).length;
  return { kind: 'object', rowCount, badgeText: `${rowCount} 项`, rows: [row] };
}

export function buildRuntimeSections(snapshot: BoeInspectionSnapshot): RuntimeSection[] {
  const raw = snapshot.runtime.rawBillData;
  const data = record(raw);
  const sections = new Map<string, RuntimeSection>();
  for (const area of fieldAreas(snapshot)) {
    const code = area.areaCode;
    if (!code) continue;
    const existing = sections.get(code);
    const rawValue = Object.hasOwn(data, code) ? data[code] : undefined;
    const section: RuntimeSection = existing ?? {
      id: `area:${code}`, group: 'area', code, title: area.areaName, rawValue,
      templateFields: new Map(), ...rowsOf(rawValue, code),
    };
    for (const field of area.fields) {
      const fieldCode = String(field.fieldCode ?? '');
      if (!fieldCode || section.templateFields.has(fieldCode)) continue;
      section.templateFields.set(fieldCode, {
        fieldCode, fieldName: String(field.fieldName || field.label || fieldCode), fieldIndex: field.fieldIndex,
        // 字段定位根据区域编码查找首个模板区，不能用后续同编码区域的字段索引定位。
        locatable: !existing,
        ...(typeof field.labelCode === 'string' && field.labelCode ? { labelCode: field.labelCode } : {}),
      });
    }
    sections.set(code, section);
  }
  const output = [...sections.values()];
  const scalars: Array<[string, JsonValue]> = [];
  for (const [code, rawValue] of Object.entries(data)) {
    if (sections.has(code)) continue;
    if (rawValue === null || typeof rawValue !== 'object') {
      scalars.push([code, rawValue]);
      continue;
    }
    output.push({
      id: `other:${code}`, group: 'other', code, title: code, rawValue,
      templateFields: new Map(), ...rowsOf(rawValue, code),
    });
  }
  if (scalars.length) {
    const attributes = Object.fromEntries(scalars);
    output.push({
      id: 'top-level', group: 'other', code: '', title: '顶层属性', kind: 'scalar-group',
      rawValue: attributes, rows: [attributes], rowCount: scalars.length, badgeText: `${scalars.length} 项`, templateFields: new Map(),
    });
  } else if (!isObject(raw)) {
    output.push({
      id: 'raw-root', group: 'other', code: 'rawBillData', title: '原始数据', rawValue: raw,
      templateFields: new Map(), ...rowsOf(raw, 'rawBillData'),
    });
  }
  return output;
}

function isEmptyValue(value: unknown): boolean {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
}

export function buildSectionFieldRows(section: RuntimeSection, rowIndex: number): RuntimeFieldRow[] {
  const row = section.rows[rowIndex];
  if (!row) return [];
  const extras = Object.keys(row).filter((key) => !section.templateFields.has(key));
  const extensionKeys = ['extendMap', 'spareField'];
  const keys = [
    ...[...section.templateFields.keys()].filter((key) => Object.hasOwn(row, key)),
    ...extensionKeys.filter((key) => extras.includes(key)),
    ...extras.filter((key) => !extensionKeys.includes(key)).sort(),
  ];
  return keys.map((key) => {
    const field = section.templateFields.get(key);
    const value = row[key]!;
    const labelValue = field?.labelCode && Object.hasOwn(row, field.labelCode) ? row[field.labelCode] : undefined;
    return {
      key, value, isEmpty: isEmptyValue(value),
      isComplex: (Array.isArray(value) && value.length > 0) || (isObject(value) && Object.keys(record(value)).length > 0),
      source: field ? 'template' : extensionKeys.includes(key) ? 'extend' : 'runtime',
      searchText: [section.title, section.code, key, field?.fieldName, field?.labelCode, displayValue(labelValue), displayValue(value)].join(' ').toLowerCase(),
      ...(field ? { fieldName: field.fieldName } : {}),
      ...(field?.labelCode ? { labelCode: field.labelCode } : {}),
      ...(labelValue !== undefined && !isEmptyValue(labelValue) ? { labelValue } : {}),
      ...(field?.locatable ? { selection: { areaCode: section.code, fieldCode: key, rowIndex, fieldIndex: field.fieldIndex } } : {}),
    };
  });
}

export function filterSectionFieldRows(rows: RuntimeFieldRow[], keyword: string, hideEmpty: boolean): RuntimeFieldRow[] {
  const query = keyword.trim().toLowerCase();
  return rows.filter((row) => (!hideEmpty || !row.isEmpty) && (!query || row.searchText.includes(query)));
}

export function countSectionMatches(section: RuntimeSection, keyword: string, hideEmpty: boolean): number {
  if (section.kind === 'array' && Array.isArray(section.rawValue)) {
    const query = keyword.trim().toLowerCase();
    return section.rawValue.filter((value) => (!hideEmpty || !isEmptyValue(value))
      && `${section.title} ${section.code} ${displayValue(value)}`.toLowerCase().includes(query)).length;
  }
  return section.rows.reduce((total, _, index) => total + filterSectionFieldRows(buildSectionFieldRows(section, index), keyword, hideEmpty).length, 0);
}
