'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const BIN = path.join(__dirname, '..', 'bin', 'leafhop.js');
const EXAMPLES = path.join(__dirname, '..', 'examples');
const ESC = String.fromCharCode(27);

function run(args, { cwd, env } = {}) {
  const clean = { ...process.env };
  delete clean.NO_COLOR;
  delete clean.FORCE_COLOR;
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, env: { ...clean, ...env }, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function tmp(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leafhop-test-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

function copyExamples() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leafhop-ex-'));
  fs.cpSync(EXAMPLES, path.join(dir, 'examples'), { recursive: true });
  return dir;
}

test('exit code is 1 on the examples and 0 on clean code', () => {
  assert.equal(run([EXAMPLES]).code, 1);
  const dir = tmp({ 'ok.js': "import * as L from 'leaflet';\nnew L.Map('m');\n" });
  const r = run([dir]);
  assert.equal(r.code, 0);
  assert.match(r.out, /No Leaflet 1\.x patterns left in 1 file/);
});

test('usage errors exit with 2', () => {
  assert.equal(run([]).code, 2);
  assert.equal(run(['--nope', 'x']).code, 2);
  assert.equal(run(['/no/such/folder']).code, 2);
  assert.equal(run(['--help']).code, 0);
  assert.match(run(['--version']).out, /^\d+\.\d+\.\d+\n$/);
});

test('report lists file:line:column, rule, old and new, auto or manual', () => {
  const dir = tmp({ 'a.js': "import * as L from 'leaflet';\nL.marker([1, 2]);\nL.Control.extend({});\n" });
  const r = run(['a.js'], { cwd: dir });
  assert.match(r.out, /^a\.js$/m);
  assert.match(r.out, /2:1 +auto +factory +L\.marker → new L\.Marker/);
  assert.match(r.out, /3:1 +manual +extend +L\.Control\.extend/);
  assert.match(r.out, /MIGRATION\.md#7-write-custom-classes-as-es-classes/);
  assert.match(r.out, /2 problems in 1 file: 1 auto-fixable, 1 manual\./);
});

test('--json prints findings and a summary', () => {
  const r = run(['--json', EXAMPLES]);
  const data = JSON.parse(r.out);
  assert.equal(r.code, 1);
  assert.equal(data.tool, 'leafhop');
  assert.equal(data.target, '2.0.0-beta.6');
  assert.equal(data.summary.problems, data.findings.length);
  assert.equal(data.summary.problems, data.summary.fixable + data.summary.manual);
  const f = data.findings[0];
  for (const key of ['file', 'line', 'column', 'rule', 'from', 'to', 'fixable', 'section', 'url']) assert.ok(key in f, key);
  assert.ok(!r.out.includes(ESC));
});

test('--diff shows the change and writes nothing', () => {
  const dir = copyExamples();
  const before = fs.readFileSync(path.join(dir, 'examples/app.js'), 'utf8');
  const r = run(['--diff', 'examples/'], { cwd: dir });
  assert.match(r.out, /^--- a\/examples\/app\.js$/m);
  assert.match(r.out, /^-const map = L\.map\('map', \{$/m);
  assert.match(r.out, /^\+const map = new L\.Map\('map', \{$/m);
  assert.match(r.out, /nothing written/);
  assert.equal(fs.readFileSync(path.join(dir, 'examples/app.js'), 'utf8'), before);
  assert.equal(r.code, 1);
});

test('--fix rewrites the safe cases, keeps the manual ones, and is idempotent', () => {
  const dir = copyExamples();
  const first = run(['--fix', 'examples/'], { cwd: dir });
  assert.equal(first.code, 1);
  assert.match(first.out, /Fixed \d+ problems? in 3 files\./);
  const app = fs.readFileSync(path.join(dir, 'examples/app.js'), 'utf8');
  assert.match(app, /import \* as L from 'leaflet';/);
  assert.match(app, /new L\.Marker\(new L\.LatLng\(cafe\.lat, cafe\.lng\)/);
  assert.match(app, /marker\.on\('pointerover'/);
  assert.match(app, /map\.on\('click'/);
  assert.match(app, /Object\.assign\(\{\}/);
  assert.match(app, /L\.bind\(function/);
  const snapshot = fs.readdirSync(path.join(dir, 'examples')).map((n) => fs.readFileSync(path.join(dir, 'examples', n), 'utf8'));

  const second = run(['--fix', 'examples/'], { cwd: dir });
  assert.match(second.out, /Fixed 0 problems in 0 files\./);
  assert.equal(second.code, 1);
  const after = fs.readdirSync(path.join(dir, 'examples')).map((n) => fs.readFileSync(path.join(dir, 'examples', n), 'utf8'));
  assert.deepEqual(after, snapshot);

  const check = run(['--json', 'examples/'], { cwd: dir });
  const data = JSON.parse(check.out);
  assert.equal(data.summary.fixable, 0);
  assert.ok(data.summary.manual > 0);
});

test('--fix exits 0 when everything was fixable', () => {
  const dir = tmp({ 'a.js': "import L from 'leaflet';\nL.marker([1, 2]).on('mouseover', f);\n" });
  const r = run(['--fix', 'a.js'], { cwd: dir });
  assert.equal(r.code, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'a.js'), 'utf8'), "import * as L from 'leaflet';\nnew L.Marker([1, 2]).on('pointerover', f);\n");
});

test('folders: supported extensions only, and node_modules, dist, build, .git are skipped', () => {
  const src = "import L from 'leaflet';\n";
  const dir = tmp({
    'src/a.js': src, 'src/b.ts': src, 'src/c.vue': `<script>${src}</script>`, 'src/d.txt': src, 'src/e.mjs': src,
    'node_modules/x/i.js': src, 'dist/i.js': src, 'build/i.js': src, '.git/i.js': src,
  });
  const data = JSON.parse(run(['--json', '.'], { cwd: dir }).out);
  assert.deepEqual([...new Set(data.findings.map((f) => f.file))].sort(), ['src/a.js', 'src/b.ts', 'src/c.vue', 'src/e.mjs']);
});

test('colors: off for a pipe and with NO_COLOR, on with FORCE_COLOR or --color', () => {
  const args = [EXAMPLES];
  assert.ok(!run(args).out.includes(ESC));
  assert.ok(!run(args, { env: { NO_COLOR: '1', FORCE_COLOR: '1' } }).out.includes(ESC));
  assert.ok(run(args, { env: { FORCE_COLOR: '1' } }).out.includes(`${ESC}[`));
  assert.ok(run(['--color', ...args]).out.includes(`${ESC}[`));
  assert.ok(!run(['--no-color', ...args], { env: { FORCE_COLOR: '1' } }).out.includes(ESC));
});

test('explicit files are scanned whatever their extension', () => {
  const dir = tmp({ 'x.txt': "import L from 'leaflet';\n" });
  assert.equal(run(['x.txt'], { cwd: dir }).code, 1);
});
