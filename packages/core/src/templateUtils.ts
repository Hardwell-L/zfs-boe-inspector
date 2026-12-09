export function asRecord(value: unknown): Record<string, any> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, any>
    : undefined;
}

export function parseStructuredJson(value: unknown): { value: unknown; error?: string } {
  if (typeof value !== 'string' || !value.trim()) return { value };
  const trimmed = value.trim();
  if (!['{', '['].includes(trimmed[0] ?? '')) return { value };
  try {
    return { value: JSON.parse(trimmed) };
  } catch (error) {
    return {
      value,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function findDependencyCycle(graph: Map<string, Set<string>>, options?: { restrictToGraphNodes?: boolean }): string[] | undefined {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const visit = (node: string): string[] | undefined => {
    if (visiting.has(node)) {
      const start = stack.indexOf(node);
      return [...stack.slice(start), node];
    }
    if (visited.has(node)) return undefined;
    visiting.add(node);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (options?.restrictToGraphNodes && !graph.has(next)) continue;
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
    return undefined;
  };
  for (const node of graph.keys()) {
    const cycle = visit(node);
    if (cycle) return cycle;
  }
  return undefined;
}

const codePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
const refPattern = /^[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*$/;

export function normalizeFieldReference(value: unknown, area: string, local: boolean) {
  const code = typeof value === 'string' ? value.trim() : '';
  if (refPattern.test(code) && code !== 'undefined.undefined') return code;
  return local && area && codePattern.test(code) ? `${area}.${code}` : undefined;
}

export function extractFieldReferences(value: unknown, area = '', opts: { acceptBare?: boolean } = {}): string[] {
  const found = new Set<string>();
  const add = (value: unknown, local: boolean) => {
    const key = normalizeFieldReference(value, area, local);
    if (key) found.add(key);
  };
  const walk = (node: unknown, acceptBare: boolean): void => {
    if (typeof node === 'string') {
      const value = parseStructuredJson(node).value;
      if (value !== node) { walk(value, acceptBare); return; }
      for (const match of node.matchAll(/\$\{\s*([A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*)(?=[\s}:])/g)) add(match[1], false);
      for (const match of node.matchAll(/\$\{\s*([A-Za-z_][A-Za-z0-9_]*)#(?:value|number|string|date|boolean)\b[^}]*\}/g)) add(match[1], true);
      if (acceptBare) add(node, true);
      return;
    }
    if (Array.isArray(node)) { node.forEach((item) => walk(item, acceptBare)); return; }
    const object = asRecord(node);
    if (!object || object.__kind) return;
    if (typeof object.type === 'string' && /Literal$/i.test(object.type)) {
      // 常量节点的 fieldCode 只是编辑器元数据，不是公式引用。
      if (/^FieldLiteral$/i.test(object.type)) add(object.value, true);
      return;
    }
    for (const [key, detail] of Object.entries(object)) {
      if (['code', '__fieldCode', 'sourceField', 'targetField', 'prevField', 'fieldCode', 'field'].includes(key)) add(detail, key !== 'code');
      walk(detail, acceptBare && !['type', 'operator', 'name', 'label'].includes(key));
    }
  };
  walk(value, opts.acceptBare === true);
  return [...found];
}
