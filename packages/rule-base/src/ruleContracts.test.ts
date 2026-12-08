import { describe, expect, it, vi } from 'vitest';
import { runInspection } from '@zfs-boe-inspector/core';
import {
  SNAPSHOT_SCHEMA_VERSION,
  type BoeInspectionSnapshot,
  type RuleCategory,
} from '@zfs-boe-inspector/shared-types';
import { baseRuleEvaluators } from './index';

const VALID_CATEGORIES = new Set<RuleCategory>([
  'field-config',
  'travel-standard',
  'validation-rule',
  'calculation-rule',
  'dynamic-rule',
  'apply-boe',
]);

const RULE_ID_PATTERN = /^[A-Z][A-Z0-9_]+$/;

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  Object.freeze(value);
  for (const key of Object.keys(value as Record<string, unknown>)) {
    deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

function createSampleSnapshots(): Array<{ name: string; snapshot: BoeInspectionSnapshot }> {
  const base: BoeInspectionSnapshot = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    instanceId: 'CL02:1001',
    capturedAt: '2026-09-20T00:00:00.000Z',
    meta: {
      projectCode: 'demo',
      environment: 'test',
      adapterVersion: '0.2.13',
      boeTypeCode: 'CL02',
    },
    runtime: {
      rawBillData: {
        boeHeader: [{ amount: 120, city: 'SZ', labelCity: '深圳' }],
        boeLines: [{ lineAmount: 120, startDate: '2026-09-01', endDate: '2026-09-02' }],
      },
      formattedDtoStatus: 'skipped',
    },
    config: {
      template: [
        {
          areaCode: 'boeHeader',
          areaFields: [
            { fieldCode: 'amount', fieldType: 'amount', requireSet: 'true', show: 'true', edit: 'true' },
            { fieldCode: 'city', fieldType: 'table-search', labelCode: 'labelCity', rowKey: 'id', requestUrl: '/api/city' },
          ],
        },
        {
          areaCode: 'boeLines',
          areaFields: [
            { fieldCode: 'lineAmount', fieldType: 'amount', calculate: '{"formula":"${boeHeader.amount}"}' },
            { fieldCode: 'startDate', fieldType: 'date' },
            { fieldCode: 'endDate', fieldType: 'date' },
          ],
        },
      ],
      warningRuleNames: ['stayAmount'],
    },
    warnings: [],
  };

  const empty: BoeInspectionSnapshot = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    instanceId: 'EMPTY:1',
    capturedAt: '2026-09-20T00:00:00.000Z',
    meta: { projectCode: 'demo', environment: 'test', adapterVersion: '0.2.13' },
    runtime: { rawBillData: {}, formattedDtoStatus: 'skipped' },
    config: { template: [] },
    warnings: [],
  };

  const legacyPartial: BoeInspectionSnapshot = {
    ...base,
    instanceId: 'LEGACY:1',
    meta: {
      ...base.meta,
      compatibility: {
        profile: 'runtime-only',
        fieldRuntime: 'unavailable',
        trace: 'unavailable',
        travelRequestHistory: 'unavailable',
        collection: { status: 'partial', reasons: ['truncated'] },
      },
    },
    travel: {
      inspectionMode: 'legacy',
      collection: { status: 'partial', reasons: ['budget'] },
      standardResults: { 'SZ_2026-09-01': 500 },
    },
  };

  const brokenConfig: BoeInspectionSnapshot = {
    ...base,
    instanceId: 'BROKEN:1',
    config: {
      template: [
        {
          areaCode: 'boeHeader',
          areaFields: [
            { fieldCode: 'badJson', fieldType: 'input', show: '{invalid', warning: 'unknownRule', defaultValue: { __kind: 'undefined' } },
            { fieldCode: 'badJson', fieldType: 'input' },
            { fieldType: 'table-search', ajax: '/api/missing-code', defaultValue: 'X' },
          ],
        },
        {
          areaCode: 'boeHeader',
          areaFields: [],
        },
      ],
      warningRuleNames: ['stayAmount'],
    },
  };

  return [
    { name: 'valid-base', snapshot: base },
    { name: 'empty', snapshot: empty },
    { name: 'legacy-partial', snapshot: legacyPartial },
    { name: 'broken-config', snapshot: brokenConfig },
  ];
}

describe('Rule Engine 可执行契约约束', () => {
  it('所有内置规则必须是纯函数（不修改深冻结 Snapshot 且确定性一致）', () => {
    for (const { name, snapshot } of createSampleSnapshots()) {
      const frozen = deepFreeze(structuredClone(snapshot));
      const first = baseRuleEvaluators.flatMap((evaluate) => evaluate(frozen));
      const second = baseRuleEvaluators.flatMap((evaluate) => evaluate(frozen));
      expect(first, `规则输出不稳定：${name}`).toEqual(second);
    }
  });

  it('所有规则输出遵守 ID 命名、合法 category/status 及 issue 必须附带非空证据路径', () => {
    for (const { name, snapshot } of createSampleSnapshots()) {
      const report = runInspection(deepFreeze(structuredClone(snapshot)), baseRuleEvaluators);
      expect(report.evaluations.length, `空评估结果：${name}`).toBeGreaterThan(0);

      for (const evaluation of report.evaluations) {
        expect(evaluation.ruleId, `非法 ruleId (${name})`).toMatch(RULE_ID_PATTERN);
        expect(VALID_CATEGORIES.has(evaluation.category), `非法 category: ${evaluation.category}`).toBe(true);
        expect(['passed', 'issue', 'skipped']).toContain(evaluation.status);
        expect(evaluation.summary.trim().length, `空 summary: ${evaluation.ruleId}`).toBeGreaterThan(0);

        if (evaluation.status === 'issue') {
          expect(['error', 'warning', 'info']).toContain(evaluation.severity);
          expect(evaluation.evidencePaths.length, `issue 缺少 evidencePaths: ${evaluation.ruleId}`).toBeGreaterThan(0);
          for (const evidencePath of evaluation.evidencePaths) {
            expect(evidencePath.trim().length, `evidencePaths 存在空路径: ${evaluation.ruleId}`).toBeGreaterThan(0);
            expect(evidencePath, `evidencePaths 包含非法 undefined 片段: ${evaluation.ruleId}`).not.toMatch(/(?:^|\.)undefined(?:\.|$)/);
          }
        }
      }

      const expectedIssues = report.evaluations.filter((item) => item.status === 'issue').length;
      const expectedSkipped = report.evaluations.filter((item) => item.status === 'skipped').length;
      expect(report.summary.issues).toBe(expectedIssues);
      expect(report.summary.skipped).toBe(expectedSkipped);
      expect(report.summary.errors + report.summary.warnings + report.summary.infos).toBe(expectedIssues);
    }
  });

  it('规则评估过程中不发起任何网络请求', () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('规则评估不得调用 fetch');
    });
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', fetchSpy);
    try {
      for (const { snapshot } of createSampleSnapshots()) {
        runInspection(deepFreeze(structuredClone(snapshot)), baseRuleEvaluators);
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.stubGlobal('fetch', originalFetch);
    }
  });
});
