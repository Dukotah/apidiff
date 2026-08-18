import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveRefs, parseLocalRef, decodePointerToken, CIRCULAR,
} from '../src/refs.js';

test('decodePointerToken handles RFC 6901 escapes', () => {
  assert.equal(decodePointerToken('a~1b'), 'a/b');
  assert.equal(decodePointerToken('a~0b'), 'a~b');
  assert.equal(decodePointerToken('a~01b'), 'a~1b'); // order matters: ~0 first would be wrong; ~1 then ~0
  assert.equal(decodePointerToken('plain'), 'plain');
});

test('parseLocalRef parses local pointers', () => {
  assert.deepEqual(parseLocalRef('#/components/schemas/Pet'), ['components', 'schemas', 'Pet']);
  assert.deepEqual(parseLocalRef('#'), []);
  assert.deepEqual(parseLocalRef('#/'), []);
});

test('parseLocalRef rejects external refs', () => {
  assert.equal(parseLocalRef('http://x/y#/a'), null);
  assert.equal(parseLocalRef('other.yaml#/a'), null);
  assert.equal(parseLocalRef('#no-slash'), null);
  assert.equal(parseLocalRef(42), null);
});

test('resolveRefs inlines a simple local ref', () => {
  const doc = {
    a: { $ref: '#/defs/Thing' },
    defs: { Thing: { type: 'string' } },
  };
  const out = resolveRefs(doc);
  assert.deepEqual(out.a, { type: 'string' });
});

test('resolveRefs resolves nested refs', () => {
  const doc = {
    root: { $ref: '#/defs/A' },
    defs: {
      A: { child: { $ref: '#/defs/B' } },
      B: { type: 'number' },
    },
  };
  const out = resolveRefs(doc);
  assert.deepEqual(out.root, { child: { type: 'number' } });
});

test('resolveRefs guards direct cycles', () => {
  const doc = { node: { $ref: '#/node' } };
  const out = resolveRefs(doc);
  // node points to itself -> resolves to the object whose self-ref becomes CIRCULAR
  assert.equal(out.node, CIRCULAR);
});

test('resolveRefs guards mutual cycles', () => {
  const doc = {
    defs: {
      A: { b: { $ref: '#/defs/B' } },
      B: { a: { $ref: '#/defs/A' } },
    },
    entry: { $ref: '#/defs/A' },
  };
  const out = resolveRefs(doc);
  // Should terminate and mark the loop-back as circular.
  assert.equal(out.entry.b.a, CIRCULAR);
});

test('resolveRefs keeps external refs opaque', () => {
  const doc = { a: { $ref: 'external.yaml#/Foo' } };
  const out = resolveRefs(doc);
  assert.deepEqual(out.a, { $ref: 'external.yaml#/Foo' });
});

test('resolveRefs marks dangling local refs', () => {
  const doc = { a: { $ref: '#/does/not/exist' } };
  const out = resolveRefs(doc);
  assert.equal(out.a.$unresolved, true);
});

test('resolveRefs merges sibling keys (3.1 style)', () => {
  const doc = {
    a: { $ref: '#/defs/Base', description: 'override' },
    defs: { Base: { type: 'string', description: 'base' } },
  };
  const out = resolveRefs(doc);
  assert.equal(out.a.type, 'string');
  assert.equal(out.a.description, 'override');
});

test('resolveRefs resolves through arrays', () => {
  const doc = {
    list: [{ $ref: '#/defs/X' }, { inline: true }],
    defs: { X: { ok: 1 } },
  };
  const out = resolveRefs(doc);
  assert.deepEqual(out.list[0], { ok: 1 });
  assert.deepEqual(out.list[1], { inline: true });
});

test('resolveRefs passes through non-objects', () => {
  assert.equal(resolveRefs(5), 5);
  assert.equal(resolveRefs(null), null);
  assert.equal(resolveRefs('x'), 'x');
});
