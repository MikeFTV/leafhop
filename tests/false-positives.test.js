'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { rules, fix, find } = require('./helpers');

const L = "import * as L from 'leaflet';\n";

test('comments are ignored', () => {
  assert.deepEqual(rules(`${L}// L.marker([1, 2]).on('mouseover', f);\n/* L.map('x');\n L.extend(a, b); */\n`), []);
});

test('string contents are ignored', () => {
  assert.deepEqual(rules(`${L}const doc = "call L.marker(x) and L.extend(a, b)";\nconst t = 'L.Browser.ie';\n`), []);
});

test('regex literals are ignored', () => {
  assert.deepEqual(rules(`${L}const re = /L\\.marker\\(/g;\nconst q = a / b / c;\n`), []);
});

test('template literal text is ignored but expressions are analysed', () => {
  assert.deepEqual(rules(`${L}const s = \`L.marker(x) is gone\`;\n`), []);
  assert.deepEqual(rules(`${L}const s = \`pin: \${L.marker([1, 2])}\`;\n`), ['factory']);
  assert.equal(fix(`${L}const s = \`a \${L.map('m')} b \${\`\${L.point(1, 2)}\`}\`;\n`), `${L}const s = \`a \${new L.Map('m')} b \${\`\${new L.Point(1, 2)}\`}\`;\n`);
});

test('a file that never mentions leaflet is skipped', () => {
  const src = "const m = lib.marker(1);\nbus.on('mouseover', f);\nconst t = L2.map(1);\n";
  assert.deepEqual(rules(src), []);
});

test('names that only look like Leaflet are left alone', () => {
  assert.deepEqual(rules(`${L}lodash.extend(a, b);\nfoo.L.marker(1);\nthis.marker(1);\nmy.map('m');\nObject.assign(a, b);\n`), []);
  assert.deepEqual(rules(`${L}const map = L.map('m');\nmap.on('click', f);\nmap.setView(c, 5);\n`).filter((r) => r !== 'factory'), []);
});

test('already migrated code is clean', () => {
  const src = `import * as L from 'leaflet';
const map = new L.Map('m', { renderer: new L.Canvas() });
new L.Marker([1, 2]).on('pointerover', f).addTo(map);
class Info extends L.Control {
  static defaultOptions = { position: 'topright' };
  constructor(title) { super(); this.title = title; }
}
el.classList.add('x');
Object.assign(a, b);
`;
  assert.deepEqual(find(src), []);
});

test('HTML outside script blocks is not analysed', () => {
  assert.deepEqual(rules('<p>L.marker(x) and map.on(\'mouseover\')</p><script type="importmap">{"imports":{"leaflet":"x"}}</script>', 'a.html'), []);
});
