# Opulo LumenPnP v4.2

Two taped boards start clamped under a homed and calibrated head. Select
**Practice** for a two-digit pattern of 14 identical resistors or **Pulse 12**
for a 42-part LED ring. You can also [load your own placements](#import-kicad-placements)
on the Pulse fixture. All jobs run in the browser. No OpenPnP installation
or connection to a machine is needed.

## Watch a powered feeder

Choose **Pulse 12 → Feeders → Pick window → Next pick**. After the
fiducial check, N1 lifts timer U1 from slot 21. Watch U2 move 8 mm into
the same window between the red pointers. The job pauses there. Choose
**Next pick** again to follow N2 to capacitor C1 in slot 18. Its tape
advances 4 mm. Travel uses the selected speed. **Next pick** shows the
descent, lift and feed at 1× even when time-lapse is selected.

**Bank** shows the installed feeders and the outgoing empty pockets.
**Reels** shows the supply path. If both rails are in use, switch
between **Front** and **Rear** to inspect either side. The red mark on each flange turns with the reel.
The readout measures travel for one pick. **Resume** continues the job
at the selected speed. On Practice, **Strip** shows the stationary tape.

**Material** follows the active lane, starting with slot 21 for Pulse 12.
Choose **All 8** to compare the remaining stock and choose it again to
return to the active lane. For imported boards the number reflects the
slots in use. Single-reel jobs show just that reel. **Run** and **Step**
stay within reach as you scroll through the controls.

## Watch both cameras

**PiP** starts off on all screens. Turn it on to show both feeds. The down
camera starts in the lower left and the up camera in the lower right.
Drag either feed to move it or drag any corner to resize it. Double-click
a corner to restore that feed's original size and position. With a feed
focused, use the arrow keys to move it, Shift and arrows to resize it,
and Home to restore it.

Select a feed to enlarge it, then **Back** to return. Each camera has
independent 1×, 2× and 4× magnification. The insets use the same lenses
and machine pose as the enlarged views. Your layout survives toggling
PiP and changing views or jobs. Resetting the machine or reloading the
page restores the defaults.

Choose **Cameras → Down → Next fiducial** to stop over each of the three
markers before the first pick. The down camera follows the head with
machine +X to the right and +Y up. The crosshair shows the camera datum.
The tips are about 65 mm closer to the operator, so the camera does
not usually see the part being placed. You can also jog the idle head
to inspect the board. The simulated lens sits at workshop height 108 mm
and covers 32.4 mm along the shorter image dimension at board level at 1×.
See [Opulo's camera guide](https://docs.opulo.io/openpnp/v4-2/preflight/connect-cameras/)
for the roles of both lenses.

## Inspect a part from below

In [the local workshop](http://127.0.0.1:8000/machine.html?id=lumenpnp)
choose **Pulse 12 → Cameras → Up → Next alignment**. The job
checks three fiducials, picks U1 and C1, moves U1 over the lens and
pauses after turning it 90°. Look for four leads on each side of the
timer. Choose **Next alignment** again to see C1 on the other nozzle.
Try 4× to inspect its metal ends. **Resume** runs continuously.

**Up** renders the underside of the moving head and held parts from
the fixed lens. The field is clear when the head is elsewhere. Choose
**Side** to see the camera housing and nozzle together. In **Up**, the
crosshair marks the optical axis and
the red box follows the centred package's nominal outline. The simulated
perspective lens has a field of 18 mm across the shorter image dimension
at 20 mm distance and 1×. Magnification and lighting are illustrative.

### Watch a pickup correction

Before starting, turn on **Setup → Pickup variation** or **Vary pickups**
in the up camera. Choose **Next alignment**. Each part sits at a small,
repeatable XY offset and angle in its pocket. The camera shows the original
pickup in dashed coral and the target in mint. The shaft rotates the part
and the head shifts by the negative of the rotated offset, first over the
lens and then over the pad. The readings also appear in the up-camera inset.
This exercise uses the simulated geometry for measurements. It illustrates
[Opulo's bottom vision step](https://docs.opulo.io/openpnp/v4/vision-pipeline-adjustment/5-part-identification-pipeline/).

## Pulse 12

The blue 90 × 74 mm board runs on 5 V and uses eight powered feeders.
Choose **Download KiCad ZIP** in **Job** for the
[Rev B build guide](hardware/pulse-12/README.md), editable schematic, routed PCB,
[parts list](hardware/pulse-12/BOM.csv), OpenPnP position file and matching
CSV. All 42 placements are on the top side. The last two picks take the
0603 timing resistors R13 and R14 from separate reels. After reflow, solder
the power header or leads at J1.

Each row in **Material** counts down the parts allocated to this board
at pickup. Package height determines contact at both ends of the transfer.

| Slot | Part | Count | Tape width / pitch | Package height |
| --- | --- | ---: | --- | ---: |
| 16 | 330 Ω resistor, 0603 | 12 | 8 / 4 mm | 0.5 mm |
| 17 | Amber LED, 0805 | 12 | 8 / 4 mm | 0.7 mm |
| 18 | 1 µF capacitor, 0805 | 6 | 8 / 4 mm | 1.25 mm |
| 19 | AO3400A, SOT-23 | 4 | 8 / 4 mm | 1.1 mm |
| 20 | B5819W, SOD-123 | 4 | 8 / 4 mm | 1.25 mm |
| 21 | TLC555CDR, SOIC-8 | 2 | 12 / 8 mm | 1.75 mm |
| 22 | 680 kΩ resistor, 0603 | 1 | 8 / 4 mm | 0.5 mm |
| 23 | 1 MΩ resistor, 0603 | 1 | 8 / 4 mm | 0.5 mm |

From the initial pose the full job takes about 196 seconds at 1×. The
head parks after 42 placements and all eight counters reach zero. **PCB**
shows the placements. **Run LED test** connects J1 and previews
the two independent blink rates in real time. Each TLC555 drives two
opposite arcs. No firmware is required. **Stop test** returns to the SMT job.

The prototype passed KiCad 10.0.8 ERC, DRC and schematic parity checks.
[ngspice simulations](hardware/pulse-12/SOURCING.md) used TI's timer model
and approximate loads. There has been no physical build or machine trial.
Calibrate your feeders and verify nozzle selection, height and orientation
on the actual parts. The SOIC and SOT-23 meshes sit a quarter turn from
the KiCad footprint frame in their tape pockets. The displayed nozzle
angles account for this.

The real machine has [50 powered feeder positions](https://docs.opulo.io/feeders/1-overview/feeder-overview/).
Each 8 or 12 mm powered feeder occupies one position. Wider 16 or 24 mm
feeders occupy two. The [v4.2 datasheet, page 4](https://cdn.shopify.com/s/files/1/0570/4256/7355/files/Brochure_v4.2.pdf?v=1795030304)
lists up to 110 distinct parts with two build plates, 50 powered feeders
and 20 three-lane strip feeders using 8 mm tape.

The simulator supports 8, 12 and 16 mm tape. Each 16 mm feeder occupies
two adjacent positions on one rail. The slot picker shows both numbers.
It installs one feeder per value and footprint and leaves unused slots empty. Looking from the front, [Opulo numbers the rails](https://docs.opulo.io/feeders/2-install-harness/feeder-blade/)
1–25 from left to right on the front and 50–26 on the rear. The rear rail adds
180° to the part's orientation in the tape. The nozzle compensates for
both the tape orientation and the rail before placement.

## Practice reference operation

Select **Practice**, then **Work**. Choose **Start** to run the whole job or use **Step**
to advance one action at a time. At 1× the default run takes about 56 seconds.

| Step | Expected result | Useful view |
| --- | --- | --- |
| 1–3 | The moving camera visits the three board fiducials. Both tips are empty. | Work |
| 4–5 | N1 picks R1 and N2 picks R2. Twelve resistors remain in the strip. | Nozzles or Strip |
| 6–7 | Each part passes over the up-looking camera. R1 stays horizontal and R2 rotates 90°. | Cameras → Up |
| 8–9 | The two nozzles deposit R1 and R2 on the first pair of footprints. | PCB |
| 10–45 | Six further pairs complete the two seven-segment patterns. | Work or PCB |
| 46 | The head parks at the back left. The strip is empty and 14 resistors remain on the PCB. | PCB |

## Import KiCad placements

With the job stopped, download **Setup → Examples → CSV**, then choose
**Upload CSV or ZIP** and select the file. The example has 12 placements on a
violet board. Its two capacitor values and two resistor values each need
separate reels.

1. Select a row to highlight its placements on the board. Each combination
   of value and footprint has its own row and feeder.
2. Try selecting C2 (100 nF) and choosing slot 22 on the front rail. C2
   moves to 22 and R4 (10 kΩ) moves to 23. The slot menus offer the same
   swaps. **Auto-assign** returns the reels to the suggested slots.
3. Choose **Load board**, then **Feeders** to inspect the tape and reel
   labels. Open **Setup → Edit feeder assignments** and move U1 to slot
   50. The 12 mm feeder moves to the rear rail with its reel. You can
   also change assignments on Pulse 12 or after stopping a partial run.
   Saving keeps placed parts and registration, and resets pickup
   calibration and simulated faults for the new reel layout.
4. Choose **Start**. After assembly, **View feeder assignments** shows
   which reel supplied each part. Select **Pulse 12** to bring back the blue
   board with its previous progress.

For your own board, export front-side SMD positions in millimetres with
the [KiCad CLI](https://docs.kicad.org/master/en/cli/cli.html).

```sh
kicad-cli pcb export pos --side front --format csv --units mm --smd-only --exclude-dnp -o board.csv board.kicad_pcb
```

- Include `Ref,Val,Package,PosX,PosY,Rot,Side` with unique references,
  angles in degrees and at least one top-side placement. The CSV limit
  is 64 KiB. There is no separate placement count limit.
- Each simulated reel supplies every placement of one value and footprint.
  **Auto-assign** reserves adjacent pairs first, then prefers the default
  Pulse slots for single feeders and fills the front rail before the rear.
- Choose a simulated substitute for any unrecognised footprint. The importer
  keeps that choice when you use **Auto-assign**. A single job can use
  up to 50 single feeders. Each rail can take up to 12 wide feeders.
- The importer centres the placement origins on the 90 × 74 mm fixture
  without scaling or mirroring. Rotated packages must fit, clear the three
  fiducials and avoid each other. The workshop generates pads and labels.
  The CSV supplies no board outline, traces or custom package geometry.

| Tape / pitch | Slots | Recognised packages |
| --- | --- | --- |
| 8 / 4 mm | 1 | 0603 and 1206 resistors, 0603, 0805 and 1206 ceramic capacitors, 0603 and 0805 ferrite beads, 0805 LEDs, SOD-323, SOD-123, SOD-123F and SOT-23 |
| 12 / 8 mm | 1 | SOIC-8, VSSOP-10 and 3 × 3 mm WQFN-16 with a 1.6 mm exposed pad |
| 16 / 12 mm | 2 | Panasonic FK aluminium electrolytic, Ø6.3 × 5.8 mm |

Use an `FB` reference for a ferrite bead on a generic R or L footprint.
The FK model loads with its negative stripe facing the sprocket holes.
Saved jobs keep their original package choices. Import the CSV or ZIP
again to use newly recognised footprints. The dimensions, carrier pockets
and simulated nozzles illustrate assembly. Check each supplier's packaging
and machine setup before a physical run.

The tab saves the loaded filename, placements, artwork and assignments
locally. Loading a new file replaces the previous imported job and its history.

### Include Gerber artwork

Download **Setup → Examples → ZIP** and choose **Upload CSV or ZIP**.
The same archive is available under Pulse 12 as **Download KiCad ZIP**.
The preview shows the real Pulse 12 front artwork in green. **Load board**
mounts the routed board as an independent 42-part import. The LED circuit
test belongs to the built-in blue board only.

To try another KiCad project, put one top-side placement CSV, the **Edge.Cuts**
and **F.Cu** plots in a ZIP. Include **F.Mask**, **F.Silkscreen** and decimal
Excellon drill files to show openings, lettering and holes. Use one origin
for every export. For example, run these commands in the board directory
and zip the resulting `job` folder.

```sh
mkdir -p job
kicad-cli pcb export pos --side front --format csv --units mm --smd-only --exclude-dnp --use-drill-file-origin -o job/top.csv board.kicad_pcb
kicad-cli pcb export gerbers --use-drill-file-origin -l F.Cu,F.Mask,F.Silkscreen,Edge.Cuts -o job/ board.kicad_pcb
kicad-cli pcb export drill --drill-origin plot -o job/ board.kicad_pcb
```

- The outline determines the centre. The importer keeps the original spacing,
  orientation, routed cutouts and front-side coordinates. When three usable
  fiducials are missing, the simulator adds separate registration tabs.
- Use one closed board outline up to 90 × 74 mm, up to 512 round drill hits,
  1 MiB of selected plots and an 8 MiB ZIP. The CSV and feeder limits above
  still apply. The loader reads common absolute KiCad Gerbers, including
  rounded rectangles. For unsupported aperture macros try exporting with
  `--disable-aperture-macros`. Without a mask plot, flashed pads are exposed.
- Only front artwork is rendered. Mask colour and finish are illustrative.
  Check pad alignment in the preview before starting, especially if your
  export combines files from different tools.

## Load and teach a powered feeder

1. Choose an empty Pulse 12 or imported board, then **Setup → Teach feeder**.
   Choose a reel. **Mount reel** seats it on the stand and **Thread tape**
   draws the leader into the feeder.
2. Choose **Advance to pocket** to move one pitch, then **Teach pickup**.
   Tap the part centre in the live down camera or jog in 0.05 mm steps.
3. Within 0.15 mm, choose **Test pick**. The assigned nozzle lifts the
   first part. Choose **Return part → Save pickup** to keep the full
   inventory and reuse that point on every pick from this slot.

Untaught slots use the normal preset. Pickup variation is suspended while
teaching. A saved offset contributes to the error seen by the up camera.
**Cancel** restores the reel and starting pose without changing the job.

## Register an empty board

1. With the job stopped and no components placed, choose **Setup → Register
   board**. Try the initial offset of X +1.2 mm, Y −0.8 mm and +1°.
   **Mount board** opens the down camera at the first nominal position.
2. Tap the centre of the gold dot or nudge the camera in 0.05 mm steps.
   Within 0.15 mm, choose **Record F1**. Repeat for **Record F2**. These
   two readings determine the translation and rotation.
3. Centre the last dot and choose **Check F3**. The independent check must
   be within 0.20 mm. Compare the first part's error before and after
   correction. Choose **Retry** if needed, then **Apply registration**.
   Run the job to see the nozzles follow the corrected positions.

The fixture accepts shifts of up to ±2 mm per axis and rotations of ±2°.
The simulator also checks the measured correction against the mounted pose.
**Cancel** restores the previous setup. **Register board → Automatic**
returns to nominal alignment. Applying a registration clears that board's
undo history.

## Rehearse a feeder fault

On a fresh **Pulse 12**, open **Material → Simulate a feeder fault**, choose slot 18
and set **Next pick** to **Empty pocket**. Press **Start**. N1 holds U1
while the job pauses above the empty C1 pocket. Choose **Inspect**, then
**Advance tape**. The feeder skips 4 mm, N2 picks C1 and the job pauses
with both parts held. **Resume** continues the job.

Try **Missed pickup** to stop at contact. **Retry pick** lifts the nozzle and
retries the same pocket. To simulate a wrong reel, choose a different
**Loaded reel** before starting. **Load correct reel** resolves the mismatch
before pickup. **Restore slot** clears a flagged slot while stopped. These
exercises also work with the powered feeders used by an imported board.

## Inspect a completed board

Choose **Inspect board** after the last placement. Stop the LED test first
if it is active. **Scan all** moves the down camera to each component at
1×. Select any reference in **Results** to revisit it. The dashed outline
shows the expected package. On LEDs, the triangle points at the stripe.

Turn on **Practice defects** to introduce a missing, displaced or rotated
part and a reversed LED where the layout permits. Use **Next issue** and
**Rework** to replace or reposition a flagged part and check it again.
The simulated check compares the visible part with its mounted pad and
flags centre errors over 0.30 mm or rotation errors over 5°. These values
are illustrative. **Finish** discards the exercise. Inventory, placement
history and the completed assembly remain intact.

## Running and resetting a job

The gantry motors, nozzle strokes, vacuum and powered feeders make sounds
based on the current move and tape travel. Listen at 1× to hear individual
clicks. Both job pause and workshop pause silence the machine.
**Machine sound** in the top bar remembers your mute setting across machines.

Click a station to inspect it, or click the head to follow both tips.
In **Axes**, X and Y track the down camera. Drag the idle head, slide a
vertical travel control or edit a coordinate. Choose **0.1 mm**, **1 mm**
or **10 mm** and use − or + to jog. **Park** moves the head clear.
Choose **Map** in **Job** to follow open, held and placed parts through
the run. Select the diagram to open the PCB view.

**Pause** holds the job. **Step** finishes the current action and waits.
**Space** holds the workshop clock independently. Leaving and reopening
the workshop in the same tab restores a job paused, including the parts
on the nozzles. Older single-board saves reopen on Practice with an
empty Pulse 12. Older Pulse jobs resume at the equivalent stage on the
new feeders. **Stop** rewinds the feed for any held parts and returns
them to their pockets. Starting again checks the fiducials and skips
populated sites. **Reset machine** also restores the starting pose and speed.
**New board** or **Reset material** exchanges the selected board and refills
its feeders. Finish or stop a job to switch boards. Each keeps its own
progress and **Undo** history for placement runs and material resets.
Undoing a run also restores the previous reel assignments, skipped
pockets and any faults you had selected.

## Geometry and coordinates

The [v4.2 identification guide](https://docs.opulo.io/openpnp/identify-lumenpnp-setup/)
distinguishes the left-side camera, shared fiducial mount and calibration
disc storage. The [product photos](https://www.opulo.io/products/lumenpnp),
[frame assembly](https://docs.opulo.io/semi-assembly-4-0/frame/) and
[electronics installation](https://docs.opulo.io/semi-assembly-4-0/electronics/)
guide the silhouette, finishes, belts, cable routing and controller.

- The [Opulo datasheet, page 4](https://cdn.shopify.com/s/files/1/0570/4256/7355/files/Brochure_v4.2.pdf?v=1795030304)
  specifies a 765 × 710 × 270 mm machine envelope. The modelled machine
  spans approximately 726 × 676 × 265 mm before adding the reel stand.
  The stand adds about 240 mm of depth.
- The [v4.2.0 assembly](https://github.com/opulo-inc/lumenpnp/blob/v4.2.0/src/assembly.FCStd)
  and [bill of materials](https://github.com/opulo-inc/lumenpnp/blob/v4.2.0/bom.json)
  inform the 600 mm V-slot extrusions and 525, 550 and 100 mm X, Y and Z guides.
  The 600 × 120 mm staging plate and two 600 × 75 mm build plates are 3 mm
  thick. The staggered mounting grid and 25 contacts per bank are modelled.
  Printed parts, fasteners, wiring, belt paths and optics are approximate.
- [Opulo's machine profile](https://github.com/opulo-inc/lumenpnp/blob/v4.2.0/openpnp/machine.xml)
  supplies nominal dimensions in mm. The downward camera travels from
  X 0 to 433 and Y 0 to 487. X increases rightwards, Y rearwards.
  The N1 and N2 offsets are (−23.544, −65.188) and (+23.922, −64.393).
  The fixed camera is at (38.376, 154.632) and park is (42.328, 411.916).
  The tip heights sum to 63 mm. The model assumes matched effective tip
  lengths and omits per-tip corrections such as the profile's 0.9 mm Z offset.
- [layout.js](simulation/layout.js) converts machine (X, Y, Z) to workshop
  (X − 218, Z + 54, 230 − Y) in mm before conversion to glTF metres.
  The model starts at (274, 370) to keep the board visible. The deck sits
  at machine Z 8. The board surface is 10 mm above it, following the
  [mounting guide](https://docs.opulo.io/guides/design-for-lumenpnp/).
  The strip pocket floor at Z 20 and the 70 × 46 mm board layout are
  illustrative. Each resistor measures 1.6 × 0.8 × 0.5 mm.

## Process limits

Pulse follows Opulo's [tape path](https://docs.opulo.io/feeders/6-loading-tape/loading-tape/)
and uses a [fixed pick position](https://docs.opulo.io/feeders/7-setting-pick-position/setting-pick-position/)
in each slot. The simulated windows use a 15.6 mm spacing and nominal
Y coordinates of 36 and 420 mm so both nozzles can reach every pocket.
The 7-inch reels sit on illustrative tabletop stands that span the occupied
slots on each rail. Opulo's [holder](https://www.opulo.io/products/reel-holder)
mounts beneath the machine. The drive wheel advances one pitch over
0.55 seconds after the tip lifts. The animated supply, peel gears and reel
use that same travel distance. Winding radius stays at 62 mm over these
short runs. Film tension, slack, motor control and waste collection are
omitted. The open windows are enlarged for inspection.

Practice follows Opulo's [board](https://docs.opulo.io/openpnp/v4-2/validation/board-validation/),
[strip feeder](https://docs.opulo.io/openpnp/v4-2/validation/feeder-validation/)
and [job validation](https://docs.opulo.io/openpnp/v4-2/validation/job-validation/)
workflow. N1 carries an N08 tip and N2 an N045. The fixed practice strip
presents successive pockets 4 mm apart towards the operator. The simulator
uses known site coordinates and assumes adhesive holds each placement.
Feeder faults occur only when selected. The registration tolerances,
fault detection and recovery timing are illustrative.
There is no image processing, vacuum sensing, collision solver, soldering
or live circuit solver. The light preview uses nominal RC periods. Motion timing and instantaneous
manual positioning are illustrative. Do not use the simulation for calibration.

## Editing and checks

With Node 24 and the root dependencies installed, run the following from the
repository root. The model command uses the shared model kit, gltfpack and Chrome.

```sh
npm run model -- lumenpnp
npm run test:machine -- lumenpnp
npm run dev
```

Edit [frame.mjs](geometry/frame.mjs) for stationary hardware,
[model.mjs](geometry/model.mjs) for the moving assembly and
[work.mjs](geometry/work.mjs) for the practice fixture and optics.
[pulse.mjs](geometry/pulse.mjs) builds the second board and its components.
[feeders.mjs](geometry/feeders.mjs) and [reels.mjs](geometry/reels.mjs) build
the powered bank and supply rack. [kicad.mjs](geometry/kicad.mjs) reads
the checked-in KiCad 10 board during model generation. It uses the routed
segments, vias, pad dimensions, drills and front legend. The mask, text
orientation, pad corner rounding and package shapes are simplified.
The underside ground fill is covered by the simulated mask.
[layout.js](simulation/layout.js) and [pulse.js](simulation/pulse.js)
drive the geometry and [job.js](simulation/job.js). The optical projection
is in [vision.js](simulation/vision.js). [import.js](simulation/import.js)
validates placements and [custom-board.js](simulation/custom-board.js)
renders the imported layout. [artwork.js](simulation/artwork.js) reads
the plot layers. [teaching.js](simulation/teaching.js), [alignment.js](simulation/alignment.js)
and [inspection.js](simulation/inspection.js) model pickup calibration,
correction and final checks. [registration.js](simulation/registration.js)
fits measured marks and [recovery.js](simulation/recovery.js) handles
interrupted picks.
Re-export the placement files and [front plots](hardware/pulse-12/README.md#artwork-for-the-simulator), update the built-in pick sequence and
rebuild the assets after layout changes. Keep the PCB linked to its
schematic and rerun the [board checks](hardware/pulse-12/README.md#regenerate-the-outputs). [Browser checks](checks/browser.mjs)
are discovered by `npm run validate`.

## Credits and permissions

Workshop reconstruction by arnavgupta with Codex assistance. Opulo designed
the LumenPnP. See [sources.json](sources.json) for the dimensional references.
The meshes, poster, circuit and examples are original to this workshop.
The [Pulse 12 hardware terms](hardware/pulse-12/LICENSE.md) cover the build
files and credit the standard KiCad libraries. External 3D models, photographs,
vendor SPICE models and machine configuration files are excluded.
Original software follows the repository [MIT licence](../../LICENSE.md).
The generated assets and sample layouts are provided for the Useful Arts
workshop under the separate [asset notice](../../NOTICE.md).
