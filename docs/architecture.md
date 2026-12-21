# Architecture

The site is static. The browser runs the simulation. No database, accounts
or remote simulation service are involved.

## Build

The [catalogue builder](../tools/build/catalogue.js) discovers each machine
directory, checks its manifest and maps its assets to stable public URLs.
The [build](../tools/build/build.mjs) checks the models, calculates gallery
bounds and versions the assets. It renders two HTML entry points with React
and bundles the browser modules with esbuild. The machine registry imports
only directories with a definition and a UI. The gallery needs only metadata.

GitHub Pages uses GitHub Actions as its publishing source. Both entry points,
the custom domain file and browser assets are published from the same checked
build. The repository root contains source files only. The workflow separates
read-only checks from deployment permissions. Chrome runs the gallery
and each machine operation in parallel against the same build. Every
check must pass before deployment.

## Runtime

- [Navigation](../website/navigation.js) mounts the selected workshop within
  the document. The [music player](../website/music.js) keeps a single
  75-second Web Audio loop alive across navigation and stores the mute preference.
- The [gallery](../website/gallery/) uses a shared WebGL renderer, lazy loading,
  still posters and batched geometry. The [workshop](../website/workshop/)
  loads the articulated model. Both use the same Three.js module and terrain.
- The [workshop toolbar](../website/workshop/toolbar.jsx) reads each
  definition's [capabilities](simulation-api.md#capabilities) to offer views,
  configuration, playback and reset options. Each rig supplies its status,
  operation controls and interlocks. The build checks capability declarations
  when it loads the definitions.
- The [simulation clock](../engine/simulation/clock.js) tracks independent
  holds for user pause, hidden tabs, dialogs and inspection. Releasing one
  leaves the others in force. The viewer can redraw the camera while the
  clock is held. Physical power, job pause and stop remain machine commands.
- [Session storage](../website/workshop/session.js) keeps the tab's workpiece,
  machine state and supported undo history. Preserve the existing storage
  prefix and migration behaviour when editing snapshots.
- The shared [engine](../engine/) handles machining, printing paths,
  laser paths, picking, rendering and loose parts. Rapier loads on demand.
  Model-specific supports, controls, geometry, hardware and calibration
  live with each machine. The viewer still implements shared camera and
  interaction modes for the supported machine types.
