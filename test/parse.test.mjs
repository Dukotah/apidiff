import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec } from '../src/parse.js';

test('parses JSON', () => {
  const r = parseSpec('{"openapi":"3.0.0","paths":{}}');
  assert.equal(r.ok, true);
  assert.equal(r.format, 'json');
  assert.equal(r.value.openapi, '3.0.0');
});

test('parses YAML', () => {
  const r = parseSpec('openapi: 3.0.0\npaths: {}\n');
  assert.equal(r.ok, true);
  assert.equal(r.format, 'yaml');
  assert.equal(r.value.openapi, '3.0.0');
});

test('parses nested YAML structures', () => {
  const r = parseSpec('a:\n  b:\n    - 1\n    - 2\n');
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.a.b, [1, 2]);
});

test('empty input returns friendly error', () => {
  const r = parseSpec('');
  assert.equal(r.ok, false);
  assert.match(r.error, /empty/i);
});

test('whitespace-only input returns error', () => {
  const r = parseSpec('   \n  \t ');
  assert.equal(r.ok, false);
});

test('non-string input returns error', () => {
  const r = parseSpec(null);
  assert.equal(r.ok, false);
});

test('malformed JSON that is also invalid YAML errors gracefully', () => {
  const r = parseSpec('{ this is : : not valid : }');
  assert.equal(r.ok, false);
  assert.match(r.error, /parse/i);
});

test('top-level array is rejected (not a spec object)', () => {
  const r = parseSpec('[1,2,3]');
  assert.equal(r.ok, false);
});

test('YAML scalar top-level is rejected', () => {
  const r = parseSpec('just a string');
  assert.equal(r.ok, false);
});

test('unicode content survives parsing', () => {
  const r = parseSpec('info:\n  title: "café — 日本語 — 😀"\n');
  assert.equal(r.ok, true);
  assert.equal(r.value.info.title, 'café — 日本語 — 😀');
});

test('unterminated string does not crash', () => {
  const r = parseSpec('info:\n  title: "unterminated');
  // js-yaml may parse this loosely or error; either way must not throw.
  assert.ok(r.ok === true || r.ok === false);
});

test('JSON with trailing content still handled', () => {
  const r = parseSpec('{"a":1} extra');
  // Not valid JSON; YAML fallback may reject. Must not throw.
  assert.ok(typeof r.ok === 'boolean');
});
