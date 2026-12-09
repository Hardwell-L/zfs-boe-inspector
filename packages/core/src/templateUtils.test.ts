import { describe, expect, it } from 'vitest';
import { extractFieldReferences, findDependencyCycle, parseStructuredJson } from './templateUtils';

describe('模板诊断通用工具', () => {
  it('抽取公式、结构化引用与两级 JSON，并忽略序列化占位', () => {
    const formula = '${header.amount:number} + ${qty#number} + ${undefined.undefined}';
    expect(extractFieldReferences(JSON.stringify({ formula, ast: { type: 'FieldLiteral', value: 'person' },
      condition: { code: 'header.code', __fieldCode: 'detail.key', prevField: 'type' }, list: [
        JSON.stringify({ sourceField: 'header.currency', targetField: 'currency', field: 'price', fieldCode: 'total' }),
        { __kind: 'truncated', fieldCode: 'notAReference' },
      ],
    }), 'detail')).toEqual(['header.amount', 'detail.qty', 'detail.person', 'header.code', 'detail.key', 'detail.type', 'header.currency', 'detail.currency', 'detail.price', 'detail.total']);
    expect(extractFieldReferences({ option: ['amount', 'head.code'] }, 'detail', { acceptBare: true })).toEqual(['detail.amount', 'head.code']);
    expect(extractFieldReferences({ content: 'ordinary text', formula: '0.25' }, 'detail')).toEqual([]);
    expect(extractFieldReferences([{ type: 'StringLiteral', fieldCode: 'vendorId', value: 'v1' }, { code: '0.25' }], 'detail')).toEqual([]);
  });

  it('保留非结构化配置和解析错误，按边返回闭合环', () => {
    expect(parseStructuredJson(' [1,2] ')).toEqual({ value: [1, 2] });
    expect(parseStructuredJson(' {broken ')).toMatchObject({ value: ' {broken ', error: expect.any(String) });
    expect(parseStructuredJson('plain')).toEqual({ value: 'plain' });
    const graph = new Map([['a', new Set(['missing', 'b'])], ['b', new Set(['a'])]]);
    expect(findDependencyCycle(graph, { restrictToGraphNodes: true })).toEqual(['a', 'b', 'a']);
    expect(findDependencyCycle(new Map([['a', new Set(['missing'])]]))).toBeUndefined();
  });
});
