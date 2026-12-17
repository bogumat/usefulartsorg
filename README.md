# Useful Arts

Run `npm start` and open [the local site](http://127.0.0.1:8000/).
Python 3 serves the built site. The fonts, scripts and models are local.

## Editing

Run `npm ci` once. After editing the source, run `npm test` and
`npm run build`. Refresh the preview after rebuilding.

- `src/site.jsx`, `site.css`, `src/field.jsx` and `gallery.js` control the landing
  page and gallery. All the rotating cards share one WebGL renderer.
- `src/machine.html`, `src/workshop/` and `workshop.css` implement the full-page
  workshop. Each card links to `machine.html?id=<catalogue-id>`.
- `topography.js` draws a static green wireframe and contour map seeded by the
  catalogue ID. The preview and workshop share the same terrain. Its noise
  functions and palette come from EVA-UI's `eva-topo-map` component.
- [The catalogue guide](machines/README.md) covers new machines, geometry and motion.
- The build generates `index.html`, `machine.html`, browser bundles under `assets/`
  and the shared Three.js module in `vendor/`. Keep the built output for static hosting.

## Components

`src/evangelion/` contains [EVA-UI](https://www.ff.bio/ui/evangelion)
components from the `eva-ui`, `eva-hex-field`, `eva-status-plate`, `eva-sync-styles`
and `eva-level-bars` registry entries. The axis controls use the meter styles
and two helpers from `eva-progress`. The site uses the Original theme and local Fontsource fonts.
See [the component licence](src/evangelion/LICENSE), `assets/fonts/` and
`vendor/LICENSE.txt` for third-party notices.
