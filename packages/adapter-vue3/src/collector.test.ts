import { describe, expect, it } from 'vitest';
import { collectBillOverview, createBillTemplateCollector, createTravelCollector, mergeContributions } from './collector';
import { getFieldDetail } from './fieldInspector';

describe('BillTemplate Collector', () => {
  it('保留旧业务契约并独立采集单据身份、页面模式与审批侧栏节点', () => {
    const component = {
      template: [],
      billInfo: { boeNo: 'BOE-1', boeTypeName: '差旅费报账单', boeTemplateCode: 'TRIP', boeDate: '2026-12-08 10:00:00' },
      data: { boeHeader: [{ id: 42, boeStatus: 20, boeStatusName: '审批中', boeNo: '旧单号' }] },
      billStatus: 'approval', billEdit: true, shareNode: true,
      $route: { path: '/initialApproval', query: { taskId: '不采集' } },
      $refs: { billInfo: [{
        fmcTemplateName: '差旅审批', currentNode: 1,
        auditList: [
          { nodeName: '提交', state: 'Completed' },
          { nodeName: '财务初审', isFssc: 'Y', hisTaskVList: [{ assigneeList: [{ assigneeName: '经办甲', assigneeCode: '不要采集' }, { assigneeName: '经办甲' }, { assigneeName: '经办乙' }], opinion: '不要采集' }] },
        ],
      }] },
    };
    const collector = createBillTemplateCollector(component);
    const snapshot = mergeContributions('CL02:42', { projectCode: 'demo', environment: 'test', adapterVersion: '0.2.13' }, [collector]);
    expect(snapshot.meta.boeStatus).toBe('approval');
    expect(snapshot.overview).toEqual({
      boeNo: 'BOE-1', boeId: '42', boeTypeName: '差旅费报账单', boeTemplateCode: 'TRIP', boeDate: '2026-12-08',
      businessStatus: '20', businessStatusName: '审批中', pageStatus: 'approval', editable: true, shareNode: true, routePath: '/initialApproval',
      workflow: { templateName: '差旅审批', currentNodeIndex: 1, currentNodeName: '财务初审', totalNodes: 2, currentAssignees: ['经办甲', '经办乙'], isFsscNode: true },
      counts: { areaCount: 0 },
    });
  });

  it('审批侧栏未加载或不可读时回退到当前单据缓存', () => {
    const component = {
      get $refs(): never { throw new Error('审批侧栏未就绪'); },
      flow: [{ nodeName: '上级审批', state: 'InProgress', assigneeName: '001/经办甲;001/经办甲;经办乙' }],
      data: { boeHeader: [{ boeNo: 'BOE-2' }] },
    };
    expect(collectBillOverview(component)).toEqual({
      boeNo: 'BOE-2', workflow: { currentNodeIndex: 0, totalNodes: 1, currentNodeName: '上级审批', currentAssignees: ['经办甲', '经办乙'] },
    });
    expect(collectBillOverview({ $refs: { billInfo: { currentNode: 0, auditList: [] } }, flow: [
      { needDelete: 'Y', nodeName: '删除的节点' }, { nodeName: '已提交', state: 'Completed' }, { nodeName: '待审核', state: 'Ready' },
    ] })?.workflow).toMatchObject({ currentNodeName: '待审核', currentNodeIndex: 1, totalNodes: 2 });
  });

  it('只在明确结束且没有活动节点时标记流程结束', () => {
    const end = { state: 'End', nodeName: '结束' };
    expect(collectBillOverview({ flow: [{ state: 'Completed' }, end] })?.workflow).toMatchObject({ ended: true });
    expect(collectBillOverview({ flow: [{ state: 'InProgress', nodeName: '审核' }, end] })?.workflow).toMatchObject({ currentNodeName: '审核' });
    for (const state of ['InProgress', 'Suspended', 'Failure', 'Completed', 'Forwarded']) {
      expect(collectBillOverview({ flow: [{ state }] })?.workflow?.ended).toBeUndefined();
    }
    expect(collectBillOverview({ flow: [end, { __kind: 'truncated' }] })?.workflow).toBeUndefined();
  });

  it('读取业务上下文、汇总、页面提示及数据计数，但不执行宿主按钮逻辑', () => {
    let buttonReviewReads = 0;
    let buttonCallbackCalls = 0;
    const component = {
      template: [{ areaCode: 'boeHeader' }, { areaCode: 'customInvoice' }],
      data: {
        boeHeader: [{ employeeName: '报账甲', employeeDeptName: '财务部', leName: '核算主体甲', leCode: 'LE01', operationTypeName: '差旅', paymentCurrency: 'USD' }],
        customInvoice: [{ id: 1 }], invoiceDTOS: [{ id: 2 }, { id: 3 }],
        fileList: [], zfsAttachmentDtos: [{ id: 4 }],
      },
      invoiceConfig: { invoiceCode: 'customInvoice' },
      boePaymentCurrency: 'CNY',
      billSummaryField: [
        { fieldCode: 'total', fieldName: '报账金额' }, { fieldCode: 'tax' },
        { fieldCode: 'secret' }, { fieldCode: 'invalid' }, { fieldCode: 'blank' },
      ],
      summary: { total: '1280.00', tax: 0, secret: { value: 12 }, invalid: Infinity, blank: ' ' },
      submitStatus: { success: true, warning: true, danger: true },
      complianceObj: { amount: [{ severity: 'warning' }], empty: [], emptyObject: {}, falsy: false },
      riskFields: ['field1', 'field2'],
      buttons: [
        { name: '保存', code: 'save', insideFn() { buttonCallbackCalls += 1; throw new Error('不应执行按钮回调'); } },
        { name: '保存' }, { code: 'submit' },
      ],
      get buttonReviews(): never { buttonReviewReads += 1; throw new Error('不应读取按钮计算属性'); },
    };
    expect(collectBillOverview(component)).toEqual({
      context: {
        employeeName: '报账甲', deptName: '财务部', leName: '核算主体甲', leCode: 'LE01', operationTypeName: '差旅', currency: 'CNY',
        summaryAmounts: [{ code: 'total', label: '报账金额', value: '1280.00' }, { code: 'tax', label: 'tax', value: 0 }],
      },
      health: { submitStatus: 'danger', complianceFieldCount: 1, riskFieldCount: 2, buttons: ['保存', 'submit'] },
      counts: { areaCount: 2, invoiceCount: 1, attachmentCount: 0 },
    });
    expect(buttonReviewReads).toBe(0);
    expect(buttonCallbackCalls).toBe(0);
  });

  it('提交提示按页面颜色优先级记录，缺失或截断的数组不输出准确计数', () => {
    expect(collectBillOverview({ submitStatus: { success: true, warning: true }, complianceObj: {} })).toEqual({
      health: { submitStatus: 'warning', complianceFieldCount: 0 },
    });
    expect(collectBillOverview({ submitStatus: { success: true } })?.health?.submitStatus).toBe('success');
    expect(collectBillOverview({
      template: [{ __kind: 'truncated' }], riskFields: [{ __kind: 'unreadable' }],
      data: { invoiceDTOS: [{ __kind: 'truncated' }], fileList: [{ __kind: 'circular' }], zfsAttachmentDtos: [{ id: 1 }] },
    })).toBeUndefined();
    expect(collectBillOverview({ data: { invoiceDTOS: [], zfsAttachmentDtos: [{ id: 1 }] } })?.counts).toEqual({
      invoiceCount: 0, attachmentCount: 1,
    });
  });

  it('采集宿主警告规则名称，不执行函数，并区分未采集与空注册表', () => {
    const component = { template: [], data: {} };
    const registry: Record<string, unknown> = {
      stayAmount: { validateFunc: () => { throw new Error('不得执行警告规则'); } },
      disabled: null,
    };
    const collector = createBillTemplateCollector(component, { warningRules: registry });
    expect(collector.collect().config?.warningRuleNames).toEqual(['stayAmount']);
    registry.spareS42 = { sources: [] };
    expect(collector.collect().config?.warningRuleNames).toEqual(['stayAmount', 'spareS42']);
    expect(createBillTemplateCollector(component).collect().config).not.toHaveProperty('warningRuleNames');
    expect(createBillTemplateCollector(component, { warningRules: {} }).collect().config?.warningRuleNames).toEqual([]);
  });

  it('动态配置评估只修改字段浅拷贝', () => {
    const field = { fieldCode: 'amount', fieldType: 'number' };
    const component = {
      template: [{ areaCode: 'boeHeader', areaFields: [field] }],
      data: { boeHeader: [{ amount: 10 }] },
      billInfo: { boeTypeCode: 'CL02' },
    };
    const collector = createBillTemplateCollector(component, {
      getDynamicConfig: ({ field: copy, controlName, billData, sourceType }) => {
        expect(billData).toMatchObject({ data: component.data, billInfo: component.billInfo });
        expect(sourceType).toBe('pc');
        Object.assign(copy as object, { [`_${String(controlName)}Flag`]: 'on' });
        return controlName !== 'show';
      },
    });
    const snapshot = mergeContributions('CL02:active', {
      projectCode: 'demo',
      environment: 'test',
      adapterVersion: '0.1.0',
    }, [collector]);
    expect(field).not.toHaveProperty('_showFlag');
    expect(snapshot.config.fieldRuntimeStates?.[0]).toMatchObject({ visible: false, editable: true, required: true });
    expect(snapshot.config.fieldRuntimeStates?.[0]).not.toHaveProperty('value');
    expect(getFieldDetail(snapshot, { areaCode: 'boeHeader', fieldCode: 'amount', rowIndex: 0 })?.value).toBe(10);
  });

  it('限制每个区域采集的运行态行数，并保留原始行值', () => {
    const component = {
      template: [{ areaCode: 'detail', areaFields: [{ fieldCode: 'amount' }] }],
      data: { detail: Array.from({ length: 52 }, (_, amount) => ({ amount })) },
    };
    const collect = (maxRuntimeStateRows?: number) => createBillTemplateCollector(component, {
      getDynamicConfig: () => true,
      ...(maxRuntimeStateRows === undefined ? {} : { maxRuntimeStateRows }),
      compatibility: { collection: { status: 'partial', reasons: ['existing'] } },
    });
    const small = collect(2);
    const snapshot = mergeContributions('bill', { projectCode: 'demo', environment: 'test', adapterVersion: 'test' }, [small]);
    expect(snapshot.config.fieldRuntimeStates?.map(({ rowIndex }) => rowIndex)).toEqual([0, 1]);
    expect(snapshot.warnings).toContain('区域 detail 共 52 行，仅采集前 2 行字段运行态');
    expect(snapshot.meta.compatibility?.collection).toEqual({ status: 'partial', reasons: ['existing', 'runtime-states-row-limit'] });
    expect(getFieldDetail(snapshot, { areaCode: 'detail', fieldCode: 'amount', rowIndex: 2 })).toMatchObject({ value: 2 });
    expect(getFieldDetail(snapshot, { areaCode: 'detail', fieldCode: 'amount', rowIndex: 2 })?.runtimeState).toBeUndefined();
    expect(collect().collect().config?.fieldRuntimeStates).toHaveLength(50);
    expect(collect(0).collect().config?.fieldRuntimeStates).toHaveLength(50);
  });

  it('同区域重复字段在 fieldRuntimeStates 中记录各自 fieldIndex，getFieldDetail 按索引匹配状态', () => {
    const component = {
      template: [{
        areaCode: 'boeHeader',
        areaFields: [
          { fieldCode: 'leId', fieldName: '核算主体', fieldType: 'table', isShow: true },
          { fieldCode: 'leId', fieldName: '核算主体ID', fieldType: 'input', isShow: false },
        ],
      }],
      data: { boeHeader: [{ leId: '100' }] },
      billInfo: { boeTypeCode: 'CL02' },
    };
    const collector = createBillTemplateCollector(component, {
      getDynamicConfig: ({ field, controlName }) => {
        if (controlName === 'show') return Boolean((field as Record<string, unknown>).isShow);
        return true;
      },
    });
    const snapshot = mergeContributions('CL02:active', {
      projectCode: 'demo',
      environment: 'test',
      adapterVersion: '0.2.13',
    }, [collector]);

    expect(snapshot.config.fieldRuntimeStates).toEqual([
      expect.objectContaining({ areaCode: 'boeHeader', fieldCode: 'leId', rowIndex: 0, fieldIndex: 0, visible: true }),
      expect.objectContaining({ areaCode: 'boeHeader', fieldCode: 'leId', rowIndex: 0, fieldIndex: 1, visible: false }),
    ]);
    const secondDetail = getFieldDetail(snapshot, { areaCode: 'boeHeader', fieldCode: 'leId', rowIndex: 0, fieldIndex: 1 });
    expect(secondDetail?.runtimeState?.fieldIndex).toBe(1);
    expect(secondDetail?.runtimeState?.visible).toBe(false);
  });

  it('同一组件身份跨采集稳定，且与另一个同类型草稿隔离', () => {
    const component = { template: [], data: { boeHeader: [{ amount: 10 }] } };
    const collector = createBillTemplateCollector(component);
    const key = collector.collect().meta?.runtimeInstanceKey;
    component.data.boeHeader[0]!.amount = 20;
    expect(key).toMatch(/^inst-\d+$/);
    expect(collector.collect().meta?.runtimeInstanceKey).toBe(key);
    expect(createBillTemplateCollector(component).collect().meta?.runtimeInstanceKey).toBe(key);
    expect(createBillTemplateCollector({ ...component }).collect().meta?.runtimeInstanceKey).not.toBe(key);
  });

  it('仅在显式提供 DTO 回调时采集其返回值', () => {
    let calls = 0;
    const collector = createBillTemplateCollector({ template: [] }, {
      getFormattedBoeDto: () => { calls += 1; return { amount: 20 }; },
    });
    expect(calls).toBe(0);
    expect(collector.collect().runtime).toMatchObject({ formattedBoeDto: { amount: 20 }, formattedDtoStatus: 'available' });
    expect(calls).toBe(1);
  });

  it('没有显式 formatter 时不调用 dataFormat', () => {
    let called = false;
    const component = {
      template: [],
      data: {},
      dataFormat() { called = true; },
    };
    const contribution = createBillTemplateCollector(component).collect();
    expect(called).toBe(false);
    expect(contribution.runtime?.formattedDtoStatus).toBe('skipped');
  });

  it('净化并采集区域属性描述', () => {
    const contribution = createBillTemplateCollector({ template: [], data: {} }, {
      areaConfig: {
        line: [{ code: 'areaName', label: '显示名称', classify: 'base', type: 'text', required: true }],
      },
    }).collect();
    expect(contribution.config?.areaDescriptors).toEqual({
      line: [{ code: 'areaName', label: '显示名称', classify: 'base', type: 'text' }],
    });
  });

  it('按需采集关联申请快照，回调异常只生成 warning', () => {
    const component = { template: [], data: {} };
    const captured = createBillTemplateCollector(component, {
      getApplySnapshot: (current) => {
        expect(current).toBe(component);
        return { lastApplyBoeData: [{ applyHeader: [{ id: '1' }] }], lastTransData: { boeHeader: [{ id: '1' }] } };
      },
    }).collect();
    expect(captured.applyBoe?.lastApplyBoeData).toHaveLength(1);

    const failed = createBillTemplateCollector(component, {
      getApplySnapshot: () => { throw new Error('snapshot failed'); },
    }).collect();
    expect(failed.applyBoe).toBeUndefined();
    expect(failed.warnings?.[0]).toContain('snapshot failed');
  });
});

describe('Travel Collector', () => {
  it('采集当前人员与对象形式的标准日期', () => {
    const contribution = createTravelCollector({
      person: { employeeId: 'E01', employeeName: '张三', postId: 'P01', postName: '经理' },
      standardDates: [{ date: '2026-08-01', travelSite: '武汉' }],
    }).collect();
    expect(contribution.travel?.currentPerson).toEqual({
      employeeId: 'E01', employeeName: '张三', postId: 'P01', postName: '经理',
    });
    expect(contribution.travel?.standardDates).toEqual([{ date: '2026-08-01', travelSite: '武汉' }]);
  });

  it('低版本只采集宿主逐日标准金额而不改写原始行程', () => {
    const original = { expenseDate: '2026-08-01', travelSite: '武汉', employeeId: 'E01', expenseAmount: 120 };
    const component = {
      data: { boeHeader: [{ employeeId: 'E01' }], zfsBoeCalendarDTOS: [original] },
      standardParams: { empId: 'E01' },
      standardAmount: { 武汉: [{ standardAmount: 100 }] },
      get calendarData() {
        return [{ expenseDate: '2026-08-01', travelSite: '武汉', BT01_standard: 100, totalAmount: 120 }];
      },
    };
    const contribution = createTravelCollector(component, { legacyMode: true }).collect();
    expect(contribution.travel?.calendarData).toEqual([original]);
    expect(contribution.travel?.calculatedCalendarStandards).toEqual([
      { expenseDate: '2026-08-01', travelSite: '武汉', BT01_standard: 100 },
    ]);
    expect(component.data.zfsBoeCalendarDTOS[0]).toEqual(original);
  });
});
