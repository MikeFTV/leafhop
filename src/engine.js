'use strict';

const { mask, scriptBodies } = require('./mask');
const { rules, sectionUrl } = require('./rules');

const HTML_LIKE = /\.(html?|vue|svelte)$/i;

function looksLikeLeaflet(src) {
  return /leaflet/i.test(src) || /(?<![\w$.])L\.[A-Za-z]/.test(src);
}

function matching(bare, open) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const stack = [];
  for (let i = open; i < bare.length; i++) {
    const ch = bare[i];
    if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.pop() !== ch) return null;
      if (!stack.length) return i;
    }
  }
  return null;
}

function lineIndex(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - starts[lo] + 1 };
  };
}

function oneLine(text, max = 60) {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// Finds every Leaflet 1.x pattern in one file. Returns findings sorted by position.
function analyze(src, file = 'input.js') {
  const html = HTML_LIKE.test(file);
  const js = html ? scriptBodies(src) : src;
  const findings = [];
  if (!looksLikeLeaflet(src)) return findings;
  const { code, bare } = mask(js);

  const namespaces = ['L'];
  const imported = new Set();
  for (const m of code.matchAll(/import\s+(?:([\w$]+)\s*,?\s*)?(?:\*\s*as\s+([\w$]+)|\{([^}]*)\})?\s*from\s*(['"])leaflet\4/g)) {
    if (m[1] && !namespaces.includes(m[1])) namespaces.unshift(m[1]);
    if (m[2] && !namespaces.includes(m[2])) namespaces.unshift(m[2]);
    for (const part of (m[3] || '').split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop();
      if (name) imported.add(name);
    }
  }
  for (const m of code.matchAll(/(?:const|let|var)\s+([\w$]+)\s*=\s*require\s*\(\s*(['"])leaflet\2\s*\)/g)) {
    if (!namespaces.includes(m[1])) namespaces.unshift(m[1]);
  }

  const ctx = {
    src, code, bare, namespaces, imported,
    args(open) {
      if (bare[open] !== '(') return null;
      const close = matching(bare, open);
      if (close === null) return null;
      const args = [];
      let depth = 0;
      let from = open + 1;
      const push = (to) => {
        let a = from;
        let b = to;
        while (a < b && /\s/.test(bare[a])) a++;
        while (b > a && /\s/.test(bare[b - 1])) b--;
        if (b > a) args.push({ start: a, end: b });
      };
      for (let i = open + 1; i < close; i++) {
        const ch = bare[i];
        if ('([{'.includes(ch)) depth++;
        else if (')]}'.includes(ch)) depth--;
        else if (ch === ',' && depth === 0) { push(i); from = i + 1; }
      }
      push(close);
      return { args, close };
    },
    add(f) { findings.push(f); },
  };
  rules(ctx);

  if (html) htmlRules(src, findings);

  const where = lineIndex(src);
  const seen = new Set();
  const out = [];
  for (const f of findings.sort((a, b) => a.start - b.start || a.end - b.end)) {
    const key = `${f.id}:${f.start}:${f.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const pos = where(f.start);
    out.push({
      file,
      line: pos.line,
      column: pos.column,
      rule: f.id,
      from: oneLine(f.from !== undefined ? f.from : src.slice(f.start, f.end), 38),
      to: oneLine(f.to, 58),
      fixable: f.fix !== undefined,
      section: f.section,
      url: sectionUrl(f.section),
      edit: f.fix !== undefined ? { start: f.start, end: f.end, text: f.fix } : null,
    });
  }
  return out;
}

function htmlRules(src, findings) {
  const noComments = src.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
  for (const m of noComments.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]*leaflet[^"'\s>]*)["']?[^>]*>/gi)) {
    if (/type\s*=\s*["']?module/i.test(m[0]) || /leaflet-global|leaflet\.css/.test(m[1])) continue;
    findings.push({ id: 'script-tag', section: 1, start: m.index, end: m.index + m[0].length,
      from: `<script src="…/${m[1].split('/').pop()}">`, to: 'type="module" or leaflet-global.js' });
  }
}

// Applies non-overlapping edits; edits that overlap an earlier one wait for the next pass.
function applyEdits(src, edits) {
  const sorted = [...edits].sort((a, b) => a.start - b.start || b.end - a.end);
  let out = '';
  let pos = 0;
  let applied = 0;
  for (const e of sorted) {
    if (e.start < pos) continue;
    out += src.slice(pos, e.start) + e.text;
    pos = e.end;
    applied++;
  }
  return { text: out + src.slice(pos), applied };
}

function fixSource(src, file) {
  let text = src;
  for (let pass = 0; pass < 10; pass++) {
    const edits = analyze(text, file).filter((f) => f.edit).map((f) => f.edit);
    if (!edits.length) break;
    const r = applyEdits(text, edits);
    if (r.text === text) break;
    text = r.text;
  }
  return text;
}

// Plain unified diff, three lines of context.
function unifiedDiff(a, b, name) {
  if (a === b) return '';
  const x = a.split('\n');
  const y = b.split('\n');
  let p = 0;
  while (p < x.length && p < y.length && x[p] === y[p]) p++;
  let s = 0;
  while (s < x.length - p && s < y.length - p && x[x.length - 1 - s] === y[y.length - 1 - s]) s++;
  const mx = x.slice(p, x.length - s);
  const my = y.slice(p, y.length - s);
  const ops = x.slice(0, p).map((t) => [' ', t]);
  if (mx.length * my.length <= 4e6) {
    const L = Array.from({ length: mx.length + 1 }, () => new Uint32Array(my.length + 1));
    for (let i = mx.length - 1; i >= 0; i--) for (let j = my.length - 1; j >= 0; j--) {
      L[i][j] = mx[i] === my[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    }
    let i = 0;
    let j = 0;
    while (i < mx.length && j < my.length) {
      if (mx[i] === my[j]) { ops.push([' ', mx[i]]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) ops.push(['-', mx[i++]]);
      else ops.push(['+', my[j++]]);
    }
    while (i < mx.length) ops.push(['-', mx[i++]]);
    while (j < my.length) ops.push(['+', my[j++]]);
  } else {
    for (const t of mx) ops.push(['-', t]);
    for (const t of my) ops.push(['+', t]);
  }
  for (const t of x.slice(x.length - s)) ops.push([' ', t]);

  const lines = [`--- a/${name}`, `+++ b/${name}`];
  const CTX = 3;
  const changed = ops.map((o, i) => (o[0] !== ' ' ? i : -1)).filter((i) => i >= 0);
  let k = 0;
  while (k < changed.length) {
    let from = Math.max(0, changed[k] - CTX);
    let to = Math.min(ops.length, changed[k] + CTX + 1);
    while (k + 1 < changed.length && changed[k + 1] - CTX <= to) { k++; to = Math.min(ops.length, changed[k] + CTX + 1); }
    k++;
    let oldStart = 1;
    let newStart = 1;
    for (let i = 0; i < from; i++) { if (ops[i][0] !== '+') oldStart++; if (ops[i][0] !== '-') newStart++; }
    const body = ops.slice(from, to);
    const oldLen = body.filter((o) => o[0] !== '+').length;
    const newLen = body.filter((o) => o[0] !== '-').length;
    lines.push(`@@ -${oldStart},${oldLen} +${newStart},${newLen} @@`);
    for (const [t, text] of body) lines.push(t + text);
  }
  return lines.join('\n');
}

module.exports = { analyze, fixSource, applyEdits, unifiedDiff, looksLikeLeaflet };
