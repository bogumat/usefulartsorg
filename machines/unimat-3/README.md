# Unimat 3

The [model generator](geometry/model.mjs) builds the same lathe for
the turntable and the cabinet. The [reconstruction notes](geometry/README.md)
cover the dimensional references, label artwork and rebuild procedure.

Use `twoSpeedSpindle` for a centre-off motor with paired belt speeds. Each
belt supplies `name`, `slow` and `fast` spindle RPM. The Unimat pairs are from
the Austrian headstock plate. Its rocker uses the local hit point
to select I (Slow), 0 (Off) or II (Fast). The panel and model both call
`Machine.setPower`. Switching speeds keeps the current pass intact. Use
the rocker in **Tool** or on the motor to start or stop the spindle.
Change the belt only after the spindle comes to rest.

Choose **Sample cut** in **Run** to try a pass. **Space** freezes and
resumes the simulation at the current spindle speed. **Stop pass** ends
the sample. **Cabinet** changes the assembly and this tab remembers the
choice across camera presets and reloads. See [workshop controls](../../docs/simulation-api.md#workshop-controls).

The tool post swivels about its inboard screw. Unbolt it, drag the holder
or set **Tool post °** in Setup and tighten it again. The simulator allows
±30° and withdraws X for clearance before rotation. The two screws on the
other side turn with the block. [Tool post geometry](../../engine/processes/turning/tool-post.js)
transforms the actual insert outline about this pivot. The lowest edge at
each axial station determines both stopped contact and powered removal.
The angle changes the tip position relative to the original X and Z datums.

The Unimat tailstock uses `ClampedSlide`. Its position measures from the chuck
face to the retracted quill in mm. Q extends the quill independently, so the
actual gap to an uncut bar is `position - Q - tool reach - bar length`. Unbolt the base,
drag the body or enter the position, then tighten to enable the spindle.
**Reset machine** returns the assembly to its original clamped position.

The slide's optional `socket` defines a mount, a rack, a feed axis and
accessories. [attachments.js](../../engine/processes/turning/attachments.js) moves the original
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
[tool-rack.js](../../engine/processes/turning/tool-rack.js) moves the same meshes between
rack and mounts. The insert outline and the swept cut use the same
`profile(distance, radius)` in [turning.js](../../engine/processes/turning/turning.js).
A profile gives radial setback in mm at an axial distance from the centre
of the tool. A concave edge also needs the minimum at both ends of a sweep.

For other slides, define `minimum` for the slide's closest approach and
`axisMax` for motion of adjacent axes towards it. Use the same dimensions for
both directions. `blankMinimum` checks clearance before a new blank replaces
the current one. The Unimat clearances are estimates from the 3D model.

## Dial indicator

Select Gauge or click the Unimat stand to bring the ball tip onto the bar.
Drag the dial horizontally to scan at a fixed height and vertically to set
preload. Drag the upper arm to move both ways or slide the collar on the
post. Click the face to zero. Lift and Touch preserve the arm height when
the new surface is in range. Park returns the stand to the cabinet.

[indicator.js](../../engine/processes/turning/indicator.js) finds where the spherical tip
first touches the sampled outer profile. The 2.1 mm radius can bridge
narrow grooves. The main hand reads 0.01 mm per division relative to zero.
The small hand shows total plunger travel. With the stand height fixed,
ΔR gives radial change and Ø estimates diameter from the spindle centreline.
The stock is concentric, so there is no simulated runout.
[indicator-mesh.js](../../engine/processes/turning/indicator-mesh.js) positions the elbow
using two fixed arm lengths and drives the plunger and hands from the same
measurement.
