import { describe, expect, it } from 'vitest';
import type { BoeInspectionSnapshot, RuleEvaluation } from '@zfs-boe-inspector/shared-types';
import { presentIssues } from '../../../apps/extension/src/panel/issuePresenter';

function createBaseSnapshot(): BoeInspectionSnapshot {
  return {
    schemaVersion: 1,
    instanceId: 'SR39:1001',
    capturedAt: '2026-12-08T00:00:00Z',
    meta: { projectCode: 'demo', environment: 'test', adapterVersion: '0.2.13' },
    config: {
      template: [
        {
          areaCode: 'boeHeader',
          areaName: '主表区',
          areaFields: [
            { fieldCode: 'leId', fieldName: '核算主体', fieldType: 'table', isShow: true, uniqueKey: 'c6f6fb4781e84c0faf7feeb8d324c460' },
            { fieldCode: 'leId', fieldName: '核算主体ID', fieldType: 'input', isShow: false },
            { fieldCode: 'paperAccessories', fieldName: '扫描方式', fieldType: 'select', isCascade: true },
            { fieldCode: 'qcFlag', fieldName: '是否期初', fieldType: 'switch', isShow: false, isRequire: true },
            { fieldCode: 'visibleDup', fieldName: '重复可见A', fieldType: 'input', isShow: true },
            { fieldCode: 'visibleDup', fieldName: '重复可见B', fieldType: 'input', isShow: true },
          ],
        },
        {
          areaCode: 'boeHeaderChild',
          areaName: '补充信息',
          areaFields: [
            { fieldCode: 'vendorId', fieldName: '收款方', fieldType: 'table', computed: '${boeHeaderChild.vendorId}' },
          ],
        },
      ],
    },
    runtime: {
      rawBillData: {
        boeHeader: [{ qcFlag: '' }],
      },
    },
  };
}

describe('问题列表语义翻译与精准事实提取', () => {
  it('仅展示巡检盲区，保留同类诊断里真正的问题', () => {
    const evaluation = (ruleId: string, category: RuleEvaluation['category'] = 'field-config'): RuleEvaluation => ({
      ruleId, category, status: 'skipped', summary: ruleId, evidencePaths: [],
    });
    const preserved = [
      evaluation('FIELD_WARNING_RULE_MISSING'),
      evaluation('FIELD_COLOR_SET_VALUE_MISSING'),
      evaluation('TRAVEL_COLLECTION_INCOMPLETE', 'travel-standard'),
      { ...evaluation('VALIDATION_CONFIG_INVALID', 'validation-rule'), status: 'issue' as const, severity: 'error' as const },
    ];
    const results = presentIssues(createBaseSnapshot(), [
      evaluation('FIELD_ROW_KEY_MISSING'),
      evaluation('FIELD_TRANS_SOURCE_UNVERIFIED'),
      evaluation('VALIDATION_RULE_UNVERIFIED', 'validation-rule'),
      evaluation('CALCULATION_RULE_UNVERIFIED', 'calculation-rule'),
      evaluation('DYNAMIC_RULE_UNVERIFIED', 'dynamic-rule'),
      evaluation('APPLY_BOE_MAPPING_UNVERIFIED', 'apply-boe'),
      ...preserved,
    ]);
    expect(results.map((item) => item.evaluation)).toEqual(preserved);
  });

  it('明细行问题显示受影响行的值并跳转该行，而不是第一行', () => {
    const snapshot = createBaseSnapshot();
    snapshot.runtime.rawBillData = { boeHeader: [{ qcFlag: '首行非空' }, { qcFlag: '' }] };
    const [item] = presentIssues(snapshot, [{
      ruleId: 'FIELD_REQUIRED_READONLY_EMPTY', category: 'field-config', status: 'issue', severity: 'error',
      summary: '必填字段 boeHeader.qcFlag 不可编辑且没有值（第 2 行）',
      evidencePaths: ['config.template.0.areaFields.3', 'runtime.rawBillData.boeHeader.1.qcFlag'],
    }]);
    expect(item?.headline).toContain('第 2 行');
    expect(item?.facts).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: '当前值', value: '空' }),
      expect.objectContaining({ label: '受影响行', value: '第 2 行' }),
    ]));
    expect(item?.targets.map(({ selection }) => selection)).toEqual([
      { areaCode: 'boeHeader', fieldCode: 'qcFlag', fieldIndex: 3, rowIndex: 1 },
    ]);
  });

  it('重复字段按显隐区分错误与警告，并生成对比事实和简洁按钮名', () => {
    const snapshot = createBaseSnapshot();
    const evaluations: RuleEvaluation[] = [
      {
        ruleId: 'FIELD_DUPLICATE_IN_AREA',
        category: 'field-config',
        status: 'issue',
        severity: 'error',
        summary: '区域 boeHeader 中字段 leId 重复',
        evidencePaths: ['config.template.0.areaFields.0.fieldCode', 'config.template.0.areaFields.1.fieldCode'],
      },
      {
        ruleId: 'FIELD_DUPLICATE_IN_AREA',
        category: 'field-config',
        status: 'issue',
        severity: 'error',
        summary: '区域 boeHeader 中字段 visibleDup 重复',
        evidencePaths: ['config.template.0.areaFields.4.fieldCode', 'config.template.0.areaFields.5.fieldCode'],
      },
    ];

    const [hiddenDup, bothVisibleDup] = presentIssues(snapshot, evaluations);
    expect(hiddenDup?.displaySeverity).toBe('warning');
    expect(hiddenDup?.severityLabel).toBe('警告');
    expect(hiddenDup?.headline).toContain('「核算主体」与「核算主体ID」');
    expect(hiddenDup?.headline).toContain('重复配了 2 个');
    expect(hiddenDup?.plainSummary).toContain('只在不同条件下轮流显示');
    expect(hiddenDup?.search).toContain('轮流显示');
    expect(JSON.stringify(hiddenDup?.facts)).not.toContain('c6f6fb4781e84c0faf7feeb8d324c460');
    expect(hiddenDup?.facts.map((fact) => `${fact.label}:${fact.value}`)).toEqual([
      '#1 核算主体:弹窗选择 · 显示',
      '#2 核算主体ID:文本框 · 隐藏',
      '编码:leId',
    ]);
    expect(hiddenDup?.targets.map((target) => target.shortLabel)).toEqual(['核算主体 #1', '核算主体ID #2']);
    expect(hiddenDup?.search).toContain('field_duplicate_in_area');

    expect(bothVisibleDup?.displaySeverity).toBe('error');
    expect(bothVisibleDup?.severityLabel).toBe('错误');
  });

  it('级联缺少上级字段、必填隐藏与自循环依赖翻译为中文字段名与设计器位点', () => {
    const snapshot = createBaseSnapshot();
    const evaluations: RuleEvaluation[] = [
      {
        ruleId: 'FIELD_RELATION_CONFIG_INVALID',
        category: 'field-config',
        status: 'issue',
        severity: 'warning',
        summary: '级联字段 boeHeader.paperAccessories 缺少上级字段配置',
        evidencePaths: ['config.template.0.areaFields.2'],
      },
      {
        ruleId: 'FIELD_REQUIRED_HIDDEN',
        category: 'field-config',
        status: 'issue',
        severity: 'error',
        summary: '必填字段 boeHeader.qcFlag 当前被隐藏',
        evidencePaths: ['config.template.0.areaFields.3', 'runtime.rawBillData.boeHeader.0.qcFlag'],
      },
      {
        ruleId: 'FIELD_COMPUTE_CYCLE',
        category: 'field-config',
        status: 'issue',
        severity: 'error',
        summary: '计算字段存在循环依赖：boeHeaderChild.vendorId → boeHeaderChild.vendorId',
        evidencePaths: ['config.template.1.areaFields.0'],
      },
    ];

    const [cascade, requiredHidden, selfCycle] = presentIssues(snapshot, evaluations);
    expect(cascade?.headline).toBe('「扫描方式」勾了级联，但没选上级字段');
    expect(cascade?.designerLocation).toContain('前置字段');
    expect(cascade?.targets[0]?.shortLabel).toBe('扫描方式');

    expect(requiredHidden?.displaySeverity).toBe('info');
    expect(requiredHidden?.severityLabel).toBe('提示');
    expect(requiredHidden?.headline).toBe('「是否期初」设为必填，但当前隐藏');
    expect(requiredHidden?.facts).toContainEqual({ label: '当前提交', value: '不检查此字段的必填' });
    expect(requiredHidden?.plainSummary).not.toContain('billValid');
    expect(requiredHidden?.impact).toContain('billValid#requiredValidate');

    expect(selfCycle?.headline).toContain('补充信息「收款方」');
    expect(selfCycle?.headline).toContain('引用了自身');
    expect(selfCycle?.areaCodes).toEqual(['boeHeaderChild']);
  });

  it('多来源写入冲突展示为警告，并定位目标字段和两个普通转换来源', () => {
    const snapshot = createBaseSnapshot();
    const [item] = presentIssues(snapshot, [{
      ruleId: 'FIELD_TRANS_MULTI_SOURCE_CONFLICT',
      category: 'field-config',
      status: 'issue',
      severity: 'warning',
      summary: '目标字段 boeHeaderChild.vendorId 有多个写入来源',
      actual: {
        target: 'boeHeaderChild.vendorId',
        sources: [
          { areaCode: 'boeHeader', fieldCode: 'paperAccessories', path: 'config.template.0.areaFields.2' },
          { areaCode: 'boeHeader', fieldCode: 'qcFlag', path: 'config.template.0.areaFields.3' },
        ],
      },
      evidencePaths: [
        'config.template.1.areaFields.0',
        'config.template.0.areaFields.2.trans',
        'config.template.0.areaFields.3.trans',
      ],
    }]);
    expect(item).toMatchObject({
      displaySeverity: 'warning',
      severityLabel: '警告',
      headline: '「收款方」 可由 2 个字段自动带出',
      designerLocation: '数据源 · 字段转换(trans)',
      areaCodes: ['boeHeaderChild', 'boeHeader'],
    });
    expect(item?.facts.map(({ label, value }) => [label, value])).toEqual([
      ['来源 #1', '主表区「扫描方式」 · 显示（默认）'],
      ['来源 #2', '主表区「是否期初」 · 隐藏'],
    ]);
    expect(item?.facts.every(({ tone }) => !tone)).toBe(true);
    expect(item?.plainSummary).toContain('后触发的来源可能覆盖先带出的值');
    expect(item?.search).toContain('boeheaderchild.vendorid');
    expect(item?.targets.map(({ selection }) => selection)).toEqual([
      { areaCode: 'boeHeaderChild', fieldCode: 'vendorId', rowIndex: 0, fieldIndex: 0 },
      { areaCode: 'boeHeader', fieldCode: 'paperAccessories', rowIndex: 0, fieldIndex: 2 },
      { areaCode: 'boeHeader', fieldCode: 'qcFlag', rowIndex: 0, fieldIndex: 3 },
    ]);
  });

  it('未知规则兜底自动把 areaCode.fieldCode 翻译为中文区域与字段名', () => {
    const snapshot = createBaseSnapshot();
    const evaluations: RuleEvaluation[] = [
      {
        ruleId: 'CUSTOM_RULE_UNKNOWN',
        category: 'field-config',
        status: 'issue',
        severity: 'info',
        summary: '自定义检查发现 boeHeader.qcFlag 需要关注',
        evidencePaths: ['config.template.0.areaFields.3'],
      },
    ];

    const [item] = presentIssues(snapshot, evaluations);
    expect(item?.headline).toBe('自定义检查发现 主表区「是否期初」 需要关注');
    expect(item?.severityLabel).toBe('提示');
  });

  it('存在共享或旧版 fieldRuntimeStates 时，一显一隐与动态条件互斥重复项仍展示为警告且各显其态', () => {
    const snapshot = createBaseSnapshot();
    snapshot.config.template = [
      {
        areaCode: 'boeHeader',
        areaName: '主表区',
        areaFields: [
          { fieldCode: 'leId', fieldName: '核算主体', fieldType: 'table', isShow: true, uniqueKey: 'c6f6fb4781e84c0faf7feeb8d324c460' },
          { fieldCode: 'leId', fieldName: '核算主体ID', fieldType: 'input', isShow: false },
          { fieldCode: 'vendorId', fieldName: '收款方A', fieldType: 'table', isShow: true, show: '{"method":"every","conditions":[{"code":"boeHeader.flag","value":"1"}]}' },
          { fieldCode: 'vendorId', fieldName: '收款方B', fieldType: 'tabs', isShow: true, formShow: [{ condition: '{}', flag: 2 }] },
          { fieldCode: 'staticDup', fieldName: '静态可见A', fieldType: 'input', isShow: true, show: 'true' },
          { fieldCode: 'staticDup', fieldName: '静态可见B', fieldType: 'input', isShow: true, show: { method: 'every', conditions: [] } },
          { fieldCode: 'tripleDup', fieldName: '三重复1', fieldType: 'input', isShow: true },
          { fieldCode: 'tripleDup', fieldName: '三重复2', fieldType: 'input', isShow: true },
          { fieldCode: 'tripleDup', fieldName: '三重复3', fieldType: 'input', isShow: false },
        ],
      },
    ];
    // 模拟旧 Adapter 场景：既有单条共享 visible: true，也有无 fieldIndex 的两条状态
    snapshot.config.fieldRuntimeStates = [
      { areaCode: 'boeHeader', fieldCode: 'leId', rowIndex: 0, visible: true },
      { areaCode: 'boeHeader', fieldCode: 'vendorId', rowIndex: 0, visible: true },
      { areaCode: 'boeHeader', fieldCode: 'vendorId', rowIndex: 0, visible: false },
    ];

    const evaluations: RuleEvaluation[] = [
      {
        ruleId: 'FIELD_DUPLICATE_IN_AREA',
        category: 'field-config',
        status: 'issue',
        severity: 'error',
        summary: '区域 boeHeader 中字段 leId 重复',
        evidencePaths: ['config.template.0.areaFields.0.fieldCode', 'config.template.0.areaFields.1.fieldCode'],
      },
      {
        ruleId: 'FIELD_DUPLICATE_IN_AREA',
        category: 'field-config',
        status: 'issue',
        severity: 'error',
        summary: '区域 boeHeader 中字段 vendorId 重复',
        evidencePaths: ['config.template.0.areaFields.2.fieldCode', 'config.template.0.areaFields.3.fieldCode'],
      },
      {
        ruleId: 'FIELD_DUPLICATE_IN_AREA',
        category: 'field-config',
        status: 'issue',
        severity: 'error',
        summary: '区域 boeHeader 中字段 staticDup 重复',
        evidencePaths: ['config.template.0.areaFields.4.fieldCode', 'config.template.0.areaFields.5.fieldCode'],
      },
      {
        ruleId: 'FIELD_DUPLICATE_IN_AREA',
        category: 'field-config',
        status: 'issue',
        severity: 'error',
        summary: '区域 boeHeader 中字段 tripleDup 重复',
        evidencePaths: [
          'config.template.0.areaFields.6.fieldCode',
          'config.template.0.areaFields.7.fieldCode',
          'config.template.0.areaFields.8.fieldCode',
        ],
      },
    ];

    const [sharedHiddenDup, dynamicDup, staticShowDup, tripleDup] = presentIssues(snapshot, evaluations);

    expect(sharedHiddenDup?.displaySeverity).toBe('warning');
    expect(sharedHiddenDup?.severityLabel).toBe('警告');
    expect(sharedHiddenDup?.facts.map((fact) => `${fact.label}:${fact.value}`)).toEqual([
      '#1 核算主体:弹窗选择 · 显示',
      '#2 核算主体ID:文本框 · 隐藏',
      '编码:leId',
    ]);

    expect(dynamicDup?.displaySeverity).toBe('warning');
    expect(dynamicDup?.severityLabel).toBe('警告');
    expect(dynamicDup?.facts.map((fact) => `${fact.label}:${fact.value}`)).toEqual([
      '#1 收款方A:弹窗选择 · 显示（动态显隐）',
      '#2 收款方B:多页签选择 · 隐藏（动态显隐）',
      '编码:vendorId',
    ]);

    expect(staticShowDup?.displaySeverity).toBe('error');
    expect(tripleDup?.displaySeverity).toBe('error');
  });

  it('问题列表文案不包含猜测性措辞，并准确展示必填空只读的可见事实', () => {
    const snapshot = createBaseSnapshot();
    const evaluations: RuleEvaluation[] = [
      {
        ruleId: 'FIELD_REQUIRED_READONLY_EMPTY',
        category: 'field-config',
        status: 'issue',
        severity: 'error',
        summary: '必填字段 boeHeader.visibleDup 不可编辑且没有值',
        evidencePaths: ['config.template.0.areaFields.4', 'runtime.rawBillData.boeHeader.0.visibleDup'],
      },
      {
        ruleId: 'FIELD_REQUIRED_HIDDEN',
        category: 'field-config',
        status: 'issue',
        severity: 'info',
        summary: '动态显隐字段 boeHeader.qcFlag 当前隐藏，前端提交校验已跳过必填',
        evidencePaths: ['config.template.0.areaFields.3', 'runtime.rawBillData.boeHeader.0.qcFlag'],
      },
      {
        ruleId: 'FIELD_LINK_CONFIG_INCOMPLETE',
        category: 'field-config',
        status: 'issue',
        severity: 'warning',
        summary: '字段 boeHeader.paperAccessories 启用了链接但缺少 URL',
        evidencePaths: ['config.template.0.areaFields.2.link'],
      },
      {
        ruleId: 'FIELD_DATASOURCE_INCOMPLETE',
        category: 'field-config',
        status: 'issue',
        severity: 'warning',
        summary: '字段 boeHeader.paperAccessories 配置了数据源类型 002，但快照中未发现数据源配置',
        evidencePaths: ['config.template.0.areaFields.2.dataSourceType'],
      },
    ];
    const presented = presentIssues(snapshot, evaluations);
    expect(presented[0]?.facts.some((fact) => fact.label === '当前显隐' && fact.value === '显示')).toBe(true);
    for (const item of presented) {
      expect(`${item.headline} ${item.impact} ${item.actionGuide}`).not.toMatch(/大概率|可能|或许|极易/);
    }
  });
});
