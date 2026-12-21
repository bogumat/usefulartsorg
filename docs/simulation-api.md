# Simulation API

For an operable machine, add both of these files under its directory.

- `simulation/definition.js` exports a default specification with an asset ID, base node, camera angles and axes. Use the shared cutting model with a milling or turning process, or supply a `Model` constructor for another process. Each instance receives its specification. A custom model supplies `spec`, `advance(dt)`, `busy`, `stop()`, `reset()`, `snapshot()` and `restore(saved)`. Time steps are seconds. See the P1P and D1 for existing interfaces.
- `ui/controls.jsx` exports `Controls`, `Guide` and `bind`. Controls receive the model, redraw callback, view selection and inspection helpers. `bind(scene, model)` returns the base object, a map of interactive targets and an update function. A rig can export an optional `Hardware` panel. See the Sherline for reuse of the shared cutting UI.

The catalogue builder discovers this pair. The browser loads only metadata in the gallery. The workshop bundle contains the registered simulations. Genuinely new interaction types or camera presets can require changes to the shared viewer.

Model parts with local origins at the pivots. Put each moving part under
its mechanical parent. For example, the chuck carries the jaws and blank.
The Unimat's full asset includes its cabinet. The lighter preview omits it.

Register each interactive assembly once in `bindings.js`. The closest registered
ancestor of a mesh controls both pointer actions and its outline. Parts behind
the cabinet are occluded. Add prompts for new control types in `interactions.js`.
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

In **Setup**, **Reverse** swaps the ends of the Unimat bar. A and B identify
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
the full sampled surfaces. The tab saves the pieces and their poses while space
allows, prioritising the work in the machine if storage fills up.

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

When leaving a machine, the tab retains the setup, workpiece and latest undo
if session storage is available. Motors always resume stopped. Reset preserves
the cuts. Use **Reset stock** to start with a fresh blank of the same size.
