import type { BoeInspectionSnapshot, NetworkFailureCategory, ObservedNetworkRequest } from '@zfs-boe-inspector/shared-types';

// 与 core 的摘要契约保持一致；公开 Adapter 不依赖私有 workspace 包。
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

const HTTP_METHOD = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/;

export class NetworkObserver {
  private restores: Array<() => void> = [];
  private generation = 0;
  private sequence = 0;

  start(allowedPaths: Set<string>, onEvent: (event: ObservedNetworkRequest) => void): boolean {
    this.stop();
    const baseHref = window.location?.href;
    if (!baseHref || !allowedPaths.size) return false;
    const generation = this.generation;
    const active = () => this.generation === generation;
    const now = () => window.performance?.now() ?? Date.now();
    const startedAt = now();
    const match = (url: string) => {
      const path = normalizeSameOriginStaticPath(url, baseHref);
      return path && allowedPaths.has(path) ? path : undefined;
    };
    const emit = (event: Omit<ObservedNetworkRequest, 'id' | 'at'>) => {
      if (active()) onEvent({ ...event, id: `adapter-net-${++this.sequence}`, at: new Date().toISOString() });
    };
    if (typeof window.PerformanceObserver === 'function') {
      try {
        const observer = new window.PerformanceObserver((observed) => {
          if (!active()) return;
          for (const entry of observed.getEntries()) {
            const resource = entry as PerformanceResourceTiming;
            if (resource.initiatorType !== 'fetch' || entry.startTime < startedAt) continue;
            const path = match(entry.name);
            if (!path) continue;
            const status = typeof resource.responseStatus === 'number' && resource.responseStatus >= 100 ? resource.responseStatus : undefined;
            const failureCategory = httpFailureCategory(status);
            emit({ source: 'adapter-perf', method: '—', urlPath: path, durationMs: Math.round(entry.duration),
              ...(status === undefined ? {} : { status, ok: status >= 200 && status < 300 }), ...(failureCategory ? { failureCategory } : {}),
            });
          }
        });
        observer.observe({ type: 'resource', buffered: false });
        this.restores.push(() => observer.disconnect());
      } catch { /* 不可用的 Resource Timing 不影响宿主，也不读取 fetch 响应。 */ }
    }

    const prototype = window.XMLHttpRequest?.prototype;
    if (!prototype) return this.restores.length > 0;
    const originalOpen = prototype.open;
    const originalSend = prototype.send;
    const endpoints = new WeakMap<XMLHttpRequest, { method: string; path: string }>();
    const pending = new Map<XMLHttpRequest, () => void>();
    const open = function (this: XMLHttpRequest, ...args: unknown[]) {
      const result = Reflect.apply(originalOpen, this, args);
      try {
        endpoints.delete(this);
        if (!active() || typeof args[0] !== 'string' || typeof args[1] !== 'string') return result;
        const method = args[0].toUpperCase();
        const path = match(args[1]);
        if (path && HTTP_METHOD.test(method)) endpoints.set(this, { method, path });
      } catch { /* 页面参数由原生 XHR 负责验证。 */ }
      return result;
    } as typeof originalOpen;
    const send = function (this: XMLHttpRequest, ...args: unknown[]) {
      const endpoint = active() ? endpoints.get(this) : undefined;
      if (!endpoint || pending.has(this) || pending.size >= 24) return Reflect.apply(originalSend, this, args);
      const started = now();
      const done = () => {
        pending.delete(this);
        if (!active()) return;
        try {
          const status = this.status;
          // 重定向可能命中非白名单地址；该响应不用于当前配置核验。
          if (this.responseURL ? match(this.responseURL) !== endpoint.path : status !== 0) return;
          const failureCategory = httpFailureCategory(status);
          const mime = this.getResponseHeader('content-type') ?? '';
          const length = Number(this.getResponseHeader('content-length'));
          const summary: NetworkSummary = failureCategory ? { failureCategory }
            : length > MAX_NETWORK_RESPONSE_CHARS ? { failureCategory: 'response-too-large', responseShape: 'unknown' }
              : /\bjson\b/i.test(mime) && (this.responseType === '' || this.responseType === 'text')
                ? summarizeJsonResponse(this.responseText, status) : {};
          emit({ source: 'adapter-xhr', method: endpoint.method, urlPath: endpoint.path, durationMs: Math.round(now() - started), status,
            ok: status >= 200 && status < 300 && !summary.failureCategory, ...summary });
        } catch { /* 无响应读取权限或宿主已销毁时，不干扰业务事件。 */ }
      };
      const remove = () => this.removeEventListener('loadend', done);
      try { this.addEventListener('loadend', done, { once: true }); pending.set(this, remove); }
      catch { return Reflect.apply(originalSend, this, args); }
      try { return Reflect.apply(originalSend, this, args); }
      catch (reason) { pending.delete(this); remove(); throw reason; }
    } as typeof originalSend;
    const openDescriptor = Object.getOwnPropertyDescriptor(prototype, 'open');
    const sendDescriptor = Object.getOwnPropertyDescriptor(prototype, 'send');
    const restore = () => {
      for (const dispose of pending.values()) dispose();
      pending.clear();
      if (prototype.open === open && openDescriptor) Object.defineProperty(prototype, 'open', openDescriptor);
      if (prototype.send === send && sendDescriptor) Object.defineProperty(prototype, 'send', sendDescriptor);
    };
    if (openDescriptor?.writable && sendDescriptor?.writable) {
      try {
        prototype.open = open;
        prototype.send = send;
        if (prototype.open === open && prototype.send === send) this.restores.push(restore);
        else restore();
      } catch { restore(); }
    }
    return this.restores.length > 0;
  }

  stop() {
    this.generation += 1;
    for (const restore of this.restores.splice(0)) {
      try { restore(); } catch { /* 已销毁的页面不能阻止 Trace 停止。 */ }
    }
  }
}
