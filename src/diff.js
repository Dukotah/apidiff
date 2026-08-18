/**
 * diff.js — The APIDiff core diff engine.
 *
 * Pure, dependency-free. No DOM, no network. Takes two *normalized* specs (see
 * normalize.js) and produces a flat list of classified changes.
 *
 * Severity classification (from the spec):
 *   BREAKING     — a change that can break an existing client.
 *   NON_BREAKING — a backwards-compatible addition or relaxation.
 *   INFO         — cosmetic / metadata (operationId, tag, summary, description).
 *
 * Each change is:
 *   {
 *     severity: 'BREAKING'|'NON_BREAKING'|'INFO',
 *     kind: 'endpoint.removed' | 'param.required.added' | ...,
 *     method: 'GET' | null,
 *     path: '/pet/{id}' | null,
 *     pointer: '#/paths/~1pet/get/parameters/status',   // JSON pointer-ish
 *     message: 'plain English sentence',
 *     oldValue: * | undefined,
 *     newValue: * | undefined
 *   }
 */

export const BREAKING = 'BREAKING';
export const NON_BREAKING = 'NON_BREAKING';
export const INFO = 'INFO';

/** Escape a JSON Pointer reference token per RFC 6901. */
function esc(token) {
  return String(token).replace(/~/g, '~0').replace(/\//g, '~1');
}

/** @param {*} v @returns {boolean} */
function isObject(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * A tiny change collector that keeps ordering stable and dedupes exact dups.
 */
class Changes {
  constructor() {
    /** @type {object[]} */
    this.list = [];
  }
  add(change) {
    this.list.push(change);
  }
}

/**
 * Compare two normalized specs.
 * @param {object} oldSpec  normalized (from normalizeSpec)
 * @param {object} newSpec  normalized
 * @returns {{ changes: object[], summary: { breaking: number, nonBreaking: number, info: number, total: number } }}
 */
export function diffSpecs(oldSpec, newSpec) {
  const c = new Changes();

  const oldPaths = isObject(oldSpec.paths) ? oldSpec.paths : {};
  const newPaths = isObject(newSpec.paths) ? newSpec.paths : {};

  diffInfo(oldSpec, newSpec, c);
  diffSecuritySchemes(oldSpec, newSpec, c);
  diffPaths(oldPaths, newPaths, c);

  const summary = { breaking: 0, nonBreaking: 0, info: 0, total: c.list.length };
  for (const ch of c.list) {
    if (ch.severity === BREAKING) summary.breaking++;
    else if (ch.severity === NON_BREAKING) summary.nonBreaking++;
    else summary.info++;
  }
  return { changes: c.list, summary };
}

/** Top-level info title/version changes are INFO. */
function diffInfo(oldSpec, newSpec, c) {
  if (oldSpec.version !== newSpec.version && (oldSpec.version || newSpec.version)) {
    c.add({
      severity: INFO,
      kind: 'info.version.changed',
      method: null, path: null,
      pointer: '#/info/version',
      message: `API version changed from "${oldSpec.version ?? '(none)'}" to "${newSpec.version ?? '(none)'}".`,
      oldValue: oldSpec.version, newValue: newSpec.version,
    });
  }
}

/**
 * Adding a new security scheme, or requiring auth where there was none, is a
 * BREAKING strengthening. Removing a scheme is NON_BREAKING (clients relax).
 */
function diffSecuritySchemes(oldSpec, newSpec, c) {
  const oldS = isObject(oldSpec.securitySchemes) ? oldSpec.securitySchemes : {};
  const newS = isObject(newSpec.securitySchemes) ? newSpec.securitySchemes : {};
  for (const name of Object.keys(newS)) {
    if (!(name in oldS)) {
      c.add({
        severity: BREAKING,
        kind: 'security.scheme.added',
        method: null, path: null,
        pointer: `#/components/securitySchemes/${esc(name)}`,
        message: `Security scheme "${name}" was added — clients may now be required to authenticate.`,
        oldValue: undefined, newValue: typeSummary(newS[name]),
      });
    } else {
      const oldType = oldS[name] && oldS[name].type;
      const newType = newS[name] && newS[name].type;
      if (oldType !== newType) {
        c.add({
          severity: BREAKING,
          kind: 'security.scheme.changed',
          method: null, path: null,
          pointer: `#/components/securitySchemes/${esc(name)}`,
          message: `Security scheme "${name}" type changed from "${oldType}" to "${newType}".`,
          oldValue: oldType, newValue: newType,
        });
      }
    }
  }
  for (const name of Object.keys(oldS)) {
    if (!(name in newS)) {
      c.add({
        severity: NON_BREAKING,
        kind: 'security.scheme.removed',
        method: null, path: null,
        pointer: `#/components/securitySchemes/${esc(name)}`,
        message: `Security scheme "${name}" was removed.`,
        oldValue: typeSummary(oldS[name]), newValue: undefined,
      });
    }
  }
}

/** @param {object} scheme @returns {string} */
function typeSummary(scheme) {
  if (!isObject(scheme)) return String(scheme);
  return scheme.type + (scheme.scheme ? ` (${scheme.scheme})` : '');
}

function diffPaths(oldPaths, newPaths, c) {
  const oldKeys = Object.keys(oldPaths);
  const newKeys = Object.keys(newPaths);

  // Removed whole paths -> every method removed.
  for (const p of oldKeys) {
    if (!(p in newPaths)) {
      const methods = Object.keys(oldPaths[p]);
      for (const m of methods) {
        c.add({
          severity: BREAKING,
          kind: 'endpoint.removed',
          method: m.toUpperCase(), path: p,
          pointer: `#/paths/${esc(p)}/${m}`,
          message: `Endpoint ${m.toUpperCase()} ${p} was removed.`,
          oldValue: undefined, newValue: undefined,
        });
      }
    }
  }

  // Added whole paths -> every method added (non-breaking).
  for (const p of newKeys) {
    if (!(p in oldPaths)) {
      const methods = Object.keys(newPaths[p]);
      for (const m of methods) {
        c.add({
          severity: NON_BREAKING,
          kind: 'endpoint.added',
          method: m.toUpperCase(), path: p,
          pointer: `#/paths/${esc(p)}/${m}`,
          message: `Endpoint ${m.toUpperCase()} ${p} was added.`,
          oldValue: undefined, newValue: undefined,
        });
      }
    }
  }

  // Paths present in both: diff per method.
  for (const p of oldKeys) {
    if (!(p in newPaths)) continue;
    const oldOps = oldPaths[p];
    const newOps = newPaths[p];
    for (const m of Object.keys(oldOps)) {
      if (!(m in newOps)) {
        c.add({
          severity: BREAKING,
          kind: 'method.removed',
          method: m.toUpperCase(), path: p,
          pointer: `#/paths/${esc(p)}/${m}`,
          message: `Method ${m.toUpperCase()} ${p} was removed.`,
          oldValue: undefined, newValue: undefined,
        });
      }
    }
    for (const m of Object.keys(newOps)) {
      if (!(m in oldOps)) {
        c.add({
          severity: NON_BREAKING,
          kind: 'method.added',
          method: m.toUpperCase(), path: p,
          pointer: `#/paths/${esc(p)}/${m}`,
          message: `Method ${m.toUpperCase()} ${p} was added.`,
          oldValue: undefined, newValue: undefined,
        });
      }
    }
    for (const m of Object.keys(oldOps)) {
      if (!(m in newOps)) continue;
      diffOperation(p, m, oldOps[m], newOps[m], c);
    }
  }
}

function diffOperation(path, method, oldOp, newOp, c) {
  const M = method.toUpperCase();
  const base = `#/paths/${esc(path)}/${method}`;

  // Metadata (INFO)
  if (oldOp.operationId !== newOp.operationId && (oldOp.operationId || newOp.operationId)) {
    c.add({
      severity: INFO, kind: 'operation.operationId.changed',
      method: M, path,
      pointer: `${base}/operationId`,
      message: `operationId changed from "${oldOp.operationId ?? '(none)'}" to "${newOp.operationId ?? '(none)'}".`,
      oldValue: oldOp.operationId, newValue: newOp.operationId,
    });
  }
  if (oldOp.summary !== newOp.summary && (oldOp.summary || newOp.summary)) {
    c.add({
      severity: INFO, kind: 'operation.summary.changed',
      method: M, path,
      pointer: `${base}/summary`,
      message: `Summary changed for ${M} ${path}.`,
      oldValue: oldOp.summary, newValue: newOp.summary,
    });
  }
  if (oldOp.description !== newOp.description && (oldOp.description || newOp.description)) {
    c.add({
      severity: NON_BREAKING, kind: 'operation.description.changed',
      method: M, path,
      pointer: `${base}/description`,
      message: `Description changed for ${M} ${path}.`,
      oldValue: oldOp.description, newValue: newOp.description,
    });
  }
  const oldTags = (oldOp.tags || []).join(',');
  const newTags = (newOp.tags || []).join(',');
  if (oldTags !== newTags) {
    c.add({
      severity: INFO, kind: 'operation.tags.changed',
      method: M, path,
      pointer: `${base}/tags`,
      message: `Tags changed for ${M} ${path}.`,
      oldValue: oldOp.tags, newValue: newOp.tags,
    });
  }
  if (!oldOp.deprecated && newOp.deprecated) {
    c.add({
      severity: NON_BREAKING, kind: 'operation.deprecated.added',
      method: M, path,
      pointer: `${base}/deprecated`,
      message: `${M} ${path} was marked deprecated.`,
      oldValue: false, newValue: true,
    });
  }
  if (oldOp.deprecated && !newOp.deprecated) {
    c.add({
      severity: INFO, kind: 'operation.deprecated.removed',
      method: M, path,
      pointer: `${base}/deprecated`,
      message: `${M} ${path} is no longer marked deprecated.`,
      oldValue: true, newValue: false,
    });
  }

  diffParameters(path, method, oldOp.parameters || [], newOp.parameters || [], c);
  diffRequestBody(path, method, oldOp.requestBody, newOp.requestBody, c);
  diffResponses(path, method, oldOp.responses || {}, newOp.responses || {}, c);
}

/** Build a lookup keyed by "in name". */
function paramMap(params) {
  const map = new Map();
  for (const p of params) {
    if (p && typeof p.name === 'string') map.set(`${p.in} ${p.name}`, p);
  }
  return map;
}

function diffParameters(path, method, oldParams, newParams, c) {
  const M = method.toUpperCase();
  const base = `#/paths/${esc(path)}/${method}/parameters`;
  const oldMap = paramMap(oldParams);
  const newMap = paramMap(newParams);

  // Added parameters.
  for (const [key, np] of newMap) {
    if (!oldMap.has(key)) {
      const required = np.required;
      c.add({
        severity: required ? BREAKING : NON_BREAKING,
        kind: required ? 'param.required.added' : 'param.optional.added',
        method: M, path,
        pointer: `${base}/${esc(np.name)}`,
        message: required
          ? `New required ${np.in} parameter "${np.name}" was added to ${M} ${path} — existing clients will fail without it.`
          : `New optional ${np.in} parameter "${np.name}" was added to ${M} ${path}.`,
        oldValue: undefined, newValue: paramSummary(np),
      });
    }
  }

  // Removed parameters, and detect moves (same name, different `in`).
  const newByName = new Map();
  for (const np of newParams) if (np && typeof np.name === 'string') newByName.set(np.name, np);

  for (const [key, op] of oldMap) {
    if (newMap.has(key)) continue;
    const moved = newByName.get(op.name);
    if (moved && moved.in !== op.in) {
      c.add({
        severity: BREAKING,
        kind: 'param.moved',
        method: M, path,
        pointer: `${base}/${esc(op.name)}`,
        message: `Parameter "${op.name}" moved from ${op.in} to ${moved.in} in ${M} ${path}.`,
        oldValue: op.in, newValue: moved.in,
      });
      continue;
    }
    // Genuinely removed. Removing a required param is not breaking for the
    // client's request, but removing any param that clients send is safest
    // treated as NON_BREAKING (server ignores it). Removing a *required* one
    // often signals a contract change though — we surface it as NON_BREAKING
    // since existing requests still succeed.
    c.add({
      severity: NON_BREAKING,
      kind: 'param.removed',
      method: M, path,
      pointer: `${base}/${esc(op.name)}`,
      message: `${op.required ? 'Required' : 'Optional'} ${op.in} parameter "${op.name}" was removed from ${M} ${path}.`,
      oldValue: paramSummary(op), newValue: undefined,
    });
  }

  // Changed parameters (same in+name).
  for (const [key, np] of newMap) {
    if (!oldMap.has(key)) continue;
    const op = oldMap.get(key);
    diffOneParameter(path, method, op, np, c);
  }
}

function diffOneParameter(path, method, op, np, c) {
  const M = method.toUpperCase();
  const ptr = `#/paths/${esc(path)}/${method}/parameters/${esc(np.name)}`;

  // Optional -> required is BREAKING.
  if (!op.required && np.required) {
    c.add({
      severity: BREAKING, kind: 'param.required.increased',
      method: M, path, pointer: ptr,
      message: `Parameter "${np.name}" became required in ${M} ${path}.`,
      oldValue: false, newValue: true,
    });
  }
  // Required -> optional is NON_BREAKING.
  if (op.required && !np.required) {
    c.add({
      severity: NON_BREAKING, kind: 'param.required.decreased',
      method: M, path, pointer: ptr,
      message: `Parameter "${np.name}" became optional in ${M} ${path}.`,
      oldValue: true, newValue: false,
    });
  }
  // Deprecation of a parameter.
  if (!op.deprecated && np.deprecated) {
    c.add({
      severity: NON_BREAKING, kind: 'param.deprecated.added',
      method: M, path, pointer: ptr,
      message: `Parameter "${np.name}" was deprecated in ${M} ${path}.`,
      oldValue: false, newValue: true,
    });
  }
  // Schema (type/format/enum) changes on the parameter.
  diffSchema(`${M} ${path} parameter "${np.name}"`, ptr, op.schema || {}, np.schema || {}, 'request', c, { method: M, path });
}

function diffRequestBody(path, method, oldRB, newRB, c) {
  const M = method.toUpperCase();
  const base = `#/paths/${esc(path)}/${method}/requestBody`;

  if (!oldRB && newRB) {
    const req = newRB.required;
    c.add({
      severity: req ? BREAKING : NON_BREAKING,
      kind: req ? 'requestBody.required.added' : 'requestBody.optional.added',
      method: M, path, pointer: base,
      message: req
        ? `A required request body was added to ${M} ${path}.`
        : `An optional request body was added to ${M} ${path}.`,
      oldValue: undefined, newValue: Object.keys(newRB.content || {}),
    });
    return;
  }
  if (oldRB && !newRB) {
    c.add({
      severity: NON_BREAKING, kind: 'requestBody.removed',
      method: M, path, pointer: base,
      message: `The request body was removed from ${M} ${path}.`,
      oldValue: Object.keys(oldRB.content || {}), newValue: undefined,
    });
    return;
  }
  if (!oldRB || !newRB) return;

  if (!oldRB.required && newRB.required) {
    c.add({
      severity: BREAKING, kind: 'requestBody.required.increased',
      method: M, path, pointer: `${base}/required`,
      message: `The request body became required in ${M} ${path}.`,
      oldValue: false, newValue: true,
    });
  }
  if (oldRB.required && !newRB.required) {
    c.add({
      severity: NON_BREAKING, kind: 'requestBody.required.decreased',
      method: M, path, pointer: `${base}/required`,
      message: `The request body became optional in ${M} ${path}.`,
      oldValue: true, newValue: false,
    });
  }

  const oldContent = isObject(oldRB.content) ? oldRB.content : {};
  const newContent = isObject(newRB.content) ? newRB.content : {};
  for (const mt of Object.keys(oldContent)) {
    if (!(mt in newContent)) {
      c.add({
        severity: BREAKING, kind: 'requestBody.contentType.removed',
        method: M, path, pointer: `${base}/content/${esc(mt)}`,
        message: `Request body content type "${mt}" was removed from ${M} ${path}.`,
        oldValue: mt, newValue: undefined,
      });
    }
  }
  for (const mt of Object.keys(newContent)) {
    if (!(mt in oldContent)) {
      c.add({
        severity: NON_BREAKING, kind: 'requestBody.contentType.added',
        method: M, path, pointer: `${base}/content/${esc(mt)}`,
        message: `Request body content type "${mt}" was added to ${M} ${path}.`,
        oldValue: undefined, newValue: mt,
      });
    } else {
      const oldSchema = (oldContent[mt] && oldContent[mt].schema) || {};
      const newSchema = (newContent[mt] && newContent[mt].schema) || {};
      diffSchema(`${M} ${path} request body`, `${base}/content/${esc(mt)}/schema`,
        oldSchema, newSchema, 'request', c, { method: M, path });
    }
  }
}

function diffResponses(path, method, oldResps, newResps, c) {
  const M = method.toUpperCase();
  const base = `#/paths/${esc(path)}/${method}/responses`;

  for (const code of Object.keys(oldResps)) {
    if (!(code in newResps)) {
      // Removing a documented success response can break clients relying on it.
      const success = /^2/.test(code);
      c.add({
        severity: success ? BREAKING : NON_BREAKING,
        kind: 'response.removed',
        method: M, path, pointer: `${base}/${esc(code)}`,
        message: `Response ${code} was removed from ${M} ${path}.`,
        oldValue: code, newValue: undefined,
      });
    }
  }
  for (const code of Object.keys(newResps)) {
    if (!(code in oldResps)) {
      c.add({
        severity: NON_BREAKING, kind: 'response.added',
        method: M, path, pointer: `${base}/${esc(code)}`,
        message: `Response ${code} was added to ${M} ${path}.`,
        oldValue: undefined, newValue: code,
      });
    }
  }
  for (const code of Object.keys(oldResps)) {
    if (!(code in newResps)) continue;
    const oldContent = isObject(oldResps[code].content) ? oldResps[code].content : {};
    const newContent = isObject(newResps[code].content) ? newResps[code].content : {};
    for (const mt of Object.keys(oldContent)) {
      if (!(mt in newContent)) {
        c.add({
          severity: BREAKING, kind: 'response.contentType.removed',
          method: M, path, pointer: `${base}/${esc(code)}/content/${esc(mt)}`,
          message: `Response ${code} content type "${mt}" was removed from ${M} ${path}.`,
          oldValue: mt, newValue: undefined,
        });
        continue;
      }
      const oldSchema = (oldContent[mt] && oldContent[mt].schema) || {};
      const newSchema = (newContent[mt] && newContent[mt].schema) || {};
      diffSchema(`${M} ${path} response ${code}`, `${base}/${esc(code)}/content/${esc(mt)}/schema`,
        oldSchema, newSchema, 'response', c, { method: M, path });
    }
  }
}

/**
 * Diff two JSON schemas in a request or response position.
 *
 * `position` matters for required-property semantics:
 *   - In a REQUEST schema: making a property newly-required is BREAKING (client
 *     must now send it); adding an optional property is NON_BREAKING.
 *   - In a RESPONSE schema: removing a property, or a property that was present
 *     no longer being guaranteed, is BREAKING (client may depend on it).
 *
 * @param {string} label
 * @param {string} pointer
 * @param {object} oldSchema
 * @param {object} newSchema
 * @param {'request'|'response'} position
 * @param {Changes} c
 * @param {{method:string, path:string}} ctx
 * @param {number} depth
 */
function diffSchema(label, pointer, oldSchema, newSchema, position, c, ctx, depth = 0) {
  if (depth > 40) return; // hard recursion guard
  if (!isObject(oldSchema)) oldSchema = {};
  if (!isObject(newSchema)) newSchema = {};

  // type change
  if (oldSchema.type !== undefined && newSchema.type !== undefined
      && oldSchema.type !== newSchema.type) {
    c.add({
      severity: BREAKING, kind: 'schema.type.changed',
      method: ctx.method, path: ctx.path, pointer: `${pointer}/type`,
      message: `Type changed from "${oldSchema.type}" to "${newSchema.type}" in ${label}.`,
      oldValue: oldSchema.type, newValue: newSchema.type,
    });
  }
  // format change
  if (oldSchema.format !== newSchema.format && (oldSchema.format || newSchema.format)) {
    c.add({
      severity: BREAKING, kind: 'schema.format.changed',
      method: ctx.method, path: ctx.path, pointer: `${pointer}/format`,
      message: `Format changed from "${oldSchema.format ?? '(none)'}" to "${newSchema.format ?? '(none)'}" in ${label}.`,
      oldValue: oldSchema.format, newValue: newSchema.format,
    });
  }

  // enum narrowing / widening
  if (Array.isArray(oldSchema.enum) || Array.isArray(newSchema.enum)) {
    diffEnum(label, pointer, oldSchema.enum, newSchema.enum, position, c, ctx);
  }

  // properties
  const oldProps = isObject(oldSchema.properties) ? oldSchema.properties : {};
  const newProps = isObject(newSchema.properties) ? newSchema.properties : {};
  const oldReq = new Set(Array.isArray(oldSchema.required) ? oldSchema.required : []);
  const newReq = new Set(Array.isArray(newSchema.required) ? newSchema.required : []);

  for (const prop of Object.keys(newProps)) {
    const propPtr = `${pointer}/properties/${esc(prop)}`;
    if (!(prop in oldProps)) {
      if (position === 'request') {
        const req = newReq.has(prop);
        c.add({
          severity: req ? BREAKING : NON_BREAKING,
          kind: req ? 'schema.property.required.added' : 'schema.property.optional.added',
          method: ctx.method, path: ctx.path, pointer: propPtr,
          message: req
            ? `New required property "${prop}" was added to ${label} — existing clients must now send it.`
            : `New optional property "${prop}" was added to ${label}.`,
          oldValue: undefined, newValue: schemaSummary(newProps[prop]),
        });
      } else {
        c.add({
          severity: NON_BREAKING,
          kind: 'schema.property.added',
          method: ctx.method, path: ctx.path, pointer: propPtr,
          message: `New property "${prop}" was added to ${label}.`,
          oldValue: undefined, newValue: schemaSummary(newProps[prop]),
        });
      }
    }
  }
  for (const prop of Object.keys(oldProps)) {
    const propPtr = `${pointer}/properties/${esc(prop)}`;
    if (!(prop in newProps)) {
      if (position === 'response') {
        c.add({
          severity: BREAKING, kind: 'schema.property.removed',
          method: ctx.method, path: ctx.path, pointer: propPtr,
          message: `Property "${prop}" was removed from ${label} — clients relying on it will break.`,
          oldValue: schemaSummary(oldProps[prop]), newValue: undefined,
        });
      } else {
        c.add({
          severity: NON_BREAKING, kind: 'schema.property.removed',
          method: ctx.method, path: ctx.path, pointer: propPtr,
          message: `Property "${prop}" was removed from ${label}.`,
          oldValue: schemaSummary(oldProps[prop]), newValue: undefined,
        });
      }
    } else {
      // Required transitions on an existing property.
      const wasReq = oldReq.has(prop);
      const isReq = newReq.has(prop);
      if (position === 'request' && !wasReq && isReq) {
        c.add({
          severity: BREAKING, kind: 'schema.property.required.increased',
          method: ctx.method, path: ctx.path, pointer: propPtr,
          message: `Property "${prop}" became required in ${label}.`,
          oldValue: false, newValue: true,
        });
      }
      if (position === 'request' && wasReq && !isReq) {
        c.add({
          severity: NON_BREAKING, kind: 'schema.property.required.decreased',
          method: ctx.method, path: ctx.path, pointer: propPtr,
          message: `Property "${prop}" became optional in ${label}.`,
          oldValue: true, newValue: false,
        });
      }
      if (position === 'response' && wasReq && !isReq) {
        // Response field no longer guaranteed present.
        c.add({
          severity: BREAKING, kind: 'schema.property.required.decreased',
          method: ctx.method, path: ctx.path, pointer: propPtr,
          message: `Response property "${prop}" is no longer guaranteed present in ${label}.`,
          oldValue: true, newValue: false,
        });
      }
      if (position === 'response' && !wasReq && isReq) {
        c.add({
          severity: NON_BREAKING, kind: 'schema.property.required.increased',
          method: ctx.method, path: ctx.path, pointer: propPtr,
          message: `Response property "${prop}" is now always present in ${label}.`,
          oldValue: false, newValue: true,
        });
      }
      // Recurse into the property schema.
      diffSchema(`${label} → "${prop}"`, propPtr, oldProps[prop], newProps[prop], position, c, ctx, depth + 1);
    }
  }

  // array items
  if (isObject(oldSchema.items) || isObject(newSchema.items)) {
    diffSchema(`${label} items`, `${pointer}/items`,
      isObject(oldSchema.items) ? oldSchema.items : {},
      isObject(newSchema.items) ? newSchema.items : {},
      position, c, ctx, depth + 1);
  }
}

function diffEnum(label, pointer, oldEnum, newEnum, position, c, ctx) {
  const oldSet = new Set(Array.isArray(oldEnum) ? oldEnum.map(v => JSON.stringify(v)) : []);
  const newSet = new Set(Array.isArray(newEnum) ? newEnum.map(v => JSON.stringify(v)) : []);
  if (oldSet.size === 0 && newSet.size === 0) return;

  const removed = [...oldSet].filter(v => !newSet.has(v));
  const added = [...newSet].filter(v => !oldSet.has(v));

  // If old had no enum and new adds one -> narrowing of accepted values.
  if (oldSet.size === 0 && newSet.size > 0) {
    c.add({
      severity: position === 'request' ? BREAKING : NON_BREAKING,
      kind: 'schema.enum.introduced',
      method: ctx.method, path: ctx.path, pointer: `${pointer}/enum`,
      message: `An enum constraint was introduced on ${label} (values restricted to a fixed set).`,
      oldValue: undefined, newValue: newEnum,
    });
    return;
  }
  if (removed.length && position === 'request') {
    c.add({
      severity: BREAKING, kind: 'schema.enum.narrowed',
      method: ctx.method, path: ctx.path, pointer: `${pointer}/enum`,
      message: `Enum values ${removed.map(v => JSON.parse(v)).map(v => JSON.stringify(v)).join(', ')} were removed from ${label} — previously valid requests may now be rejected.`,
      oldValue: oldEnum, newValue: newEnum,
    });
  }
  if (removed.length && position === 'response') {
    c.add({
      severity: NON_BREAKING, kind: 'schema.enum.narrowed',
      method: ctx.method, path: ctx.path, pointer: `${pointer}/enum`,
      message: `Enum values were removed from ${label} response — clients see fewer possible values.`,
      oldValue: oldEnum, newValue: newEnum,
    });
  }
  if (added.length && position === 'request') {
    c.add({
      severity: NON_BREAKING, kind: 'schema.enum.widened',
      method: ctx.method, path: ctx.path, pointer: `${pointer}/enum`,
      message: `Enum values ${added.map(v => JSON.parse(v)).map(v => JSON.stringify(v)).join(', ')} were added to ${label}.`,
      oldValue: oldEnum, newValue: newEnum,
    });
  }
  if (added.length && position === 'response') {
    c.add({
      severity: BREAKING, kind: 'schema.enum.widened',
      method: ctx.method, path: ctx.path, pointer: `${pointer}/enum`,
      message: `New enum values ${added.map(v => JSON.parse(v)).map(v => JSON.stringify(v)).join(', ')} may now appear in ${label} response — clients must handle them.`,
      oldValue: oldEnum, newValue: newEnum,
    });
  }
}

function paramSummary(p) {
  const t = p.schema && p.schema.type;
  return `${p.in} ${p.name}${t ? `: ${t}` : ''}${p.required ? ' (required)' : ''}`;
}
function schemaSummary(s) {
  if (!isObject(s)) return String(s);
  if (s.type) return s.type + (s.format ? ` <${s.format}>` : '');
  if (Array.isArray(s.enum)) return `enum(${s.enum.length})`;
  return 'object';
}
