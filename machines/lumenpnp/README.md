# Opulo LumenPnP v4.2

This simulated workshop machine assembles a two-digit practice pattern from
14 surface-mount resistors. Its starting point is a homed, calibrated head,
a clamped board with adhesive and a loaded strip. It runs entirely in the
browser. No OpenPnP installation or connection to a machine is needed.

## Reference operation

Open [the local workshop](http://127.0.0.1:8000/machine.html?id=lumenpnp)
and select **Work**. Choose **Start** to run the whole job or use **Step**
to advance one action at a time. At 1× the default run takes about 56 seconds.

| Step | Expected result | Useful view |
| --- | --- | --- |
| 1–3 | The moving camera visits the three board fiducials. Both tips are empty. | Work |
| 4–5 | N1 picks R1 and N2 picks R2. Twelve resistors remain in the strip. | Nozzles or Strip |
| 6–7 | Each part passes over the up-looking camera. R1 stays horizontal and R2 rotates 90°. | Vision |
| 8–9 | The two nozzles deposit R1 and R2 on the first pair of footprints. | PCB |
| 10–45 | Six further pairs complete the two seven-segment patterns. | Work or PCB |
| 46 | The head parks at the back left. The strip is empty and 14 resistors remain on the PCB. | PCB |

Click a station to inspect it, or click the head to follow both tips.
Drag the idle head or change the XY readouts. Jog buttons move 10 mm.
The diagram in **Job** enlarges the footprints and shows where the next
parts belong. Select it to open the board view.

**Pause** holds the job. **Step** finishes the current action and waits.
**Space** holds the workshop clock independently. Leaving and reopening
the workshop in the same tab restores a job paused, including the parts
on the nozzles. **Stop** returns any unplaced parts to the strip. Starting
again checks the fiducials and skips populated sites. **Reset machine**
also restores the starting pose and speed. **New board** or **Reset
material** exchanges the board and refills the strip. After a job ends,
**Undo** reverses a run that placed parts or a material reset.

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

The example follows Opulo's [board](https://docs.opulo.io/openpnp/v4-2/validation/board-validation/),
[strip feeder](https://docs.opulo.io/openpnp/v4-2/validation/feeder-validation/)
and [job validation](https://docs.opulo.io/openpnp/v4-2/validation/job-validation/)
workflow. N1 carries an N08 tip and N2 an N045. The fixed 8 mm strip presents
successive pockets 4 mm apart towards the operator. The job uses an original
layout and assumes all sites are known, all picks succeed and adhesive holds
each placement. It illustrates camera alignment with motion and illumination.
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
[work.mjs](geometry/work.mjs) for the fixture and optics. Placement data in
[layout.js](simulation/layout.js) drives both the model and [job.js](simulation/job.js).
Rebuild the assets after changing dimensions. [Browser checks](checks/browser.mjs)
are discovered by `npm run validate`.

## Credits and permissions

Workshop reconstruction by arnavgupta with Codex assistance. Opulo designed
the LumenPnP. See [sources.json](sources.json) for the dimensional references.
All meshes, the poster and the practice layout are generated here. No external
CAD meshes, photographs, OpenPnP configuration or factory job are distributed.
Original software follows the repository [MIT licence](../../LICENSE.md).
The generated assets and sample layout are provided for the Useful Arts
workshop under the separate [asset notice](../../NOTICE.md).
