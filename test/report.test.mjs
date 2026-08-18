import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { toMarkdown, toJSON } from '../src/report.js';
import { EXAMPLES } from '../data/examples.js';

function petstoreResult() {
  const ex = EXAMPLES.find((e) => e.id === 'petstore');
  const res = analyze(ex.old, ex.new);
  assert.equal(res.ok, true);
  return res.result;
}

test('markdown report contains summary counts', () => {
  const md = toMarkdown(petstoreResult(), { oldName: 'v1', newName: 'v2' });
  assert.match(md, /# API Diff Report/);
  assert.match(md, /breaking/);
  assert.match(md, /v1/);
  assert.match(md, /v2/);
});

test('markdown report groups by severity', () => {
  const md = toMarkdown(petstoreResult());
  assert.match(md, /Breaking changes/);
});

test('markdown report handles zero-change case', () => {
  const md = toMarkdown({ changes: [], summary: { breaking: 0, nonBreaking: 0, info: 0, total: 0 } });
  assert.match(md, /No differences detected/);
});

test('markdown escapes pipe characters in messages', () => {
  const result = {
    changes: [{
      severity: 'BREAKING', kind: 'x', method: 'GET', path: '/a',
      pointer: '#/x', message: 'has a | pipe', oldValue: null, newValue: null,
    }],
    summary: { breaking: 1, nonBreaking: 0, info: 0, total: 1 },
  };
  const md = toMarkdown(result);
  assert.match(md, /has a \\\| pipe/);
});

test('json report is valid JSON with summary and changes', () => {
  const json = toJSON(petstoreResult());
  const parsed = JSON.parse(json);
  assert.ok(parsed.summary);
  assert.ok(Array.isArray(parsed.changes));
  assert.equal(parsed.summary.total, parsed.changes.length);
});

test('json report null-coalesces undefined values', () => {
  const json = toJSON({
    changes: [{ severity: 'INFO', kind: 'k', method: null, path: null, pointer: '#/x', message: 'm' }],
    summary: { breaking: 0, nonBreaking: 0, info: 1, total: 1 },
  });
  const parsed = JSON.parse(json);
  assert.equal(parsed.changes[0].oldValue, null);
  assert.equal(parsed.changes[0].newValue, null);
});
