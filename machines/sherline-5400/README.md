# Sherline 5400

## Tools

Click the wooden block or **Tools** to see the six sockets. The Ø1, 2, 3,
4, 5 and 8 mm cutters share a 64 mm tip offset from the spindle nose. The
collet starts empty. Clicking a cutter stops the drive and feed, retracts Z
and swaps the same mesh between the rack and the collet. Click the fitted
tool or its socket to put it back. **Tool** also offers a Ø6 mm end mill,
a ball nose and a V-bit. **Reset machine** empties the collet and preserves cuts.
Manual and CNC modes use the same rack.

For a manual pass, fit a cutter and choose **Sample cut** in **Run**.
**Space** freezes the whole simulation, including spindle motion.
**Stop pass** ends the sample. See [workshop controls](../../docs/simulation-api.md#workshop-controls).

Click any step clamp to release all four, or loosen the slider in Setup.
Once the straps stop moving, drag the blank across the table or slide an
individual clamp along its T-slot. The block can push loose studs aside.
Tightening seats any out-of-reach toes on the block. The displayed blank
centre is relative to the table. Moving the stock keeps the work zero and
past cuts. Manual tool contact, CNC checks and cutout release use the new
positions. **Reset machine** centres the setup again.

## Sherline 5400 CNC variant

The reference is Sherline's [8540 system and 3D IGS file](https://www.sherline.com/product/8540/),
its [exploded drawing](https://sherline.com/wp-content/uploads/2016/01/8540_exp_2017.pdf)
and the [67127 stepper drawing](https://www.sherline.com/wp-content/uploads/2018/12/steps_spec.pdf).
[stepper.js](../../engine/mechanics/stepper.js) builds the visible hardware on demand.
The mounting face is `inset` mm behind the manual wheel pivot. The local +Y
axis points out along the screw. The taper and flange occupy 45.08 mm, with
the 2-inch wheel face 123.82 mm from the mounting face. X rides on the table.
Y and Z stay on the base. Cable paths and feed rates are illustrative.

`Machine.setCnc` stops motion and keeps the stock, coordinates and zeroes.
Each 1.27 mm revolution spans 200 full steps or 50 manual divisions. The same
integer position drives the slide and wheel in both variants. Use `jog` for
increments, `command` for a destination in machine coordinates, and `move`
for direct drags. Manual mode retains the short sample pass.

### CNC programs

Choose **CNC**, select the **2 mm end mill** in **Tool** or from the rack,
then **Run G-code** in **Run**. On the default blank, Smiley.nc engraves a face and
beaded rim, bores a hanging hole and cuts out a 44 mm medallion in seven
2 mm passes. The final pass follows the loaded blank's thickness. When
the piece separates, the simulator stops and parks the tool 58 mm above
the stock to leave room for lifting the piece out. Choose
**Inspect part** to rotate it, or **Parts** to view it again later.

The [USB drive](../../engine/mechanics/cnc-drive.js) starts inserted in the upper
blue port. Choose **Controller** and tap **Files** on the display to browse
Smiley.nc, Compass.nc and any imported programs. Tap a filename to select it
or use the USB selector under **Job**. Selection leaves the cutter in place
and waits for **Run G-code**. Both examples suit the 2 mm end mill.

Use **+ Add** on the display or **Upload** under **Job** to add
one or more local files up to 4 MiB each. The first new file becomes the
selection. Use the page arrows or scroll over the list to see more files.
Click the stick to eject it. Click the loose stick beside the controller or
the empty socket to reconnect. Ejection and selection are locked during a
job, including while paused. The drive remembers its contents and selection
across reconnection and manual mode. Reloading the page restores the examples.

Choose **Preview** to see the numbered source and the path from above.
Green shows cutting moves, dashed lines show travel and a cross marks
work zero. **Clear chips** reveals the engraving.

All files use the [same interpreter](../../engine/processes/gcode.js) and the fitted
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
In **Run**, **Pause** keeps the current segment and stops the spindle.
**Stop** cancels the job. Finish or stop the program before using **Undo**
or **Reset material**. One undo reverses the program's material removal.

The custom [controller](../../engine/mechanics/controller.js) uses the
[Pi 5 mechanical drawing](https://pip-assets.raspberrypi.com/categories/892-raspberry-pi-5/documents/RP-008347-DS-1-raspberry-pi-5-mechanical-drawing.pdf)
for the board envelope. The printed case exposes only the two USB stacks.
Click the case to zoom in. The dials follow X, Y and Z from left to right.
Dragging requests a motor position and scrolling jogs the selected increment.
The screen and sidebar share the same units, zeroes and position formatting.

[Wiring](../../engine/rendering/wiring.js) connects each motor outlet to a rear DIN
socket. Define the socket offset, route in base coordinates and optional
service loop length in mm for each axis. The moving table changes the shape of
the X loop. The housing and electronics are illustrative, with no controller
firmware or electrical simulation.
