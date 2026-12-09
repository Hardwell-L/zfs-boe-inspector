import { describe, expect, it } from 'vitest';
import type { BoeInspectionSnapshot, JsonValue } from '@zfs-boe-inspector/shared-types';
import { evaluateFieldRules } from './fieldRules';

function createSnapshot(): BoeInspectionSnapshot {
  return {
    schemaVersion: 1,
    instanceId: 'CL02:1',
    capturedAt: '2026-08-27T00:00:00.000Z',
    meta: { projectCode: 'demo', environment: 'test', adapterVersion: '0.1.0' },
    runtime: {
      rawBillData: {
        boeHeader: [{ amount: '', source: 'A' }],
      },
    },
    config: {
      template: [{
        areaCode: 'boeHeader',
        areaFields: [
          {
            fieldCode: 'amount',
            fieldType: 'number',
            require: true,
            currentShow: false,
            currentEdit: false,
            computed: '${boeHeader.missing}',
          },
          {
            fieldCode: 'source',
            fieldType: 'multi-table',
            dataSourceType: 'service',
            trans: '[{"from":"code","to":"amount"},{"from":"name","to":"amount"}]',
          },
        ],
      }],
    },
  };
}

describe('字段规则', () => {
  function colorSnapshot(field: Record<string, JsonValue>): BoeInspectionSnapshot {
    const snapshot = createSnapshot();
    snapshot.config.template = [{ areaCode: 'header', areaFields: [field] }];
    return snapshot;
  }

  it('区域编码重复独立报告 ERROR，不将跨区域字段重复算作区域内重复', () => {
    const snapshot = colorSnapshot({ fieldCode: 'remark' });
    snapshot.config.template.push({ areaCode: 'header', areaFields: [{ fieldCode: 'remark' }] });
    const results = evaluateFieldRules(snapshot);
    expect(results.find(({ ruleId }) => ruleId === 'AREA_DUPLICATE')).toMatchObject({
      status: 'issue', severity: 'error',
      evidencePaths: ['config.template.0.areaCode', 'config.template.1.areaCode'],
    });
    expect(results.find(({ ruleId }) => ruleId === 'FIELD_DUPLICATE_IN_AREA')?.status).toBe('passed');
  });

  it('同名但不同编码的区域不报重复，空区域仍检查编码', () => {
    const snapshot = createSnapshot();
    snapshot.config.template = [
      { areaCode: 'a', areaName: '明细', areaFields: [] },
      { areaCode: 'b', areaName: '明细', areaFields: [] },
    ];
    expect(evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'AREA_DUPLICATE')?.status).toBe('passed');
    snapshot.config.template.push({ areaCode: 'a', areaFields: [] });
    expect(evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'AREA_DUPLICATE')?.severity).toBe('error');
  });

  it('截图的旧条件键与当前字段不一致时定位实际缺失键，而不是 del', () => {
    const snapshot = colorSnapshot({
      fieldCode: 'remark', fieldType: 'textarea',
      colorSet: [{ color: '#FF0800', spareS76: '核算', del: '', type: 'color', operator: 'in' }],
    });
    expect(evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_COLOR_SET_VALUE_MISSING')).toMatchObject({
      status: 'issue', severity: 'error',
      evidencePaths: ['config.template.0.areaFields.0.colorSet.0.remark', 'config.template.0.areaFields.0.fieldCode'],
    });
  });

  it.each(['label', 'text', 'textarea', 'select', 'table-search'])('%s 按宿主分支检查缺失的字符串条件', (fieldType) => {
    const results = evaluateFieldRules(colorSnapshot({
      fieldCode: 'code', labelCode: 'name', fieldType,
      colorSet: [{ type: 'color', color: '#FF0800', operator: 'in' }],
    }));
    const result = results.find(({ ruleId }) => ruleId === 'FIELD_COLOR_SET_VALUE_MISSING');
    expect(result?.severity).toBe('error');
    expect(result?.evidencePaths[0]).toBe(`config.template.0.areaFields.0.colorSet.0.${fieldType === 'table-search' ? 'name' : 'code'}`);
  });

  it.each(['date', 'datetime', 'num', 'amount'])('%s 允许省略范围边界', (fieldType) => {
    const results = evaluateFieldRules(colorSnapshot({
      fieldCode: 'value', fieldType, colorSet: [{ type: 'color', color: '#FF0800' }],
    }));
    expect(results.filter(({ ruleId, status }) => ruleId.startsWith('FIELD_COLOR_SET') && status === 'issue')).toEqual([]);
  });

  it('空字符串条件和缺省 del 有效，table-search 使用 labelCode，支持 JSON 配置', () => {
    const results = evaluateFieldRules(colorSnapshot({
      fieldCode: 'id', labelCode: 'name', fieldType: 'table-search',
      colorSet: JSON.stringify([{ name: '', operator: 'notIn', type: 'color', color: '#FF0800' }]),
    }));
    expect(results.filter(({ ruleId, status }) => ruleId.startsWith('FIELD_COLOR_SET') && status === 'issue')).toEqual([]);
  });

  it('非字符串条件报告格式错误，截断条件跳过判定', () => {
    const evaluate = (condition: JsonValue) => evaluateFieldRules(colorSnapshot({
      fieldCode: 'code', fieldType: 'text', colorSet: [{ code: condition }],
    }));
    expect(evaluate(123).find(({ ruleId }) => ruleId === 'FIELD_COLOR_SET_INVALID')?.severity).toBe('error');
    expect(evaluate({ __kind: 'truncated' }).filter(({ ruleId }) => ruleId.startsWith('FIELD_COLOR_SET'))
      .every(({ status }) => status === 'skipped')).toBe(true);
  });

  it('模板不可用时新增规则跳过判定', () => {
    const snapshot = createSnapshot();
    snapshot.meta.compatibility = { collection: { status: 'unavailable' } } as NonNullable<BoeInspectionSnapshot['meta']['compatibility']>;
    for (const ruleId of ['AREA_DUPLICATE', 'FIELD_COLOR_SET_INVALID', 'FIELD_COLOR_SET_VALUE_MISSING']) {
      expect(evaluateFieldRules(snapshot).find((result) => result.ruleId === ruleId)?.status).toBe('skipped');
    }
  });

  function warningSnapshot(warning: JsonValue, names?: string[]): BoeInspectionSnapshot {
    const snapshot = createSnapshot();
    snapshot.config.template = [{
      areaCode: 'loan',
      areaName: '挂账区',
      areaFields: [{ fieldCode: 'spareS42', fieldName: '结算方式', warning }],
    }];
    if (names !== undefined) snapshot.config.warningRuleNames = names;
    return snapshot;
  }

  it('结算方式误将字段编码配置为警告规则时报告 ERROR 和配置路径', () => {
    const snapshot = warningSnapshot('spareS42', ['actualAmount', 'stayAmount']);
    const result = evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_WARNING_RULE_MISSING');
    expect(result).toMatchObject({
      status: 'issue',
      severity: 'error',
      actual: 'spareS42',
      evidencePaths: ['config.template.0.areaFields.0.warning', 'config.warningRuleNames'],
    });
    expect(result?.summary).toContain('loan.spareS42（结算方式）');
  });

  it.each<[string, JsonValue, string[]]>([
    ['自定义规则', 'spareS42', ['spareS42']],
    ['内置规则', 'stayAmount', ['stayAmount']],
    ['空配置', '', []],
    ['未配置', null, []],
    ['已解析的规则对象', { sources: ['amount'], validateFunc: { __kind: 'function' } }, []],
  ])('%s 不误报规则缺失', (_label, warning, names) => {
    const result = evaluateFieldRules(warningSnapshot(warning, names))
      .find(({ ruleId }) => ruleId === 'FIELD_WARNING_RULE_MISSING');
    expect(result?.status).toBe('passed');
  });

  it('未采集注册表时跳过，已采集的空表仍能确认规则缺失', () => {
    const status = (names?: string[]) => evaluateFieldRules(warningSnapshot('spareS42', names))
      .find(({ ruleId }) => ruleId === 'FIELD_WARNING_RULE_MISSING')?.status;
    expect(status()).toBe('skipped');
    expect(status([])).toBe('issue');
  });

  it('动态、计算和联动规则识别数据源声明的展示字段与回填目标', () => {
    const snapshot = createSnapshot();
    snapshot.runtime.rawBillData = { detail: [] };
    snapshot.config.template = [{ areaCode: 'detail', areaFields: [
      { fieldCode: 'operationSubTypeId', fieldType: 'table-search', labelCode: 'operationSubTypeName',
        dataSource: JSON.stringify({ labelCode: 'nestedLabel', trans: [{ from: 'type', to: 'operationType' }] }) },
      { fieldCode: 'amount', formShow: { code: 'detail.operationSubTypeName' }, formRequire: { code: 'detail.nestedLabel' },
        computed: '${detail.operationType} + ${detail.missing}', prev: { code: 'detail.nestedLabel' },
        nextField: { code: 'detail.operationType' } },
    ] }];
    const missing = evaluateFieldRules(snapshot).filter(({ ruleId, status }) => status === 'issue' && ruleId.endsWith('_REFERENCE_MISSING'));
    expect(missing).toEqual([expect.objectContaining({ ruleId: 'FIELD_COMPUTE_REFERENCE_MISSING', summary: expect.stringContaining('detail.missing') })]);
  });

  it('静态隐藏的必填空只读字段不误报，仍识别计算引用与 trans 冲突', () => {
    const results = evaluateFieldRules(createSnapshot());
    const issueIds = results.filter(({ status }) => status === 'issue').map(({ ruleId }) => ruleId);
    expect(issueIds).not.toContain('FIELD_REQUIRED_HIDDEN');
    expect(issueIds).not.toContain('FIELD_REQUIRED_READONLY_EMPTY');
    expect(issueIds).toContain('FIELD_COMPUTE_REFERENCE_MISSING');
    expect(issueIds).toContain('FIELD_TRANS_TARGET_CONFLICT');
    expect(issueIds).not.toContain('FIELD_ROW_KEY_MISSING');
  });

  it('按 BOE 真实校验边界判断必填隐藏、可见必填空只读、查看态与隐藏区域', () => {
    // 1. 动态显隐 + 当前隐藏 + 必填 + 只读空值 -> FIELD_REQUIRED_HIDDEN 为 info，READONLY_EMPTY 不误报
    const dynamicHidden = createSnapshot();
    dynamicHidden.config.template = [{
      areaCode: 'boeHeader',
      areaFields: [{
        fieldCode: 'amount',
        fieldType: 'number',
        require: true,
        currentShow: false,
        currentEdit: false,
        show: { method: 'every', conditions: [{ code: 'boeHeader.source', value: 'B' }] },
      }],
    }];
    const dynResults = evaluateFieldRules(dynamicHidden);
    expect(dynResults.find(({ ruleId }) => ruleId === 'FIELD_REQUIRED_HIDDEN')).toMatchObject({
      status: 'issue',
      severity: 'info',
    });
    expect(dynResults.find(({ ruleId }) => ruleId === 'FIELD_REQUIRED_READONLY_EMPTY')?.status).toBe('passed');

    // 2. 可见 + 必填 + 只读 + 当前值为空 -> FIELD_REQUIRED_READONLY_EMPTY 为 error
    const visibleReadonly = createSnapshot();
    visibleReadonly.config.template = [{
      areaCode: 'boeHeader',
      areaFields: [{
        fieldCode: 'amount',
        fieldType: 'number',
        require: true,
        currentShow: true,
        currentEdit: false,
      }],
    }];
    expect(evaluateFieldRules(visibleReadonly).find(({ ruleId }) => ruleId === 'FIELD_REQUIRED_READONLY_EMPTY')).toMatchObject({
      status: 'issue',
      severity: 'error',
    });

    // 3. 查看态（boeStatus='view'）或隐藏区域（area.currentShow=false）均不触发必填阻断
    const viewSnapshot = structuredClone(visibleReadonly);
    viewSnapshot.meta.boeStatus = 'view';
    expect(evaluateFieldRules(viewSnapshot).find(({ ruleId }) => ruleId === 'FIELD_REQUIRED_READONLY_EMPTY')?.status).toBe('passed');

    const hiddenAreaSnapshot = structuredClone(visibleReadonly);
    (hiddenAreaSnapshot.config.template[0] as Record<string, JsonValue>).currentShow = false;
    expect(evaluateFieldRules(hiddenAreaSnapshot).find(({ ruleId }) => ruleId === 'FIELD_REQUIRED_READONLY_EMPTY')?.status).toBe('passed');
  });

  function mileageSnapshot(rawBillData: JsonValue): BoeInspectionSnapshot {
    const snapshot = createSnapshot();
    snapshot.meta.boeStatus = 'approval';
    snapshot.runtime.rawBillData = rawBillData;
    snapshot.config.template = [{ areaCode: 'mileage', areaFields: [{
      fieldCode: 'mileage', fieldName: '里程数', fieldType: 'num', isRequire: true,
      isEdit: true, isApproveEdit: false, isAuditEdit: false, defaultInit: 0,
    }] }];
    snapshot.config.fieldRuntimeStates = [{
      areaCode: 'mileage', fieldCode: 'mileage', rowIndex: 0, visible: true, required: true, editable: false,
    }];
    return snapshot;
  }

  const mileageRule = (snapshot: BoeInspectionSnapshot) => evaluateFieldRules(snapshot)
    .find(({ ruleId }) => ruleId === 'FIELD_REQUIRED_READONLY_EMPTY');

  it.each<JsonValue>([{ mileage: [] }, {}])('没有实际里程行时不把占位状态当作字段级拦截：%j', (rawBillData) => {
    expect(mileageRule(mileageSnapshot(rawBillData))?.status).toBe('passed');
  });

  it('审批时实际存在的空行仍检查，只读查看和打印不报错', () => {
    const snapshot = mileageSnapshot({ mileage: [{ mileage: '' }] });
    expect(mileageRule(snapshot)).toMatchObject({ status: 'issue', severity: 'error' });

    snapshot.meta.boeStatus = 'print';
    expect(mileageRule(snapshot)?.status).toBe('passed');

    snapshot.meta.boeStatus = 'approval';
    snapshot.overview = { pageStatus: 'view' };
    expect(mileageRule(snapshot)?.status).toBe('passed');
  });

  const multiSourceIssues = (snapshot: BoeInspectionSnapshot) => evaluateFieldRules(snapshot)
    .filter(({ ruleId, status }) => ruleId === 'FIELD_TRANS_MULTI_SOURCE_CONFLICT' && status === 'issue');

  it.each(['leId', 'boeHeader.leId'])('自身写回 %s 不计入来源，仍提示两个其他字段的写入冲突', (to) => {
    const snapshot = createSnapshot();
    const areaFields = [
      { fieldCode: 'leId', trans: [{ from: 'id', to }] },
      { fieldCode: 'employeeId', trans: [{ from: 'companyId', to: 'leId' }] },
    ];
    snapshot.config.template = [{ areaCode: 'boeHeader', areaFields }];
    expect(multiSourceIssues(snapshot)).toEqual([]);

    areaFields.push({ fieldCode: 'departmentId', trans: [{ from: 'companyId', to: 'leId' }] });
    expect(multiSourceIssues(snapshot)).toEqual([expect.objectContaining({
      severity: 'warning',
      actual: expect.objectContaining({ target: 'boeHeader.leId', sources: [
        expect.objectContaining({ fieldCode: 'employeeId' }),
        expect.objectContaining({ fieldCode: 'departmentId' }),
      ] }),
      evidencePaths: [
        'config.template.0.areaFields.0',
        'config.template.0.areaFields.1.trans',
        'config.template.0.areaFields.2.trans',
      ],
    })]);
  });

  it('不同字段的 trans、数据源、页签和扩展映射共用目标时，只按目标报一条警告', () => {
    const snapshot = createSnapshot();
    const trans = [{ from: 'account', to: 'bankAccount' }];
    snapshot.config.template = [{ areaCode: 'header', areaFields: [
      { fieldCode: 'bankAccount' },
      { fieldCode: 'vendor', trans: JSON.stringify(trans) },
      { fieldCode: 'contract', dataSource: JSON.stringify({ trans }) },
      { fieldCode: 'payee', tabs: [{ trans }, { trans }] },
      { fieldCode: 'extra', extendConfig: JSON.stringify({ trans, tabs: [{ trans }] }) },
    ] }];
    const issues = multiSourceIssues(snapshot);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      severity: 'warning',
      actual: { target: 'header.bankAccount', sources: [
        { fieldCode: 'vendor' },
        { fieldCode: 'contract' },
        { fieldCode: 'payee' },
        { fieldCode: 'extra' },
      ] },
      evidencePaths: [
        'config.template.0.areaFields.0',
        'config.template.0.areaFields.1.trans',
        'config.template.0.areaFields.2.dataSource.trans',
        'config.template.0.areaFields.3.tabs.0.trans',
        'config.template.0.areaFields.3.tabs.1.trans',
        'config.template.0.areaFields.4.extendConfig.trans',
        'config.template.0.areaFields.4.extendConfig.tabs.0.trans',
      ],
    });
  });

  it('关联申请 dataTrans 不计入多来源，混合普通 trans 时也只统计普通 trans', () => {
    const snapshot = createSnapshot();
    const newMapping = { assignArea: 'detail', assignData: [{ fromAreaCode: 'applyDetail', fromFieldCode: 'total', toFieldCode: 'amount' }] };
    snapshot.config.template = [
      { areaCode: 'header', areaFields: [
        { fieldCode: 'applyNew', applyBoeConfig: { dataTrans: [newMapping] } },
        { fieldCode: 'applyOld', applyBoeConfig: JSON.stringify({ dataTrans: [{ fromAreaCode: 'applyHeader', fromFieldCode: 'total', toAreaCode: 'detail', toFieldCode: 'amount' }] }) },
      ] },
      { areaCode: 'detail', areaFields: [
        { fieldCode: 'amount' },
        { fieldCode: 'expense', trans: [{ from: 'defaultAmount', to: 'amount' }] },
      ] },
    ];
    const detail = snapshot.config.template[1] as { areaFields: JsonValue[] };
    expect(multiSourceIssues(snapshot)).toEqual([]);

    const expense = detail.areaFields.pop()!;
    expect(multiSourceIssues(snapshot)).toEqual([]);

    detail.areaFields.push(expense, { fieldCode: 'project', trans: [{ from: 'defaultAmount', to: 'amount' }] });
    expect(multiSourceIssues(snapshot)).toEqual([expect.objectContaining({
      severity: 'warning',
      actual: expect.objectContaining({ target: 'detail.amount', sources: [
        expect.objectContaining({ fieldCode: 'expense' }),
        expect.objectContaining({ fieldCode: 'project' }),
      ] }),
      evidencePaths: [
        'config.template.1.areaFields.0',
        'config.template.1.areaFields.1.trans',
        'config.template.1.areaFields.2.trans',
      ],
    })]);
  });

  it('同一逻辑字段、被覆盖的页签及不同区域的同名目标不会误报多源冲突', () => {
    const snapshot = createSnapshot();
    const trans = [{ from: 'code', to: 'amount' }];
    snapshot.config.template = [
      { areaCode: 'header', areaFields: [
        { fieldCode: 'amount' },
        { fieldCode: 'vendor', tabs: [{ trans }, { trans }] },
        { fieldCode: 'vendor', isShow: false, trans: [...trans, { from: 'name', to: 'amount' }] },
        { fieldCode: 'overridden', tabs: [{ trans }], extendConfig: { tabs: [] } },
      ] },
      { areaCode: 'detail', areaFields: [{ fieldCode: 'amount' }, { fieldCode: 'expense', trans }] },
    ];
    expect(multiSourceIssues(snapshot)).toEqual([]);
    expect(evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_TRANS_TARGET_CONFLICT')?.status).toBe('issue');
  });

  it('模板未采集时跳过多源冲突检查', () => {
    const snapshot = createSnapshot();
    snapshot.meta.compatibility = { collection: { status: 'unavailable' } };
    expect(evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_TRANS_MULTI_SOURCE_CONFLICT')?.status).toBe('skipped');
  });

  it('无法观察数据源原始响应时标记 skipped', () => {
    const result = evaluateFieldRules(createSnapshot()).find(({ ruleId }) => ruleId === 'FIELD_TRANS_SOURCE_UNVERIFIED');
    expect(result?.status).toBe('skipped');
  });

  it.each(['table', 'multi-table'])('%s 未填 rowKey 时说明 fieldCode 回退，不误报警告', (fieldType) => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{
      areaCode: 'loan',
      areaFields: [{ fieldCode: 'refBoeNo', fieldType, lovKey: 'BOE_LOV' }],
    }];
    const result = evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_ROW_KEY_MISSING');
    expect(result?.status).toBe('skipped');
    expect(result?.severity).toBeUndefined();
    expect(result?.summary).toContain('BOE 默认使用 fieldCode（refBoeNo）');
  });

  it.each(['tree', 'asyncTree', 'table-search'])('%s 不套用 table-picker 的 rowKey 检查', (fieldType) => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{
      areaCode: 'loan',
      areaFields: [{ fieldCode: 'refBoeNo', fieldType, dataSourceType: 'service' }],
    }];
    const result = evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_ROW_KEY_MISSING');
    expect(result?.status).toBe('passed');
  });

  it('函数提示指出具体属性和验证边界，证据保留字段定位路径', () => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{
      areaCode: 'boeHeader',
      areaFields: [{
        fieldCode: 'bpCount',
        rules: [{ validator: { __kind: 'function', name: 'validator', length: 3 } }],
        warning: { validateFunc: { __kind: 'function', name: 'validateFunc', length: 3 } },
      }],
    }];
    const result = evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_FUNCTION_UNINSPECTABLE');
    expect(result).toMatchObject({
      status: 'issue',
      severity: 'info',
      evidencePaths: [
        'config.template.0.areaFields.0.rules.0.validator',
        'config.template.0.areaFields.0.warning.validateFunc',
      ],
    });
    expect(result?.summary).toContain('rules.0.validator、warning.validateFunc');
    expect(result?.reason).toContain('此提示不表示配置有误');
  });

  it('数据源提示说明已观察到的空配置，不断言实际加载失败', () => {
    const result = evaluateFieldRules(createSnapshot()).find(({ ruleId }) => ruleId === 'FIELD_DATASOURCE_INCOMPLETE');
    expect(result?.summary).toContain('数据源类型 service');
    expect(result?.reason).toContain('config、staticConfig、requestUrl、service 均为空');
    expect(result?.reason).toContain('不能仅据此认定数据源失效');
  });

  it.each<Record<string, JsonValue>>([
    { options: [{ label: '是', value: 'Y' }] },
    { ajax: '/select/options' },
    { fastCode: 'YES_NO' },
    { options: [] },
    {},
  ])('select 不因缺少 LOV 配置或选项未加载而误报：%j', (config) => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{
      areaCode: 'boeHeader',
      areaFields: [{ fieldCode: 'paperAccessories', fieldType: 'select', dataSourceType: '002', ...config }],
    }];
    const result = evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_DATASOURCE_INCOMPLETE');
    expect(result?.status).toBe('passed');
  });

  it.each([
    ['BOE_LOV', 'passed'],
    ['', 'issue'],
    ['   ', 'issue'],
    [null, 'issue'],
  ])('数据源配置缺失检查识别 lovKey=%s', (lovKey, status) => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{
      areaCode: 'boeHeader',
      areaFields: [{ fieldCode: 'qcFlag', dataSourceType: 'service', lovKey }],
    }];
    const result = evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_DATASOURCE_INCOMPLETE');
    expect(result?.status).toBe(status);
  });

  it('004 主数据、dataSourceId、tabs 与 applyBoeConfig 不误报数据源缺失', () => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{
      areaCode: 'boeHeader',
      areaFields: [
        { fieldCode: 'ccId', dataSourceType: '004', dataSourceId: 'MD_CC' },
        { fieldCode: 'vendorId', dataSourceType: '002', tabs: [{ key: 'emp', requestUrl: '/emp' }] },
        { fieldCode: 'applyBoeId', dataSourceType: '002', applyBoeConfig: { dataTrans: [] } },
      ],
    }];
    expect(evaluateFieldRules(snapshot).filter(({ ruleId, status }) => ruleId === 'FIELD_DATASOURCE_INCOMPLETE' && status === 'issue')).toEqual([]);
  });

  it('link/isCascade 字符串 0 或配齐 linkType/dataMappingSchemeId/linkRuleConfig 不误报', () => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{
      areaCode: 'boeHeader',
      areaFields: [
        { fieldCode: 'billNo', link: '0' },
        { fieldCode: 'contractId', link: true, linkType: 'CONTRACT' },
        { fieldCode: 'outValid', linkType: '1', linkRuleConfig: '{"code":"https://example.com"}' },
        { fieldCode: 'templateUrl', link: '/boe/#/view?id=${boeHeader.id}' },
        { fieldCode: 'scanType', isCascade: '0' },
        { fieldCode: 'city', isCascade: true, dataMappingSchemeId: 'SCHEME_1', beforeFieldRelation: [{ fieldCode: 'country' }] },
      ],
    }];
    const issues = evaluateFieldRules(snapshot).filter(({ status }) => status === 'issue').map(({ ruleId }) => ruleId);
    expect(issues).not.toContain('FIELD_LINK_CONFIG_INCOMPLETE');
    expect(issues).not.toContain('FIELD_RELATION_CONFIG_INVALID');

    const missingOutLink = createSnapshot();
    missingOutLink.config.template = [{
      areaCode: 'boeHeader',
      areaFields: [{ fieldCode: 'outInvalid', linkType: '1' }],
    }];
    expect(evaluateFieldRules(missingOutLink).find(({ ruleId }) => ruleId === 'FIELD_LINK_CONFIG_INCOMPLETE')).toMatchObject({
      status: 'issue',
      severity: 'warning',
    });
  });

  it('金额控件字符串数字默认值不误报类型不一致，且计算循环依赖携带精确字段路径', () => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{
      areaCode: 'boeHeaderChild',
      areaName: '补充信息',
      areaFields: [
        { fieldCode: 'actualTaxDeductible', fieldType: 'amount', defaultValue: '0' },
        { fieldCode: 'vendorId', fieldType: 'table', computed: '${boeHeaderChild.vendorId}' },
      ],
    }];
    const results = evaluateFieldRules(snapshot);
    expect(results.find(({ ruleId }) => ruleId === 'FIELD_DEFAULT_TYPE_MISMATCH')?.status).toBe('passed');
    expect(results.find(({ ruleId }) => ruleId === 'FIELD_COMPUTE_CYCLE')).toMatchObject({
      status: 'issue',
      evidencePaths: ['config.template.0.areaFields.1'],
    });
  });

  it('FIELD_DUPLICATE_IN_AREA 对一显一隐和动态条件互斥重复项降级为 warning', () => {
    const evaluateDuplicate = (
      areaFields: JsonValue[],
      fieldRuntimeStates?: BoeInspectionSnapshot['config']['fieldRuntimeStates'],
    ) => {
      const snapshot = createSnapshot();
      snapshot.config = {
        template: [{ areaCode: 'boeHeader', areaFields }],
        ...(fieldRuntimeStates ? { fieldRuntimeStates } : {}),
      };
      return evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_DUPLICATE_IN_AREA');
    };

    // 1a. 一显一隐 + 带 fieldIndex 的运行态
    expect(evaluateDuplicate(
      [
        { fieldCode: 'leId', fieldName: '核算主体', isShow: true },
        { fieldCode: 'leId', fieldName: '核算主体ID', isShow: false },
      ],
      [
        { areaCode: 'boeHeader', fieldCode: 'leId', rowIndex: 0, fieldIndex: 0, visible: true },
        { areaCode: 'boeHeader', fieldCode: 'leId', rowIndex: 0, fieldIndex: 1, visible: false },
      ],
    )?.severity).toBe('warning');

    // 1b. 一显一隐 + 无 fieldIndex 的旧 Adapter 双条运行态
    expect(evaluateDuplicate(
      [
        { fieldCode: 'leId', fieldName: '核算主体', isShow: true },
        { fieldCode: 'leId', fieldName: '核算主体ID', isShow: false },
      ],
      [
        { areaCode: 'boeHeader', fieldCode: 'leId', rowIndex: 0, visible: true },
        { areaCode: 'boeHeader', fieldCode: 'leId', rowIndex: 0, visible: false },
      ],
    )?.severity).toBe('warning');

    // 1c. 一显一隐 + 仅有单条共享 visible: true 运行态（不应覆盖第 2 项 isShow: false）
    expect(evaluateDuplicate(
      [
        { fieldCode: 'leId', fieldName: '核算主体', isShow: true },
        { fieldCode: 'leId', fieldName: '核算主体ID', isShow: false },
      ],
      [{ areaCode: 'boeHeader', fieldCode: 'leId', rowIndex: 0, visible: true }],
    )?.severity).toBe('warning');

    // 2. 动态条件互斥（show 对象 / JSON 字符串 / formShow 数组 / extendConfig.show）
    expect(evaluateDuplicate([
      { fieldCode: 'vendorId', isShow: true, show: { method: 'every', action: '=', conditions: [{ code: 'boeHeader.onAccountFlag', value: '0' }] } },
      { fieldCode: 'vendorId', isShow: true, show: '{"method":"every","action":"<>","conditions":[{"code":"boeHeader.onAccountFlag","value":"0"}]}' },
    ])?.severity).toBe('warning');

    expect(evaluateDuplicate([
      { fieldCode: 'vendorId', isShow: true },
      { fieldCode: 'vendorId', isShow: true, formShow: [{ condition: '{}', flag: 1 }] },
    ])?.severity).toBe('warning');

    expect(evaluateDuplicate([
      { fieldCode: 'vendorId', isShow: true },
      { fieldCode: 'vendorId', isShow: true, extendConfig: JSON.stringify({ show: { method: 'some', conditions: [{ code: 'boeHeader.type', value: 'A' }] } }) },
    ])?.severity).toBe('warning');
  });

  it('FIELD_DUPLICATE_IN_AREA 在存在两个及以上无条件可见项时保持 error', () => {
    const evaluateDuplicate = (areaFields: JsonValue[]) => {
      const snapshot = createSnapshot();
      snapshot.config = { template: [{ areaCode: 'boeHeader', areaFields }] };
      return evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_DUPLICATE_IN_AREA');
    };

    // 静态 show: 'true' 与空骨架 conditions: [] 不误判为动态条件
    expect(evaluateDuplicate([
      { fieldCode: 'leCode', isShow: true, show: 'true' },
      { fieldCode: 'leCode', isShow: true, show: { method: 'every', conditions: [] } },
    ])?.severity).toBe('error');

    // 3 项重复中虽然第 3 项隐藏，但前 2 项均无条件可见，仍应报 error
    expect(evaluateDuplicate([
      { fieldCode: 'operationSubTypeId', isShow: true },
      { fieldCode: 'operationSubTypeId', isShow: true },
      { fieldCode: 'operationSubTypeId', isShow: false },
    ])?.severity).toBe('error');
  });
});

describe('字段明细行诊断', () => {
  it('聚合第 2、3 行的异常并保留实际行证据', () => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{ areaCode: 'detail', areaFields: [
      { fieldCode: 'cost', fieldType: 'amount' }, { fieldCode: 'count', fieldType: 'number' },
    ] }];
    snapshot.runtime.rawBillData = { detail: [{ cost: 10, count: 1 }, { cost: '', count: '错' }, { cost: null, count: false }] };
    snapshot.config.fieldRuntimeStates = [1, 2].map((rowIndex) => ({
      areaCode: 'detail', fieldCode: 'cost', rowIndex, visible: true, editable: false, required: true, evaluationError: `失败 ${rowIndex}`,
    }));
    const issues = evaluateFieldRules(snapshot).filter(({ status }) => status === 'issue');
    for (const [id, field] of [
      ['FIELD_DYNAMIC_CONFIG_INVALID', 'cost'], ['FIELD_REQUIRED_READONLY_EMPTY', 'cost'], ['FIELD_RUNTIME_TYPE_MISMATCH', 'count'],
    ]) {
      const matches = issues.filter(({ ruleId }) => ruleId === id);
      expect(matches).toHaveLength(1);
      expect(matches[0]?.summary).toContain('第 2、3 行');
      expect(matches[0]?.evidencePaths).toEqual(expect.arrayContaining([
        `runtime.rawBillData.detail.1.${field}`, `runtime.rawBillData.detail.2.${field}`,
      ]));
      expect(matches[0]?.evidencePaths).not.toContain(`runtime.rawBillData.detail.0.${field}`);
    }
  });

  it('不从首行推断未采集明细的动态状态，也不误判截断的数据类型', () => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{ areaCode: 'detail', areaFields: [{ fieldCode: 'cost', fieldType: 'amount',
      _showFlag: 'on', _editFlag: 'off', _requireFlag: 'on', show: [{ operator: 'and' }],
    }] }];
    snapshot.runtime.rawBillData = { detail: [{ cost: 10 }, { cost: '' }, { cost: { __kind: 'truncated' } }] };
    const issues = evaluateFieldRules(snapshot).filter(({ status }) => status === 'issue');
    expect(issues.map(({ ruleId }) => ruleId)).not.toContain('FIELD_REQUIRED_READONLY_EMPTY');
    expect(issues.map(({ ruleId }) => ruleId)).not.toContain('FIELD_RUNTIME_TYPE_MISMATCH');
  });

  it('每区域最多检查 50 行，每个聚合问题最多附带 5 条运行时路径', () => {
    const snapshot = createSnapshot();
    snapshot.config.template = [{ areaCode: 'detail', areaFields: [{ fieldCode: 'cost', fieldType: 'amount' }] }];
    snapshot.runtime.rawBillData = { detail: Array.from({ length: 52 }, (_, index) => ({ cost: index < 44 ? 0 : '错' })) };
    const issues = evaluateFieldRules(snapshot).filter(({ ruleId, status }) => ruleId === 'FIELD_RUNTIME_TYPE_MISMATCH' && status === 'issue');
    expect(issues).toHaveLength(1);
    expect(issues[0]?.summary).toContain('第 45、46、47、48、49、50 行');
    expect(issues[0]?.evidencePaths.filter((path) => path.startsWith('runtime.'))).toHaveLength(5);
  });
});

describe('数据源接口结构证据', () => {
  const sample = { id: 'network-1', at: '2026-12-01', source: 'adapter-xhr' as const, method: 'GET', urlPath: '/api/city',
    ok: true, status: 200, responseShape: 'paged-list' as const, responseRowKeys: ['label'] };
  function fixture(shared = false): BoeInspectionSnapshot {
    const snapshot = createSnapshot();
    snapshot.config.template = [{ areaCode: 'header', areaFields: [
      { fieldCode: 'cityId', fieldType: 'table', requestUrl: '/api/city/', trans: [{ from: 'name', to: 'cityId' }] },
      ...(shared ? [{ fieldCode: 'second', requestUrl: '/api/city' }] : []),
    ] }];
    return snapshot;
  }

  it('可信的唯一接口摘要确认本次样本缺少默认行主键及 trans 源键', () => {
    const snapshot = fixture(); snapshot.networkEvidence = [sample];
    const rows = evaluateFieldRules(snapshot);
    for (const ruleId of ['FIELD_ROW_KEY_MISSING', 'FIELD_TRANS_SOURCE_MISSING']) {
      expect(rows.find((row) => row.ruleId === ruleId)).toMatchObject({ status: 'issue', severity: 'warning',
        evidencePaths: expect.arrayContaining(['networkEvidence.0']) });
    }
    expect(rows.some(({ ruleId }) => ruleId === 'FIELD_TRANS_SOURCE_UNVERIFIED')).toBe(false);
    snapshot.networkEvidence = [{ ...sample, responseRowKeys: ['cityId', 'name'] }];
    expect(evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_ROW_KEY_MISSING')?.status).toBe('passed');
    expect(evaluateFieldRules(snapshot).find(({ ruleId }) => ruleId === 'FIELD_TRANS_SOURCE_MISSING')?.status).toBe('passed');
  });

  it('无证据、共享端点、空列表、失败或截断时均保持未验证', () => {
    const shared = fixture(true); shared.networkEvidence = [sample];
    const variants: NonNullable<BoeInspectionSnapshot['networkEvidence']>[] = [
      [], [{ ...sample, urlPath: '/other/api/city' }], [{ ...sample, responseShape: 'empty-list', responseRowKeys: [] }],
      [{ ...sample, keysTruncated: true }], [sample, { ...sample, ok: false }], [sample, { ...sample, responseRowKeys: ['other'] }],
    ];
    for (const snapshot of [shared, ...variants.map((networkEvidence) => ({ ...fixture(), networkEvidence }))]) {
      const rows = evaluateFieldRules(snapshot);
      expect(rows.find(({ ruleId }) => ruleId === 'FIELD_ROW_KEY_MISSING')?.status).toBe('skipped');
      expect(rows.find(({ ruleId }) => ruleId === 'FIELD_TRANS_SOURCE_UNVERIFIED')?.status).toBe('skipped');
      expect(rows.some(({ ruleId, status }) => ruleId === 'FIELD_TRANS_SOURCE_MISSING' && status === 'issue')).toBe(false);
    }
  });
});
