import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { normalizeSpec } from '../src/normalize.js';
import { diffSpecs, BREAKING, NON_BREAKING, INFO } from '../src/diff.js';

/** Build a minimal OpenAPI 3 doc from a paths object. */
function spec(paths, extra = {}) {
  return { openapi: '3.0.0', info: { title: 'T', version: '1' }, paths, ...extra };
}

/** Diff two raw docs directly. */
function diff(oldDoc, newDoc) {
  return diffSpecs(normalizeSpec(oldDoc), normalizeSpec(newDoc));
}

/** Find a change by kind. */
function byKind(res, kind) {
  return res.changes.filter((c) => c.kind === kind);
}
function has(res, kind, severity) {
  const found = byKind(res, kind);
  assert.ok(found.length > 0, `expected a change of kind ${kind}`);
  if (severity) assert.equal(found[0].severity, severity, `${kind} should be ${severity}`);
  return found[0];
}

// ---------- identical ----------

test('identical specs produce zero changes', () => {
  const s = spec({
    '/x': { get: { operationId: 'gx', responses: { '200': { description: 'ok' } } } },
  });
  const res = diff(s, s);
  assert.equal(res.summary.total, 0);
  assert.equal(res.changes.length, 0);
});

test('summary counts add up', () => {
  const res = diff(
    spec({ '/a': { get: { responses: { '200': { description: 'ok' } } } } }),
    spec({ '/b': { get: { responses: { '200': { description: 'ok' } } } } }),
  );
  assert.equal(res.summary.breaking + res.summary.nonBreaking + res.summary.info, res.summary.total);
  assert.equal(res.summary.total, res.changes.length);
});

// ---------- endpoints ----------

test('removed path is BREAKING (endpoint.removed)', () => {
  const res = diff(
    spec({ '/x': { get: { responses: {} }, post: { responses: {} } } }),
    spec({}),
  );
  const removed = byKind(res, 'endpoint.removed');
  assert.equal(removed.length, 2);
  removed.forEach((c) => assert.equal(c.severity, BREAKING));
});

test('added path is NON_BREAKING (endpoint.added)', () => {
  const res = diff(spec({}), spec({ '/x': { get: { responses: {} } } }));
  has(res, 'endpoint.added', NON_BREAKING);
});

test('removed method on existing path is BREAKING', () => {
  const res = diff(
    spec({ '/x': { get: { responses: {} }, post: { responses: {} } } }),
    spec({ '/x': { get: { responses: {} } } }),
  );
  has(res, 'method.removed', BREAKING);
});

test('added method on existing path is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': { get: { responses: {} } } }),
    spec({ '/x': { get: { responses: {} }, delete: { responses: {} } } }),
  );
  has(res, 'method.added', NON_BREAKING);
});

// ---------- parameters ----------

const paramOp = (params) => ({ get: { parameters: params, responses: {} } });

test('new required parameter is BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([]) }),
    spec({ '/x': paramOp([{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }]) }),
  );
  has(res, 'param.required.added', BREAKING);
});

test('new optional parameter is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([]) }),
    spec({ '/x': paramOp([{ name: 'q', in: 'query', required: false, schema: { type: 'string' } }]) }),
  );
  has(res, 'param.optional.added', NON_BREAKING);
});

test('parameter becoming required is BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([{ name: 'q', in: 'query', required: false, schema: { type: 'string' } }]) }),
    spec({ '/x': paramOp([{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }]) }),
  );
  has(res, 'param.required.increased', BREAKING);
});

test('parameter becoming optional is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }]) }),
    spec({ '/x': paramOp([{ name: 'q', in: 'query', required: false, schema: { type: 'string' } }]) }),
  );
  has(res, 'param.required.decreased', NON_BREAKING);
});

test('parameter moved from query to path is BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([{ name: 'id', in: 'query', required: false, schema: { type: 'string' } }]) }),
    spec({ '/x': paramOp([{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }]) }),
  );
  const moved = has(res, 'param.moved', BREAKING);
  assert.equal(moved.oldValue, 'query');
  assert.equal(moved.newValue, 'path');
});

test('parameter type change is BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([{ name: 'id', in: 'query', schema: { type: 'string' } }]) }),
    spec({ '/x': paramOp([{ name: 'id', in: 'query', schema: { type: 'integer' } }]) }),
  );
  const c = has(res, 'schema.type.changed', BREAKING);
  assert.equal(c.oldValue, 'string');
  assert.equal(c.newValue, 'integer');
});

test('parameter format change is BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([{ name: 'id', in: 'query', schema: { type: 'string', format: 'uuid' } }]) }),
    spec({ '/x': paramOp([{ name: 'id', in: 'query', schema: { type: 'string', format: 'email' } }]) }),
  );
  has(res, 'schema.format.changed', BREAKING);
});

test('removed parameter is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([{ name: 'q', in: 'query', schema: { type: 'string' } }]) }),
    spec({ '/x': paramOp([]) }),
  );
  has(res, 'param.removed', NON_BREAKING);
});

test('deprecating a parameter is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([{ name: 'q', in: 'query', deprecated: false, schema: { type: 'string' } }]) }),
    spec({ '/x': paramOp([{ name: 'q', in: 'query', deprecated: true, schema: { type: 'string' } }]) }),
  );
  has(res, 'param.deprecated.added', NON_BREAKING);
});

// ---------- request body ----------

const bodyOp = (body) => ({ post: { requestBody: body, responses: {} } });
const jsonSchema = (schema) => ({ content: { 'application/json': { schema } } });

test('adding a required request body is BREAKING', () => {
  const res = diff(
    spec({ '/x': { post: { responses: {} } } }),
    spec({ '/x': bodyOp({ required: true, ...jsonSchema({ type: 'object' }) }) }),
  );
  has(res, 'requestBody.required.added', BREAKING);
});

test('adding an optional request body is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': { post: { responses: {} } } }),
    spec({ '/x': bodyOp({ required: false, ...jsonSchema({ type: 'object' }) }) }),
  );
  has(res, 'requestBody.optional.added', NON_BREAKING);
});

test('request body becoming required is BREAKING', () => {
  const res = diff(
    spec({ '/x': bodyOp({ required: false, ...jsonSchema({ type: 'object' }) }) }),
    spec({ '/x': bodyOp({ required: true, ...jsonSchema({ type: 'object' }) }) }),
  );
  has(res, 'requestBody.required.increased', BREAKING);
});

test('removing a request body content-type is BREAKING', () => {
  const res = diff(
    spec({ '/x': bodyOp({ required: true, content: { 'application/json': { schema: {} }, 'application/xml': { schema: {} } } }) }),
    spec({ '/x': bodyOp({ required: true, content: { 'application/json': { schema: {} } } }) }),
  );
  has(res, 'requestBody.contentType.removed', BREAKING);
});

test('adding a request body content-type is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': bodyOp({ required: true, content: { 'application/json': { schema: {} } } }) }),
    spec({ '/x': bodyOp({ required: true, content: { 'application/json': { schema: {} }, 'application/xml': { schema: {} } } }) }),
  );
  has(res, 'requestBody.contentType.added', NON_BREAKING);
});

test('new required property in request body is BREAKING', () => {
  const res = diff(
    spec({ '/x': bodyOp({ required: true, ...jsonSchema({ type: 'object', properties: { a: { type: 'string' } } }) }) }),
    spec({ '/x': bodyOp({ required: true, ...jsonSchema({ type: 'object', required: ['b'], properties: { a: { type: 'string' }, b: { type: 'string' } } }) }) }),
  );
  has(res, 'schema.property.required.added', BREAKING);
});

test('new optional property in request body is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': bodyOp({ required: true, ...jsonSchema({ type: 'object', properties: { a: { type: 'string' } } }) }) }),
    spec({ '/x': bodyOp({ required: true, ...jsonSchema({ type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } } }) }) }),
  );
  has(res, 'schema.property.optional.added', NON_BREAKING);
});

test('existing request property becoming required is BREAKING', () => {
  const res = diff(
    spec({ '/x': bodyOp({ required: true, ...jsonSchema({ type: 'object', properties: { a: { type: 'string' } } }) }) }),
    spec({ '/x': bodyOp({ required: true, ...jsonSchema({ type: 'object', required: ['a'], properties: { a: { type: 'string' } } }) }) }),
  );
  has(res, 'schema.property.required.increased', BREAKING);
});

// ---------- responses ----------

const respOp = (responses) => ({ get: { responses } });

test('removed success response is BREAKING', () => {
  const res = diff(
    spec({ '/x': respOp({ '200': { description: 'ok' }, '404': { description: 'nf' } }) }),
    spec({ '/x': respOp({ '404': { description: 'nf' } }) }),
  );
  const c = has(res, 'response.removed', BREAKING);
  assert.equal(c.oldValue, '200');
});

test('removed error response is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': respOp({ '200': { description: 'ok' }, '404': { description: 'nf' } }) }),
    spec({ '/x': respOp({ '200': { description: 'ok' } }) }),
  );
  has(res, 'response.removed', NON_BREAKING);
});

test('added response is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': respOp({ '200': { description: 'ok' } }) }),
    spec({ '/x': respOp({ '200': { description: 'ok' }, '500': { description: 'err' } }) }),
  );
  has(res, 'response.added', NON_BREAKING);
});

test('removed response field is BREAKING', () => {
  const res = diff(
    spec({ '/x': respOp({ '200': { description: 'ok', ...jsonSchema({ type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } }) } }) }),
    spec({ '/x': respOp({ '200': { description: 'ok', ...jsonSchema({ type: 'object', properties: { id: { type: 'string' } } }) } }) }),
  );
  const c = has(res, 'schema.property.removed', BREAKING);
  assert.match(c.message, /break/i);
});

test('added response field is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': respOp({ '200': { description: 'ok', ...jsonSchema({ type: 'object', properties: { id: { type: 'string' } } }) } }) }),
    spec({ '/x': respOp({ '200': { description: 'ok', ...jsonSchema({ type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } }) } }) }),
  );
  has(res, 'schema.property.added', NON_BREAKING);
});

test('response field newly required is NON_BREAKING (always present now)', () => {
  const res = diff(
    spec({ '/x': respOp({ '200': { description: 'ok', ...jsonSchema({ type: 'object', properties: { id: { type: 'string' } } }) } }) }),
    spec({ '/x': respOp({ '200': { description: 'ok', ...jsonSchema({ type: 'object', required: ['id'], properties: { id: { type: 'string' } } }) } }) }),
  );
  has(res, 'schema.property.required.increased', NON_BREAKING);
});

test('response field no longer required is BREAKING', () => {
  const res = diff(
    spec({ '/x': respOp({ '200': { description: 'ok', ...jsonSchema({ type: 'object', required: ['id'], properties: { id: { type: 'string' } } }) } }) }),
    spec({ '/x': respOp({ '200': { description: 'ok', ...jsonSchema({ type: 'object', properties: { id: { type: 'string' } } }) } }) }),
  );
  has(res, 'schema.property.required.decreased', BREAKING);
});

test('removed response content-type is BREAKING', () => {
  const res = diff(
    spec({ '/x': respOp({ '200': { description: 'ok', content: { 'application/json': { schema: {} }, 'application/xml': { schema: {} } } } }) }),
    spec({ '/x': respOp({ '200': { description: 'ok', content: { 'application/json': { schema: {} } } } }) }),
  );
  has(res, 'response.contentType.removed', BREAKING);
});

// ---------- enums ----------

test('request enum narrowing is BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([{ name: 'q', in: 'query', schema: { type: 'string', enum: ['a', 'b', 'c'] } }]) }),
    spec({ '/x': paramOp([{ name: 'q', in: 'query', schema: { type: 'string', enum: ['a', 'b'] } }]) }),
  );
  has(res, 'schema.enum.narrowed', BREAKING);
});

test('request enum widening is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([{ name: 'q', in: 'query', schema: { type: 'string', enum: ['a', 'b'] } }]) }),
    spec({ '/x': paramOp([{ name: 'q', in: 'query', schema: { type: 'string', enum: ['a', 'b', 'c'] } }]) }),
  );
  has(res, 'schema.enum.widened', NON_BREAKING);
});

test('response enum widening is BREAKING (client must handle new values)', () => {
  const res = diff(
    spec({ '/x': respOp({ '200': { description: 'ok', ...jsonSchema({ type: 'string', enum: ['a', 'b'] }) } }) }),
    spec({ '/x': respOp({ '200': { description: 'ok', ...jsonSchema({ type: 'string', enum: ['a', 'b', 'c'] }) } }) }),
  );
  has(res, 'schema.enum.widened', BREAKING);
});

test('introducing an enum on a request field is BREAKING', () => {
  const res = diff(
    spec({ '/x': paramOp([{ name: 'q', in: 'query', schema: { type: 'string' } }]) }),
    spec({ '/x': paramOp([{ name: 'q', in: 'query', schema: { type: 'string', enum: ['a'] } }]) }),
  );
  has(res, 'schema.enum.introduced', BREAKING);
});

// ---------- security ----------

test('adding a security scheme is BREAKING', () => {
  const res = diff(
    spec({ '/x': { get: { responses: {} } } }),
    spec({ '/x': { get: { responses: {} } } }, { components: { securitySchemes: { key: { type: 'apiKey', in: 'header', name: 'X' } } } }),
  );
  has(res, 'security.scheme.added', BREAKING);
});

test('removing a security scheme is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': { get: { responses: {} } } }, { components: { securitySchemes: { key: { type: 'apiKey', in: 'header', name: 'X' } } } }),
    spec({ '/x': { get: { responses: {} } } }),
  );
  has(res, 'security.scheme.removed', NON_BREAKING);
});

test('changing a security scheme type is BREAKING', () => {
  const res = diff(
    spec({ '/x': { get: { responses: {} } } }, { components: { securitySchemes: { auth: { type: 'apiKey', in: 'header', name: 'X' } } } }),
    spec({ '/x': { get: { responses: {} } } }, { components: { securitySchemes: { auth: { type: 'http', scheme: 'bearer' } } } }),
  );
  has(res, 'security.scheme.changed', BREAKING);
});

// ---------- info-level ----------

test('deprecating an operation is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': { get: { responses: {} } } }),
    spec({ '/x': { get: { deprecated: true, responses: {} } } }),
  );
  has(res, 'operation.deprecated.added', NON_BREAKING);
});

test('operationId rename is INFO', () => {
  const res = diff(
    spec({ '/x': { get: { operationId: 'a', responses: {} } } }),
    spec({ '/x': { get: { operationId: 'b', responses: {} } } }),
  );
  has(res, 'operation.operationId.changed', INFO);
});

test('summary change is INFO', () => {
  const res = diff(
    spec({ '/x': { get: { summary: 'A', responses: {} } } }),
    spec({ '/x': { get: { summary: 'B', responses: {} } } }),
  );
  has(res, 'operation.summary.changed', INFO);
});

test('description change is NON_BREAKING', () => {
  const res = diff(
    spec({ '/x': { get: { description: 'A', responses: {} } } }),
    spec({ '/x': { get: { description: 'B', responses: {} } } }),
  );
  has(res, 'operation.description.changed', NON_BREAKING);
});

test('tag change is INFO', () => {
  const res = diff(
    spec({ '/x': { get: { tags: ['a'], responses: {} } } }),
    spec({ '/x': { get: { tags: ['b'], responses: {} } } }),
  );
  has(res, 'operation.tags.changed', INFO);
});

test('info version change is INFO', () => {
  const res = diff(
    spec({}, { info: { title: 'T', version: '1.0.0' } }),
    spec({}, { info: { title: 'T', version: '2.0.0' } }),
  );
  has(res, 'info.version.changed', INFO);
});

// ---------- $ref-resolved changes ----------

test('detects breaking change behind a $ref', () => {
  const oldDoc = spec(
    { '/x': { get: { responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/R' } } } } } } } },
    { components: { schemas: { R: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } } } } },
  );
  const newDoc = spec(
    { '/x': { get: { responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/R' } } } } } } } },
    { components: { schemas: { R: { type: 'object', properties: { id: { type: 'string' } } } } } },
  );
  const res = diff(oldDoc, newDoc);
  has(res, 'schema.property.removed', BREAKING);
});

// ---------- Swagger 2 vs OpenAPI 3 normalization ----------

test('Swagger 2 basePath vs OpenAPI 3 path aligns (no false endpoint diff)', () => {
  const s2 = {
    swagger: '2.0', basePath: '/api',
    paths: { '/users': { get: { responses: { '200': { description: 'ok' } } } } },
  };
  const o3 = spec({ '/api/users': { get: { responses: { '200': { description: 'ok' } } } } });
  const res = diff(s2, o3);
  assert.equal(byKind(res, 'endpoint.removed').length, 0);
  assert.equal(byKind(res, 'endpoint.added').length, 0);
});

test('Swagger 2 body param vs OpenAPI 3 requestBody aligns', () => {
  const s2 = {
    swagger: '2.0', consumes: ['application/json'],
    paths: { '/x': { post: { parameters: [{ name: 'b', in: 'body', required: true, schema: { type: 'object' } }], responses: {} } } },
  };
  const o3 = spec({ '/x': { post: { requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } }, responses: {} } } });
  const res = diff(s2, o3);
  assert.equal(byKind(res, 'requestBody.required.added').length, 0);
  assert.equal(byKind(res, 'requestBody.removed').length, 0);
});

// ---------- pointer + shape ----------

test('every change has required fields', () => {
  const res = diff(
    spec({ '/x': paramOp([]) }),
    spec({ '/x': paramOp([{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }]) }),
  );
  for (const c of res.changes) {
    assert.ok(typeof c.severity === 'string');
    assert.ok(typeof c.kind === 'string');
    assert.ok(typeof c.pointer === 'string' && c.pointer.startsWith('#'));
    assert.ok(typeof c.message === 'string' && c.message.length > 0);
  }
});

test('pointer escapes slashes in path', () => {
  const res = diff(
    spec({ '/pet/{id}': { get: { responses: {} } } }),
    spec({}),
  );
  const c = has(res, 'endpoint.removed');
  assert.ok(c.pointer.includes('~1pet~1%7Bid%7D') || c.pointer.includes('~1pet~1{id}'));
});

// ---------- example integration ----------

test('petstore example yields expected breaking count', async () => {
  const { EXAMPLES } = await import('../data/examples.js');
  const ex = EXAMPLES.find((e) => e.id === 'petstore');
  const res = analyze(ex.old, ex.new);
  assert.equal(res.ok, true);
  assert.ok(res.result.summary.breaking >= 4, 'petstore should have several breaking changes');
});

test('identical example yields zero changes', async () => {
  const { EXAMPLES } = await import('../data/examples.js');
  const ex = EXAMPLES.find((e) => e.id === 'identical');
  const res = analyze(ex.old, ex.new);
  assert.equal(res.ok, true);
  assert.equal(res.result.summary.total, 0);
});

test('swagger migration example parses on both sides', async () => {
  const { EXAMPLES } = await import('../data/examples.js');
  const ex = EXAMPLES.find((e) => e.id === 'swagger-migration');
  const res = analyze(ex.old, ex.new);
  assert.equal(res.ok, true);
});
