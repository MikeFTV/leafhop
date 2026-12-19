'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { find, rules, fix } = require('./helpers');

const L = "import * as L from 'leaflet';\n";

test('loading: default import becomes a namespace import', () => {
  assert.equal(fix("import L from 'leaflet';\n"), "import * as L from 'leaflet';\n");
  assert.equal(fix("import Leaf from \"leaflet\";\nLeaf.marker([1, 2]);\n"), "import * as Leaf from \"leaflet\";\nnew Leaf.Marker([1, 2]);\n");
});

test('loading: default import mixed with named imports and require() stay manual', () => {
  const a = find("import L, { Marker } from 'leaflet';\n");
  assert.equal(a[0].rule, 'default-import');
  assert.equal(a[0].fixable, false);
  const b = find("const L = require('leaflet');\n");
  assert.deepEqual(b.map((f) => [f.rule, f.fixable]), [['commonjs', false]]);
});

test('loading: deep imports are manual, css and image workarounds are told apart', () => {
  assert.deepEqual(rules("import 'leaflet/dist/leaflet.css';\nimport x from 'leaflet/src/map/Map.js';\n"), ['deep-import']);
  assert.deepEqual(rules("import u from 'leaflet/dist/images/marker-icon.png';\n"), ['icon-workaround']);
});

test('loading: a plain script tag is reported, module and global builds are not', () => {
  const html = (tag) => `<html><body>${tag}</body></html>`;
  assert.deepEqual(rules(html('<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>'), 'a.html'), ['script-tag']);
  assert.deepEqual(rules(html('<script type="module" src="leaflet.js"></script>'), 'a.html'), []);
  assert.deepEqual(rules(html('<script src="leaflet-global.js"></script>'), 'a.html'), []);
  assert.deepEqual(rules(html('<!-- <script src="leaflet.js"></script> -->'), 'a.html'), []);
});

test('factories: every lowercase factory becomes new Class', () => {
  const cases = {
    'L.map("m")': 'new L.Map("m")',
    'L.marker([1, 2])': 'new L.Marker([1, 2])',
    'L.tileLayer(url)': 'new L.TileLayer(url)',
    'L.geoJSON(data)': 'new L.GeoJSON(data)',
    'L.layerGroup()': 'new L.LayerGroup()',
    'L.featureGroup()': 'new L.FeatureGroup()',
    'L.polyline(pts)': 'new L.Polyline(pts)',
    'L.polygon(pts)': 'new L.Polygon(pts)',
    'L.rectangle(b)': 'new L.Rectangle(b)',
    'L.circleMarker(p)': 'new L.CircleMarker(p)',
    'L.imageOverlay(u, b)': 'new L.ImageOverlay(u, b)',
    'L.popup()': 'new L.Popup()',
    'L.tooltip()': 'new L.Tooltip()',
    'L.icon(o)': 'new L.Icon(o)',
    'L.divIcon(o)': 'new L.DivIcon(o)',
    'L.latLngBounds(a, b)': 'new L.LatLngBounds(a, b)',
    'L.bounds(a, b)': 'new L.Bounds(a, b)',
    'L.gridLayer()': 'new L.GridLayer()',
    'L.canvas()': 'new L.Canvas()',
    'L.svg()': 'new L.SVG()',
  };
  for (const [from, to] of Object.entries(cases)) assert.equal(fix(`${L}x = ${from};\n`), `${L}x = ${to};\n`, from);
});

test('factories: nested control and WMS factories', () => {
  assert.equal(fix(`${L}L.control.zoom().addTo(m);\n`), `${L}new L.ZoomControl().addTo(m);\n`);
  assert.equal(fix(`${L}L.control.layers(a, b).addTo(m);\n`), `${L}new L.LayersControl(a, b).addTo(m);\n`);
  assert.equal(fix(`${L}L.control.attribution();\nL.control.scale();\n`), `${L}new L.AttributionControl();\nnew L.ScaleControl();\n`);
  assert.equal(fix(`${L}L.tileLayer.wms(u, o);\n`), `${L}new L.WMSTileLayer(u, o);\n`);
});

test('factories: chained calls fix in one run and keep the rest of the line', () => {
  assert.equal(fix(`${L}L.marker([1, 2]).bindPopup('Hi').addTo(L.map('m'));\n`),
    `${L}new L.Marker([1, 2]).bindPopup('Hi').addTo(new L.Map('m'));\n`);
});

test('factories: latLng and point only auto-fix when the input cannot be null', () => {
  assert.equal(fix(`${L}L.latLng(1, 2);\nL.latLng([1, 2]);\nL.point(3, 4);\n`), `${L}new L.LatLng(1, 2);\nnew L.LatLng([1, 2]);\nnew L.Point(3, 4);\n`);
  const f = find(`${L}L.latLng(maybe);\n`);
  assert.equal(f[0].fixable, false);
  assert.match(f[0].to, /LatLng\.validate/);
});

test('factories: circle radius moves into the options', () => {
  assert.equal(fix(`${L}L.circle(c, 200);\n`), `${L}new L.Circle(c, {radius: 200});\n`);
  assert.equal(fix(`${L}L.circle(c, 200, { color: 'red' });\n`), `${L}new L.Circle(c, {radius: 200, color: 'red' });\n`);
  assert.equal(fix(`${L}L.circle(c, 200, {});\n`), `${L}new L.Circle(c, {radius: 200});\n`);
  assert.equal(fix(`${L}L.circle(c, { radius: 5 });\n`), `${L}new L.Circle(c, { radius: 5 });\n`);
  assert.equal(find(`${L}L.circle(c, r, opts);\n`)[0].fixable, false);
});

test('factories: new L.marker is left alone and unknown names are ignored', () => {
  assert.deepEqual(rules(`${L}new L.marker([1, 2]);\nL.version;\nL.marker;\n`), []);
});

test('flat names: nested classes become top-level ones', () => {
  const pairs = [
    ['L.Control.Zoom', 'L.ZoomControl'], ['L.Control.Attribution', 'L.AttributionControl'], ['L.Control.Layers', 'L.LayersControl'],
    ['L.Control.Scale', 'L.ScaleControl'], ['L.TileLayer.WMS', 'L.WMSTileLayer'], ['L.Icon.Default', 'L.DefaultIcon'],
    ['L.CRS.EPSG3857', 'L.EPSG3857'], ['L.CRS.EPSG4326', 'L.EPSG4326'], ['L.CRS.Simple', 'L.SimpleCRS'], ['L.CRS.Earth', 'L.EarthCRS'],
    ['L.Projection.Mercator', 'L.MercatorProjection'], ['L.Projection.SphericalMercator', 'L.SphericalMercatorProjection'],
    ['L.Map.Drag', 'L.DragHandler'], ['L.Map.TouchZoom', 'L.PinchZoomHandler'], ['L.Map.ScrollWheelZoom', 'L.ScrollWheelZoomHandler'],
  ];
  for (const [a, b] of pairs) assert.equal(fix(`${L}x = ${a};\n`), `${L}x = ${b};\n`, a);
  assert.equal(fix(`${L}x = new L.Icon.Default();\n`), `${L}x = new L.DefaultIcon();\n`);
});

test('flat names: bare names are only reported when they come from a leaflet import', () => {
  assert.deepEqual(rules("import { CRS } from 'leaflet';\nx = CRS.Simple;\n"), ['flat-class']);
  assert.equal(find("import { CRS } from 'leaflet';\nx = CRS.Simple;\n")[0].fixable, false);
  assert.deepEqual(rules("import { Marker } from 'leaflet';\nx = CRS.Simple;\n"), []);
});

test('pointer events: names in .on, .off and .once are renamed', () => {
  assert.equal(fix(`${L}map.on('mousedown', f);\nmap.off('mouseup', f);\nmap.once('mousemove', f);\nmap.on("mouseover", f);\nmap.on('mouseout', f);\nmap.on('keypress', f);\n`),
    `${L}map.on('pointerdown', f);\nmap.off('pointerup', f);\nmap.once('pointermove', f);\nmap.on("pointerover", f);\nmap.on('pointerout', f);\nmap.on('keydown', f);\n`);
});

test('pointer events: several names in one string and object form', () => {
  assert.equal(fix(`${L}layer.on('mouseover mouseout click', f);\n`), `${L}layer.on('pointerover pointerout click', f);\n`);
  assert.equal(fix(`${L}layer.on({ mouseover: a, 'mouseout': b, click: c, dblclick: () => d({ mouseup: 1 }) });\n`),
    `${L}layer.on({ pointerover: a, 'pointerout': b, click: c, dblclick: () => d({ mouseup: 1 }) });\n`);
});

test('pointer events: click, dblclick and contextmenu are not touched', () => {
  assert.deepEqual(rules(`${L}map.on('click', f);\nmap.on('dblclick', f);\nmap.on('contextmenu', f);\nmap.on('moveend', f);\n`), []);
});

test('pointer events: other libraries and DOM listeners are not touched', () => {
  assert.deepEqual(rules(`${L}$('#a').on('mouseover', f);\njQuery(x).on('mousedown', f);\nL.DomEvent.on(el, 'mousedown', f);\nel.addEventListener('mouseover', f);\n`), []);
});

test('pointer events: related renames', () => {
  assert.equal(fix(`${L}map.mouseEventToLatLng(e);\nmap.mouseEventToContainerPoint(e);\nL.DomEvent.getMousePosition(e);\n`),
    `${L}map.pointerEventToLatLng(e);\nmap.pointerEventToContainerPoint(e);\nL.DomEvent.getPointerPosition(e);\n`);
  assert.equal(fix(`${L}x = { bubblingMouseEvents: false, touchZoom: false };\nmap.touchZoom.disable();\n`),
    `${L}x = { bubblingPointerEvents: false, pinchZoom: false };\nmap.pinchZoom.disable();\n`);
});

test('default icon: the old workaround is reported as manual', () => {
  const f = find(`${L}delete L.Icon.Default.prototype._getIconUrl;\nL.Icon.Default.mergeOptions({ iconUrl });\nL.Icon.Default.imagePath = 'x';\n`);
  assert.deepEqual(f.map((x) => [x.rule, x.fixable]), [['icon-workaround', false], ['icon-workaround', false], ['icon-workaround', false]]);
});

test('defaults: prototype.options assignments become mergeOptions', () => {
  assert.equal(fix(`${L}L.Marker.prototype.options.icon = myIcon;\n`), `${L}L.Marker.mergeOptions({icon: myIcon});\n`);
  assert.equal(find(`${L}const o = L.Marker.prototype.options;\n`)[0].fixable, false);
});

test('defaults: preferCanvas: true becomes a Canvas renderer', () => {
  assert.equal(fix(`${L}L.map('m', { preferCanvas: true });\n`), `${L}new L.Map('m', { renderer: new L.Canvas() });\n`);
  assert.equal(find(`${L}x = { preferCanvas: flag };\n`)[0].fixable, false);
});

test('custom classes: extend and initialize are manual', () => {
  const f = find(`${L}const A = L.Control.extend({\n  initialize(t) { this.t = t; },\n  onAdd() {}\n});\nconst B = L.Class.extend({ initialize: function () {} });\n`);
  assert.deepEqual(f.map((x) => x.rule), ['extend', 'initialize', 'extend', 'initialize']);
  assert.ok(f.every((x) => !x.fixable && x.section === 7));
});

test('custom classes: L.extend is a utility, not a class extension', () => {
  assert.deepEqual(rules(`${L}L.extend(a, b);\n`), ['util']);
});

test('utilities: extend, bind, create, isArray, stamp, setOptions', () => {
  assert.equal(fix(`${L}L.extend(a, b);\nL.Util.extend(a, b);\n`), `${L}Object.assign(a, b);\nObject.assign(a, b);\n`);
  assert.equal(fix(`${L}L.bind(this._fn, this);\nL.Util.bind(fn, obj, 1);\n`), `${L}this._fn.bind(this);\nfn.bind(obj, 1);\n`);
  assert.equal(find(`${L}L.bind(function () {}, this);\n`)[0].fixable, false);
  assert.equal(fix(`${L}L.Util.create(p);\nL.Util.isArray(a);\n`), `${L}Object.create(p);\nArray.isArray(a);\n`);
  assert.equal(fix(`${L}L.stamp(o);\nL.setOptions(this, opts);\n`), `${L}L.Util.stamp(o);\nL.Util.setOptions(this, opts);\n`);
  assert.equal(fix(`${L}L.Util.indexOf(arr, x);\nL.Util.trim(s);\nL.Util.requestAnimFrame(fn);\nL.Util.cancelAnimFrame(id);\n`),
    `${L}arr.indexOf(x);\ns.trim();\nrequestAnimationFrame(fn);\ncancelAnimationFrame(id);\n`);
  assert.equal(fix(`${L}x = L.Util.emptyImageUrl;\n`), `${L}x = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';\n`);
  assert.equal(find(`${L}L.Util.getParamString(o);\n`)[0].fixable, false);
});

test('utilities: bare names count only when imported', () => {
  assert.equal(fix("import { Util } from 'leaflet';\nUtil.extend(a, b);\n"), "import { Util } from 'leaflet';\nObject.assign(a, b);\n");
  assert.deepEqual(rules("import { Marker } from 'leaflet';\nUtil.extend(a, b);\n"), []);
});

test('dom utilities: simple cases are rewritten, the rest stays manual', () => {
  assert.equal(fix(`${L}L.DomUtil.addClass(el, 'a');\nL.DomUtil.removeClass(this._c, "b");\nif (L.DomUtil.hasClass(el, 'c')) {}\n`),
    `${L}el.classList.add('a');\nthis._c.classList.remove("b");\nif (el.classList.contains('c')) {}\n`);
  assert.equal(fix(`${L}L.DomUtil.remove(el);\nL.DomUtil.empty(el);\nL.DomUtil.setClass(el, 'x');\nx = L.DomUtil.getClass(el);\n`),
    `${L}el.remove();\nel.replaceChildren();\nel.setAttribute('class', 'x');\nx = el.getAttribute('class');\n`);
  assert.equal(fix(`${L}L.DomUtil.setOpacity(el, 0.5);\nx = L.DomUtil.getStyle(el, 'color');\n`), `${L}el.style.opacity = 0.5;\nx = getComputedStyle(el)['color'];\n`);
  assert.equal(find(`${L}L.DomUtil.addClass(el, 'a b');\n`)[0].fixable, false);
  assert.equal(find(`${L}L.DomUtil.addClass(getEl(), 'a');\n`)[0].fixable, false);
  assert.equal(find(`${L}y = L.DomUtil.setOpacity(el, 1);\n`)[0].fixable, false);
  assert.equal(fix(`${L}el.style[L.DomUtil.TRANSFORM] = t;\n`), `${L}el.style['transform'] = t;\n`);
  assert.equal(find(`${L}L.DomUtil.disableTextSelection();\n`)[0].fixable, false);
});

test('dom events and event methods', () => {
  assert.equal(fix(`${L}L.DomEvent.addListener(el, 'click', f);\nL.DomEvent.removeListener(el, 'click', f);\n`), `${L}L.DomEvent.on(el, 'click', f);\nL.DomEvent.off(el, 'click', f);\n`);
  assert.equal(fix(`${L}x = L.DomEvent.getPropagationPath(e);\n`), `${L}x = e.composedPath();\n`);
  assert.equal(fix(`${L}map.addOneTimeEventListener('load', f);\nmap.hasEventListeners('load');\nmap.fireEvent('load');\n`),
    `${L}map.once('load', f);\nmap.listens('load');\nmap.fire('load');\n`);
  assert.deepEqual(rules(`${L}document.addEventListener('x', f);\nel.addEventListener('x', f);\n`), []);
  assert.deepEqual(find(`${L}map.addEventListener('x', f);\ngroup.invoke('bringToFront');\n`).map((f) => f.fixable), [false, false]);
});

test('browser: simple flags are replaced, engine flags are manual', () => {
  assert.equal(fix(`${L}if (L.Browser.mobile && L.Browser.retina && L.Browser.touch) {}\n`),
    `${L}if (matchMedia('(pointer: coarse)').matches && (devicePixelRatio > 1) && true) {}\n`);
  assert.deepEqual(find(`${L}L.Browser.ie; L.Browser.webkit;\n`).map((f) => f.fixable), [false, false]);
  assert.equal(find(`${L}x = L_NO_TOUCH;\n`)[0].rule, 'removed');
});

test('smaller changes: setView with a boolean third argument', () => {
  assert.equal(fix(`${L}map.setView(c, 5, true);\nmap.setView(c, 5, { animate: false });\n`), `${L}map.setView(c, 5, {reset: true});\nmap.setView(c, 5, { animate: false });\n`);
});

test('removed internals are manual', () => {
  const f = find(`${L}x = L.Mixin.Events;\nthis.__super__.foo();\nx = new L.PosAnimation();\nL.Map.include({ _refocusOnMap() {} });\n`);
  assert.deepEqual(f.map((x) => x.rule), ['removed', 'removed', 'removed', 'removed']);
});

test('typescript names', () => {
  assert.equal(fix("import { LeafletMouseEvent } from 'leaflet';\nlet e: LeafletMouseEvent;\nlet o: Control.LayersOptions;\nlet w: TileLayer.WMSOptions;\n", 'a.ts'),
    "import { LeafletPointerEvent } from 'leaflet';\nlet e: LeafletPointerEvent;\nlet o: LayersControlOptions;\nlet w: WMSTileLayerOptions;\n");
  assert.equal(find("let h: LeafletEventHandlerFnMap;\n// leaflet\n", 'a.ts')[0].fixable, false);
});

test('vue and svelte files: only the script block is analysed', () => {
  const vue = `<template><div @mouseover="x">L.marker(1)</div></template>\n<script>\nimport L from 'leaflet';\nexport default { mounted() { L.map('m').on('mousedown', f); } };\n</script>\n`;
  assert.deepEqual(rules(vue, 'a.vue'), ['default-import', 'factory', 'pointer-event']);
  assert.equal(find(vue, 'a.vue')[2].line, 4);
  assert.deepEqual(rules("<script>import L from 'leaflet'; L.marker([1,2]);</script><p>L.marker(x)</p>", 'a.svelte'), ['default-import', 'factory']);
});

test('line and column are 1-based and point at the pattern', () => {
  const f = find(`${L}\n  const m = L.marker([1, 2]);\n`)[0];
  assert.deepEqual([f.line, f.column], [3, 13]);
});

test('every finding carries a MIGRATION.md link and a section', () => {
  const f = find(`${L}L.marker([1, 2]);\nL.Control.extend({});\n`);
  for (const x of f) assert.match(x.url, /^https:\/\/github\.com\/Leaflet\/Leaflet\/blob\/main\/MIGRATION\.md#\d+-/);
});

test('circle: a radius that is not a number literal is reported without a fix', () => {
  assert.deepEqual(find(`${L}L.circle(c, r);\n`).map((f) => [f.rule, f.fixable]), [['circle-radius', false]]);
  assert.deepEqual(find(`${L}L.circle(c, r, { color: 'red' });\n`).map((f) => [f.rule, f.fixable]), [['circle-radius', false]]);
  assert.equal(fix(`${L}L.circle(c, r);\n`), `${L}L.circle(c, r);\n`);
  assert.equal(fix(`${L}L.circle(c, 2.5);\n`), `${L}new L.Circle(c, {radius: 2.5});\n`);
});

test('pointer events: a receiver that does not look like Leaflet is reported without a fix', () => {
  const src = `${L}input.on('keypress', f);\nrl.on('keypress', f);\nstream.once('mouseup', f);\n`;
  assert.deepEqual(find(src).map((f) => f.fixable), [false, false, false]);
  assert.equal(fix(src), src);
  assert.equal(fix(`${L}this.map.on('mouseup', f);\n`), `${L}this.map.on('pointerup', f);\n`);
  assert.equal(fix(`${L}L.marker([1, 2]).on('mouseover', f);\n`), `${L}new L.Marker([1, 2]).on('pointerover', f);\n`);
});

test('fireEvent: a receiver that does not look like Leaflet is reported without a fix', () => {
  assert.deepEqual(find(`${L}thing.fireEvent('load');\n`).map((f) => [f.rule, f.fixable]), [['event-method', false]]);
  assert.equal(fix(`${L}thing.fireEvent('load');\n`), `${L}thing.fireEvent('load');\n`);
  assert.equal(fix(`${L}map.fireEvent('load');\n`), `${L}map.fire('load');\n`);
});

test('Browser: an assignment to a Browser flag is not rewritten', () => {
  const src = `${L}L.Browser.touch = false;\n`;
  assert.equal(fix(src), src);
  assert.equal(fix(`${L}if (L.Browser.touch == false) {}\n`), `${L}if (true == false) {}\n`);
});

test('defaults: preferCanvas is not fixed when the same options already set a renderer', () => {
  assert.deepEqual(find(`${L}L.map('m', { preferCanvas: true, renderer: r });\n`).filter((f) => f.rule === 'prefer-canvas').map((f) => f.fixable), [false]);
  assert.equal(fix(`${L}L.map('m', { preferCanvas: true, renderer: r });\n`), `${L}new L.Map('m', { preferCanvas: true, renderer: r });\n`);
});

test('prototype.options: a comparison with == is not read as an assignment', () => {
  assert.deepEqual(find(`${L}L.Map.prototype.options.foo == 1;\n`).map((f) => f.fixable), [false]);
  assert.equal(fix(`${L}L.Map.prototype.options.foo == 1;\n`), `${L}L.Map.prototype.options.foo == 1;\n`);
});
