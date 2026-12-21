# Creating a machine

After `npm ci`, run `npm run create-machine` for the guided setup.
For a non-interactive example, run

```sh
npm run create-machine -- diy-vice "Workshop vice" --level simulated
npm run dev
```

Visit [the new machine](http://127.0.0.1:8000/machine.html?id=diy-vice).
The generator copies a small, named bench vice assembly with a WebP poster
and editable geometry. It rejects an existing directory. The starter itself
is excluded from the catalogue.

The default `modelled` vice is inspection-only. Choose `articulated` for
a movable jaw or `simulated` to clamp a 24 mm blank. The last two include
controls, typed model code, tests and a browser scenario. Replace the vice
geometry, source notes, controls and tests together.

## Files

| Path in the machine folder | Purpose |
| --- | --- |
| `manifest.json` | Required ID, model name and kind. Optional definition, level, azimuth, elevation and order |
| `assets/model.glb` | Self-contained gallery model, also the default workshop asset |
| `assets/preview.webp` | Loading and non-WebGL still |
| `sources.json` | [Credits, references and geometry inputs](provenance.md) |
| `geometry/` | Source models, references or offline generators |
| `simulation/definition.js` and `ui/controls.jsx` | Optional pair for operable machines |
| `examples/` | Optional ZIP, G-code, GC, NC, SVG or DXF samples with unique filenames |
| `checks/browser.mjs` | Machine-specific browser scenarios. The CI matrix discovers each rig |
| `ui/styles.css` | Optional [scoped styling](machine-assets.md) |
| `tests/` | Node test files ending in `.test.js` |
| `README.md` | References, operating notes, authors, licence and accuracy limits |

Use lowercase letters, numbers and single hyphens for the ID. It must match
the folder name and stays in shared links and saved sessions. Lower order
numbers appear first. Ties and entries with no order are sorted by ID.
The default camera is 30° from the front towards +X and 18° above the horizontal.

Replace the starter assembly or edit its generator. To rebuild the example
geometry and render a matching poster with Chrome, run

```sh
npm run model -- diy-vice
npm run test:machine -- diy-vice
npm run build
```

The model command stages geometry and renders a new poster with Chrome.
If there is no generator it validates the current GLB and updates just the
poster. For a custom generator use `geometry/model.mjs` and an optional
`geometry/build.json`. The Unimat preserves its cabinet as a seed. Install
its [generator dependencies](../machines/unimat-3/geometry/README.md) first.
For the P1P, follow its [STEP preparation notes](../machines/bambu-p1p/README.md)
then run `npm run model -- bambu-p1p /tmp/p1pframe.stp`. Additional GLBs in assets use the ID and
a hyphenated suffix. For example, the Unimat's `cabinet.glb` becomes
`unimat-3-cabinet.glb`.

The [simulation API](simulation-api.md) covers working rigs. Use the
[Sherline](../machines/sherline-5400/) for a shared process or the
[xTool](../machines/xtool-d1/) for a custom model. A read-only model only
needs the manifest and two assets.


## Automated checks

Every operable model receives shared browser checks. Export `sections` as an
array of expected headings and `operation(context)` in `checks/browser.mjs`
to test an actual operation. Optional hooks include `ready`, `gallery`,
`restored`, `afterReset`, `files` and `firefox`. See the [shared helpers](../tools/validation/workshop.mjs)
and the [D1 example](../machines/xtool-d1/checks/browser.mjs). Tests use
fresh pages. Keep machine-specific assumptions out of shared checks.
