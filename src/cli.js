'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { analyze, fixSource, unifiedDiff } = require('./engine');
const pkg = require('../package.json');

const EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.jsx', '.tsx', '.vue', '.svelte', '.html']);
const IGNORED = new Set(['node_modules', 'dist', 'build', '.git']);
const TARGET = '2.0.0-beta.6';

const HELP = `leafhop ${pkg.version}: find Leaflet 1.x code that breaks on Leaflet 2.0

Usage: leafhop [options] <folder|file>...

Options:
  --fix        rewrite the safe, mechanical cases in place
  --diff       show what --fix would change, write nothing
  --json       print the result as JSON
  --color      force colors (also FORCE_COLOR=1)
  --no-color   disable colors (also NO_COLOR=1)
  -h, --help   show this help
  -v, --version

Exit code: 0 nothing left to do, 1 problems remain, 2 bad usage.
`;

function parseArgs(argv) {
  const o = { paths: [], fix: false, diff: false, json: false, color: null, help: false, version: false };
  const bad = [];
  for (const a of argv) {
    if (a === '--fix') o.fix = true;
    else if (a === '--diff') o.diff = true;
    else if (a === '--json') o.json = true;
    else if (a === '--color') o.color = true;
    else if (a === '--no-color') o.color = false;
    else if (a === '-h' || a === '--help') o.help = true;
    else if (a === '-v' || a === '--version') o.version = true;
    else if (a.startsWith('-') && a !== '-') bad.push(a);
    else o.paths.push(a);
  }
  return { o, bad };
}

function collect(target, out, explicit = true) {
  let st;
  try { st = fs.statSync(target); } catch { return false; }
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(target).sort()) {
      if (IGNORED.has(name)) continue;
      collect(path.join(target, name), out, false);
    }
  } else if (explicit || EXTENSIONS.has(path.extname(target).toLowerCase())) out.push(target);
  return true;
}

function useColor(o, env, stream) {
  if (o.color !== null) return o.color;
  if (env.NO_COLOR) return false;
  if (env.FORCE_COLOR) return env.FORCE_COLOR !== '0';
  return Boolean(stream.isTTY);
}

function main(argv, env, stdout, stderr) {
  const { o, bad } = parseArgs(argv);
  if (o.version) { stdout.write(`${pkg.version}\n`); return 0; }
  if (o.help) { stdout.write(HELP); return 0; }
  if (bad.length || !o.paths.length) {
    stderr.write(`${bad.length ? `Unknown option: ${bad[0]}\n` : 'No folder or file given.\n'}\n${HELP}`);
    return 2;
  }
  const files = [];
  for (const p of o.paths) {
    if (!collect(p, files)) { stderr.write(`Cannot read ${p}\n`); return 2; }
  }

  const rel = (f) => {
    const r = path.relative(process.cwd(), f);
    return (r && !r.startsWith('..') ? r : f).split(path.sep).join('/');
  };
  const dry = o.diff;
  const results = [];
  let before = 0;
  let diffs = '';
  let changedFiles = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const name = rel(f);
    const first = analyze(src, name);
    before += first.length;
    let remaining = first;
    if (o.fix || o.diff) {
      const fixed = fixSource(src, name);
      if (fixed !== src) {
        changedFiles++;
        if (dry) diffs += `${unifiedDiff(src, fixed, name)}\n`;
        else fs.writeFileSync(f, fixed);
      }
      remaining = analyze(fixed, name);
    }
    results.push(...remaining);
  }
  const fixedCount = before - results.length;
  const fixable = results.filter((r) => r.fixable).length;
  const manual = results.length - fixable;
  const filesWith = new Set(results.map((r) => r.file)).size;
  const summary = { filesScanned: files.length, problems: results.length, fixable, manual, filesWithProblems: filesWith, fixed: fixedCount };

  if (o.json) {
    const findings = results.map(({ edit, ...r }) => r);
    stdout.write(`${JSON.stringify({ tool: 'leafhop', version: pkg.version, target: TARGET, mode: o.diff ? 'diff' : o.fix ? 'fix' : 'check', findings, summary }, null, 2)}\n`);
    return results.length ? 1 : 0;
  }

  const color = useColor(o, env, stdout);
  const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const dim = (s) => paint('2', s);
  const bold = (s) => paint('1', s);
  const red = (s) => paint('31', s);
  const green = (s) => paint('32', s);
  const yellow = (s) => paint('33', s);
  const cyan = (s) => paint('36', s);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  let text = '';

  if (o.diff && diffs) {
    for (const line of diffs.split('\n')) {
      if (line.startsWith('+++') || line.startsWith('---')) text += `${bold(line)}\n`;
      else if (line.startsWith('@@')) text += `${cyan(line)}\n`;
      else if (line.startsWith('+')) text += `${green(line)}\n`;
      else if (line.startsWith('-')) text += `${red(line)}\n`;
      else text += `${line}\n`;
    }
  }

  const byFile = new Map();
  for (const r of results) {
    if (!byFile.has(r.file)) byFile.set(r.file, []);
    byFile.get(r.file).push(r);
  }
  const wPos = Math.max(0, ...results.map((r) => `${r.line}:${r.column}`.length));
  const wRule = Math.max(0, ...results.map((r) => r.rule.length));
  for (const [file, list] of byFile) {
    text += `${bold(file)}\n`;
    for (const r of list) {
      const pos = `${r.line}:${r.column}`.padEnd(wPos);
      const tag = r.fixable ? green('auto  ') : yellow('manual');
      text += `  ${dim(pos)}  ${tag}  ${r.rule.padEnd(wRule)}  ${r.from} ${dim('→')} ${r.to}\n`;
      if (!r.fixable) text += `  ${' '.repeat(wPos)}  ${' '.repeat(6)}  ${dim(r.url)}\n`;
    }
    text += '\n';
  }

  const head = o.diff ? 'Dry run' : o.fix ? 'Fixed' : null;
  if (o.fix && !o.diff) text += `${green(`Fixed ${plural(fixedCount, 'problem')} in ${plural(changedFiles, 'file')}.`)}\n`;
  if (o.diff) text += `${bold(`--diff: ${plural(fixedCount, 'problem')} would be fixed in ${plural(changedFiles, 'file')}, nothing written.`)}\n`;
  if (!results.length) {
    text += `${green(`No Leaflet 1.x patterns left in ${plural(files.length, 'file')} (target ${TARGET}).`)}\n`;
  } else {
    text += `${red(plural(results.length, 'problem'))} in ${plural(filesWith, 'file')}: ` +
      `${green(`${fixable} auto-fixable`)}, ${yellow(`${manual} manual`)}. Scanned ${plural(files.length, 'file')}.\n`;
    if (fixable && !head) text += `Run with --fix to rewrite the ${fixable} auto-fixable ones, or --diff to preview them.\n`;
  }
  stdout.write(text);
  return results.length ? 1 : 0;
}

module.exports = { main, parseArgs, collect };
