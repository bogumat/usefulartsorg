# Architecture

The site is static. The browser runs the simulation. No server-side database, accounts
or remote simulation service are involved.

## Build

The [catalogue builder](../tools/build/catalogue.js) discovers each machine
directory, checks its manifest and maps its assets to stable public URLs.
The [build](../tools/build/build.mjs) checks the models, calculates gallery
bounds and versions the assets. It renders two HTML entry points with React
and bundles the browser modules with esbuild. The machine registry provides
a [lazy module](machine-assets.md) for each directory with a definition and a UI.
Navigation waits for the selected module before mounting it and discards
stale requests when you leave. The build includes the shared machining
simulation, blank editor and stock session code with cutting rigs.

The opening page uses the pre-rendered hex field and its canvas renderer.
React is part of the shared workshop code. The Japanese headings
use a [font subset](../tools/build/subset-headings.py) from the installed
Shippori Mincho B1 package. The build automatically includes the original
Fontsource files for any additional Han characters.

GitHub Pages uses GitHub Actions as its publishing source. Both entry points,
the custom domain file and browser assets are published from the same checked
build. The repository root contains source files only. The workflow separates
read-only checks from deployment permissions. The catalogue supplies the CI matrix. Chrome runs the gallery
and each machine operation in parallel against the same build. Firefox checks
each operable machine and its optional browser scenarios. Every
check must pass before deployment.

## Runtime

- [Navigation](../website/navigation.js) mounts the selected workshop within
  the document. The [music player](../website/music.js) and
  [machine sounds](sound-study/#how-the-workshop-uses-the-measurements) share
  one [Web Audio context](../website/audio-device.js) per tab. Each has its
  own gain and mute preference. Leaving a workshop stops its voices and
  keeps the 75-second music loop in place. The device sleeps when both are idle.
  Visible, unmuted pages fetch and decode the loop immediately. If autoplay is
  blocked, the player holds the decoded audio until the browser permits playback.
  Both pages preload the track using the same URL
  and mute preference as the player. The viewer requests the model when ready.
  If the visitor is still on the intro after the music and fonts are ready,
  navigation imports the shared workshop code. No machine is selected or
  mounted during this step. Explicit navigation never waits for the music.
- The [gallery](../website/gallery/) starts the first poster on hover or focus
  of the down arrow, or as the section enters view. The browser lazy-loads
  subsequent posters. Automatic 3D previews wait for the initial audio load
  to finish or fail, even if the browser requires a gesture for playback.
  Visible cards load one 3D model at a time. A hovered
  or focused card goes next, then the smallest file by build-time GLB size.
  Opening a workshop stops new previews. The active request can finish and
  be reused if its URL matches. Data Saver skips both the automatic workshop
  import and the 3D previews.
  The previews share a WebGL renderer and use batched geometry. The [workshop](../website/workshop/)
  loads the articulated model. Both use the same Three.js module and terrain.
- Once the workshop is ready and music preparation has settled, the browser
  [prefetches the other workshops](../website/models.js) one file at a time.
  It finishes all models first, then fetches each machine's scripts in
  catalogue order. Files already loaded in the tab are skipped. The browser
  caches the bytes and waits until the workshop opens to decode the model
  and run the code. Leaving the workshop, hiding the tab, starting music or
  loading physics cancels the background transfer. A visible workshop resumes
  with the first unfinished file when ready. Data Saver disables these downloads.
- The [workshop toolbar](../website/workshop/toolbar.jsx) reads each
  definition's [capabilities](simulation-api.md#capabilities) to offer views,
  configuration, playback and reset options. Each rig supplies its status,
  operation controls and interlocks. The build checks capability declarations
  when it loads the definitions.
- The [simulation clock](../engine/simulation/clock.js) tracks independent
  holds for user pause, hidden tabs, dialogs and inspection. Releasing one
  leaves the others in force. The viewer can redraw the camera while the
  clock is held. Physical power, job pause and stop remain machine commands.
- [Per-tab storage](sessions.md) keeps the tab's workpiece,
  machine state and supported undo history. Preserve the existing storage
  prefix and migration behaviour when editing snapshots.
- The shared [engine](../engine/) handles machining, printing paths,
  laser paths, picking, rendering and loose parts. Rapier loads on demand.
  Model-specific supports, controls, geometry, hardware and calibration
  live with each machine. Each machine defines its [camera presets](cameras.md) and
  [interaction handlers](../engine/interactions/README.md). The viewer owns
  orbit controls, pointer capture, shared gestures and the render loop.
