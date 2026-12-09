import { describe, expect, it } from 'vitest';
import type { BoeInspectionSnapshot } from '@zfs-boe-inspector/shared-types';
import { collectTemplateStaticEndpoints, normalizeSameOriginStaticPath, summarizeJsonResponse } from './networkEvidence';

const snapshot: BoeInspectionSnapshot = {
  schemaVersion: 1, instanceId: 'bill', capturedAt: '2026-12-01T00:00:00Z',
  meta: { projectCode: 'demo', environment: 'test', adapterVersion: 'test' },
  runtime: { rawBillData: {} },
  config: { template: [{ areaCode: 'header', areaFields: [
    { fieldCode: 'city', requestUrl: '/api/city/?secret=hide' },
    { fieldCode: 'apply', dataSource: '{"ajax":"https://demo.test/api/apply"}' },
    { fieldCode: 'shared', ajax: '/api/city' },
    { fieldCode: 'dynamic', requestUrl: '/api/${id}' },
    { fieldCode: 'external', requestUrl: 'https://other.test/api/external' },
  ] }] },
};
describe('受限接口结构摘要', () => {
  it('仅匹配同源静态配置并保留归属歧义', () => {
    const endpoints = collectTemplateStaticEndpoints(snapshot, 'https://demo.test');
    expect([...endpoints.keys()]).toEqual(['/api/city', '/api/apply']);
    expect(endpoints.get('/api/city')?.map(({ fieldCode }) => fieldCode)).toEqual(['city', 'shared']);
    expect(endpoints.get('/api/apply')).toEqual([{ areaCode: 'header', fieldCode: 'apply', fieldIndex: 1, path: 'config.template.0.areaFields.1' }]);
    for (const url of ['http://demo.test/api/city', 'https://other.test/api/city', 'https://user@demo.test/api/city', '//demo.test/api/city',
      '/static/code.js', '/api/%2e%2e/city', '/api/../city', 'blob:https://demo.test/id', '/api/{id}']) {
      expect(normalizeSameOriginStaticPath(url, 'https://demo.test')).toBeUndefined();
    }
    expect(normalizeSameOriginStaticPath('/api/city/?id=private#tag', 'https://demo.test')).toBe('/api/city');
  });

  it('只提取键名和枚举状态，不保存原值与错误文本', () => {
    const cases = [
      ['[{"cityId":"PERSON_VALUE","name":"REAL_NAME"}]', { responseShape: 'array', responseRowKeys: ['cityId', 'name'] }],
      ['{"data":{"rows":[{"id":1}]},"success":true}', { responseShape: 'paged-list', responseRowKeys: ['id'] }],
      ['{"data":{"cityId":1}}', { responseShape: 'object', responseRowKeys: ['cityId'] }],
      ['[]', { responseShape: 'empty-list' }],
      ['"html"', { responseShape: 'unknown' }],
      ['not json', { failureCategory: 'non-json' }],
      ['{"success":false,"message":"SECRET_FAILURE_TEXT"}', { failureCategory: 'business-failed' }],
      ['[{"token":"SECRET_TOKEN","id":1}]', { responseShape: 'array', responseRowKeys: ['id'], keysTruncated: true }],
      ['[{"id":1},{"code":2}]', { keysTruncated: true }],
      [JSON.stringify(Object.fromEntries(Array.from({ length: 81 }, (_, index) => [`key${index}`, index]))), { keysTruncated: true }],
      [' '.repeat(512_001), { failureCategory: 'response-too-large' }],
    ] as const;
    for (const [input, expected] of cases) {
      const summary = summarizeJsonResponse(input, 200);
      expect(summary).toMatchObject(expected);
      expect(JSON.stringify(summary)).not.toMatch(/PERSON_VALUE|REAL_NAME|SECRET_|"token"/);
    }
    expect(summarizeJsonResponse('{"message":"unavailable"}', 503)).toEqual({ responseShape: 'unknown', failureCategory: 'http-5xx' });
    expect(summarizeJsonResponse('[{"id":1},{"id":2},{"id":3},{"id":4}]').keysTruncated).toBe(true);
  });
});
