/**
 * refs.js — Local $ref resolution for OpenAPI / Swagger documents.
 *
 * Pure, dependency-free. No DOM, no network. Only resolves *local* pointers
 * of the form `#/a/b/c`. External refs (URLs, file paths) are left untouched
 * (returned as-is) so the diff engine can still show them as opaque values.
 *
 * Cycle-safe: a ref that resolves (directly or transitively) back to itself
 * is replaced with a sentinel object so the walker never loops forever.
 */

/** Sentinel used when a $ref chain forms a cycle. */
export const CIRCULAR = Object.freeze({ $circular: true });

/**
 * Decode a single JSON Pointer reference token per RFC 6901.
 * `~1` -> `/`, `~0` -> `~`.
 * @param {string} token
 * @returns {string}
 */
export function decodePointerToken(token) {
  return token.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * Split a `#/a/b/c` fragment into decoded path segments.
 * Returns null when the ref is not a local pointer we can follow.
 * @param {string} ref
 * @returns {string[]|null}
 */
export function parseLocalRef(ref) {
  if (typeof ref !== 'string') return null;
  if (ref === '#') return [];
  if (!ref.startsWith('#/')) return null;
  const body = ref.slice(2);
  if (body === '') return [];
  return body.split('/').map(decodePointerToken);
}

/**
 * Follow a pointer path within a root document.
 * @param {object} root
 * @param {string[]} segments
 * @returns {{ found: boolean, value: * }}
 */
function getByPointer(root, segments) {
  let node = root;
  for (const seg of segments) {
    if (node == null || typeof node !== 'object') {
      return { found: false, value: undefined };
    }
    if (Array.isArray(node)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= node.length) {
        return { found: false, value: undefined };
      }
      node = node[idx];
    } else {
      if (!Object.prototype.hasOwnProperty.call(node, seg)) {
        return { found: false, value: undefined };
      }
      node = node[seg];
    }
  }
  return { found: true, value: node };
}

/**
 * Deeply resolve every local `$ref` inside a document, producing a new plain
 * object with all local pointers inlined. External / unresolvable refs are
 * preserved as `{ $ref: '...' }` so nothing is silently dropped.
 *
 * @param {object} doc  the parsed spec document
 * @returns {object}    a ref-inlined deep copy
 */
export function resolveRefs(doc) {
  if (doc == null || typeof doc !== 'object') return doc;

  // Track the set of pointer strings currently being expanded on the active
  // resolution path so we can detect cycles.
  const resolve = (node, activeRefs) => {
    if (node == null || typeof node !== 'object') return node;

    if (Array.isArray(node)) {
      return node.map((item) => resolve(item, activeRefs));
    }

    const ref = node.$ref;
    if (typeof ref === 'string') {
      const segments = parseLocalRef(ref);
      if (segments === null) {
        // External or non-local ref: keep it opaque.
        return { $ref: ref };
      }
      if (activeRefs.has(ref)) {
        return CIRCULAR;
      }
      const { found, value } = getByPointer(doc, segments);
      if (!found) {
        // Dangling local ref: keep it visible rather than crashing.
        return { $ref: ref, $unresolved: true };
      }
      const nextActive = new Set(activeRefs);
      nextActive.add(ref);
      const resolved = resolve(value, nextActive);
      // Merge sibling keys alongside a $ref (allowed in OpenAPI 3.1).
      const siblings = {};
      let hasSiblings = false;
      for (const key of Object.keys(node)) {
        if (key === '$ref') continue;
        hasSiblings = true;
        siblings[key] = resolve(node[key], activeRefs);
      }
      if (hasSiblings && resolved && typeof resolved === 'object' && !Array.isArray(resolved)) {
        return { ...resolved, ...siblings };
      }
      return resolved;
    }

    const out = {};
    for (const key of Object.keys(node)) {
      out[key] = resolve(node[key], activeRefs);
    }
    return out;
  };

  return resolve(doc, new Set());
}
