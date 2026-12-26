# Opulo LumenPnP v4.2

Two taped boards start clamped under a homed and calibrated head. Select
**Practice** for a two-digit pattern of 14 identical resistors or **Pulse 12**
for a 40-part LED ring. Both jobs run entirely in the browser. No OpenPnP
installation or connection to a machine is needed.

## Inspect a part through the lens

In [the local workshop](http://127.0.0.1:8000/machine.html?id=lumenpnp)
choose **Pulse 12**, **Up camera**, then **Next alignment**. The job
checks three fiducials, picks U1 and C1, moves U1 over the lens and
pauses after turning it 90°. Look for four leads on each side of the
driver. Choose **Next alignment** again to see C1 on the other nozzle.
Try 4× to inspect its metal ends. **Resume** runs continuously.

**Up camera** renders the underside of the moving head and held parts from
the fixed lens. The field is clear when the head is elsewhere. **Vision**
shows the lens from the side. The crosshair marks the optical axis and
the red box follows the centred package's nominal outline. The simulated
perspective lens has a field of 18 mm across the shorter image dimension
at 20 mm distance and 1×. Magnification and lighting are illustrative.

## Pulse 12

The blue 90 × 74 mm board uses six independent strips. Select **Strip**
to see the loaded pockets. Each lane in **Material** counts down at pickup.
The height of each package determines the contact position at both ends
of the transfer.

| Lane | Part | Count | Tape width / pitch | Package height |
| --- | --- | ---: | --- | ---: |
| 01 | 330 Ω resistor, 0603 | 12 | 8 / 4 mm | 0.5 mm |
| 02 | Amber LED, 0805 | 12 | 8 / 4 mm | 0.8 mm |
| 03 | 100 nF capacitor, 0805 | 6 | 8 / 4 mm | 1.1 mm |
| 04 | FET, SOT-23 | 4 | 8 / 4 mm | 1.1 mm |
| 05 | Diode, SOD-123 | 4 | 8 / 4 mm | 1.25 mm |
| 06 | Driver, SOIC-8 | 2 | 12 / 8 mm | 1.75 mm |

From the initial pose the full job takes about 168 seconds at 1×. The
head parks after 40 placements and all six strips are empty. **PCB**
shows the assembled board. The circuit, traces, dimensions and tip
assignments are illustrative and have no electrical validation.

The real machine has [50 powered feeder positions](https://docs.opulo.io/feeders/1-overview/feeder-overview/).
Each 8 or 12 mm powered feeder occupies one position. Wider 16 or 24 mm
feeders occupy two. The [v4.2 datasheet, page 4](https://cdn.shopify.com/s/files/1/0570/4256/7355/files/Brochure_v4.2.pdf?v=1795030304)
lists up to 110 distinct parts with two build plates, 50 powered feeders
and 20 three-lane strip feeders using 8 mm tape.

## Practice reference operation

Select **Practice**, then **Work**. Choose **Start** to run the whole job or use **Step**
to advance one action at a time. At 1× the default run takes about 56 seconds.

| Step | Expected result | Useful view |
| --- | --- | --- |
| 1–3 | The moving camera visits the three board fiducials. Both tips are empty. | Work |
| 4–5 | N1 picks R1 and N2 picks R2. Twelve resistors remain in the strip. | Nozzles or Strip |
| 6–7 | Each part passes over the up-looking camera. R1 stays horizontal and R2 rotates 90°. | Up camera |
| 8–9 | The two nozzles deposit R1 and R2 on the first pair of footprints. | PCB |
| 10–45 | Six further pairs complete the two seven-segment patterns. | Work or PCB |
| 46 | The head parks at the back left. The strip is empty and 14 resistors remain on the PCB. | PCB |

## Operating either board

Click a station to inspect it, or click the head to follow both tips.
Drag the idle head or change the XY readouts. Jog buttons move 10 mm.
The diagram in **Job** enlarges the footprints and shows where the next
parts belong. Select it to open the board view.

**Pause** holds the job. **Step** finishes the current action and waits.
**Space** holds the workshop clock independently. Leaving and reopening
the workshop in the same tab restores a job paused, including the parts
on the nozzles. Older single-board saves reopen on Practice with an
empty Pulse 12. **Stop** returns unplaced parts to their strips. Starting
again checks the fiducials and skips populated sites. **Reset machine**
also restores the starting pose and speed. **New board** or **Reset
material** exchanges the selected board and refills its strips. Finish or
stop a job to switch boards. Each keeps its own progress and **Undo**
history for placement runs and material resets.

## Geometry and coordinates

The [v4.2 identification guide](https://docs.opulo.io/openpnp/identify-lumenpnp-setup/)
distinguishes the left-side camera, shared fiducial mount and calibration
disc storage. The [product photos](https://www.opulo.io/products/lumenpnp),
[frame assembly](https://docs.opulo.io/semi-assembly-4-0/frame/) and
[electronics installation](https://docs.opulo.io/semi-assembly-4-0/electronics/)
guide the silhouette, finishes, belts, cable routing and controller.

- The [Opulo datasheet, page 4](https://cdn.shopify.com/s/files/1/0570/4256/7355/files/Brochure_v4.2.pdf?v=1795030304)
  specifies a 765 × 710 × 270 mm machine envelope. The static mesh spans
  approximately 726 × 676 × 265 mm in the initial pose. Allowances for
  external connections, hardware details and cable routing vary.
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

Practice follows Opulo's [board](https://docs.opulo.io/openpnp/v4-2/validation/board-validation/),
[strip feeder](https://docs.opulo.io/openpnp/v4-2/validation/feeder-validation/)
and [job validation](https://docs.opulo.io/openpnp/v4-2/validation/job-validation/)
workflow. N1 carries an N08 tip and N2 an N045. The fixed practice strip
presents successive pockets 4 mm apart towards the operator. Both jobs
assume all sites are known, all picks succeed and adhesive holds each placement.
There is no image processing, vacuum sensing, collision solver, powered
feeding, soldering or electrical simulation. Motion timing and instantaneous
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
[pulse.mjs](geometry/pulse.mjs) builds the second board, its components
and feeder bank. [layout.js](simulation/layout.js) and [pulse.js](simulation/pulse.js)
drive the geometry and [job.js](simulation/job.js). The optical projection
is in [vision.js](simulation/vision.js).
Rebuild the assets after changing dimensions. [Browser checks](checks/browser.mjs)
are discovered by `npm run validate`.

## Credits and permissions

Workshop reconstruction by arnavgupta with Codex assistance. Opulo designed
the LumenPnP. See [sources.json](sources.json) for the dimensional references.
All meshes, the poster and both layouts are generated here. No external
CAD meshes, photographs, OpenPnP configuration or factory job are distributed.
Original software follows the repository [MIT licence](../../LICENSE.md).
The generated assets and sample layouts are provided for the Useful Arts
workshop under the separate [asset notice](../../NOTICE.md).
