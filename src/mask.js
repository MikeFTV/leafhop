'use strict';

// Returns two views of a JavaScript source, both exactly as long as the input:
//   code: comments blanked, string contents kept
//   bare: comments blanked, string/regex/template text blanked too
// Newlines are always kept, so offsets and line numbers still line up.
function mask(js) {
  const n = js.length;
  const code = js.split('');
  const bare = js.split('');
  const blank = (arr, a, b) => {
    for (let k = a; k < b; k++) if (arr[k] !== '\n' && arr[k] !== '\r') arr[k] = ' ';
  };
  const tpl = [];
  let depth = 0;
  let prev = '';
  let prevWord = '';
  const REGEX_AFTER = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
  const REGEX_WORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do']);

  // Scans template text from i; returns index after the closing backtick or after "${".
  const template = (i) => {
    let j = i;
    while (j < n) {
      if (js[j] === '\\') { j += 2; continue; }
      if (js[j] === '`') { blank(bare, i, j); return j + 1; }
      if (js[j] === '$' && js[j + 1] === '{') {
        blank(bare, i, j);
        tpl.push(depth);
        depth++;
        return j + 2;
      }
      j++;
    }
    blank(bare, i, n);
    return n;
  };

  let i = 0;
  while (i < n) {
    const c = js[i];
    const d = js[i + 1];
    if (c === '/' && d === '/') {
      let j = js.indexOf('\n', i);
      if (j < 0) j = n;
      blank(code, i, j); blank(bare, i, j);
      i = j;
      continue;
    }
    if (c === '/' && d === '*') {
      const k = js.indexOf('*/', i + 2);
      const j = k < 0 ? n : k + 2;
      blank(code, i, j); blank(bare, i, j);
      i = j;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && js[j] !== c && js[j] !== '\n') {
        if (js[j] === '\\') j++;
        j++;
      }
      blank(bare, i + 1, Math.min(j, n));
      i = j + 1;
      prev = c;
      continue;
    }
    if (c === '`') { i = template(i + 1); prev = '`'; continue; }
    if (c === '/' && (REGEX_AFTER.has(prev) || REGEX_WORDS.has(prevWord))) {
      let j = i + 1;
      let cls = false;
      while (j < n && js[j] !== '\n') {
        if (js[j] === '\\') j++;
        else if (js[j] === '[') cls = true;
        else if (js[j] === ']') cls = false;
        else if (js[j] === '/' && !cls) break;
        j++;
      }
      if (j < n && js[j] === '/') {
        blank(bare, i + 1, j);
        j++;
        while (/[a-z]/i.test(js[j] || '')) j++;
        i = j;
        prev = '/';
        prevWord = '';
        continue;
      }
    }
    if (c === '{') depth++;
    if (c === '}') {
      depth--;
      if (tpl.length && tpl[tpl.length - 1] === depth) {
        tpl.pop();
        i = template(i + 1);
        prev = '`';
        continue;
      }
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < n && /[\w$]/.test(js[j])) j++;
      prevWord = js.slice(i, j);
      prev = 'a';
      i = j;
      continue;
    }
    if (!/\s/.test(c)) { prev = /\d/.test(c) ? '0' : c; prevWord = ''; }
    i++;
  }
  return { code: code.join(''), bare: bare.join('') };
}

const JS_TYPES = new Set([
  'module', 'text/javascript', 'application/javascript', 'application/x-javascript',
  'application/ecmascript', 'application/x-ecmascript', 'text/ecmascript', 'text/x-ecmascript',
  'text/jscript', 'text/livescript', 'text/javascript1.0', 'text/javascript1.1', 'text/javascript1.2',
  'text/javascript1.3', 'text/javascript1.4', 'text/javascript1.5', 'text/jscript1.0',
  'text/x-javascript', 'text/babel', 'text/jsx', 'text/x-jsx', 'application/jsx',
  'text/typescript', 'text/tsx',
]);

// True when the script attributes describe executed JavaScript: no type, an empty type, or a JS type.
function isJsScript(attrs) {
  const m = /(?:^|[\s"'\/])type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attrs);
  if (!m) return true;
  const t = (m[1] ?? m[2] ?? m[3] ?? '').trim().toLowerCase();
  return t === '' || JS_TYPES.has(t);
}

// Keeps only the <script> bodies of an HTML-like file, everything else becomes spaces.
function scriptBodies(src) {
  const out = src.split('');
  const keep = new Array(src.length).fill(false);
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(src))) {
    if (!isJsScript(m[1])) continue;
    const start = m.index + m[0].indexOf('>') + 1;
    for (let k = start; k < start + m[2].length; k++) keep[k] = true;
  }
  for (let k = 0; k < out.length; k++) if (!keep[k] && out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
  return out.join('');
}

module.exports = { mask, scriptBodies };
