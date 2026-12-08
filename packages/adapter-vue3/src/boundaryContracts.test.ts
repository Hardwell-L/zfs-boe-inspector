import { describe, expect, it, vi } from 'vitest';
import { createBillTemplateCollector, createTravelCollector } from './collector';
import { BoeInspectorRuntime } from './runtime';

const ALLOWED_BRIDGE_METHODS = new Set([
  'getStatus',
  'getSnapshot',
  'getAreaDetail',
  'getFieldDetail',
  'startFieldPicker',
  'getFieldPickerState',
  'cancelFieldPicker',
  'startPicker',
  'locateSelection',
  'startTrace',
  'stopTrace',
  'getTrace',
  'getTraceUpdate',
  'clearTrace',
]);

describe('Adapter 只读与副作用边界契约', () => {
  it('默认采集与详情读取永不调用宿主业务副作用方法', () => {
    const poison = (name: string) => vi.fn(() => {
      throw new Error(`Inspector 不得默认调用 ${name}()`);
    });

    const spies = {
      dataFormat: poison('dataFormat'),
      checkStandard: poison('checkStandard'),
      beforeSubmit: poison('beforeSubmit'),
      validateRuleByDoCalculate: poison('validateRuleByDoCalculate'),
      getCalculateValue: poison('getCalculateValue'),
      getComputedValue: poison('getComputedValue'),
      transApplyBoeData: poison('transApplyBoeData'),
    };

    const billTemplate = {
      template: [
        {
          areaCode: 'boeHeader',
          areaFields: [
            { fieldCode: 'amount', fieldType: 'amount', validator: poison('field.validator') },
          ],
        },
      ],
      data: { boeHeader: [{ amount: 88 }] },
      billInfo: { boeTypeCode: 'CL02', boeId: '9001' },
      ...spies,
    };

    const travelHost = {
      billInfo: { boeTypeCode: 'CL02', boeId: '9001' },
      calendarData: [],
      standardAmount: {},
      standardAmountParamsObj: {
        'SZ_2026-09-01': { boeDate: '2026-09-01', schemeCode: 'S1', promise: Promise.resolve(1) },
      },
      standardDates: ['2026-09-01'],
      checkStandard: spies.checkStandard,
      beforeSubmit: spies.beforeSubmit,
    };

    const runtime = new BoeInspectorRuntime({
      projectCode: 'demo',
      environment: 'test',
    });
    const disposeBill = runtime.register(createBillTemplateCollector(billTemplate), billTemplate);
    const disposeTravel = runtime.register(createTravelCollector(travelHost), travelHost);

    try {
      const snapshot = runtime.getSnapshot();
      expect(snapshot.runtime.formattedDtoStatus).toBe('skipped');
      expect(runtime.getAreaDetail('boeHeader')?.areaCode).toBe('boeHeader');
      expect(runtime.getFieldDetail({ areaCode: 'boeHeader', fieldCode: 'amount', rowIndex: 0 })?.selection.fieldCode).toBe('amount');

      for (const [name, spy] of Object.entries(spies)) {
        expect(spy, `禁止调用 ${name}`).not.toHaveBeenCalled();
      }
    } finally {
      disposeTravel();
      disposeBill();
    }
  });

  it('getDynamicConfig 抛错时仅记录 evaluationError，不中断采集', () => {
    const component = {
      template: [{ areaCode: 'boeHeader', areaFields: [{ fieldCode: 'amount', fieldType: 'amount' }] }],
      data: { boeHeader: [{ amount: 10 }] },
      billInfo: { boeTypeCode: 'CL02' },
    };
    const runtime = new BoeInspectorRuntime({ projectCode: 'demo', environment: 'test' });
    const dispose = runtime.register(
      createBillTemplateCollector(component, {
        getDynamicConfig: () => {
          throw new Error('dynamic boom');
        },
      }),
    );

    try {
      const snapshot = runtime.getSnapshot();
      expect(snapshot.config.fieldRuntimeStates?.[0]?.evaluationError).toContain('dynamic boom');
    } finally {
      dispose();
    }
  });

  it('Page Bridge 仅暴露固定只读与过程控制白名单方法', () => {
    const runtime = new BoeInspectorRuntime({ projectCode: 'demo', environment: 'test' });
    const bridge = runtime.createBridge() as unknown as Record<string, unknown>;
    const exposedKeys = Object.keys(bridge);
    expect(exposedKeys.length).toBeGreaterThan(0);
    for (const key of exposedKeys) {
      expect(ALLOWED_BRIDGE_METHODS.has(key), `Bridge 暴露了非白名单成员：${key}`).toBe(true);
      expect(typeof bridge[key], `Bridge 成员必须为函数：${key}`).toBe('function');
    }
  });
});
