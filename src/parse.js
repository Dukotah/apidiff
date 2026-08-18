/**
 * parse.js — Parse spec text (JSON or YAML) into a plain object.
 *
 * Uses the vendored js-yaml (which also parses JSON, since JSON is a subset of
 * YAML). We try strict JSON first for speed + precise error messages, then fall
 * back to YAML. Errors are returned, never thrown to the caller of parseSpec —
 * so the UI can show a friendly per-document error panel.
 */

import { load as yamlLoad } from '../vendor/js-yaml.mjs';

/**
 * @typedef {{ ok: true, value: object, format: 'json'|'yaml' }
 *   | { ok: false, error: string }} ParseResult
 */

/**
 * Parse a spec document from text.
 * @param {string} text
 * @returns {ParseResult}
 */
export function parseSpec(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: false, error: 'The spec is empty. Paste an OpenAPI 3.x or Swagger 2.0 document.' };
  }

  // Try JSON first.
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const value = JSON.parse(text);
      if (value == null || typeof value !== 'object' || Array.isArray(value)) {
        return { ok: false, error: 'Parsed JSON is not an object.' };
      }
      return { ok: true, value, format: 'json' };
    } catch (err) {
      // Fall through to YAML — some JSON-ish inputs (trailing commas) parse as YAML.
    }
  }

  try {
    const value = yamlLoad(text);
    if (value == null || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, error: 'Parsed document is not an object — expected an OpenAPI/Swagger spec.' };
    }
    return { ok: true, value, format: 'yaml' };
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    return { ok: false, error: `Could not parse as JSON or YAML: ${msg}` };
  }
}
