import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSpec, detectVersion } from '../src/normalize.js';

test('detectVersion identifies OpenAPI 3', () => {
  assert.equal(detectVersion({ openapi: '3.0.3', paths: {} }), '3.x');
});
test('detectVersion identifies Swagger 2', () => {
  assert.equal(detectVersion({ swagger: '2.0', paths: {} }), '2.0');
});
test('detectVersion falls back via definitions', () => {
  assert.equal(detectVersion({ paths: {}, definitions: {} }), '2.0');
});
test('detectVersion falls back via components', () => {
  assert.equal(detectVersion({ paths: {}, components: {} }), '3.x');
});
test('detectVersion returns unknown for junk', () => {
  assert.equal(detectVersion({ foo: 'bar' }), 'unknown');
  assert.equal(detectVersion(null), 'unknown');
  assert.equal(detectVersion([]), 'unknown');
});

test('normalizeSpec throws on non-object', () => {
  assert.throws(() => normalizeSpec(null), /not an object/);
  assert.throws(() => normalizeSpec([]), /not an object/);
});

test('normalizeSpec throws on unrecognizable doc', () => {
  assert.throws(() => normalizeSpec({ hello: 'world' }), /Could not detect/);
});

test('normalizes a minimal OpenAPI 3 spec', () => {
  const spec = normalizeSpec({
    openapi: '3.0.0',
    info: { title: 'T', version: '1.0' },
    paths: {
      '/x': {
        get: {
          operationId: 'getX',
          responses: { '200': { description: 'ok' } },
        },
      },
    },
  });
  assert.equal(spec.openapiVersion, '3.x');
  assert.equal(spec.title, 'T');
  assert.equal(spec.version, '1.0');
  assert.ok(spec.paths['/x'].get);
  assert.equal(spec.paths['/x'].get.operationId, 'getX');
});

test('Swagger 2 basePath is prefixed onto paths', () => {
  const spec = normalizeSpec({
    swagger: '2.0',
    basePath: '/api/v1',
    paths: {
      '/users': { get: { responses: { '200': { description: 'ok' } } } },
    },
  });
  assert.ok(spec.paths['/api/v1/users']);
  assert.equal(spec.openapiVersion, '2.0');
});

test('Swagger 2 body parameter becomes requestBody', () => {
  const spec = normalizeSpec({
    swagger: '2.0',
    consumes: ['application/json'],
    paths: {
      '/x': {
        post: {
          parameters: [
            { name: 'body', in: 'body', required: true, schema: { type: 'object' } },
          ],
          responses: { '200': { description: 'ok' } },
        },
      },
    },
  });
  const op = spec.paths['/x'].post;
  assert.ok(op.requestBody);
  assert.equal(op.requestBody.required, true);
  assert.ok(op.requestBody.content['application/json']);
});

test('Swagger 2 definitions become components.schemas', () => {
  const spec = normalizeSpec({
    swagger: '2.0',
    definitions: { Pet: { type: 'object' } },
    paths: {},
  });
  assert.deepEqual(spec.components.schemas.Pet, { type: 'object' });
});

test('Swagger 2 securityDefinitions become securitySchemes', () => {
  const spec = normalizeSpec({
    swagger: '2.0',
    securityDefinitions: { apiKey: { type: 'apiKey', in: 'header', name: 'X-Key' } },
    paths: {},
  });
  assert.equal(spec.securitySchemes.apiKey.type, 'apiKey');
});

test('Swagger 2 inline param type moves into schema', () => {
  const spec = normalizeSpec({
    swagger: '2.0',
    paths: {
      '/x': {
        get: {
          parameters: [{ name: 'q', in: 'query', type: 'string', required: false }],
          responses: { '200': { description: 'ok' } },
        },
      },
    },
  });
  const p = spec.paths['/x'].get.parameters[0];
  assert.equal(p.schema.type, 'string');
  assert.equal(p.required, false);
});

test('path params are always required even if not declared', () => {
  const spec = normalizeSpec({
    openapi: '3.0.0',
    paths: {
      '/x/{id}': {
        get: {
          parameters: [{ name: 'id', in: 'path', schema: { type: 'string' } }],
          responses: {},
        },
      },
    },
  });
  assert.equal(spec.paths['/x/{id}'].get.parameters[0].required, true);
});

test('path-level parameters merge into operations', () => {
  const spec = normalizeSpec({
    openapi: '3.0.0',
    paths: {
      '/x': {
        parameters: [{ name: 'shared', in: 'query', schema: { type: 'string' } }],
        get: {
          parameters: [{ name: 'own', in: 'query', schema: { type: 'string' } }],
          responses: {},
        },
      },
    },
  });
  const names = spec.paths['/x'].get.parameters.map((p) => p.name).sort();
  assert.deepEqual(names, ['own', 'shared']);
});

test('resolves $ref before normalizing', () => {
  const spec = normalizeSpec({
    openapi: '3.0.0',
    components: { schemas: { Pet: { type: 'object', properties: { id: { type: 'string' } } } } },
    paths: {
      '/x': {
        get: {
          responses: {
            '200': {
              description: 'ok',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
            },
          },
        },
      },
    },
  });
  const schema = spec.paths['/x'].get.responses['200'].content['application/json'].schema;
  assert.equal(schema.type, 'object');
  assert.ok(schema.properties.id);
});

test('ignores non-HTTP-method keys on path items', () => {
  const spec = normalizeSpec({
    openapi: '3.0.0',
    paths: {
      '/x': {
        summary: 'a path',
        description: 'desc',
        get: { responses: {} },
      },
    },
  });
  assert.deepEqual(Object.keys(spec.paths['/x']), ['get']);
});

test('drops paths with no operations', () => {
  const spec = normalizeSpec({
    openapi: '3.0.0',
    paths: { '/empty': { summary: 'nothing here' } },
  });
  assert.equal(spec.paths['/empty'], undefined);
});
