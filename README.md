# leafhop

leafhop reads your JavaScript project, lists the Leaflet 1.x code that stops working on Leaflet 2.0, and rewrites the parts that can be rewritten without guessing.

## The problem

Leaflet 2.0.0-beta.6 came out on 3 December 2026, and 2.0 removes a lot of what 1.x apps are built on. `L.marker()` and the other lowercase factories are gone, so you write `new Marker()`. `Control.Zoom` is now `ZoomControl`. The `mouseover` event is `pointerover`. `L.DomUtil.addClass` and `L.extend` no longer exist, and `import L from 'leaflet'` fails because the package has no default export.

Leaflet's own [MIGRATION.md](https://github.com/Leaflet/Leaflet/blob/main/MIGRATION.md) lists every change. It is a good page, but a real map app has these patterns scattered over dozens of files, and finding them by reading is slow. When I looked there was no codemod for this, so I wrote one. The rules come straight from that guide and from the 2.0 changelog.

![leafhop running on the examples folder, then fixing it, then showing what is left](docs/demo.gif)

![The full report for the examples folder](docs/capture.png)

## Install

Nothing to install. You need Node 18 or newer, and leafhop has no dependencies:

```sh
npx github:MikeFTV/leafhop src/
```

Give it folders or files. It reads `.js`, `.mjs`, `.cjs`, `.ts`, `.jsx`, `.tsx`, `.vue`, `.svelte` and `.html`, and skips `node_modules`, `dist`, `build` and `.git`. In `.vue`, `.svelte` and `.html` files only the `<script>` blocks are read.

## Step by step

The repo has a small 1.x app in `examples/`. I'll use its smallest file, a title box written with `Control.extend`. First a plain run, which only reports:

```
$ node bin/leafhop.js examples/info-control.js
examples/info-control.js
  1:8   auto    default-import  import L from 'leaflet' → import * as L from 'leaflet'
  4:28  manual  extend          L.Control.extend → class Name extends Control { constructor }
                https://github.com/Leaflet/Leaflet/blob/main/MIGRATION.md#7-write-custom-classes-as-es-classes
  7:3   manual  initialize      initialize( → rename to constructor(), call super() first
                https://github.com/Leaflet/Leaflet/blob/main/MIGRATION.md#7-write-custom-classes-as-es-classes
  9:5   auto    util            L.setOptions → L.Util.setOptions

4 problems in 1 file: 2 auto-fixable, 2 manual. Scanned 1 file.
Run with --fix to rewrite the 2 auto-fixable ones, or --diff to preview them.
```

(I ran it from a clone, so the command says `node bin/leafhop.js`. With `npx` the output is the same.)

Each line is `line:column`, whether leafhop can fix it, the rule, and the old code next to the new code. `auto` means the rewrite is mechanical. `manual` means a person has to decide, and the link goes to the matching section of the migration guide. The process exits with code 1 while anything is left, so you can use it as a CI check.

`--diff` shows what `--fix` would do and writes nothing:

```
$ node bin/leafhop.js --diff examples/info-control.js
--- a/examples/info-control.js
+++ b/examples/info-control.js
@@ -1,4 +1,4 @@
-import L from 'leaflet';
+import * as L from 'leaflet';
 
 // A small title box, written the 1.x way with Control.extend and initialize.
 export const InfoControl = L.Control.extend({
@@ -6,7 +6,7 @@
 
   initialize(title, options) {
     this._title = title;
-    L.setOptions(this, options);
+    L.Util.setOptions(this, options);
   },
 
   onAdd() {

examples/info-control.js
  4:28  manual  extend      L.Control.extend → class Name extends Control { constructor }
                https://github.com/Leaflet/Leaflet/blob/main/MIGRATION.md#7-write-custom-classes-as-es-classes
  7:3   manual  initialize  initialize( → rename to constructor(), call super() first
                https://github.com/Leaflet/Leaflet/blob/main/MIGRATION.md#7-write-custom-classes-as-es-classes

--diff: 2 problems would be fixed in 1 file, nothing written.
2 problems in 1 file: 0 auto-fixable, 2 manual. Scanned 1 file.
```

After the diff, the report lists only what would still be left. `--fix` writes the changes and prints the same list:

```
$ node bin/leafhop.js --fix examples/info-control.js
examples/info-control.js
  4:28  manual  extend      L.Control.extend → class Name extends Control { constructor }
                https://github.com/Leaflet/Leaflet/blob/main/MIGRATION.md#7-write-custom-classes-as-es-classes
  7:3   manual  initialize  initialize( → rename to constructor(), call super() first
                https://github.com/Leaflet/Leaflet/blob/main/MIGRATION.md#7-write-custom-classes-as-es-classes

Fixed 2 problems in 1 file.
2 problems in 1 file: 0 auto-fixable, 2 manual. Scanned 1 file.
```

Running `--fix` a second time changes nothing. The two manual items are the class itself: turning `Control.extend({...})` into `class InfoControl extends Control` with a `constructor` is a rewrite of the whole block, and section 7 of the guide shows how.

Other flags:

| Flag | What it does |
|---|---|
| `--json` | Prints findings and a summary as JSON. Nothing else goes to stdout. |
| `--color`, `--no-color` | Force colors on or off. Without a flag they are on in a terminal, off in a pipe, off when `NO_COLOR` is set, and on when `FORCE_COLOR` is set. |
| `-h`, `-v` | Help and version. |

Exit codes: 0 when nothing is left, 1 when problems remain (after `--fix` or `--diff`, that means the ones that were not fixable), 2 for a usage error.

## How it works

```
source file
    |
    v
blank out comments and the text of strings, regexes and templates
(same length, so line:column stay exact)
    |
    v
match the 1.x patterns on what is left
(regex rules plus a small parser for call arguments)
    |
    +--> mechanical?  yes --> edit by offset --> scan again until nothing changes
    |
    +--> no -------------->  report it, with a link to the MIGRATION.md section
```

The auto-fixable rules cover the factories (`L.marker(...)` to `new L.Marker(...)`, including `L.control.zoom` and `L.tileLayer.wms`), the flat class names, event names passed to `.on`, `.off` and `.once`, the default import, `L.extend` and `L.bind`, the simple `DomUtil` calls, `Browser.mobile`, and a few option and type renames. Anything that depends on context is reported and left alone: custom classes, the marker icon workaround, `L.circle` calls with an unusual argument list, browser flags like `Browser.ie`.

leafhop keeps your namespace. `L.marker(...)` becomes `new L.Marker(...)`, so the code works with `import * as L from 'leaflet'` and with the global build.

## Limits

- There is no real parser behind this. leafhop tokenizes just enough to skip comments and strings, then matches patterns. It can miss code that builds a call in an unusual way, and a method named like a Leaflet one on an unrelated object could be flagged. I tried to keep that rare: `$(el).on('mouseover')`, `L.DomEvent.on(el, 'mousedown', f)` and `map.on('click')` are left alone.
- A file is skipped if it never mentions `leaflet` and never uses `L.something`. A helper that only receives a map as an argument and calls `map.on('mouseover', ...)` will not be seen.
- Names are recognised through `L` or through the name you import Leaflet under, and through names you import from `'leaflet'`. A factory called through some other alias is not found.
- Any identifier written `L.something` is assumed to be Leaflet, so an unrelated object called `L` is treated as Leaflet too.
- `--fix` does not remove named imports that become unused, such as `Util`, `DomUtil` or `Browser`. Remove them yourself once you have read the diff.
- Changes that give no error in 2.0 are mostly out of reach, for example the new defaults for `smoothFactor` and `detectRetina`, or CSS that targets `body.leaflet-dragging`. The migration guide marks these as silent, and leafhop does not read CSS. It also does not touch `package.json`, so removing `@types/leaflet` is yours to do.
- `L.latLng(x)` and `L.point(x)` are rewritten only when the argument cannot be null, because `new LatLng(null)` throws where the factory returned `null`.
- `L.extend` becomes `Object.assign`, as the guide says. The old function also copied inherited properties, so look at the diff when you extend objects with a prototype chain.
- The target is 2.0.0-beta.6. The betas are still moving, so a later beta may rename more.

Commit your work before running `--fix`, read the diff, and run your tests afterwards.

## Development

```sh
npm test
python3 scripts/render.py   # rebuilds docs/capture.png and docs/demo.gif (needs Pillow)
```

The images are drawn by `scripts/render.py` from the real output of the tool on `examples/`. The typing in the GIF is simulated, the text that appears after it is the captured output.

## License

MIT, see [LICENSE](LICENSE).
