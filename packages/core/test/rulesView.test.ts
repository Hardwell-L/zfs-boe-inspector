import { describe, expect, it } from 'vitest';
import type { BoeInspectionSnapshot } from '@zfs-boe-inspector/shared-types';
import { buildRuleDiagnostics } from '../src/ruleDiagnostics';
import { buildRulesList } from '../../../apps/extension/src/panel/rulesView';

const snapshot: BoeInspectionSnapshot = {
  schemaVersion: 1, instanceId: 'bill', capturedAt: '2026-01-01',
  meta: { projectCode: 'demo', environment: 'test', adapterVersion: 'test' },
  runtime: { rawBillData: { boeHeader: [{ qty: 2 }], detail: [{ cost: 20 }, { cost: 30 }] } },
  config: { template: [
    { areaCode: 'boeHeader', areaName: '单据头', validateRules: [{ checkContent: '${boeHeader.qty}', remindTitle: '数量校验' }],
      areaFields: [{ fieldCode: 'qty', fieldName: '数量' }, { fieldCode: 'source', applyBoeConfig: { dataTrans: [] } }] },
    { areaCode: 'detail', areaName: '明细', areaFields: [{ fieldCode: 'cost', fieldName: '金额', computed: '${boeHeader.qty}', show: { code: 'boeHeader.qty' } }] },
  ], fieldRuntimeStates: [0, 1].map((rowIndex) => ({ areaCode: 'detail', fieldCode: 'cost', rowIndex, fieldIndex: 0, visible: rowIndex === 0 })) },
};

describe('规则清单视图模型', () => {
  it('保留四类规则和不同观测状态，不只列出异常', () => {
    const list = buildRulesList(snapshot, buildRuleDiagnostics(snapshot));
    expect(new Set(list.map(({ category }) => category))).toEqual(new Set(['validation-rule', 'calculation-rule', 'dynamic-rule', 'apply-boe']));
    expect(new Set(list.map(({ state }) => state))).toEqual(new Set(['issue', 'ok', 'unverified']));
    expect(list.find(({ category }) => category === 'validation-rule')).toMatchObject({ title: '数量校验', configAreaCode: 'boeHeader' });
  });

  it('聚合重复的明细行，保留依赖的当前值、跳转项和搜索文本', () => {
    const list = buildRulesList(snapshot, buildRuleDiagnostics(snapshot));
    const computations = list.filter(({ category }) => category === 'calculation-rule');
    expect(computations).toHaveLength(1);
    expect(computations[0]).toMatchObject({ title: '金额', rowCount: 2, rowIndex: 0,
      selection: { areaCode: 'detail', fieldCode: 'cost', fieldIndex: 0, rowIndex: 0 },
      dependencies: [{ label: '单据头 · 数量', summary: '2', selection: { areaCode: 'boeHeader', fieldCode: 'qty', rowIndex: 0 } }],
    });
    expect(computations[0]?.search).toContain('boeheader.qty');
    expect(computations[0]?.search).toContain('单据头 · 数量');
  });
});
