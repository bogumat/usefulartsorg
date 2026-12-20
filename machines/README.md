# Machine catalogue

Each entry in `catalogue.js` describes one machine. Array order determines the
order in the grid. Both the card and the larger view use the same entry.

| Field | What to supply |
| --- | --- |
| `id` | Unique, stable filename stem, e.g. `sherline-5400` |
| `kind` | Common name in lower case, e.g. `vertical milling machine` |
| `model` | Maker and model as printed on the machine |
| `definition` | Optional reference text, omitted from the website views |
| `azimuth` | Optional initial view in degrees from the front towards +X, default 30 |
| `elevation` | Optional angle in degrees above horizontal, default 18 |

## Adding a machine

1. Place a self-contained `<id>.glb` in this directory. Use metres, +Y up
   and +Z towards the viewer. Include just the machine and keep its named
   subassemblies. The viewer centres the object and fits its full rotation.
2. Add a transparent 4:3 `<id>.webp` still from the same starting angle for
   loading and browsers without WebGL. Current posters are 1200 × 900.
3. Add the entry to `catalogue.js`. Serve the repository root over HTTP and
   check `/#machines`, including a full rotation and the enlarged view.

An entry without a rig opens a full-page 3D inspection view with orbit, pan,
zoom and orthographic presets. After changing the catalogue, run `npm run build` to refresh the cache keys on both pages.

## Making a machine operable

Register the same ID in [definitions.js](../src/workshop/definitions.js). The
definition names the full model, its machine root, the moving nodes, controls
and process. It contains configuration only. Each open page creates a separate
`Machine` for milling and turning, a `Printer` for additive work or a `Laser` for engraving and cutting.

Model all parts with local origins at the pivots. Put each moving part under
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

### xTool D1 with 40 W diode module

[The D1 upgrade FAQ](https://support.xtool.com/article/85) describes the
replacement X gantry, controller and absence of automatic homing. The model
uses a manual datum at the rear left. The [module specifications](https://www.xtool.eu/fi/products/xtool-d1-pro-40w-laser-module)
give a 430 × 348 mm work area, a 0.10 × 0.15 mm spot and a 400 mm/s speed limit.

The [parametric model](../scripts/xtool-d1.mjs) reconstructs the grey
[600 × 590 mm D1](https://xtool.zendesk.com/hc/en-us/articles/14063343301143-D1-Product-Introduction)
from the [frame assembly drawings](https://support.xtool.com/article/192)
and [40 W upgrade drawings](https://support.xtool.com/article/44).
The Y motor drives both belts through a shaft inside the front channel.
The X motor sits under the right end of the gold rail. The
[replacement belts](https://geeks-at-large.com/product/xtool-d1-belts/)
have a 2 mm pitch and loop lengths of 1,040 mm (X) and 1,110 mm (Y).
Assuming equal 20-tooth pulleys gives 500 and 535 mm between shafts.

The [honeycomb](https://support.xtool.com/article/689) measures 500 × 500 × 22 mm.
The estimated 11 mm cell opening comes from the pin diameter in a
[hold-down STEP design](https://cults3d.com/en/3d-model/tool/xtool-d1-laser-holddown-for-the-oem-genuine-honeycomb-bed).
No complete factory CAD assembly was available. The
[grooved wheel profiles](https://geeks-at-large.com/product/xtool-d1-series-bearings-wheels/),
[module housing and mounts](https://mellowpine.com/40w-laser-module-xtool-d1-pro-review/)
are estimates from photographs. The [cable routes](../src/workshop/laser-routes.js)
approximate the two folds of the loom as the carriage moves.

The controls follow the [40 W assembly guide](https://support.xtool.com/article/44)
and [D1 XCS workflow](https://support.xtool.com/article/516). The sheet loads
with the gauge touching the surface and folded away. Loosen the thumb screw,
lower the gauge and drag the module up or down, then tighten and fold. The
rear plate shifts the focal plane down by 0–4 mm. The guide illustrates
scale 3 for a 15 mm piece. The model assumes surface focus up to 10 mm and
roughly a fifth of the thickness thereafter, rounded to whole millimetres
and capped at 4. This is an estimate of the best plane for a cut. Surface
marks always reference the top. Dimensions of the shield and gauge are approximate.

Drag the head in XY or the gold rail in Y. Powered jogs use the shared
stepper model with independently adjustable distance and speed. The
[40 W crosshair](https://support.xtool.com/article/190) is offset by 21 mm
along Y. Coordinates increase towards the front here. The projected light
uses the actual 3D surfaces, so the mark breaks at edges and follows the
height of the work. [Spot mode](https://support.xtool.com/article/501)
uses the beam axis. The simulated positioning lights have no thermal effect.

Choose one of nine design origins at the current pointer. **Frame** follows
the bounding box. **Start** shifts the beam onto the selected position.
Completed jobs return to the starting pose. [Press the button](https://support.xtool.com/article/901)
to pause or resume, or hold to stop. The [indicator](https://support.xtool.com/article/976)
models a machine with Wi-Fi unconfigured. Stopping preserves the strokes
and holds the current position. **Inspect** pauses and lifts the work
towards the camera. Further jobs can be layered over the same piece.
A finished piece or disc can be moved to the bench.

Drag stock anywhere on the honeycomb, including during a simulated pass.
When the centre is clear, **Add blank** puts a matching piece in the nearest
available space. Drag a sheet or choose its number to select it. **Re-centre**
aims at that sheet. **Reset stock** and material changes replace only that
sheet. All pieces share the same head height, set for the tallest blank.

[laser-paths.js](../src/workshop/laser-paths.js) generates timed polylines
in bed coordinates. Each sheet records changes of position against job time
so the texture can replay the beam path relative to the moving material.
Moving paused stock leaves a gap. Only full stationary sectors count towards
disc separation. Built-in designs and simple uploaded SVG outlines
share the engraving layer. The independent cut layer follows a circular
perimeter. Repeated passes over that circle deepen individual sectors.
Only complete, isolated circles inside the stock release a disc. Clipped
and intersecting cuts leave surface marks. The path planner clips to rail
travel without modelling stalled motors or belt slip. Uploaded SVG is treated as geometry. Text, images, fills, compound
paths and embedded styles are outside the supported subset.

[laser.js](../src/workshop/laser.js) stores depth calibration per material.
The model uses a logarithmic response to accumulated line energy, with a
coefficient interpolated between the measured speeds. Power, focus and air
assist modulate this estimate. It is capped at the stock thickness and at
the material limit. The following observations are for simulation calibration only.

| Stock | Reference observations | Model limit |
| --- | --- | --- |
| Pine | [xTool](https://support.xtool.com/article/776) reports 17 mm in 2.5 passes at 300 mm/min and 4.5 at 600. [MellowPine](https://mellowpine.com/40w-laser-module-xtool-d1-pro-review/) reports 10 mm in four at 700. | 40 mm |
| Poplar plywood | [xTool](https://support.xtool.com/article/776) reports 18 mm in six passes at 300 mm/min. | 18 mm |
| Cork | [IKEA HEAT](https://www.ikea.com/gb/en/p/heat-pot-stand-cork-87077700/) is 190 mm across. Nominal 10 mm thickness is inferred from the three-pack. A [thin cork report](https://www.reddit.com/r/xToolD1/comments/18caelb/) gives 1.5 mm in three passes at 30 mm/s and 80% power. The model assumes the 20 W unit discussed in that thread and scales by optical energy. | 10 mm, extrapolated |

[laser-stock.js](../src/workshop/laser-stock.js) textures both faces and the
edges. Engraving uses a bump texture and a permanent scorch pattern. A moving
kerf floor models partial and through cuts. Surface heat is relative to the
simulation preset. Excess heat widens and darkens the scorch, increases smoke
and leaves short-lived embers. These visual effects and the focus and airflow
coefficients are illustrative. No ignition threshold or real machine setting
can be inferred from them.

To rebuild the shared GLB from the repository root, use the following commands.

```sh
node scripts/xtool-d1.mjs /tmp/xtool-d1.glb
npx gltfpack@1.3.0 -i /tmp/xtool-d1.glb -o machines/xtool-d1.glb -kn -km -cc -ce ext -vp 16
npm run build
npm test
```

### Bambu Lab P1P

Bambu Lab’s [P1P frame STEP](https://public-cdn.bambulab.com/wiki/p1p/p1pframe.stp)
supplies the columns, beams, base, front and rear panels, physical keypad,
display housing and original AMS shell. The [specifications](https://public-cdn.bambulab.com/store/bambulab-P1P-tech-specs.pdf)
give the build volume and LCD resolution. The gantry, toolhead, feeder
internals, stand and cables are reconstructions. Their reference images
come from the [P1P introduction](https://wiki.bambulab.com/en/p1/manual/intro-p1p),
[toolhead cable guide](https://wiki.bambulab.com/en/p1/maintenance/toolhead-cable)
and [AMS connection instructions](https://wiki.bambulab.com/en/p1/manual/connect-ams).

#### P1P geometry and function review

The [assembly drawings and specifications](https://csm.bblcdn.com/hub/default/3455d234636f42389a8f026e52a76be6.pdf)
give a 386 × 389 × 458 mm body and a 256 mm cubic build volume. The AMS,
spool, service loops and mains lead extend beyond the body. In the model
Y is up and +Z faces the operator. On the LCD, increasing Z lowers the bed.

| Assembly | Reference and implementation | Simulation limits |
| --- | --- | --- |
| Frame and motion | Manufacturer STEP frame and pad. The two carbon rods carry the head. All three lead screws turn with the bed. Upper bearings clear the nuts at Z = 0. | The belt runs, 4 mm screw lead and guide spacing are estimates. |
| Rear power | [Rear panel](https://wiki.bambulab.com/en/p1/maintenance/rear-panel) and [AC board photos](https://wiki.bambulab.com/en/p1/maintenance/ac-board). The recessed inlet, red rocker and strain relief align with the 31.3 × 50.6 mm opening in the STEP backplate. | Power loss suspends the current job, stops motion and fans, blanks the LCD and removes heater power. Recovery keeps the print cursor in this tab. |
| Toolhead | [Housing replacement photos](https://wiki.bambulab.com/en/p1/maintenance/toolhead-housing) show the magnets, part fan, ducts, wiring, cutter lever, extruder, hotend and its separate axial fan. | Housing proportions, cable bend and the pose of the removed cover are reconstructed. The fan lead stays connected. |
| Build plate | Bambu Studio’s P1P profile selects `bbl-3dp-X1.stl` (`STEEL_PLATE_V6`). Its 258 mm body, asymmetric front grip, rear extension and 44.1 × 2 mm wiping slot define the outline. The [gold textured sheet](https://3dmart.com.tw/en/collections/bambu-lab-3d-printer-accessories/products/textured-pei-plate-gold-series) uses 0.5 mm steel and 0.075 mm PEI per face. | The 8 mm removal clearance, flex curve and release threshold are simulation choices. The simulator blocks printing and feeding with the sheet out. |
| Monitoring | The [camera and LED guide](https://wiki.bambulab.com/en/p1/maintenance/chamber-camera) locates the camera on the left post and the strip below the front beam. The 16:9 view samples moving prints every two simulated seconds. | Lens angle and brightness are estimates. The view scales to the canvas. |
| Heaters and controls | The 192 × 64 display, pad, sidebar and sliced jobs share printer state. Heater targets are capped at 300°C for the nozzle and 100°C for the bed. | Heating, cooling, extrusion and adhesion use simplified rates. |

Use **Rear** to click the red rocker. After power returns, confirm with
**OK** on the display or choose **Resume**. The printer heats back up
before advancing the file. **Toolhead** follows the carriage. Click the
cover to pause and pull it free, then click it again to refit. Dragging
an attached cover still moves the head during manual extrusion.

In **Plate**, click the front grip to take the sheet onto the bench.
Deposited filament and a finished job travel with it. Flex the sheet,
move loose pieces aside in **Bench**, then click the sheet to refit it.
**Camera** looks through the lens on the frame. **Light** operates the
same strip as the LCD lamp control.

#### Operating the P1P

The **AMS** toggle swaps the four-reel unit, supports, buffer and bus cables
for the [rear spool holder](https://wiki.bambulab.com/en/p1/manual/unboxing-p1p).
The external strand enters the same [PTFE anchor](https://wiki.bambulab.com/en/p1/manual/loading-filament).
The gallery shows the AMS configuration. **Rear** shows the connections and
the [purge chute](https://wiki.bambulab.com/en/p1/maintenance/excess-chute).
At the start of a job and during AMS changes, a curl forms at the nozzle.
[Purge curls](../src/workshop/purge.js) slide down the deflector, bounce
off one another and pile up on the bench. Each uses a 5 mm spherical
collision radius. Choose **Rear → Purges** for a close-up. Drag a curl
across the mat to push others aside, scroll while holding to lift it over
the pile and let go to drop it. Click to rotate, zoom or delete it while
the printer runs. The arrows step through
the curls in release order. Removing one lets the pile settle again.
**Clear plate** preserves these curls. **Clear waste** removes them.

Each AMS reel and the rear spool have independent [filament settings](../src/workshop/filament.js).
Select the reel, choose a material, then use the swatch
or enter a three- or six-digit hex colour. The silk preview blends four
pigments according to the wall direction, approximating a co-extruded strand.
The printer saves each deposited colour and finish with the job so editing a
reel only affects new plastic. Heater targets are simulation presets.

For manual extrusion, heat the nozzle from **Filament** or the display’s
Controls tab. At a measured 170°C or above, use **Extrude 10 mm** in the
sidebar or the display’s **Feeding** menu. The E arrows feed (▼) and
retract (▲) without changing the loaded state. **Nozzle** follows the tip.
The simulation feeds 1.75 mm stock at 4 mm/s and estimates strand length
from volume, assuming 15% die swell. Press **E** in **Nozzle** or **Print
view** while dragging the head, or use the axes and LCD jog controls.
At Z = 0.2 mm, stationary extrusion pools and a steady sweep leaves a
flattened line. A sharp pull can peel the warm tail. At larger gaps the
strand hangs and coils. Adhesion, cooling and draw limits are approximations.
**Clear waste** removes these strands along with the rear purge curls.

The [screen and keys](../src/workshop/printer-panel.js) follow the
[P1 series operation guide](https://wiki.bambulab.com/en/p1/manual/screen-operation).
Use **Display** for a close-up. The arrow keys, Enter, Backspace and P
operate the pad, OK, Back and Pause. Direct taps on LCD items also work.
Account linking, WLAN, calibration, firmware information and SD storage
are local simulations. The SD card shows the selected print file. The language
option translates menu labels and job states. Some prompts remain in English.

The default [spiral vase](spiral-vase.zip) contains Bambu Studio 2.9.2
G-code for an original seven-fluted vase sliced for the P1P. A 0.4 mm
nozzle prints four solid base layers and a continuous 0.48 mm wall rising
0.2 mm per turn to 86.4 mm. The slicer reports 433 layers and 62 min 24 s
of model time. The vase uses the selected reel. The time slider runs from
1× to 600×. Printer speed mode independently scales the print feed.
The sidebar estimates wall time at the slider setting and the LCD shows
time on the printer clock. Switching tabs pauses printing. Reloading
restores paused and loose vases from the stored position and colour changes.

After the first extrusion, pause and lift the front edge or use **Flex
plate** to take off a partial print. A shallow bend still allows **Resume**.
Release ends the job and keeps only deposited strands, including the
printed portion of a move in progress. The LCD stop confirmation can
also release the print. **Clear plate** discards the attached job and
loose pieces touching the sheet.

**Mini rocket · AMS** loads a four-filament sample from the sidebar or the
printer's Files screen. [Cute Mini Rocket](https://makerworld.com/en/models/2635909-cute-mini-rocket#profileId-2911512)
by Dimensions Expanded is [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
The [simulator archive](mini-rocket.zip) contains a P1P slice of MakerWorld's
painted plate 4 mesh, rotated to face the camera and scaled to 108% so
the five support bases stay separate. Bambu Studio 2.9.2 sliced it at
0.20 mm with a 0.4 mm nozzle. White and red use PLA Basic, orange
uses PLA Silk+ and blue uses PLA Translucent. The G-code comments identify
the individual PLA profiles. The 64 mm rocket prints with four trees under
the fins and a smaller support under the exhaust. Flexing the sheet releases
these five supports, the rocket and the prime tower as seven independent pieces.

**Upload G-code** accepts text G-code (including `.3mf.gcode`) and sliced
Bambu Studio archives (`.gcode.3mf` or `.3mf`). Choose a plate if the
archive contains several. The [reader](../src/workshop/print-file.js)
extracts just that plate and its settings in a local worker. Unsliced
projects need slicing first. Uploaded jobs and their loose pieces last
until reload. Files stay in the browser and never go to a real printer.
The simulator limits each plate to 256 MiB of uncompressed G-code and
fewer than eight million moves after arc subdivision.

[Playback](../src/workshop/print-run.js) follows coordinated moves, arcs,
relative and absolute extrusion, feed rates, pauses and AMS tool changes.
The slicer's model-time estimate, if available, scales the path timing.
The simulator uses its own warm-up, purge and park routines and skips
firmware-only instructions. Multi-material jobs enable the AMS. The
visible four spools switch banks when a job uses additional logical tools.
The file's material and colour settings initialise the spools. Each
object tagged by the slicer and the prime tower lift off separately.
The [support reader](../src/workshop/print-supports.js) groups touching
support, transition and interface paths so each support can be moved,
inspected or deleted independently. Uploads need supports enabled in the
slicer wherever required. Untagged geometry stays together. Collisions use
strips sampled from the printed paths, with clearance beneath overhangs.
Flex or clear the plate before changing files. Choose
**Vase** to return to the built-in example.

The regular site build uses the checked-in GLB. To regenerate the model,
install `cadquery-ocp-novtk==8.0.1.1.0` in a Python environment. Run these
commands from the project root.

```sh
curl -fL https://public-cdn.bambulab.com/wiki/p1p/p1pframe.stp -o /tmp/p1pframe.stp
python3 scripts/p1p-step.py /tmp/p1pframe.stp /tmp/p1p-parts.json
node scripts/bambu-p1p.mjs /tmp/bambu-p1p.glb /tmp/p1p-parts.json
npx gltfpack@1.3.0 -i /tmp/bambu-p1p.glb -o machines/bambu-p1p.glb -kn -km -cc -ce ext -vp 16
```

Render the WebP from the gallery turntable at the catalogue angles
on a 1200 × 900 canvas with a transparent background.

### Sherline 5400 tools

Click the wooden block or **Tools** to see the six sockets. The Ø1, 2, 3,
4, 5 and 8 mm cutters share a 64 mm tip offset from the spindle nose. The
collet starts empty. Clicking a cutter stops the drive and feed, retracts Z
and swaps the same mesh between the rack and the collet. Click the fitted
tool or its socket to put it back. Setup also offers a Ø6 mm end mill,
a ball nose and a V-bit. Reset empties the collet and preserves cuts.
Manual and CNC modes use the same rack.

Click any step clamp to release all four, or loosen the slider in Setup.
Once the straps stop moving, drag the blank across the table or slide an
individual clamp along its T-slot. The block can push loose studs aside.
Tightening seats any out-of-reach toes on the block. The displayed blank
centre is relative to the table. Moving the stock keeps the work zero and
past cuts. Manual tool contact, CNC checks and cutout release use the new
positions. Reset centres the setup again.

### Sherline 5400 CNC variant

The reference is Sherline's [8540 system and 3D IGS file](https://www.sherline.com/product/8540/),
its [exploded drawing](https://sherline.com/wp-content/uploads/2016/01/8540_exp_2017.pdf)
and the [67127 stepper drawing](https://www.sherline.com/wp-content/uploads/2018/12/steps_spec.pdf).
[stepper.js](../src/workshop/stepper.js) builds the visible hardware on demand.
The mounting face is `inset` mm behind the manual wheel pivot. The local +Y
axis points out along the screw. The taper and flange occupy 45.08 mm, with
the 2-inch wheel face 123.82 mm from the mounting face. X rides on the table.
Y and Z stay on the base. Cable paths and feed rates are illustrative.

`Machine.setCnc` stops motion and keeps the stock, coordinates and zeroes.
Each 1.27 mm revolution spans 200 full steps or 50 manual divisions. The same
integer position drives the slide and wheel in both variants. Use `jog` for
increments, `command` for a destination in machine coordinates, and `move`
for direct drags. Manual mode retains the short sample pass.

#### CNC programs

Choose **CNC**, select the **2 mm end mill** in **Setup** or from the rack,
then **Run G-code**. On the default blank, Smiley.nc engraves a face and
beaded rim, bores a hanging hole and cuts out a 44 mm medallion in seven
2 mm passes. The final pass follows the loaded blank's thickness. When
the piece separates, the simulator stops and parks the tool 58 mm above
the stock to leave room for lifting the piece out. Choose
**Inspect part** to rotate it, or **Parts** to view it again later.

The [USB drive](../src/workshop/cnc-drive.js) starts inserted in the upper
blue port. Choose **Controller** and tap **Files** on the display to browse
Smiley.nc, Compass.nc and any imported programs. Tap a filename to select it
or use the USB selector in the sidebar. Selection leaves the cutter in place
and waits for **Run G-code**. Both examples suit the 2 mm end mill.

Use **+ Add** on the display or **Upload G-code** in the sidebar to add
one or more local files up to 4 MiB each. The first new file becomes the
selection. Use the page arrows or scroll over the list to see more files.
Click the stick to eject it. Click the loose stick beside the controller or
the empty socket to reconnect. Ejection and selection are locked during a
job, including while paused. The drive remembers its contents and selection
across reconnection and manual mode. Reloading the page restores the examples.

Choose **Preview** to see the numbered source and the path from above.
Green shows cutting moves, dashed lines show travel and a cross marks
work zero. **Clear chips** reveals the engraving.

All files use the [same interpreter](../src/workshop/gcode.js) and the fitted
cutter. The initial origin is the centre of the upper face. **Zero all**
changes the work origin for subsequent runs. G-code units default to mm
independently of the readout. The **Time-lapse** slider adjusts playback
from 1× to 20×, including during a run. The time remaining updates with it.

| Commands | Behaviour in this simulator |
| --- | --- |
| G0, G1, F | Coordinated rapid or linear feed. Defaults are 360 and 120 mm/min. |
| G2, G3, G17 | XY arcs with I/J or signed R and optional helical Z. Full circles use I/J. |
| G20, G21, G90, G91, G90.1, G91.1 | Inch or metric distances, absolute or relative endpoints, absolute or incremental arc centres. |
| G4 P, M0, M1, M2, M30 | Dwell in seconds, pause or end. |
| S, M3, M5 | Set RPM, start and stop. Files without spindle commands run with automatic spindle start. |
| G40, G49, G54, G80, G94 | Compensation off, current work zero, motion cancellation and feed per minute. |
| T, M6, M7–M9 | Only the user can fit a tool. T and M6 leave it in place. Jobs requesting multiple tool changes are rejected. Coolant commands have no effect. |

Unknown commands, invalid arcs, travel and clamp violations report the
source line before running. Rapid and unpowered moves stop on contact
with remaining material. The model samples the workpiece and simplifies
clamp geometry. It cannot validate a file for use on physical hardware.
Pause keeps the current segment. Stop cancels the job. Undo reverses a
program's material removal in one pass.

The custom [controller](../src/workshop/controller.js) uses the
[Pi 5 mechanical drawing](https://pip-assets.raspberrypi.com/categories/892-raspberry-pi-5/documents/RP-008347-DS-1-raspberry-pi-5-mechanical-drawing.pdf)
for the board envelope. The printed case exposes only the two USB stacks.
Click the case to zoom in. The dials follow X, Y and Z from left to right.
Dragging requests a motor position and scrolling jogs the selected increment.
The screen and sidebar share the same units, zeroes and position formatting.

[Wiring](../src/workshop/wiring.js) connects each motor outlet to a rear DIN
socket. Define the socket offset, route in base coordinates and optional
service loop length in mm for each axis. The moving table changes the shape of
the X loop. The housing and electronics are illustrative, with no controller
firmware or electrical simulation.

### Unimat 3

The [model generator](../scripts/unimat/model.mjs) builds the same lathe for
the turntable and the cabinet. The [reconstruction notes](../scripts/unimat/README.md)
cover the dimensional references, label artwork and rebuild procedure.

Use `twoSpeedSpindle` for a centre-off motor with paired belt speeds. Each
belt supplies `name`, `slow` and `fast` spindle RPM. The Unimat pairs are from
the Austrian headstock plate. Its rocker uses the local hit point
to select I (Slow), 0 (Off) or II (Fast). The panel and model both call
`Machine.setPower`. Switching speeds keeps the current pass intact. Space
restarts the last speed. Belt changes are available at rest.

The tool post swivels about its inboard screw. Unbolt it, drag the holder
or set **Tool post °** in Setup and tighten it again. The simulator allows
±30° and withdraws X for clearance before rotation. The two screws on the
other side turn with the block. [Tool post geometry](../src/workshop/tool-post.js)
transforms the actual insert outline about this pivot. The lowest edge at
each axial station determines both stopped contact and powered removal.
The angle changes the tip position relative to the original X and Z datums.

The Unimat tailstock uses `ClampedSlide`. Its position measures from the chuck
face to the retracted quill in mm. Q extends the quill independently, so the
actual gap to an uncut bar is `position - Q - tool reach - bar length`. Unbolt the base,
drag the body or enter the position, then tighten to enable the spindle.
Reset returns the assembly to its original clamped position.

The slide's optional `socket` defines a mount, a rack, a feed axis and
accessories. [attachments.js](../src/workshop/attachments.js) moves the original
meshes between rack and quill. Click the tool on the rack to fit or swap it,
then click the fitted tool or its peg to remove it. **Quill** offers the same
controls outside Cabinet view. Changes stop the spindle and preserve cuts.
If space is tight, fitting releases the slide, moves it back only as far as
needed and restores the clamp state. All three leadscrews stay put.

The live centre seats against the bar face or a drilled shoulder. Only its
point spins. The drill chuck starts empty. Click one of the eight twist
drills in **Tools** or **Cabinet** to fit it and its chuck. Click a fitted bit
to return it, leaving the chuck in place. The size selector works in every
view. Unbolt the tailstock, bring the tip up to the work, tighten, start the
spindle and feed Q. For the default 82 mm bar with Q retracted, contact is
at 144 mm with the Ø3 drill or 128 mm with the centre.

The simulated drill set spans Ø1.5–5 mm in half-millimetre steps. Each bit
specifies its diameter, projection, drilling depth, point length and board
position. All bits use the same point angle. The stock retains the union of
the passes. Widening an entrance preserves a deeper pilot hole. The bore
profile drives the mesh, live centre seating and volume of swarf. Turning
and drilling share the undo history.

The six cutters in the upper rack fit the cross slide. A swap stops the
spindle and retracts X. Click the fitted cutter to restore the original
turning tool. The groover and parting blade cut flat slots of different
widths. The V and chamfer inserts cut 60° and 90° grooves. The R2 nose
cuts a rounded recess and the R3 form tool leaves a raised bead.
[tool-rack.js](../src/workshop/tool-rack.js) moves the same meshes between
rack and mounts. The insert outline and the swept cut use the same
`profile(distance, radius)` in [processes.js](../src/workshop/processes.js).
A profile gives radial setback in mm at an axial distance from the centre
of the tool. A concave edge also needs the minimum at both ends of a sweep.

For other slides, define `minimum` for the slide's closest approach and
`axisMax` for motion of adjacent axes towards it. Use the same dimensions for
both directions. `blankMinimum` checks clearance before a new blank replaces
the current one. The Unimat clearances are estimates from the 3D model.

### Tool contact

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

### Reversing and resetting stock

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

### Dial indicator

Select Gauge or click the Unimat stand to bring the ball tip onto the bar.
Drag the dial horizontally to scan at a fixed height and vertically to set
preload. Drag the upper arm to move both ways or slide the collar on the
post. Click the face to zero. Lift and Touch preserve the arm height when
the new surface is in range. Park returns the stand to the cabinet.

[indicator.js](../src/workshop/indicator.js) finds where the spherical tip
first touches the sampled outer profile. The 2.1 mm radius can bridge
narrow grooves. The main hand reads 0.01 mm per division relative to zero.
The small hand shows total plunger travel. With the stand height fixed,
ΔR gives radial change and Ø estimates diameter from the spindle centreline.
The stock is concentric, so there is no simulated runout.
[indicator-mesh.js](../src/workshop/indicator-mesh.js) positions the elbow
using two fixed arm lengths and drives the plunger and hands from the same
measurement.

### Loose parts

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

Use **Bench** for a wider view. Drag any loose piece to pick it up, scroll
while holding to raise or lower it, then release to set it down. Pick near
the centre for a steady lift, or near an edge to let the weight turn it.
The grip stays at the precise point selected on the mesh. A short vertical
lift helps clear nearby supports and pockets before the part moves sideways.

Click a loose piece or use **Parts** to bring it forward in the
workshop. Drag to rotate and scroll or pinch to zoom. Click again or press
**Esc** to return the piece to its resting position without moving the
machine camera. On a turned part, the green ring reads the outside and
inside diameter at a sample along its length. **Delete part** removes the
selected piece. Undoing a cut removes the pieces it released and restores
the original stock. Loose parts are separate from the blank and chips.

[parts.js](../src/workshop/parts.js) loads Rapier locally on first release.
It steps at 240 Hz, with extra substeps for fast pointer motion. A released
bar inherits the visible spindle speed. A spring joint applies force at the
picked point, so the part can pivot and bump other pieces while held.
[Scene contacts](../src/workshop/scene-contacts.js) use nearby visible
triangles from the machine model, including moving assemblies, fixtures,
wiring and stock. Hidden meshes and enlarged picking targets have no
contact surface. Metal curls are deflected as lightweight particles.
Loose pieces use cylindrical sections or convex outlines for contact, so
small holes, flutes and engravings can be bridged. The inspector renders
the full sampled surfaces. The tab saves the pieces and their poses while space
allows, prioritising the work in the machine if storage fills up.

### Chips and swarf

Each stock sweep returns the volume removed and the volume-weighted contact
position on the original surface. No new material means no chips. A process
can supply a profile in [chips.js](../src/workshop/chips.js) with a `launch`
function, support surfaces, and a set of curl sizes. Origins and velocities
are in the stationary machine frame, in mm and mm/s. The table carries chips
on the mill. The saddle, cross slide and cabinet tray catch chips on the lathe.

The simulation uses gravity, drag, damped bounces and a slowed visual clock.
Chip counts sample the removed volume and are capped. Contact uses simplified
surfaces and ignores chip-to-chip collisions. [chip-mesh.js](../src/workshop/chip-mesh.js)
draws three instanced ribbon shapes and their contact shadows. **Clear chips**
preserves the workpiece and undo history. Changing views preserves the swarf.
Reloading the page clears it.

### Implementation and checks

The mechanics in [mechanics.js](../src/workshop/mechanics.js) and the commands
in [machine.js](../src/workshop/machine.js) run independently of React and WebGL.
[bindings.js](../src/workshop/bindings.js) maps the same controls to named GLB
nodes. [processes.js](../src/workshop/processes.js) defines tools, blank dimensions,
coordinates, sample paths and basic clearance checks. For a new cutting process,
provide a stock model in [stock.js](../src/workshop/stock.js) and the matching
geometry in [stock-mesh.js](../src/workshop/stock-mesh.js) and
[tooling.js](../src/workshop/tooling.js).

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
