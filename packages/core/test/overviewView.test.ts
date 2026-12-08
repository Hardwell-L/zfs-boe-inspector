import { describe, expect, it } from 'vitest';
import type { BoeInspectionSnapshot, JsonValue } from '@zfs-boe-inspector/shared-types';
import { buildOverviewModel } from '../../../apps/extension/src/panel/overviewView';

function snapshot(flow: JsonValue = []): BoeInspectionSnapshot {
  return {
    schemaVersion: 1,
    instanceId: 'CL02:1',
    capturedAt: '2026-12-08T00:00:00Z',
    meta: { projectCode: 'demo', environment: 'test', adapterVersion: '0.2.13', boeTypeCode: 'CL02', boeStatus: 'view' },
    config: { template: [] },
    runtime: { rawBillData: {
      boeHeader: [{ boeNo: 'BOE-1', boeTypeName: '差旅费报账单', boeStatus: 20, boeStatusName: '审批中', boeDate: '2026-12-08T09:30:00' }],
      wfHisTaskVDTOs: flow,
    } },
  };
}

describe('单据概览', () => {
  it('优先使用新版概览，分开显示业务状态、页面模式和当前节点', () => {
    const bill = snapshot([{ nodeName: '旧节点', state: 'InProgress' }]);
    bill.overview = {
      boeNo: 'BOE-2', businessStatus: '25', businessStatusName: '审核中', pageStatus: 'approval', editable: false, shareNode: true,
      workflow: { templateName: '费用审批', currentNodeName: '财务初审', currentNodeIndex: 1, totalNodes: 5, currentAssignees: ['经办甲'] },
    };
    const model = buildOverviewModel(bill, 40, 2);
    expect(model.header).toMatchObject({ title: '差旅费报账单', boeNo: 'BOE-2', businessStatusText: '审核中 · 25', pageStatusText: '财务初审', shareNode: true });
    expect(model.issueCount).toBe(2);
    expect(model.workflowRows).toContainEqual({ label: '当前节点', value: '财务初审' });
    expect(model.workflowRows).toContainEqual({ label: '节点序号（已采集）', value: '2 / 5' });
    expect(model.identityRows).toContainEqual({ label: '页面编辑状态', value: '不可编辑' });
  });

  it('旧版快照补齐单据身份、中文状态及活动节点，但不把历史行数当流程进度', () => {
    const model = buildOverviewModel(snapshot([
      { nodeName: '已删除', needDelete: 'Y' }, { nodeName: '提交', state: 'Completed' },
      { nodeName: '部门审批', state: 'InProgress', assigneeName: '1/经办甲;1/经办甲;经办乙' },
    ]), 0, 0);
    expect(model.header).toMatchObject({ boeNo: 'BOE-1', title: '差旅费报账单', businessStatusText: '审批中 · 20', pageStatusText: '只读查看' });
    expect(model.identityRows).toContainEqual({ label: '单据日期', value: '2026-12-08' });
    expect(model.workflowRows).toEqual([
      { label: '当前节点', value: '部门审批' }, { label: '节点处理人', value: '经办甲、经办乙' },
    ]);
  });

  it('展示新版业务上下文、已配置操作与页面提示，且保留准确的零计数', () => {
    const bill = snapshot();
    bill.meta.operationTypeCode = 'TRIP';
    bill.overview = {
      context: {
        employeeName: '报账甲', deptName: '财务部', leName: '核算主体甲', leCode: 'LE01',
        operationTypeName: '差旅', currency: 'CNY', summaryAmounts: [{ code: 'total', label: '报账金额', value: '1280.00' }],
      },
      health: { submitStatus: 'danger', complianceFieldCount: 2, riskFieldCount: 0, buttons: ['保存', '提交'] },
      counts: { areaCount: 3, invoiceCount: 0, attachmentCount: 2 },
    };
    const model = buildOverviewModel(bill, 0, 0);
    expect(model.contextRows).toEqual([
      { label: '报账人 / 部门', value: '报账甲 · 财务部' }, { label: '核算主体', value: '核算主体甲 · LE01' },
      { label: '业务类型', value: '差旅 · TRIP' }, { label: '报账币种', value: 'CNY' }, { label: '报账金额', value: '1280.00' },
    ]);
    expect(model.healthRows).toEqual([
      { label: '页面提交提示', value: '阻断提示', tone: 'error' }, { label: '单据合规异常字段', value: '2 个', tone: 'warning' },
      { label: '智审风险字段', value: '0 个' }, { label: '配置的操作', value: '保存、提交' },
    ]);
    expect(model.identityRows).toEqual(expect.arrayContaining([
      { label: '区域数', value: '3 个' }, { label: '发票数', value: '0 张' }, { label: '附件数', value: '2 份' },
    ]));
  });

  it('旧版用头表和完整列表兜底，不推断合规或把截断长度当总数', () => {
    const bill = snapshot();
    bill.runtime.rawBillData = {
      boeHeader: [{ employeeName: '报账乙', deptName: '运营部', leName: '核算主体乙', applyAmount: 0, paymentAmount: 123 }],
      invoiceDTOS: [{ id: 'invoice-1' }], fileList: [{ __kind: 'truncated' }], zfsAttachmentDtos: [{ id: 'file-1' }],
      submitStatus: { success: true },
    };
    bill.config.template = [{ __kind: 'truncated' }];
    const model = buildOverviewModel(bill, 0, 0);
    expect(model.contextRows).toEqual([
      { label: '报账人 / 部门', value: '报账乙 · 运营部' }, { label: '核算主体', value: '核算主体乙' },
      { label: '申请金额', value: '0' }, { label: '支付金额', value: '123' },
    ]);
    expect(model.healthRows).toEqual([]);
    expect(model.identityRows).toEqual([{ label: '发票数', value: '1 张' }]);
    bill.runtime.rawBillData = { invoiceDTOS: [{ __kind: 'truncated' }], zfsAttachmentDtos: [{ id: 'file-1' }] };
    expect(buildOverviewModel(bill, 0, 0).identityRows).toEqual([{ label: '附件数', value: '1 份' }]);
  });

  it('旧版状态码不会被错当页面模式，只有明确结束且证据完整时才显示流程结束', () => {
    const end = { state: 'End', nodeName: '结束' };
    const bill = snapshot([end]);
    bill.meta.boeStatus = '20';
    const ended = buildOverviewModel(bill, 0, 0);
    expect(ended.header.pageStatusText).toBeUndefined();
    expect(ended.workflowRows).toEqual([{ label: '当前节点', value: '流程已结束' }]);
    for (const flow of [[end, { __kind: 'truncated' }], [end, { nodeName: '审批', state: { __kind: 'unreadable' } }], [{ state: 'Failure' }]]) {
      expect(buildOverviewModel(snapshot(flow), 0, 0).workflowRows).toEqual([]);
    }
  });
});
