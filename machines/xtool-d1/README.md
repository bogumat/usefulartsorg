# xTool D1 with 40 W diode module

[The D1 upgrade FAQ](https://support.xtool.com/article/85) describes the
replacement X gantry, controller and absence of automatic homing. The model
uses a manual datum at the rear left. The [module specifications](https://www.xtool.eu/fi/products/xtool-d1-pro-40w-laser-module)
give a 430 × 348 mm work area, a 0.10 × 0.15 mm spot and a 400 mm/s speed limit.

The [parametric model](geometry/model.mjs) reconstructs the grey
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
are estimates from photographs. The [cable routes](simulation/routes.js)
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

Choose one of nine design origins in **Setup** and select the design
under **Job**. In **Run**, **Frame** follows the bounding box and
**Start** shifts the beam onto the selected position.
The head returns to its starting pose, then clears the work to the rear
after a successful through-cut. Use **Re-centre** to aim again. [Press the button](https://support.xtool.com/article/901)
to pause or resume, or hold to stop. The [indicator](https://support.xtool.com/article/976)
models a machine with Wi-Fi unconfigured. Stopping preserves the strokes
and holds the current position. **Inspect** in **Output** lifts the work
towards the camera and holds the simulation until you return. Further
jobs can be layered over the same piece.
Drag a released part directly from its opening or click to inspect or
delete it. **Take piece** transfers a whole engraved blank to the bench.
The honeycomb retains its individual walls for rendering, picking and light
projection. Physics uses one 500 mm square support at 22 mm, including
beneath pieces smaller than a cell.

Drag stock anywhere on the honeycomb, including during a simulated pass.
When the centre is clear, **Add blank** puts a matching piece in the nearest
available space. Drag a sheet or choose its number to select it. **Re-centre**
aims at that sheet. **Reset stock** and material changes replace only that
sheet. All pieces share the same head height, set for the tallest blank.

**Space** freezes or resumes the [simulation](../../docs/simulation-api.md#workshop-controls).
The front button pauses or resumes the laser job independently.
**Reset machine** folds the focus arm and keeps the marks. **Reset material**
replaces the selected sheet. Finish or stop a job before replacing
stock or using **Undo**. Undo keeps the last eight material changes in
memory until you leave the workshop. One step reverses an entire job across
all affected sheets, even if they moved. Adding, removing or replacing a
blank and moving a piece to the bench each count as a separate step.

[laser-paths.js](../../engine/processes/laser/laser-paths.js) generates timed polylines
in bed coordinates. Each sheet records changes of position against job time
so the texture can replay the beam path relative to the moving material.
Moving paused stock leaves a gap. Only stationary, completely traced edges count towards part separation.
Repeated passes deepen matching grooves. Built-in examples cut a circular
perimeter. The **Preset** button restores simulation settings for the
selected thickness, focus and air assist. Manual changes are retained when
switching modes. **Both** shares the cutting focus for engraving and cutting.

## Local jobs

**Job → Upload** reads files locally up to 1 MiB. **Preview** shows the
design, stock, work origin and estimated duration. Paths outside the travel
envelope are clipped. **Frame** traces design bounds for vector jobs.

- **SVG and DXF** retain physical scale. SVG uses vector geometry, including
  compound paths, physical lengths and transforms. Convert text to paths.
  Raster images, stylesheets, masks and linked artwork are unsupported.
  ASCII DXF supports planar lines, arcs, circles and polylines. Use mm for
  unitless drawings. Engrave traces the lines, Cut follows the uploaded
  outlines, and Both engraves the design within a circular cut.
- **Laser G-code** uses a
  [simulated TF card](https://support.xtool.com/article/79). Load a .gc,
  .gcode or .nc job, insert the card, and use Start or the front button.
  There is one offline job per card. Click the card or its slot to move it.
  Card placement below the USB socket is approximate. Offline jobs use
  Preview instead of hardware framing. The reader maps powered XY strokes
  to the chosen origin, flips Cartesian Y into bed coordinates and uses
  commanded feed and power (S1000 is full scale). It handles straight
  moves and XY arcs. Rapid moves become unpowered travel. M4 acceleration
  compensation, raster processing, Z motion and powered dwell are outside
  this model. Files stay in the browser and never drive physical hardware.

Only simple, fully enclosed, isolated contours detach. Open, intersecting,
nested or clipped outlines can leave marks without releasing a part.
Overlapping bounding boxes are treated conservatively. The contour solver
handles up to 2,048 edges per loop with a 0.25 mm kerf. Detailed pieces keep
their drawn outline while the physics solver uses a bounded set of convex
prisms. Cut parts and their holes undo with the exposure that made them.

[mechanics.js](simulation/mechanics.js) stores depth calibration per material.
The model uses a logarithmic response to accumulated line energy, with a
coefficient interpolated between the measured speeds. Power, focus and air
assist modulate this estimate. It is capped at the stock thickness and at
the material limit. The following observations are for simulation calibration only.

| Stock | Reference observations | Model limit |
| --- | --- | --- |
| Pine | [xTool](https://support.xtool.com/article/776) reports 17 mm in 2.5 passes at 300 mm/min and 4.5 at 600. [MellowPine](https://mellowpine.com/40w-laser-module-xtool-d1-pro-review/) reports 10 mm in four at 700. | 40 mm |
| Poplar plywood | [xTool](https://support.xtool.com/article/776) reports 18 mm in six passes at 300 mm/min. | 18 mm |
| Cork | [IKEA HEAT](https://www.ikea.com/gb/en/p/heat-pot-stand-cork-87077700/) is 190 mm across. Nominal 10 mm thickness is inferred from the three-pack. A [thin cork report](https://www.reddit.com/r/xToolD1/comments/18caelb/) gives 1.5 mm in three passes at 30 mm/s and 80% power. The model assumes the 20 W unit discussed in that thread and scales by optical energy. | 10 mm, extrapolated |

[stock.js](simulation/stock.js) textures both faces and the
edges. Engraving uses a bump texture and a permanent scorch pattern. A moving
kerf floor models partial and through cuts. Surface heat is relative to the
simulation preset. Excess heat widens and darkens the scorch, increases smoke
and leaves short-lived embers. These visual effects and the focus and airflow
coefficients are illustrative. No ignition threshold or real machine setting
can be inferred from them.

To rebuild the shared GLB from the repository root, use the following commands.

```sh
node machines/xtool-d1/geometry/model.mjs /tmp/xtool-d1.glb
npx gltfpack@1.3.0 -i /tmp/xtool-d1.glb -o machines/xtool-d1/assets/model.glb -kn -km -cc -ce ext -vp 16
npm run build
npm test
```
