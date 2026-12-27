# Simulation API

## Workshop controls

**Work** frames the operation. On machines with loose parts, **Bench**
frames those pieces. **Highlights** starts on. Machine sounds start when you
operate the machine. The speaker remembers your mute setting across machines,
independently of the music. The [sound study](sound-study/) maps recorded
actions to the live synthesis and explains how to check the mix.

With the 3D view focused, use these shortcuts.

| Key | Action |
| --- | --- |
| Space | Pause or resume the simulation |
| C / B / F | Work / Bench / Fit machine |
| H or L | Toggle highlights |
| Tab | Hide or show the controls |
| Ctrl Z or ⌘ Z | Undo a supported material change |
| ? / Esc | Open Help / leave inspection or close a dialog |

**Pause simulation** freezes motion, heat and job progress. You can still
orbit, pan, zoom and inspect loose pieces. Opening Help or inspecting a
part temporarily holds the clock. Closing it restores the prior pause
state. Inspecting a P1P purge curl lets the printer keep running.

Use **Run** for the operation itself. A job's **Pause** holds its place
while the rest of the simulation continues. **Time-lapse** changes playback
speed. The remaining time reflects the current setting.

| Machine | Time-lapse | What Undo reverses |
| --- | --- | --- |
| [Unimat](../machines/unimat-3/) | 1–20× | A turning or drilling pass, reversal or stock reset |
| [Sherline](../machines/sherline-5400/) | 1–20× | A pass, CNC program, flip or stock reset. Finish or stop a program first. |
| [D1](../machines/xtool-d1/) | 1–100× | One change to sheets, marks or released pieces at a time, up to eight steps. Finish or stop a job first. |
| [P1P](../machines/bambu-p1p/) | 1–600× | The last eligible feed, retraction, waste clear, plate clear or print release |
| [LumenPnP](../machines/lumenpnp/) | 1–20× | A placement run, feeder recovery or board replacement. Finish or stop the job first. |

**Reset machine** resets controls and keeps the work. **Reset material**
replaces the mounted blank or selected sheet, clears the build plate,
or fits a new LumenPnP board and refills its strip or powered feeders.
Move prints you want to keep to the bench first. **Reset everything**
asks for confirmation before discarding this machine's setup, work,
files and undo history.

## Loose parts

The first loose part loads Rapier on demand. If the download or WebAssembly
startup fails, the workshop retries once automatically. A second failure
switches to **Basic physics**. You can still pick up, carry, drop
and inspect pieces. Their orientation stays fixed and contact uses simplified
bounds and support surfaces. Choose **Retry physics** in Run to restore
full collisions without reloading the workshop or throwing away the parts.

## Register a simulation

For an operable machine, add both of these files under its directory.

- `simulation/definition.js` exports a default specification with an asset ID, base node, camera angles and axes. Use the shared cutting model with a milling or turning process, or supply a `Model` constructor for another process. Each instance receives its specification. A custom model supplies `spec`, `advance(dt)`, `busy`, `stop()`, `reset()`, `snapshot()` and `restore(saved)`. Time steps are seconds. See the P1P and D1 for existing interfaces.
- `ui/controls.jsx` exports `Controls`, `Run`, `Guide`, `machineStatus` and `bind`. An optional `Hardware` panel can accompany a close-up. Return its `children` to display the standard camera hints. `bind(scene, model)` returns the base object, a map of interactive targets and an update function. See the [Sherline](../machines/sherline-5400/ui/controls.jsx) for reuse of the shared cutting UI.
- An optional `ViewControls` wrapper provides camera navigation during workshop pause. Its `children` contain the hardware panel with the workshop interlock. Keep motion commands inside that panel.

The catalogue builder discovers this pair. The gallery only needs the metadata
and preview assets. An inspection-only model can omit both files.

### Check a new definition

Use the [public types](../engine/simulation/contracts.d.ts) in a JavaScript
definition. Put `// @ts-check` at the top of the file. For a model class named
`Vice`, annotate its constructor's `spec` argument and the exported object
with `MachineDefinition<Vice>`. This example assumes an assembly named
`Vice` in the GLB and no optional features.

```js
/** @satisfies {import('../../../engine/simulation/contracts.js').MachineDefinition<Vice>} */
const spec = {
  asset: 'diy-vice', base: 'Vice', camera: [30, 18],
  Model: Vice, axes: [], capabilities: {},
}
export default spec
```

Run `npm run typecheck` to check the public API and opted-in definitions.
All registered machines also pass through the following checks, including
those written in plain JavaScript.

- `npm run build` checks the definition, creates a fresh model and loads the
  real UI exports in Node. Keep browser-only work inside a component, event
  handler or binding. The initial `machineStatus` must return a supported
  state and a string message. Errors identify the machine or missing export.
- Each axis has a unique ID, a name and increasing finite limits. If supplied,
  its initial position must lie within them. Use `travel` and `rotation` for
  slide and wheel links. The build verifies their names against the GLB,
  along with the base, fixture, motor controls and enclosure links.
- `npm test` advances the clock, stops, saves and restores each model, then
  checks reset. Models offering time-lapse must restore the chosen speed.
  Add tests for machine-specific jobs, interlocks and saved work in the
  machine's own `tests/` directory.

### Capabilities

Declare supported features in `spec.capabilities`. Cutting machines share
the [machining defaults](../engine/simulation/capabilities.js). See the
[D1 definition](../machines/xtool-d1/simulation/definition.js) for a custom model.

| Field | Contract |
| --- | --- |
| `workView`, `views`, `bench` | Map Work to a camera preset. Add preset names or objects with `name`, optional `when(model)`, `exit` and `movesHardware`. Enable Bench where applicable. |
| `configuration` | Provide `label`, `active(model)` and `toggle(model, view)`. Return a preset when the assembly change needs a new view. |
| `speeds`, `speedField` | Supply increasing multipliers from 1× and the model property holding the selected speed. The clock scales manual cutting. CNC and custom models apply their own multiplier. |
| `sound`, `fileFormats` | Choose a synthesised profile (`lathe`, `mill`, `laser`, `printer`, `pnp`) and list supported file formats. Keep file handling with the machine. |
| `keypad`, `extruder` | Enable the P1P display keys and manual extrusion shortcut where supported. |
| `undo` | Expose `model.canUndo`, optional `model.undoReason` and `model.undo()`. The model owns the history and checks when restoration is safe. |
| `resetHint`, `resetReason`, `material` | Describe `model.reset()` and any restrictions. A separate material reset provides `hint`, `reason(model)` and `reset(model)`. A reason is empty when the command can run. |

Group the applicable **Axes**, **Tool**, **Material**, **Setup**, **Job**
and **Output** sections in `Controls` with [ControlSection](../engine/ui/control-section.jsx).
Put progress and machine-specific job buttons in `Run`. The shared panel
provides time-lapse and Undo. Use the supplied `redraw`, `select` and
`inspect` callbacks. Return `{ state, message }` from `machineStatus(model)`.
Choose `loading`, `off`, `ready`, `blocked`, `running`, `paused`, `complete` or `fault`
and explain any blocked action. Keep interlocks in the model so the
sidebar and 3D controls agree.

### Bindings

Model parts with local origins at the pivots. Put each moving part under
its mechanical parent. For example, the chuck carries the jaws and blank.
The Unimat's full asset includes its cabinet. The lighter preview omits it.

Register each interactive assembly once in `bindings.js`. The closest registered
ancestor of a mesh controls both pointer actions and its outline. Parts behind
the cabinet are occluded. Define [interactions](../engine/interactions/README.md)
and [camera presets](cameras.md) with the machine. During simulation pause,
the viewer routes drags to the camera. A paused click may only inspect a
part or change the view without moving hardware.
**H** toggles the idle outlines. Hover or touch and hold to preview an action.

```js
// A 2 mm pitch, 40-division dial driving a table opposite to tool travel.
leadscrew('X', 'Table', [-80, 80], 2,
  travel('Table', 'x', -1), rotation('WheelX', 'x', -1), 40)

// An alternative to a continuously variable spindle with range: [70, 2800].
spindle({ initial: 900, speeds: [450, 900, 1800],
  shaft: rotation('Chuck', 'x', -1) })
```

| Part | Convention |
| --- | --- |
| Axis | Travel limits and pitch in mm. Travel and rotation signs refer to increasing tool position. The screw counts integer divisions. Zero changes only the displayed datum. |
| Stepper | An optional `cnc` definition maps axis IDs to mechanical mounts. `stepsPerTurn` must be a multiple of the dial divisions. `jogRate` and `feedRate` are simulated mm/min per axis. |
| Clamped slide | A hand-positioned assembly with a separate clamp. Add it to `slides` with its travel node, home position, limits and bolt geometry. The bolt origin is local to the assembly, in mm. |
| Motor | Unique ID, speed range, discrete RPM list or paired belt speeds, rise and coast times in seconds, shaft node and optional switch and dial. The process selects its drive by ID. |
| Actuator | Opening runs from 0 to 1. A hinge can drive several leaves with different angles in degrees and start/end fractions. Angles are absolute from the closed pose. |
| Fixture | Choose step clamps or chuck jaws, their parent node and any stock offset. Removable fixtures leave with the blank. Releasing work stops the drive. |
| Process | Set the tool mount and calibrate the coordinate mapping. Milling needs the distance from the cutter tip at zero travel to the table. Turning needs the axial tip offset, stock origin in the model and chuck clearance. |

## Tool contact

With the spindle off, including while it coasts, handwheels, sliders, typed
positions and CNC feeds stop at the last reachable graduation before contact.
Starting the spindle requires a fresh feed to cut deeper. A blocked move
cancels queued CNC motion.

`Stock.blocks` tests the entire proposed path with the cutter profile used
for material removal. It leaves the surface, chips and undo history untouched.
`Machine.limitTool` searches for the first obstruction in whole axis steps,
so a long move cannot skip a wall even if the destination is clear. Cut
surfaces use the stock's sampling resolution. The check covers the cutting
edge against mounted stock, excluding holders and loose parts.

## Reversing and resetting stock

In **Material**, **Reverse** swaps the ends of the Unimat bar. A and B identify
the exposed end. Both drilled profiles stay with the bar and the jaws close
on the largest radius in their grip. After a parting cut, only the section
still in the chuck can be reversed. The displayed length follows that piece.

**Flip over** rotates the Sherline block by 180° about X. The upper face
changes from A to B or back again. X stays fixed and the front and back
edges exchange places. Each face has its own height field. A cut stops at
the opposing surface, so intersecting pockets can open a through hole.

Both actions stop the spindle and feed, retract a cutter at the surface and
return the fixture to its previous setting. **Reset stock** restores the
original size and material and clears chips. **Undo** reverses one pass,
flip or stock reset. It restores the geometry without recreating loose chips.

## Loose parts

The Unimat releases the bar beyond the blade when a cut reaches the axis
or a bore. The sweep removes the entire blade width first. Each piece keeps
its own turning and drilling profile. On the Sherline, through-cuts trigger
a connectivity check on the stock mesh. The toe clamps hold the connected
regions underneath them. Any isolated cutout rests on the table.

On the P1P, finish the print and drag upwards on the front edge of the
spring steel sheet. A small bend springs back. At 32 mm of lift the print
comes free and settles on the sheet, on the bed or bench. **Flex plate** performs the same motion.
Move pieces you want to keep through the front opening onto the bench.
**Clear plate** removes the attached print and every loose piece touching
the spring sheet or its tab, including supports and prime towers. It leaves
the bench, airborne pieces and purge waste alone. A piece resting only on
another piece falls when the lower one is cleared.

With loose pieces present, manual axis commands travel through the scene
at a controlled speed, independent of the print time slider. The bed carries
its load, and the head can push a print over. Z stops if the load meets the
head or gantry, or if a piece underneath obstructs the descending bed.

All 3D presets share the full machine's zoom range. Drag the background to
orbit, right-drag to pan and scroll or pinch to zoom. Over a handwheel or
display, hold **Alt** (**Option** on Mac) while scrolling to zoom. Manual
navigation stops tracking moving parts until you choose a preset again.
Navigating from the P1P chamber feed returns to the previous 3D view.

Use **Bench** for a wider view. Drag any loose piece to pick it up, scroll
while holding to raise or lower it, then release to set it down. Pick near
the centre for a steady lift, or near an edge to let the weight turn it.
The grip stays at the precise point selected on the mesh. A short vertical
lift helps clear nearby supports and pockets before the part moves sideways.

Click a loose piece or use **Parts** to bring it forward in the
workshop. Drag to rotate, right-drag to pan and scroll or pinch to zoom.
Zoom all the way out, click again or press **Esc** to return the piece to
its resting position without moving the
machine camera. On a turned part, the green ring reads the outside and
inside diameter at a sample along its length. **Delete part** removes the
selected piece. Undoing a cut removes the pieces it released and restores
the original stock. Loose parts are separate from the blank and chips.

[parts.js](../engine/physics/parts.js) loads Rapier locally on first release.
It steps at 240 Hz, with extra substeps for fast pointer motion. A released
bar inherits the visible spindle speed. A spring joint applies force at the
picked point, so the part can pivot and bump other pieces while held.
[Scene contacts](../engine/physics/scene-contacts.js) use nearby visible
triangles from the machine model, including moving assemblies, fixtures,
wiring and stock. Hidden meshes and enlarged picking targets have no
contact surface. Metal curls are deflected as lightweight particles.
Loose pieces use cylindrical sections or convex outlines for contact, so
small holes, flutes and engravings can be bridged. The inspector renders
the full sampled surfaces. The tab [saves the pieces and their poses](sessions.md), using IndexedDB
if the full workpiece exceeds session storage.

## Chips and swarf

Each stock sweep returns the volume removed and the volume-weighted contact
position on the original surface. No new material means no chips. A process
can supply a profile in [chips.js](../engine/physics/chips.js) with a `launch`
function, support surfaces, and a set of curl sizes. Origins and velocities
are in the stationary machine frame, in mm and mm/s. The table carries chips
on the mill. The saddle, cross slide and cabinet tray catch chips on the lathe.

The simulation uses gravity, drag, damped bounces and a slowed visual clock.
Chip counts sample the removed volume and are capped. Contact uses simplified
surfaces and ignores chip-to-chip collisions. [chip-mesh.js](../engine/rendering/chip-mesh.js)
draws three instanced ribbon shapes and their contact shadows. **Clear chips**
preserves the workpiece and undo history. Changing views preserves the swarf.
Reloading the page clears it.

## Implementation and checks

The mechanics in [mechanics.js](../engine/mechanics/mechanics.js) and the commands
in [machine.js](../engine/mechanics/machine.js) run independently of React and WebGL.
[bindings.js](../engine/mechanics/bindings.js) maps the same controls to named GLB
nodes. [Milling](../engine/processes/milling/milling.js) and [turning.js](../engine/processes/turning/turning.js) define tools, blank dimensions,
coordinates, sample paths and basic clearance checks. For a new cutting process,
provide a stock model in [stock.js](../engine/materials/stock.js) and the matching
geometry in [stock-mesh.js](../engine/rendering/stock-mesh.js) and
[tooling.js](../engine/rendering/tooling.js).

Run `npm test` to check the actual model nodes, directions, stops, cutting and
undo. Rebuild with `npm run build`, open the card, check the tool touches the
expected datum, and run a sample cut.

## Simulation scope

The Sherline 5400 and the Unimat's custom cabinet retain the original
Machine shop reconstructions. Cabinet dimensions are estimates. Visual spindle speed
is capped to reduce aliasing. The mill samples two height fields and the lathe
samples a radius profile. Collision checks are limited. Neither backlash nor
cutting forces are modelled. These are illustrative models.

When leaving a machine, the tab retains supported setup and workpiece data
if session storage is available. The mill and lathe also retain the latest
stock undo. The LumenPnP keeps a history for each built-in board and the
current imported job, including its package and slot assignments. Remapping
feeders before a run or after stopping partway preserves registration and
placed parts. It resets pickup calibration and feeder faults on the changed
board. Undo can still restore earlier placement counts on the new layout. The tab also stores artwork, pickup variation and saved
pickup points. Unfinished teaching and inspection exercises are temporary.
Applying a registration clears the selected board's history. An interrupted job reopens paused with any held parts on the nozzles.
D1 and P1P undo histories last only while the workshop is open.
