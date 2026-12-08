import { describe, expect, it } from 'vitest';
import type { BoeInspectionSnapshot } from '@zfs-boe-inspector/shared-types';
import {
  buildRuntimeSections,
  buildSectionFieldRows,
  countSectionMatches,
  filterSectionFieldRows,
} from '../../../apps/extension/src/panel/runtimeDataView';

function snapshot(): BoeInspectionSnapshot {
  return {
    schemaVersion: 1,
    instanceId: 'TEST:1',
    capturedAt: '2026-12-08T00:00:00Z',
    meta: { projectCode: 'demo', environment: 'test', adapterVersion: '0.2.13' },
    config: { template: [
      { areaCode: 'detail', areaName: '费用明细', areaFields: [
        { fieldCode: 'amount', fieldName: '金额' },
        { fieldCode: 'expenseCode', fieldName: '费用项目', labelCode: 'expenseName' },
      ] },
      { areaCode: 'empty', areaName: '支付信息' },
      { areaCode: 'detail', areaName: '费用明细重复配置', areaFields: [{ fieldCode: 'extra', fieldName: '补充说明' }] },
    ] },
    runtime: { rawBillData: {
      attachments: [{ id: 1 }],
      flags: [true, false],
      totals: { subtotal: 0 },
      emptyObject: {},
      createTime: '2026-12-08',
      paymentFlag: false,
      detail: [
        { spareField: {}, expenseName: '差旅费', extra: '', expenseCode: 'TRAVEL', extendMap: { tag: '项目' }, amount: 0, zEnabled: false, tags: [] },
        { expenseCode: 'MEAL', expenseName: '工作餐', amount: null },
      ],
    } },
  };
}

describe('运行时区域数据', () => {
  it('按模板顺序合并重复区域，保留其他数组、空对象和顶层标量', () => {
    const sections = buildRuntimeSections(snapshot());
    expect(sections.map(({ id, group, kind, badgeText }) => [id, group, kind, badgeText])).toEqual([
      ['area:detail', 'area', 'rows', '2 行'],
      ['area:empty', 'area', 'rows', '0 行'],
      ['other:attachments', 'other', 'rows', '1 行'],
      ['other:flags', 'other', 'array', '2 项'],
      ['other:totals', 'other', 'object', '1 项'],
      ['other:emptyObject', 'other', 'object', '0 项'],
      ['top-level', 'other', 'scalar-group', '2 项'],
    ]);
    expect(sections[1]?.rawValue).toBeUndefined();
    expect(sections.at(-1)?.rawValue).toEqual({ createTime: '2026-12-08', paymentFlag: false });
  });

  it('展示中文字段与 labelCode 对应的值，保留扩展字段并避免用重复区域错误索引定位', () => {
    const [detail] = buildRuntimeSections(snapshot());
    const rows = buildSectionFieldRows(detail!, 0);
    expect(rows.map(({ key }) => key)).toEqual(['amount', 'expenseCode', 'extra', 'extendMap', 'spareField', 'expenseName', 'tags', 'zEnabled']);
    expect(rows[1]).toMatchObject({
      fieldName: '费用项目', labelCode: 'expenseName', labelValue: '差旅费', value: 'TRAVEL', source: 'template',
      selection: { areaCode: 'detail', fieldCode: 'expenseCode', rowIndex: 0, fieldIndex: 1 },
    });
    expect(rows[2]).toMatchObject({ fieldName: '补充说明', source: 'template' });
    expect(rows[2]?.selection).toBeUndefined();
    expect(rows[3]).toMatchObject({ source: 'extend', isComplex: true });
    expect(rows.at(-1)).toMatchObject({ source: 'runtime', value: false });
  });

  it('跨行匹配区域、字段、显示名、编码和嵌套值，隐藏空值时不隐藏 0 与 false', () => {
    const sections = buildRuntimeSections(snapshot());
    const detail = sections[0]!;
    const row = buildSectionFieldRows(detail, 0);
    expect(filterSectionFieldRows(row, ' tRaVeL ', false).map(({ key }) => key)).toEqual(['expenseCode']);
    expect(filterSectionFieldRows(row, '项目', false).map(({ key }) => key)).toEqual(['expenseCode', 'extendMap']);
    expect(filterSectionFieldRows(row, '', true).map(({ key }) => key)).toEqual(['amount', 'expenseCode', 'extendMap', 'spareField', 'expenseName', 'zEnabled']);
    expect(countSectionMatches(detail, '费用明细', false)).toBe(11);
    expect(countSectionMatches(detail, '金额', true)).toBe(1);
    expect(countSectionMatches(detail, '工作餐', false)).toBe(2);
    expect(countSectionMatches(sections[3]!, 'false', true)).toBe(1);
  });
});
