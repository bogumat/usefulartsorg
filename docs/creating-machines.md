# Creating a machine

From the repository root, after `npm ci`, run

```sh
npm run create-machine -- diy-vice "Workshop vice"
npm start
```

Visit [the new machine](http://127.0.0.1:8000/machine.html?id=diy-vice).
The generator copies a small, named bench vice assembly with a WebP poster
and editable geometry. It rejects an existing directory. The starter itself
is excluded from the catalogue.

## Files

| Path in the machine folder | Purpose |
| --- | --- |
| `manifest.json` | Required ID, model name and kind. Optional definition, azimuth, elevation and order |
| `assets/model.glb` | Self-contained gallery model, also the default workshop asset |
| `assets/preview.webp` | Loading and non-WebGL still |
| `geometry/` | Source models, references or offline generators |
| `simulation/definition.js` and `ui/controls.jsx` | Optional pair for operable machines |
| `examples/` | Optional ZIP, G-code, NC or SVG samples with unique filenames |
| `tests/` | Node test files ending in `.test.js` |
| `README.md` | References, operating notes, authors, licence and accuracy limits |

Use lowercase letters, numbers and single hyphens for the ID. It must match
the folder name and stays in shared links and saved sessions. Lower order
numbers appear first. Ties and entries with no order are sorted by ID.
The default camera is 30° from the front towards +X and 18° above the horizontal.

Replace the starter assembly or edit its generator. To rebuild the example
geometry and render a matching poster with Chrome, run

```sh
node machines/diy-vice/geometry/model.mjs
npm run poster -- diy-vice
npm run build
```

Skip the generator step if you supplied a GLB directly. The poster command
overwrites the machine's preview. Additional GLBs in assets use the ID and
a hyphenated suffix. For example, the Unimat's `cabinet.glb` becomes
`unimat-3-cabinet.glb`.

The [simulation API](simulation-api.md) covers working rigs. Use the
[Sherline](../machines/sherline-5400/) for a shared process or the
[xTool](../machines/xtool-d1/) for a custom model. A read-only model only
needs the manifest and two assets.
