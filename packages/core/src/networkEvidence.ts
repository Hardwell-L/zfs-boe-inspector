import type { BoeInspectionSnapshot, NetworkFailureCategory, ObservedNetworkRequest } from '@zfs-boe-inspector/shared-types';

export const MAX_NETWORK_RESPONSE_CHARS = 512_000;
export const MAX_NETWORK_EVENTS = 120;
const PLACEHOLDER_ORIGIN = 'https://boe-inspector.invalid';
const STATIC_ASSET = /\.(?:js|mjs|css|png|jpe?g|gif|svg|ico|woff2?|ttf|map|webp|avif|pdf)$/i;
const SAFE_PATH = /^\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\/?$/;
const SENSITIVE_KEY = /password|passwd|secret|authorization|cookie|(?:api|access|refresh)[_-]?(?:token|key)|^token$/i;
const STRUCTURAL_LIST_KEYS = ['rows', 'list', 'records', 'result', 'data'] as const;

export interface EndpointField {
  areaCode: string;
  fieldCode: string;
  fieldIndex: number;
  path: string;
}
export type NetworkSummary = Pick<ObservedNetworkRequest, 'responseShape' | 'responseRowKeys' | 'responseTopKeys' | 'keysTruncated' | 'failureCategory'>;

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function normalizeSameOriginStaticPath(input: string, pageOrigin: string): string | undefined {
  const raw = input.trim();
  if (!raw || raw.startsWith('//') || (!raw.startsWith('/') && !/^https?:\/\//i.test(raw))) return;
  const rawPath = raw.replace(/^https?:\/\/[^/?#]+/i, '').split(/[?#]/, 1)[0] ?? '';
  if (!SAFE_PATH.test(rawPath) || rawPath.length > 240 || STATIC_ASSET.test(rawPath.replace(/\/$/, ''))
    || rawPath.split('/').some((segment) => segment === '.' || segment === '..')) return;
  try {
    const base = new URL(pageOrigin);
    const url = new URL(raw, base);
    if (url.origin !== base.origin || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
    return url.pathname.replace(/\/$/, '');
  } catch { return undefined; }
}

function parseObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string') return object(value);
  if (!value.trimStart().startsWith('{') || value.length > MAX_NETWORK_RESPONSE_CHARS) return;
  try { return object(JSON.parse(value)); } catch { return undefined; }
}

function configuredPath(value: unknown, pageOrigin?: string): string | undefined {
  if (typeof value !== 'string' || /[{}*]/.test(value)) return;
  const text = value.trim();
  if (pageOrigin) return normalizeSameOriginStaticPath(text, pageOrigin);
  // 没有源页的独立规则引擎按路径计数；将不同域的同名路径视为歧义而不是推断主机身份。
  if (text.startsWith('/')) return normalizeSameOriginStaticPath(text, PLACEHOLDER_ORIGIN);
  try { return normalizeSameOriginStaticPath(text, new URL(text).origin); } catch { return undefined; }
}

export function collectTemplateStaticEndpoints(snapshot: BoeInspectionSnapshot, pageOrigin?: string): Map<string, EndpointField[]> {
  const endpoints = new Map<string, EndpointField[]>();
  for (const [areaIndex, areaValue] of snapshot.config.template.entries()) {
    const area = object(areaValue);
    if (!area || typeof area.areaCode !== 'string' || !area.areaCode || !Array.isArray(area.areaFields)) continue;
    for (const [fieldIndex, value] of area.areaFields.entries()) {
      const field = object(value);
      if (!field || typeof field.fieldCode !== 'string' || !field.fieldCode) continue;
      const source = parseObject(field.dataSource);
      const paths = new Set([field.requestUrl, field.ajax, source?.requestUrl, source?.ajax].flatMap((value) => configuredPath(value, pageOrigin) ?? []));
      for (const path of paths) {
        const owners = endpoints.get(path) ?? [];
        owners.push({ areaCode: area.areaCode, fieldCode: field.fieldCode, fieldIndex, path: `config.template.${areaIndex}.areaFields.${fieldIndex}` });
        endpoints.set(path, owners);
      }
    }
  }
  return endpoints;
}

export function httpFailureCategory(status: number | undefined): NetworkFailureCategory | undefined {
  return status === 0 ? 'network-error' : status !== undefined && status >= 500 ? 'http-5xx'
    : status !== undefined && status >= 400 ? 'http-4xx' : undefined;
}

export function summarizeJsonResponse(text: string, status?: number): NetworkSummary {
  const httpError = httpFailureCategory(status);
  const unknown = (failure: NetworkFailureCategory): NetworkSummary => ({ responseShape: 'unknown', failureCategory: httpError ?? failure });
  if (text.length > MAX_NETWORK_RESPONSE_CHARS) return unknown('response-too-large');
  if (httpError) return unknown(httpError);
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return unknown('non-json'); }
  const top = object(parsed);
  if (top?.success === false || (typeof top?.code === 'string' && ['ERROR', 'FAILED', 'FAIL'].includes(top.code.toUpperCase()))
    || (typeof top?.code === 'number' && top.code >= 400 && top.code <= 599)
    || (typeof top?.code === 'string' && /^[45]\d{2}$/.test(top.code))) return unknown('business-failed');

  let truncated = false;
  function keys(rows: Record<string, unknown>[], limit: number): string[] {
    const result = new Set<string>();
    let firstRowKeys: Set<string> | undefined;
    for (const row of rows) {
      const rowKeys = new Set<string>();
      for (const key of Object.keys(row)) {
        if (!/^[A-Za-z_][A-Za-z0-9_.$-]{0,63}$/.test(key) || key.startsWith('__') || SENSITIVE_KEY.test(key)) { truncated = true; continue; }
        if (result.size >= limit && !result.has(key)) { truncated = true; break; }
        result.add(key); rowKeys.add(key);
      }
      if (firstRowKeys && (rowKeys.size !== firstRowKeys.size || [...rowKeys].some((key) => !firstRowKeys?.has(key)))) truncated = true;
      firstRowKeys ??= rowKeys;
    }
    return [...result];
  }
  const body = object(top?.data);
  const responseTopKeys = top ? keys([top], 30) : undefined;
  const arrays: unknown[][] = Array.isArray(parsed) ? [parsed] : [top, body].flatMap((container) => STRUCTURAL_LIST_KEYS.flatMap((key) => {
    const value = container?.[key];
    return Array.isArray(value) ? [value] : [];
  }));
  const base = responseTopKeys ? { responseTopKeys } : {};
  if (arrays.length > 1) return { ...base, responseShape: 'unknown' };
  if (arrays.length === 1) {
    const list = arrays[0]!;
    if (!list.length) return { ...base, responseShape: 'empty-list' };
    const rows = list.slice(0, 3).map(object).filter((row): row is Record<string, unknown> => row !== undefined);
    if (!rows.length) return { ...base, responseShape: 'unknown' };
    if (rows.length !== list.length) truncated = true;
    const responseRowKeys = keys(rows, 80);
    return { ...base, responseShape: Array.isArray(parsed) ? 'array' : 'paged-list', responseRowKeys, keysTruncated: truncated };
  }
  // 只有明确位于 data 内的对象，或不带服务包裹标志的顶层业务对象，可以作为单对象证据。
  const row = body ?? (top && !['data', 'success', 'code', 'message', 'msg', 'error'].some((key) => Object.hasOwn(top, key)) ? top : undefined);
  if (!row) return { ...base, responseShape: 'unknown' };
  const responseRowKeys = keys([row], 80);
  return { ...base, responseShape: 'object', responseRowKeys, keysTruncated: truncated };
}
