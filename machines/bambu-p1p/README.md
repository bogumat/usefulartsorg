# Bambu Lab P1P

Bambu Lab’s [P1P frame STEP](https://public-cdn.bambulab.com/wiki/p1p/p1pframe.stp)
supplies the columns, beams, base, front and rear panels, physical keypad,
display housing and original AMS shell. The [specifications](https://public-cdn.bambulab.com/store/bambulab-P1P-tech-specs.pdf)
give the build volume and LCD resolution. The gantry, toolhead, feeder
internals, stand and cables are reconstructions. Their reference images
come from the [P1P introduction](https://wiki.bambulab.com/en/p1/manual/intro-p1p),
[toolhead cable guide](https://wiki.bambulab.com/en/p1/maintenance/toolhead-cable)
and [AMS connection instructions](https://wiki.bambulab.com/en/p1/manual/connect-ams).

### P1P geometry and function review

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

### Operating the P1P

Choose filament in **Material** and a sliced file in **Job**, then
choose **Print** in **Run**. Use **Pause** in Run to jog the axes or
flex a partial print. **Space** freezes the whole simulation, including
the heaters. See [workshop controls](../../docs/simulation-api.md#workshop-controls).

The **AMS** toggle swaps the four-reel unit, supports, buffer and bus cables
for the [rear spool holder](https://wiki.bambulab.com/en/p1/manual/unboxing-p1p).
The external strand enters the same [PTFE anchor](https://wiki.bambulab.com/en/p1/manual/loading-filament).
The gallery shows the AMS configuration. **Rear** shows the connections and
the [purge chute](https://wiki.bambulab.com/en/p1/maintenance/excess-chute).
At the start of a job and during AMS changes, a curl forms at the nozzle.
[Purge curls](../../engine/processes/printing/purge.js) slide down the deflector, bounce
off one another and pile up on the bench. Each uses a 5 mm spherical
collision radius. Choose **Rear → Purges** for a close-up. Drag a curl
across the mat to push others aside, scroll while holding to lift it over
the pile and let go to drop it. Click to rotate, zoom or delete it while
the printer runs. The arrows step through
the curls in release order. Removing one lets the pile settle again.
**Clear plate** preserves these curls. **Clear waste** removes them.

Each AMS reel and the rear spool have independent [filament settings](../../engine/processes/printing/filament.js).
Select the reel, choose a material, then use the swatch
or enter a three- or six-digit hex colour. The silk preview blends four
pigments according to the wall direction, approximating a co-extruded strand.
The printer saves each deposited colour and finish with the job so editing a
reel only affects new plastic. Heater targets are simulation presets.

For manual extrusion, heat the nozzle from **Tool** or the display’s
Controls tab. At a measured 170°C or above, use **Extrude 10 mm** in the
sidebar or the display’s **Feeding** menu. The E arrows feed (▼) and
retract (▲) without changing the loaded state. **Nozzle** follows the tip.
The simulation feeds 1.75 mm stock at 4 mm/s and estimates strand length
from volume, assuming 15% die swell. Press **E** in **Nozzle** or **Work**
while dragging the head, or use the axes and LCD jog controls.
At Z = 0.2 mm, stationary extrusion pools and a steady sweep leaves a
flattened line. A sharp pull can peel the warm tail. At larger gaps the
strand hangs and coils. Adhesion, cooling and draw limits are approximations.
**Clear waste** removes these strands along with the rear purge curls.

The [screen and keys](ui/panel.js) follow the
[P1 series operation guide](https://wiki.bambulab.com/en/p1/manual/screen-operation).
Use **Display** for a close-up. The arrow keys, Enter, Backspace and P
operate the pad, OK, Back and Pause. Direct taps on LCD items also work.
Account linking, WLAN, calibration, firmware information and SD storage
are local simulations. The SD card shows the selected print file. The language
option translates menu labels and job states. Some prompts remain in English.

The default [spiral vase](examples/spiral-vase.zip) contains Bambu Studio 2.9.2
G-code for an original seven-fluted vase sliced for the P1P. A 0.4 mm
nozzle prints four solid base layers and a continuous 0.48 mm wall rising
0.2 mm per turn to 86.4 mm. The slicer reports 433 layers and 62 min 24 s
of model time. The vase uses the selected reel. The time slider runs from
1× to 600×. Printer speed mode independently scales the print feed.
The sidebar estimates wall time at the slider setting and the LCD shows
time on the printer clock. Hiding the tab holds the simulation until you
return. Reloading restores paused and loose vases from the stored position
and colour changes.

After the first extrusion, pause and lift the front edge or use **Flex
plate** to take off a partial print. A shallow bend still allows **Resume**.
Release ends the job and keeps only deposited strands, including the
printed portion of a move in progress. The LCD stop confirmation can
also release the print. **Clear plate** discards the attached job and
loose pieces touching the sheet.

**Reset machine** parks the head and keeps the print. **Reset material**
does the same as **Clear plate** in **Output**. Once motion stops,
**Undo** can reverse the last feed, retraction, plate clear or print
release. Clearing waste is reversible when the printer is idle.
Restoring a partial print requires clearance and leaves it paused until
**Resume**. Starting or resuming a print, changing files, switching the
AMS, removing or refitting the sheet, cycling power or leaving the workshop
clears this history. The LCD's load, unload and factory reset commands
also clear it.

**Mini rocket · AMS** loads a four-filament sample from the sidebar or the
printer's Files screen. [Cute Mini Rocket](https://makerworld.com/en/models/2635909-cute-mini-rocket#profileId-2911512)
by Dimensions Expanded is [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
The [simulator archive](examples/mini-rocket.zip) contains a P1P slice of MakerWorld's
painted plate 4 mesh, rotated to face the camera and scaled to 108% so
the five support bases stay separate. Bambu Studio 2.9.2 sliced it at
0.20 mm with a 0.4 mm nozzle. White and red use PLA Basic, orange
uses PLA Silk+ and blue uses PLA Translucent. The G-code comments identify
the individual PLA profiles. The 64 mm rocket prints with four trees under
the fins and a smaller support under the exhaust. Flexing the sheet releases
these five supports, the rocket and the prime tower as seven independent pieces.

**Upload G-code** accepts text G-code (including `.3mf.gcode`) and sliced
Bambu Studio archives (`.gcode.3mf` or `.3mf`). Choose a plate if the
archive contains several. The [reader](../../engine/processes/printing/print-file.js)
extracts just that plate and its settings in a local worker. Unsliced
projects need slicing first. Uploaded jobs and their loose pieces last
until reload. Files stay in the browser and never go to a real printer.
The simulator limits each plate to 256 MiB of uncompressed G-code and
fewer than eight million moves after arc subdivision.

[Playback](../../engine/processes/printing/print-run.js) follows coordinated moves, arcs,
relative and absolute extrusion, feed rates, pauses and AMS tool changes.
The slicer's model-time estimate, if available, scales the path timing.
The simulator uses its own warm-up, purge and park routines and skips
firmware-only instructions. Multi-material jobs enable the AMS. The
visible four spools switch banks when a job uses additional logical tools.
The file's material and colour settings initialise the spools. Each
object tagged by the slicer and the prime tower lift off separately.
The [support reader](../../engine/processes/printing/print-supports.js) groups touching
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
python3 machines/bambu-p1p/geometry/step.py /tmp/p1pframe.stp /tmp/p1p-parts.json
node machines/bambu-p1p/geometry/model.mjs /tmp/bambu-p1p.glb /tmp/p1p-parts.json
npx gltfpack@1.3.0 -i /tmp/bambu-p1p.glb -o machines/bambu-p1p/assets/model.glb -kn -km -cc -ce ext -vp 16
```

Render the WebP from the gallery turntable at the catalogue angles
on a 1200 × 900 canvas with a transparent background.
