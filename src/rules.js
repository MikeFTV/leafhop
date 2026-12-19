'use strict';

const DOC = 'https://github.com/Leaflet/Leaflet/blob/main/MIGRATION.md';
const ANCHORS = {
  1: '1-load-leaflet-as-a-module',
  2: '2-replace-factory-functions-with-new',
  3: '3-use-the-flat-class-names',
  4: '4-use-pointer-events-instead-of-mouse-events',
  5: '5-delete-your-default-marker-icon-workaround',
  6: '6-change-defaults-with-mergeoptions',
  7: '7-write-custom-classes-as-es-classes',
  8: '8-use-the-platform-instead-of-removed-utilities',
  9: '9-smaller-changes',
  10: '10-typescript',
  13: '13-removed-internals',
};
const sectionUrl = (n) => `${DOC}#${ANCHORS[n]}`;

// Section 2: lowercase factory -> class name.
const FACTORIES = {
  map: 'Map', marker: 'Marker', tileLayer: 'TileLayer', geoJSON: 'GeoJSON', geoJson: 'GeoJSON',
  layerGroup: 'LayerGroup', featureGroup: 'FeatureGroup', polyline: 'Polyline', polygon: 'Polygon',
  rectangle: 'Rectangle', circleMarker: 'CircleMarker', circle: 'Circle', imageOverlay: 'ImageOverlay',
  videoOverlay: 'VideoOverlay', svgOverlay: 'SVGOverlay', popup: 'Popup', tooltip: 'Tooltip', icon: 'Icon',
  divIcon: 'DivIcon', latLng: 'LatLng', latLngBounds: 'LatLngBounds', point: 'Point', bounds: 'Bounds',
  gridLayer: 'GridLayer', canvas: 'Canvas', svg: 'SVG', transformation: 'Transformation', control: 'Control',
};
const CONTROL_FACTORIES = { zoom: 'ZoomControl', layers: 'LayersControl', attribution: 'AttributionControl', scale: 'ScaleControl' };

// Section 3: nested class -> flat export.
const FLAT = {
  'Control.Zoom': 'ZoomControl', 'Control.Attribution': 'AttributionControl', 'Control.Layers': 'LayersControl',
  'Control.Scale': 'ScaleControl', 'TileLayer.WMS': 'WMSTileLayer', 'Icon.Default': 'DefaultIcon',
  'CRS.EPSG3857': 'EPSG3857', 'CRS.EPSG3395': 'EPSG3395', 'CRS.EPSG4326': 'EPSG4326', 'CRS.EPSG900913': 'EPSG900913',
  'CRS.Simple': 'SimpleCRS', 'CRS.Earth': 'EarthCRS',
  'Projection.LonLat': 'LonLatProjection', 'Projection.Mercator': 'MercatorProjection',
  'Projection.SphericalMercator': 'SphericalMercatorProjection',
  'Map.BoxZoom': 'BoxZoomHandler', 'Map.DoubleClickZoom': 'DoubleClickZoomHandler', 'Map.Drag': 'DragHandler',
  'Map.Keyboard': 'KeyboardHandler', 'Map.ScrollWheelZoom': 'ScrollWheelZoomHandler', 'Map.TapHold': 'TapHoldHandler',
  'Map.TouchZoom': 'PinchZoomHandler',
};

// Section 4.
const EVENTS = { mousedown: 'pointerdown', mouseup: 'pointerup', mousemove: 'pointermove', mouseover: 'pointerover', mouseout: 'pointerout', keypress: 'keydown' };

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SIMPLE = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;

// Walks back from a "." to find the receiver expression of a method call.
function receiverOf(bare, dot) {
  let j = dot;
  while (j > 0 && /\s/.test(bare[j - 1])) j--;
  const end = j;
  while (j > 0) {
    const ch = bare[j - 1];
    if (/[\w$.]/.test(ch)) j--;
    else if (ch === ')' || ch === ']') {
      const open = ch === ')' ? '(' : '[';
      let depth = 0;
      let k = j - 1;
      for (; k >= 0; k--) {
        if (bare[k] === ch) depth++;
        else if (bare[k] === open && --depth === 0) break;
      }
      if (k < 0) break;
      j = k;
    } else break;
  }
  return bare.slice(j, end);
}
const NOT_LEAFLET_RECEIVER = /\$|jQuery|DomEvent|^(?:document|window|process|socket|emitter)\b/;
// Receivers that are clearly Leaflet objects: only these get an automatic event-name or fireEvent fix.
const LEAFLET_RECEIVER = /(map|layer|marker|group|polyline|polygon|circle|popup|tooltip|control|this)s?$/i;
const looksLeaflet = (recv) => LEAFLET_RECEIVER.test(recv.replace(/\(.*$/, '').split('.').pop());
// Text of the object literal that contains index (between its braces), or '' if none.
function objectText(bare, index) {
  let depth = 0;
  let start = -1;
  for (let i = index - 1; i >= 0; i--) {
    if (bare[i] === '}') depth++;
    else if (bare[i] === '{') {
      if (depth === 0) { start = i; break; }
      depth--;
    }
  }
  if (start < 0) return '';
  depth = 0;
  for (let i = start + 1; i < bare.length; i++) {
    if (bare[i] === '{') depth++;
    else if (bare[i] === '}') {
      if (depth === 0) return bare.slice(start, i + 1);
      depth--;
    }
  }
  return '';
}

function rules(ctx) {
  const { bare, code, src } = ctx;
  const ns = `(?:${ctx.namespaces.map(esc).join('|')})`;
  const has = (name) => ctx.imported.has(name);
  const first = ctx.namespaces[0];
  const add = ctx.add;

  // "NS.Group." or, when Group is imported by name, "Group."
  const qual = (group) => `(?<![\\w$.])(?:${ns}\\.${group}|${has(group) ? group : '(?!)'})`;
  const afterNew = (idx) => /\bnew\s+$/.test(bare.slice(Math.max(0, idx - 8), idx));
  const call = (m, endOfName) => {
    const open = bare.indexOf('(', endOfName);
    const parsed = ctx.args(open);
    return parsed ? { ...parsed, open } : null;
  };

  // ---- section 1: loading ----
  for (const m of code.matchAll(/import\s+([\w$]+)\s*(,\s*[^;\n]*?)?\s*from\s*(['"])leaflet\3/dg)) {
    const [a, b] = m.indices[1];
    if (m[2]) add({ id: 'default-import', section: 1, start: m.index, end: m.index + m[0].length, to: "import * as L from 'leaflet' (separate import for the named ones)" });
    else add({ id: 'default-import', section: 1, start: a, end: b, from: m[0], to: `import * as ${m[1]} from 'leaflet'`, fix: `* as ${m[1]}` });
  }
  for (const m of code.matchAll(/\brequire\s*\(\s*(['"])leaflet\1\s*\)/g)) {
    add({ id: 'commonjs', section: 1, start: m.index, end: m.index + m[0].length, to: "import * as L from 'leaflet' (no CommonJS build)" });
  }
  for (const m of code.matchAll(/(?:from\s*|import\s*|require\s*\(\s*)(['"])leaflet\/(src|dist)\/([^'"]+)\1/g)) {
    if (/\.css$/.test(m[3])) continue;
    const icon = /marker-(icon|shadow)/.test(m[3]);
    add({ id: icon ? 'icon-workaround' : 'deep-import', section: icon ? 5 : 1, start: m.index, end: m.index + m[0].length, from: m[0].replace(/^[a-z]+\s*\(?\s*/, ''),
      to: icon ? 'delete it, the marker is inline SVG now' : 'deep imports no longer resolve' });
  }
  for (const m of bare.matchAll(new RegExp(`(?<![\\w$.])${ns}\\.noConflict\\b`, 'g'))) {
    add({ id: 'removed', section: 1, start: m.index, end: m.index + m[0].length, to: 'no noConflict in 2.0; use named imports' });
  }

  // ---- section 2: factories ----
  const fre = new RegExp(`(?<![\\w$.])(${ns})\\.(${Object.keys(FACTORIES).join('|')})(?=\\s*\\()`, 'g');
  for (const m of bare.matchAll(fre)) {
    if (afterNew(m.index)) continue;
    const start = m.index;
    const nameEnd = start + m[0].length;
    const cls = FACTORIES[m[2]];
    const to = `new ${m[1]}.${cls}`;
    if (m[2] === 'circle') { circle(m, start, nameEnd, to); continue; }
    if (m[2] === 'latLng' || m[2] === 'point') {
      const c = call(m, nameEnd);
      const a0 = c && c.args[0];
      const ok = c && a0 && (c.args.length >= 2 || /^[\[{\d-]/.test(src.slice(a0.start, a0.end)));
      if (!ok) {
        add({ id: 'factory', section: 2, start, end: nameEnd, to: `${to} (null throws, check LatLng.validate)` });
        continue;
      }
    }
    add({ id: 'factory', section: 2, start, end: nameEnd, to, fix: to });
  }
  const nested = new RegExp(`(?<![\\w$.])(${ns})\\.(?:(control)\\.(zoom|layers|attribution|scale)|(tileLayer)\\.(wms))(?=\\s*\\()`, 'g');
  for (const m of bare.matchAll(nested)) {
    if (afterNew(m.index)) continue;
    const cls = m[2] ? CONTROL_FACTORIES[m[3]] : 'WMSTileLayer';
    const to = `new ${m[1]}.${cls}`;
    add({ id: 'factory', section: 2, start: m.index, end: m.index + m[0].length, to, fix: to });
  }
  function circle(m, start, nameEnd, to) {
    const c = call(m, nameEnd);
    const manual = (why) => add({ id: 'circle-radius', section: 9, start, end: nameEnd, to: `${to}(latlng, {radius: ...})  ${why}` });
    if (!c) return manual('');
    const t = (a) => src.slice(a.start, a.end);
    const [p, r, o] = c.args;
    if (c.args.length <= 1 || (c.args.length === 2 && t(r).startsWith('{'))) {
      add({ id: 'factory', section: 2, start, end: nameEnd, to, fix: to });
    } else if (c.args.length === 2 && /^[\d.]+$/.test(t(r))) {
      const fix = `${to}(${src.slice(c.open + 1, p.end)}, {radius: ${t(r)}})`;
      add({ id: 'circle-radius', section: 9, start, end: c.close + 1, from: `${src.slice(start, r.end)})`, to: fix, fix });
    } else if (c.args.length === 3 && t(o).startsWith('{') && /^[\d.]+$/.test(t(r))) {
      const rest = t(o).slice(1);
      const body = rest.trim() === '}' ? '}' : ` ${rest.replace(/^\s+/, '')}`;
      const fix = `${to}(${src.slice(c.open + 1, p.end)}, {radius: ${t(r)}${body === '}' ? '}' : ',' + body})`;
      add({ id: 'circle-radius', section: 9, start, end: c.close + 1, from: `${src.slice(start, r.end)}, …)`, to: fix, fix });
    } else manual('');
  }

  // ---- section 3: flat class names ----
  const groups = [...new Set(Object.keys(FLAT).map((k) => k.split('.')[0]))].join('|');
  const flatRe = new RegExp(`(?<![\\w$.])(?:(${ns})\\.)?(${groups})\\.(${[...new Set(Object.keys(FLAT).map((k) => k.split('.')[1]))].join('|')})(?![\\w$])(?!\\.(?:prototype|mergeOptions|imagePath))`, 'g');
  for (const m of bare.matchAll(flatRe)) {
    const flat = FLAT[`${m[2]}.${m[3]}`];
    if (!flat) continue;
    if (m[1]) add({ id: 'flat-class', section: 3, start: m.index, end: m.index + m[0].length, to: `${m[1]}.${flat}`, fix: `${m[1]}.${flat}` });
    else if (has(m[2])) add({ id: 'flat-class', section: 3, start: m.index, end: m.index + m[0].length, to: `${flat}  (add it to your import)` });
  }

  // ---- section 4: pointer events ----
  for (const m of code.matchAll(/\.\s*(on|off|once)\s*\(\s*/g)) {
    const recv = receiverOf(bare, m.index);
    if (NOT_LEAFLET_RECEIVER.test(recv)) continue;
    const sure = looksLeaflet(recv);
    const at = m.index + m[0].length;
    if (code[at] === '"' || code[at] === "'") {
      const q = code[at];
      let end = at + 1;
      while (end < code.length && code[end] !== q && code[end] !== '\n') end += code[end] === '\\' ? 2 : 1;
      for (const w of code.slice(at + 1, end).matchAll(/\S+/g)) {
        if (EVENTS[w[0]]) {
          const s = at + 1 + w.index;
          add({ id: 'pointer-event', section: 4, start: s, end: s + w[0].length, to: sure ? EVENTS[w[0]] : `${EVENTS[w[0]]}  (check that the receiver is Leaflet)`, fix: sure ? EVENTS[w[0]] : undefined });
        }
      }
    } else if (code[at] === '{') {
      objectKeys(at, (key, s, e) => {
        if (EVENTS[key]) add({ id: 'pointer-event', section: 4, start: s, end: e, to: sure ? EVENTS[key] : `${EVENTS[key]}  (check that the receiver is Leaflet)`, fix: sure ? EVENTS[key] : undefined });
      });
    }
  }
  function objectKeys(open, cb) {
    let i = open + 1;
    for (;;) {
      while (i < bare.length && /\s/.test(bare[i])) i++;
      if (bare[i] === '}' || i >= bare.length) return;
      const km = /(?:([A-Za-z_$][\w$]*)|(['"])([\w$]+)\2)\s*:/y;
      km.lastIndex = i;
      const k = km.exec(code);
      if (k) {
        const key = k[1] || k[3];
        const s = k[1] ? i : i + 1;
        cb(key, s, s + key.length);
      }
      let depth = 0;
      for (; i < bare.length; i++) {
        const ch = bare[i];
        if ('([{'.includes(ch)) depth++;
        else if (')]}'.includes(ch)) { if (depth === 0) return; depth--; } else if (ch === ',' && depth === 0) break;
      }
      i++;
    }
  }
  const rename = (id, section, re, to, test) => {
    for (const m of bare.matchAll(re)) {
      const off = m[0].length - m[m.length - 1].length;
      const s = m.index + off;
      if (test && !test(m, s)) continue;
      add({ id, section, start: s, end: m.index + m[0].length, to, fix: to });
    }
  };
  rename('option-rename', 4, /(?<![\w$])(bubblingMouseEvents)(?![\w$])/g, 'bubblingPointerEvents');
  rename('option-rename', 4, /(?:\.|(?<![\w$.]))(touchZoom)(?![\w$])(?=\s*[:.])/g, 'pinchZoom');
  for (const [from, to] of [['mouseEventToContainerPoint', 'pointerEventToContainerPoint'], ['mouseEventToLayerPoint', 'pointerEventToLayerPoint'], ['mouseEventToLatLng', 'pointerEventToLatLng']]) {
    rename('pointer-event', 4, new RegExp(`\\.\\s*(${from})(?=\\s*\\()`, 'g'), to);
  }
  rename('pointer-event', 4, /(?<=DomEvent\s*\.\s*)(getMousePosition)(?=\s*\()/g, 'getPointerPosition');

  // ---- section 5: default icon workaround ----
  const iconRe = new RegExp(`${qual('Icon')}\\.Default\\.(prototype|mergeOptions|imagePath)\\b`, 'g');
  for (const m of bare.matchAll(iconRe)) {
    add({ id: 'icon-workaround', section: 5, start: m.index, end: m.index + m[0].length, to: 'delete it, the marker is inline SVG now' });
  }
  for (const m of bare.matchAll(/(?<![\w$])imagePath\s*:/g)) {
    add({ id: 'icon-workaround', section: 5, start: m.index, end: m.index + 9, to: 'imagePath is gone' });
  }

  // ---- section 6: prototype.options ----
  const protoRe = new RegExp(`(?<![\\w$.])(?:(${ns})\\.)?([A-Z][\\w$]*)\\.prototype\\.options(?:\\.([\\w$]+)\\s*=(?!=)\\s*([^;\\n]+);)?`, 'g');
  for (const m of bare.matchAll(protoRe)) {
    if (!m[1] && !has(m[2])) continue;
    const head = m[0].slice(0, m[0].indexOf('.options') + 8);
    const value = m[4] && src.slice(m.index + m[0].length - 1 - m[4].length, m.index + m[0].length - 1).trim();
    const balanced = value && ['()', '[]', '{}'].every((p) => m[4].split(p[0]).length === m[4].split(p[1]).length);
    const target = `${m[1] ? m[1] + '.' : ''}${m[2]}`;
    if (m[1] && balanced) {
      const fix = `${target}.mergeOptions({${m[3]}: ${value}});`;
      add({ id: 'proto-options', section: 6, start: m.index, end: m.index + m[0].length, to: fix, fix });
    } else {
      add({ id: 'proto-options', section: 6, start: m.index, end: m.index + head.length, to: `${target}.mergeOptions({...})` });
    }
  }
  for (const m of bare.matchAll(/(?<![\w$])preferCanvas\s*:\s*(\w+)/g)) {
    const canvas = ctx.namespaces.length && !has('Canvas') ? `new ${first}.Canvas()` : has('Canvas') ? 'new Canvas()' : null;
    const fixable = m[1] === 'true' && canvas && !/(?<![\w$])renderer\s*:/.test(objectText(bare, m.index));
    add({ id: 'prefer-canvas', section: 9, start: m.index, end: m.index + m[0].length, to: fixable ? `renderer: ${canvas}` : 'renderer: new Canvas()', fix: fixable ? `renderer: ${canvas}` : undefined });
  }

  // ---- section 7: custom classes ----
  const extRe = new RegExp(`(?<![\\w$.])(?:(?:${ns}\\.)?([A-Z][\\w$]*(?:\\.[A-Z][\\w$]*)*))\\.extend\\s*\\(`, 'g');
  for (const m of bare.matchAll(extRe)) {
    const root = m[1].split('.')[0];
    if (ctx.namespaces.includes(m[1]) || /^(?:Util|DomUtil|DomEvent|LineUtil|PolyUtil)$/.test(root)) continue;
    const viaNs = bare.slice(m.index, m.index + 12).match(new RegExp(`^${ns}\\.`));
    if (!viaNs && !has(root)) continue;
    const end = m.index + m[0].length - 1;
    add({ id: 'extend', section: 7, start: m.index, end, to: `class Name extends ${m[1].split('.').pop()} { constructor }` });
  }
  for (const m of bare.matchAll(/(?<![\w$.])initialize\s*(?::|\()|(?<=\.)initialize\.call\b|\.prototype\.initialize\b/g)) {
    add({ id: 'initialize', section: 7, start: m.index, end: m.index + m[0].length, to: 'rename to constructor(), call super() first' });
  }

  // ---- section 8: utilities ----
  const util = qual('Util');
  const callee = (id, re, to) => {
    for (const m of bare.matchAll(re)) add({ id, section: 8, start: m.index, end: m.index + m[0].length, to, fix: to });
  };
  callee('util', new RegExp(`${util}\\.extend(?=\\s*\\()`, 'g'), 'Object.assign');
  callee('util', new RegExp(`(?<![\\w$.])${ns}\\.extend(?=\\s*\\()`, 'g'), 'Object.assign');
  callee('util', new RegExp(`${util}\\.create(?=\\s*\\()`, 'g'), 'Object.create');
  callee('util', new RegExp(`${util}\\.isArray(?=\\s*\\()`, 'g'), 'Array.isArray');
  for (const [name, to] of [['requestAnimFrame', 'requestAnimationFrame'], ['cancelAnimFrame', 'cancelAnimationFrame']]) {
    for (const m of bare.matchAll(new RegExp(`(?:${util}|(?<![\\w$.])${ns})\\.${name}(?=\\s*\\()`, 'g'))) {
      const c = call(m, m.index + m[0].length);
      if (c && c.args.length === 1) add({ id: 'util', section: 8, start: m.index, end: m.index + m[0].length, to, fix: to });
      else add({ id: 'util', section: 8, start: m.index, end: m.index + m[0].length, to: `${to}(fn)  (extra arguments are not supported)` });
    }
  }
  for (const m of bare.matchAll(new RegExp(`(?<![\\w$.])(${ns})\\.(stamp|setOptions)(?=\\s*\\()`, 'g'))) {
    const to = `${m[1]}.Util.${m[2]}`;
    add({ id: 'util', section: 8, start: m.index, end: m.index + m[0].length, to, fix: to });
  }
  for (const m of bare.matchAll(new RegExp(`(?:${util}|(?<![\\w$.])${ns})\\.bind(?=\\s*\\()`, 'g'))) {
    const c = call(m, m.index + m[0].length);
    const a0 = c && c.args[0];
    const fn = a0 && src.slice(a0.start, a0.end);
    if (c && c.args.length >= 2 && SIMPLE.test(fn)) {
      const fix = `${fn}.bind(${src.slice(c.args[1].start, c.close)})`;
      add({ id: 'util', section: 8, start: m.index, end: c.close + 1, from: src.slice(m.index, c.close + 1), to: fix, fix });
    } else add({ id: 'util', section: 8, start: m.index, end: m.index + m[0].length, to: 'fn.bind(obj)' });
  }
  const viaCall = (id, group, names, build, hint) => {
    for (const m of bare.matchAll(new RegExp(`${qual(group)}\\.(${names})(?=\\s*\\()`, 'g'))) {
      const c = call(m, m.index + m[0].length);
      const a = c && c.args.map((x) => src.slice(x.start, x.end));
      const stmt = c && /(?:^|[;{}])\s*$/.test(bare.slice(bare.lastIndexOf('\n', m.index) + 1, m.index)) && /^\s*(?:;|$|\n|\})/.test(bare.slice(c.close + 1, c.close + 3) + '\n');
      const nm = m[1];
      const real = c && build(nm, a, { stmt });
      if (real) add({ id, section: 8, start: m.index, end: c.close + 1, from: src.slice(m.index, c.close + 1), to: real, fix: real });
      else add({ id, section: 8, start: m.index, end: m.index + m[0].length, to: hint(nm) });
    }
  };
  const simple = (s) => s !== undefined && SIMPLE.test(s);
  const cls = (a) => a.length === 2 && simple(a[0]) && /^(['"])[^\s'"]+\1$/.test(a[1]);
  viaCall('dom-util', 'DomUtil', 'addClass|removeClass|hasClass|setClass|getClass|remove|empty|setOpacity|getStyle', (nm, a, o) => {
    switch (nm) {
      case 'addClass': return cls(a) && `${a[0]}.classList.add(${a[1]})`;
      case 'removeClass': return cls(a) && `${a[0]}.classList.remove(${a[1]})`;
      case 'hasClass': return cls(a) && `${a[0]}.classList.contains(${a[1]})`;
      case 'setClass': return a.length === 2 && simple(a[0]) && `${a[0]}.setAttribute('class', ${a[1]})`;
      case 'getClass': return a.length === 1 && simple(a[0]) && `${a[0]}.getAttribute('class')`;
      case 'remove': return a.length === 1 && simple(a[0]) && `${a[0]}.remove()`;
      case 'empty': return a.length === 1 && simple(a[0]) && `${a[0]}.replaceChildren()`;
      case 'setOpacity': return a.length === 2 && simple(a[0]) && o.stmt && `${a[0]}.style.opacity = ${a[1]}`;
      case 'getStyle': return a.length === 2 && simple(a[0]) && `getComputedStyle(${a[0]})[${a[1]}]`;
      default: return false;
    }
  }, (nm) => ({ addClass: 'el.classList.add(name)', removeClass: 'el.classList.remove(name)', hasClass: 'el.classList.contains(name)',
    setClass: "el.setAttribute('class', name)", getClass: "el.getAttribute('class')", remove: 'el.remove()', empty: 'el.replaceChildren()',
    setOpacity: 'el.style.opacity = value', getStyle: 'getComputedStyle(el)[prop]' }[nm]));
  viaCall('util', 'Util', 'indexOf|trim|getParamString', (nm, a) => {
    if (nm === 'indexOf') return a.length === 2 && simple(a[0]) && `${a[0]}.indexOf(${a[1]})`;
    if (nm === 'trim') return a.length === 1 && simple(a[0]) && `${a[0]}.trim()`;
    return false;
  }, (nm) => ({ indexOf: 'arr.indexOf(x)', trim: 'str.trim()', getParamString: "'?' + new URLSearchParams(obj)" }[nm]));
  viaCall('dom-event', 'DomEvent', 'getPropagationPath', (nm, a) => a.length === 1 && simple(a[0]) && `${a[0]}.composedPath()`, () => 'e.composedPath()');
  for (const [prop, to] of [['TRANSFORM', "'transform'"], ['TRANSITION', "'transition'"], ['TRANSITION_END', "'transitionend'"]]) {
    for (const m of bare.matchAll(new RegExp(`${qual('DomUtil')}\\.${prop}(?![\\w$])`, 'g'))) add({ id: 'dom-util', section: 8, start: m.index, end: m.index + m[0].length, to, fix: to });
  }
  for (const m of bare.matchAll(new RegExp(`${qual('Util')}\\.emptyImageUrl(?![\\w$])`, 'g'))) {
    const to = "'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='";
    add({ id: 'util', section: 8, start: m.index, end: m.index + m[0].length, to, fix: to });
  }
  for (const m of bare.matchAll(new RegExp(`${qual('DomUtil')}\\.(disableTextSelection|enableTextSelection|preventOutline|restoreOutline)\\b`, 'g'))) {
    add({ id: 'removed', section: /Text/.test(m[1]) ? 8 : 13, start: m.index, end: m.index + m[0].length, to: /Text/.test(m[1]) ? 'user-select: none in CSS' : 'use :focus-visible in CSS' });
  }
  for (const m of bare.matchAll(new RegExp(`${qual('DomEvent')}\\.(addListener|removeListener)(?=\\s*\\()`, 'g'))) {
    const to = m[1] === 'addListener' ? 'on' : 'off';
    const s = m.index + m[0].length - m[1].length;
    add({ id: 'dom-event', section: 8, start: s, end: s + m[1].length, to, fix: to });
  }
  for (const m of bare.matchAll(new RegExp(`${qual('DomEvent')}\\.(PointerEvents|getWheelPxFactor|isExternalTarget)\\b`, 'g'))) {
    add({ id: 'removed', section: 13, start: m.index, end: m.index + m[0].length, to: 'gone: pointer tracking is internal' });
  }
  const evRename = { addOneTimeEventListener: 'once', hasEventListeners: 'listens', fireEvent: 'fire' };
  for (const m of bare.matchAll(/\.\s*(addOneTimeEventListener|hasEventListeners|fireEvent|addEventListener|removeEventListener|invoke)(?=\s*\()/g)) {
    const recv = receiverOf(bare, m.index);
    const last = recv.split('.').pop();
    const s = m.index + m[0].length - m[1].length;
    const e = s + m[1].length;
    if (/^(document|window|el|elem|element|canvas|container|div|node|target|btn|button)$/i.test(last) || NOT_LEAFLET_RECEIVER.test(recv)) continue;
    if (evRename[m[1]]) {
      const sure = looksLeaflet(recv);
      add({ id: 'event-method', section: 8, start: s, end: e, to: sure ? evRename[m[1]] : `${evRename[m[1]]}  (check that the receiver is Leaflet)`, fix: sure ? evRename[m[1]] : undefined });
    }
    else if (/(map|layer|marker|group|polyline|polygon|circle|popup|tooltip|control)s?$/i.test(last)) {
      add({ id: 'event-method', section: 8, start: s, end: e, to: m[1] === 'invoke' ? 'eachLayer(l => l.method(arg))' : m[1] === 'addEventListener' ? 'on' : 'off' });
    }
  }
  const browser = new RegExp(`${qual('Browser')}\\.([A-Za-z0-9_]+)(?!\\s*=[^=])`, 'g');
  const BROWSER = { mobile: "matchMedia('(pointer: coarse)').matches", retina: '(devicePixelRatio > 1)', touch: 'true', pointer: 'true' };
  for (const m of bare.matchAll(browser)) {
    const to = BROWSER[m[1]];
    add({ id: 'browser', section: 8, start: m.index, end: m.index + m[0].length, to: to || 'feature detection, or drop the branch', fix: to });
  }
  for (const m of bare.matchAll(/(?<![\w$])L_(NO_TOUCH|DISABLE_3D)\b/g)) {
    add({ id: 'removed', section: 8, start: m.index, end: m.index + m[0].length, to: 'global switch is gone' });
  }

  // ---- section 9: smaller changes ----
  for (const m of bare.matchAll(/\.\s*setView\s*(?=\()/g)) {
    const c = call(m, m.index + m[0].length);
    if (c && c.args.length === 3 && src.slice(c.args[2].start, c.args[2].end) === 'true') {
      add({ id: 'set-view', section: 9, start: c.args[2].start, end: c.args[2].end, to: '{reset: true}', fix: '{reset: true}' });
    }
  }

  // ---- section 13: removed internals ----
  for (const m of bare.matchAll(new RegExp(`(?<![\\w$.])${ns}\\.Mixin\\.Events\\b|\\.__super__\\b|(?<![\\w$])PosAnimation\\b|\\b_refocusOnMap\\b|\\b_leaflet_(?:pos|events|disable_click|disable_events|focus_handler)\\b|(?<=\\.)_flat\\b`, 'g'))) {
    const what = m[0];
    const to = /Mixin/.test(what) ? 'extend Evented' : /__super__/.test(what) ? 'use super' : /_flat/.test(what) ? 'LineUtil.isFlat' : /_leaflet_pos/.test(what) ? 'DomUtil.getPosition' : 'internal, removed';
    add({ id: 'removed', section: 13, start: m.index, end: m.index + what.length, to });
  }

  // ---- section 10: TypeScript names ----
  rename('ts-type', 10, /(?<![\w$.])(LeafletMouseEvent)(?![\w$])/g, 'LeafletPointerEvent');
  for (const [re, to] of [[/(?<![\w$.])Control\.LayersOptions(?![\w$])/g, 'LayersControlOptions'], [/(?<![\w$.])TileLayer\.WMSOptions(?![\w$])/g, 'WMSTileLayerOptions']]) {
    for (const m of bare.matchAll(re)) add({ id: 'ts-type', section: 10, start: m.index, end: m.index + m[0].length, to, fix: to });
  }
  for (const m of bare.matchAll(/(?<![\w$.])LeafletEventHandlerFnMap\b/g)) {
    add({ id: 'ts-type', section: 10, start: m.index, end: m.index + m[0].length, to: 'gone: on() infers the event type' });
  }
}

module.exports = { rules, sectionUrl, FACTORIES, FLAT, EVENTS, SIMPLE, receiverOf, DOC };
