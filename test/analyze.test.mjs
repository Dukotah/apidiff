import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';

test('analyze reports parse error on old side', () => {
  const res = analyze('{ broken : :', 'openapi: 3.0.0\npaths: {}');
  assert.equal(res.ok, false);
  assert.ok(res.errors.old);
  assert.equal(res.errors.new, undefined);
});

test('analyze reports parse error on new side', () => {
  const res = analyze('openapi: 3.0.0\npaths: {}', '');
  assert.equal(res.ok, false);
  assert.ok(res.errors.new);
});

test('analyze reports normalization error (not a spec)', () => {
  const res = analyze('{"foo": "bar"}', 'openapi: 3.0.0\npaths: {}');
  assert.equal(res.ok, false);
  assert.ok(res.errors.old);
});

test('analyze succeeds with JSON old, YAML new', () => {
  const res = analyze(
    '{"openapi":"3.0.0","paths":{"/x":{"get":{"responses":{}}}}}',
    'openapi: 3.0.0\npaths:\n  /x:\n    get:\n      responses: {}\n',
  );
  assert.equal(res.ok, true);
  assert.equal(res.result.summary.total, 0);
});

test('analyze does not throw on hostile/huge input', () => {
  const huge = '{"openapi":"3.0.0","paths":{' +
    Array.from({ length: 500 }, (_, i) => `"/p${i}":{"get":{"responses":{"200":{"description":"ok"}}}}`).join(',') +
    '}}';
  const res = analyze(huge, '{"openapi":"3.0.0","paths":{}}');
  assert.equal(res.ok, true);
  // all 500 endpoints removed
  assert.equal(res.result.summary.breaking, 500);
});

test('analyze handles unicode in fields', () => {
  const s = 'openapi: 3.0.0\ninfo:\n  title: "日本語 😀"\n  version: "1"\npaths:\n  /x:\n    get:\n      summary: "café"\n      responses: {}\n';
  const s2 = 'openapi: 3.0.0\ninfo:\n  title: "日本語 😀"\n  version: "1"\npaths:\n  /x:\n    get:\n      summary: "тест"\n      responses: {}\n';
  const res = analyze(s, s2);
  assert.equal(res.ok, true);
  const change = res.result.changes.find((c) => c.kind === 'operation.summary.changed');
  assert.ok(change);
});

test('analyze does not crash on circular $ref', () => {
  const s = JSON.stringify({
    openapi: '3.0.0',
    components: { schemas: { Node: { type: 'object', properties: { next: { $ref: '#/components/schemas/Node' } } } } },
    paths: {
      '/x': { get: { responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Node' } } } } } } },
    },
  });
  const res = analyze(s, s);
  assert.equal(res.ok, true);
  assert.equal(res.result.summary.total, 0);
});

test('hostile HTML in spec fields is carried as inert data (no markup transform)', () => {
  const payload = '<img src=x onerror=alert(1)>';
  const old = 'openapi: 3.0.0\ninfo: {title: T, version: "1"}\npaths:\n  /x:\n    get:\n      summary: "safe"\n      responses: {}\n';
  const nw = `openapi: 3.0.0\ninfo: {title: T, version: "1"}\npaths:\n  /x:\n    get:\n      summary: "${payload}"\n      responses: {}\n`;
  const res = analyze(old, nw);
  assert.equal(res.ok, true);
  const c = res.result.changes.find((x) => x.kind === 'operation.summary.changed');
  // Stored verbatim as a string value; the DOM layer renders it via textContent.
  assert.equal(c.newValue, payload);
  assert.equal(typeof c.newValue, 'string');
});

test('analyze handles a spec with prototype-polluting keys safely', () => {
  const s = '{"openapi":"3.0.0","paths":{"/x":{"get":{"responses":{}}}},"__proto__":{"polluted":true}}';
  const res = analyze(s, s);
  // Must not pollute Object.prototype
  assert.equal({}.polluted, undefined);
  assert.equal(res.ok, true);
});
