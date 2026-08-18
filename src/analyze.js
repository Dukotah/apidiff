/**
 * analyze.js — Top-level orchestration: two spec texts in, a diff result out.
 * Pure, dependency-free (parse → normalize → diff). No DOM, no network.
 */

import { parseSpec } from './parse.js';
import { normalizeSpec } from './normalize.js';
import { diffSpecs } from './diff.js';

/**
 * @typedef {{
 *   ok: true,
 *   result: { changes: object[], summary: object },
 *   oldSpec: object, newSpec: object
 * } | {
 *   ok: false,
 *   errors: { old?: string, new?: string }
 * }} AnalyzeResult
 */

/**
 * Parse, normalize, and diff two spec texts.
 * @param {string} oldText
 * @param {string} newText
 * @returns {AnalyzeResult}
 */
export function analyze(oldText, newText) {
  const errors = {};

  const oldParsed = parseSpec(oldText);
  if (!oldParsed.ok) errors.old = oldParsed.error;

  const newParsed = parseSpec(newText);
  if (!newParsed.ok) errors.new = newParsed.error;

  let oldSpec, newSpec;
  if (oldParsed.ok) {
    try {
      oldSpec = normalizeSpec(oldParsed.value);
    } catch (err) {
      errors.old = err && err.message ? err.message : String(err);
    }
  }
  if (newParsed.ok) {
    try {
      newSpec = normalizeSpec(newParsed.value);
    } catch (err) {
      errors.new = err && err.message ? err.message : String(err);
    }
  }

  if (errors.old || errors.new || !oldSpec || !newSpec) {
    return { ok: false, errors };
  }

  const result = diffSpecs(oldSpec, newSpec);
  return { ok: true, result, oldSpec, newSpec };
}
