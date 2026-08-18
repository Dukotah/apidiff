/**
 * app.js — Thin DOM glue for APIDiff. All spec logic lives in the pure modules
 * (analyze / diff / normalize / report). This file only wires the UI.
 *
 * SECURITY: every value derived from user input is inserted via textContent or
 * createElement — never via innerHTML with raw input — so pasted specs cannot
 * inject markup.
 */

import { analyze } from './analyze.js';
import { toMarkdown, toJSON } from './report.js';
import { EXAMPLES } from '../data/examples.js';

const $ = (id) => document.getElementById(id);

const els = {
  oldSpec: $('old-spec'),
  newSpec: $('new-spec'),
  oldError: $('old-error'),
  newError: $('new-error'),
  oldStatus: $('old-status'),
  newStatus: $('new-status'),
  compare: $('compare-btn'),
  swap: $('swap-btn'),
  clear: $('clear-btn'),
  results: $('results'),
  summary: $('summary'),
  changeList: $('change-list'),
  emptyChanges: $('empty-changes'),
  exampleButtons: $('example-buttons'),
  copyMd: $('copy-md'),
  downloadMd: $('download-md'),
  downloadJson: $('download-json'),
};

/** Current diff result + active filter, held so exports/filters can reuse it. */
let lastResult = null;
let activeFilter = 'all';

// ---------- examples ----------

for (const ex of EXAMPLES) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'example-btn';
  btn.textContent = ex.name;
  btn.title = ex.blurb;
  btn.addEventListener('click', () => {
    els.oldSpec.value = ex.old;
    els.newSpec.value = ex.new;
    clearErrors();
    runCompare();
    els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  els.exampleButtons.appendChild(btn);
}

// ---------- compare ----------

function clearErrors() {
  els.oldError.hidden = true;
  els.newError.hidden = true;
  els.oldError.textContent = '';
  els.newError.textContent = '';
  setStatus(els.oldStatus, '');
  setStatus(els.newStatus, '');
}

function setStatus(el, text, kind) {
  el.textContent = text;
  el.className = 'editor-status' + (kind ? ' ' + kind : '');
}

function runCompare() {
  clearErrors();
  const oldText = els.oldSpec.value;
  const newText = els.newSpec.value;

  if (oldText.trim() === '' && newText.trim() === '') {
    showToast('Paste two specs (or load an example) to compare.');
    return;
  }

  const res = analyze(oldText, newText);

  if (!res.ok) {
    if (res.errors.old) {
      els.oldError.textContent = res.errors.old;
      els.oldError.hidden = false;
      setStatus(els.oldStatus, 'error', 'err');
    } else {
      setStatus(els.oldStatus, 'ok', 'ok');
    }
    if (res.errors.new) {
      els.newError.textContent = res.errors.new;
      els.newError.hidden = false;
      setStatus(els.newStatus, 'error', 'err');
    } else if (!res.errors.old || res.errors.new) {
      setStatus(els.newStatus, res.errors.new ? 'error' : 'ok', res.errors.new ? 'err' : 'ok');
    }
    els.results.hidden = true;
    lastResult = null;
    return;
  }

  setStatus(els.oldStatus, 'parsed ✓', 'ok');
  setStatus(els.newStatus, 'parsed ✓', 'ok');
  lastResult = res.result;
  renderResults(res.result);
}

// ---------- render ----------

function renderResults(result) {
  els.results.hidden = false;
  renderSummary(result.summary);
  applyFilter(activeFilter, true);
}

function renderSummary(summary) {
  els.summary.textContent = '';
  const chips = [
    { cls: 'breaking', label: 'Breaking', count: summary.breaking },
    { cls: 'nonbreaking', label: 'Non-breaking', count: summary.nonBreaking },
    { cls: 'info', label: 'Info', count: summary.info },
  ];
  for (const chip of chips) {
    const el = document.createElement('div');
    el.className = 'summary-chip ' + chip.cls;
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = String(chip.count);
    const label = document.createElement('span');
    label.textContent = chip.label;
    el.append(count, label);
    els.summary.appendChild(el);
  }
}

function applyFilter(filter, updateButtons) {
  activeFilter = filter;
  if (updateButtons) {
    document.querySelectorAll('.filter').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.filter === filter);
    });
  }
  if (!lastResult) return;

  const changes = filter === 'all'
    ? lastResult.changes
    : lastResult.changes.filter((c) => c.severity === filter);

  els.changeList.textContent = '';

  if (lastResult.changes.length === 0) {
    els.changeList.hidden = true;
    els.emptyChanges.hidden = false;
    els.emptyChanges.className = 'empty-state good';
    els.emptyChanges.textContent = 'No differences detected — the two specs are equivalent.';
    return;
  }
  if (changes.length === 0) {
    els.changeList.hidden = true;
    els.emptyChanges.hidden = false;
    els.emptyChanges.className = 'empty-state';
    els.emptyChanges.textContent = 'No changes match this filter.';
    return;
  }

  els.emptyChanges.hidden = true;
  els.changeList.hidden = false;
  for (const ch of changes) {
    els.changeList.appendChild(renderChange(ch));
  }
}

const SEVERITY_LABEL = {
  BREAKING: 'BREAKING',
  NON_BREAKING: 'NON-BREAKING',
  INFO: 'INFO',
};

function renderChange(ch) {
  const li = document.createElement('li');
  li.className = 'change ' + ch.severity;

  const badge = document.createElement('span');
  badge.className = 'badge ' + ch.severity;
  badge.textContent = SEVERITY_LABEL[ch.severity] || ch.severity;

  const endpoint = document.createElement('span');
  endpoint.className = 'change-endpoint';
  if (ch.method && ch.path) {
    const m = document.createElement('span');
    m.className = 'method';
    m.textContent = ch.method;
    endpoint.append(m, document.createTextNode(' ' + ch.path));
  } else {
    endpoint.textContent = '—';
  }

  const body = document.createElement('div');
  body.className = 'change-body';
  const msg = document.createElement('p');
  msg.className = 'change-message';
  msg.textContent = ch.message;
  body.appendChild(msg);

  const meta = document.createElement('div');
  meta.className = 'change-meta';
  meta.textContent = ch.pointer;
  body.appendChild(meta);

  if (ch.oldValue !== undefined || ch.newValue !== undefined) {
    const vals = document.createElement('div');
    vals.className = 'change-values';
    if (ch.oldValue !== undefined) {
      const o = document.createElement('span');
      o.className = 'old';
      o.textContent = shortValue(ch.oldValue);
      vals.appendChild(o);
    }
    if (ch.oldValue !== undefined && ch.newValue !== undefined) {
      const arrow = document.createElement('span');
      arrow.className = 'arrow';
      arrow.textContent = '→';
      vals.appendChild(arrow);
    }
    if (ch.newValue !== undefined) {
      const n = document.createElement('span');
      n.className = 'new';
      n.textContent = shortValue(ch.newValue);
      vals.appendChild(n);
    }
    body.appendChild(vals);
  }

  li.append(badge, endpoint, body);
  return li;
}

function shortValue(v) {
  let s;
  if (typeof v === 'string') s = v;
  else s = JSON.stringify(v);
  if (s == null) s = String(v);
  return s.length > 120 ? s.slice(0, 117) + '…' : s;
}

// ---------- filters ----------

document.querySelectorAll('.filter').forEach((btn) => {
  btn.addEventListener('click', () => applyFilter(btn.dataset.filter, true));
});

// ---------- exports ----------

function specNames() {
  return { oldName: 'old spec', newName: 'new spec' };
}

els.copyMd.addEventListener('click', async () => {
  if (!lastResult) return;
  const md = toMarkdown(lastResult, specNames());
  try {
    await navigator.clipboard.writeText(md);
    showToast('Markdown report copied to clipboard.');
  } catch {
    fallbackCopy(md);
  }
});

els.downloadMd.addEventListener('click', () => {
  if (!lastResult) return;
  downloadFile(toMarkdown(lastResult, specNames()), 'api-diff.md', 'text/markdown');
});

els.downloadJson.addEventListener('click', () => {
  if (!lastResult) return;
  downloadFile(toJSON(lastResult), 'api-diff.json', 'application/json');
});

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Downloaded ' + filename);
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast('Markdown report copied.');
  } catch {
    showToast('Copy failed — select the report manually.');
  }
  ta.remove();
}

// ---------- misc controls ----------

els.compare.addEventListener('click', runCompare);

els.swap.addEventListener('click', () => {
  const tmp = els.oldSpec.value;
  els.oldSpec.value = els.newSpec.value;
  els.newSpec.value = tmp;
  if (lastResult || els.oldSpec.value || els.newSpec.value) runCompare();
});

els.clear.addEventListener('click', () => {
  els.oldSpec.value = '';
  els.newSpec.value = '';
  clearErrors();
  els.results.hidden = true;
  lastResult = null;
});

// Cmd/Ctrl+Enter to compare from either editor.
for (const ta of [els.oldSpec, els.newSpec]) {
  ta.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      runCompare();
    }
  });
}

// ---------- toast ----------

let toastEl = null;
let toastTimer = null;
function showToast(msg) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    toastEl.setAttribute('role', 'status');
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}
