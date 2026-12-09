import { describe, expect, it } from 'vitest';
import type { BoeInspectionSnapshot } from '@zfs-boe-inspector/shared-types';
import { buildFieldLineageIndex, getFieldLineage } from './fieldLineage';

function fixture(): BoeInspectionSnapshot {
  return {
    schemaVersion: 1, instanceId: 'demo', capturedAt: '2026-01-01',
    meta: { projectCode: 'demo', environment: 'test', adapterVersion: 'test' },
    runtime: { rawBillData: {} },
    config: { template: [
      { areaCode: 'boeHeader', areaName: '单据头', validateRules: JSON.stringify([
        { remindTitle: { content: '金额校验' }, triggerCondition: { code: 'detail.total' }, checkContent: '${detail.total} > 0' },
      ]), areaFields: [{ fieldCode: 'vendor', fieldName: '客商' }] },
      { areaCode: 'detail', areaName: '明细', areaFields: [
        { fieldCode: 'qty' }, { fieldCode: 'target' }, { fieldCode: 'extra' },
        { fieldCode: 'total', calculate: '${detail.qty}', computed: '${qty#number} + ${detail.missing}',
          show: { code: 'detail.qty' }, edit: { field: 'qty' }, requireSet: { type: 'fieldLiteral', value: 'qty' },
          extendConfig: JSON.stringify({ formShow: { __fieldCode: 'detail.qty' }, trans: { target: 'target' } }),
          prev: { vendorId: 'boeHeader.vendor' }, prevField: 'detail.qty', nextField: { total: ['detail.target', 'detail.missing'] },
          trans: [{ from: 'target', to: 'target' }, { from: 'self', to: 'total' }], dataSource: { trans: { code: 'extra' } },
          tabs: [{ trans: '[{"from":"code","to":"extra"}]' }],
          applyBoeConfig: { dataTrans: [{ assignArea: 'detail', assignData: [{ fromAreaCode: 'request', fromFieldCode: 'name', toFieldCode: 'target' }] }] },
        },
      ] },
    ] },
  };
}

function freeze(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  Object.values(value).forEach(freeze);
  Object.freeze(value);
}

describe('模板字段依赖索引', () => {
  it('计算、动态、前置字段按方向连接，并合并同类型重复引用', () => {
    const snapshot = fixture(); freeze(snapshot);
    const index = buildFieldLineageIndex(snapshot);
    const upstream = index.get('detail.total')?.upstream ?? [];
    expect(upstream.filter(({ peerKey }) => peerKey === 'detail.qty').map(({ kind }) => kind)).toEqual([
      'calculate', 'computed', 'dynamic-show', 'dynamic-edit', 'dynamic-require', 'prev',
    ]);
    expect(upstream).toContainEqual(expect.objectContaining({ kind: 'prev', peerFieldName: '客商', peerAreaCode: 'boeHeader' }));
    expect(upstream).toContainEqual(expect.objectContaining({ kind: 'computed', peerKey: 'detail.missing', exists: false }));
    expect(index.get('detail.qty')?.downstream).toContainEqual(expect.objectContaining({ kind: 'calculate', peerKey: 'detail.total', direction: 'downstream' }));
    expect(buildFieldLineageIndex(snapshot)).toEqual(index);
    expect(getFieldLineage(snapshot, 'detail', 'missing').upstream).toEqual([]);
  });

  it('展示字段引用归入所属控件，自身回填不产生自环', () => {
    const snapshot = fixture();
    snapshot.config.template = [{ areaCode: 'detail', areaFields: [
      { fieldCode: 'typeId', fieldName: '补助类型', labelCode: 'typeName', trans: [{ from: 'name', to: 'typeName' }, { from: 'code', to: 'typeCode' }] },
      { fieldCode: 'amount', computed: '${detail.typeName} + ${detail.typeCode} + ${detail.missing}' },
    ] }];
    const index = buildFieldLineageIndex(snapshot);
    expect(index.get('detail.amount')?.upstream).toEqual([
      expect.objectContaining({ peerKey: 'detail.typeName', peerFieldName: '补助类型', exists: true }),
      expect.objectContaining({ peerKey: 'detail.typeCode', exists: true }),
      expect.objectContaining({ peerKey: 'detail.missing', exists: false }),
    ]);
    expect(index.get('detail.typeId')?.downstream).toEqual([
      expect.objectContaining({ kind: 'trans', peerKey: 'detail.typeCode', exists: true }),
      expect.objectContaining({ kind: 'computed', peerKey: 'detail.amount' }),
    ]);
    expect(index.get('detail.typeId')?.upstream).toEqual([]);
  });

  it('展示后置联动、数据源回填、关联申请和单据校验的证据路径', () => {
    const index = buildFieldLineageIndex(fixture());
    const below = index.get('detail.total')?.downstream ?? [];
    expect(below.filter(({ kind }) => kind === 'trans').map(({ peerKey }) => peerKey)).toEqual(['detail.target', 'detail.extra']);
    expect(below).toContainEqual(expect.objectContaining({ kind: 'next', peerKey: 'detail.missing', exists: false }));
    expect(below.filter(({ kind }) => kind === 'validation')).toEqual([
      expect.objectContaining({ peerKey: 'validation:0', detail: '金额校验', evidencePath: 'config.template.0.validateRules.0.triggerCondition' }),
    ]);
    expect(index.get('detail.target')?.upstream).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'apply-boe', detail: 'request.name', peerKey: 'detail.total', evidencePath: 'config.template.1.areaFields.3.applyBoeConfig.dataTrans.0.assignData.0' }),
      expect.objectContaining({ kind: 'next', peerKey: 'detail.total' }),
      expect.objectContaining({ kind: 'trans', peerKey: 'detail.total' }),
    ]));
  });
});
