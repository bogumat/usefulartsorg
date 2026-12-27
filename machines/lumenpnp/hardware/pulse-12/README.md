# Pulse 12 · Rev B

A 90 × 74 mm, two-layer, 5 V LED board for a LumenPnP. The twelve amber LEDs
form four arcs. Two free-running CMOS timers light opposite arcs together
at different rates. The patterns drift in and out of phase. There is no
firmware or external controller.

**Prototype.** Checked in KiCad 10.0.8 and simulated in ngspice. No board
has been fabricated or tested on a physical machine. Build one first.
See [parts, orientation and modelling assumptions](SOURCING.md).

## Start here

1. Open `pulse-12.kicad_pro` in KiCad 10. Review the schematic and PCB.
   Use the standard KiCad libraries for editing and 3D package previews.
   The schematic and PCB contain the symbols and pad geometry.
2. Inspect [BOM.csv](BOM.csv). Eight feeders supply **42 top-side
   placements**, including both 0603 timing resistors. Only the J1 power
   header needs hand assembly.
3. Fabricate the board and a front paste stencil. Use 1.6 mm FR-4, two
   copper layers, 1 oz copper and plated drills. Blue mask, white legend
   and ENIG match the workshop. The back is a ground plane with four gate
   routes and a supply link. The 0.35 mm via drills are tented. There is
   no paste on the fiducials or header.
4. Use `pulse-12-top.pos` in [OpenPnP's KiCad importer](https://github.com/openpnp/openpnp/wiki/Importing-Centroid-Data#kicad).
   The matching `pulse-12-top.csv` lets you inspect the coordinates and
   rotations in a spreadsheet. Import the placements only once.
5. Reflow and inspect the SMT parts, then hand-solder J1 or solder two
   power leads directly to its pads.

## Artwork for the simulator

Open this complete ZIP with **Setup → Upload CSV or ZIP** in the workshop.
The front copper, mask, silkscreen, outline and drill plots illustrate the
placement job. **For fabrication, export the full manufacturing set from
the KiCad PCB**, including both sides and the required paste layers.

To update the example plots from this directory, use the same auxiliary
origin as `pulse-12-top.csv`.

```sh
kicad-cli pcb export gerbers --use-drill-file-origin -l F.Cu,F.Mask,F.Silkscreen,Edge.Cuts -o ./ pulse-12.kicad_pcb
kicad-cli pcb export drill --drill-origin plot -o ./ pulse-12.kicad_pcb
```

## OpenPnP setup

Use a calibrated, homed machine. Secure the bare PCB level and clear the
nozzle path. Follow [Opulo's job setup guide](https://docs.opulo.io/openpnp/v4-2/validation/job-validation/)
and [feeder guidance](SOURCING.md). The files contain placement data only.
Heights, nozzle offsets, feeder locations and camera calibration belong
to your machine.

- Set board dimensions to 90 × 74 mm. Coordinates are in mm on the top
  side, with positive X right and positive Y up. The [board origin](https://github.com/openpnp/openpnp/wiki/Board-Locations)
  is the lower-left corner of the **bounding rectangle**. The actual corners
  have 3 mm chamfers. Use fiducials for registration.
- Create the three 1 mm round fiducials as fiducials in OpenPnP, separate
  from the 42 placements. Each has a 3 mm mask opening. FID1 is at (6, 6),
  FID2 at (84, 6) and FID3 at (6, 68). Check the third after locating the first two.
- Check that U1 is at (39, 37) with KiCad rotation 180°, U2 at (51, 37)
  at 0°, and LED1 at (45, 63) at 0°. Check pin 1, diode bands and LED
  cathodes in the PCB editor. The simulation shows **nozzle rotations**
  relative to the tape. Use KiCad angles and teach the actual tape orientation.
- Match all eight part numbers to your feeders and nozzles. Verify the
  first of each package on a test board before committing to a pasted run.
  Pick order is flexible. Do not place any components on FID1–FID3.

## First power-up

With power disconnected, inspect for solder bridges, reversed packages and
shorts across the supply. Start with a floating, regulated 5 V DC supply
current-limited to 150 mA. J1 accepts either polarity through D1–D4.
Do not use an input pin as oscilloscope ground. Measure the internal
supply across C1 or C2 with respect to the board's GND.

| Channel | Timer and RC | MOSFETs | LEDs | Nominal rate |
| --- | --- | --- | --- | --- |
| A | U1, R13, C3 | Q1, Q4 | 11, 12, 1 and 5, 6, 7 | 1.06 Hz |
| B | U2, R14, C4 | Q2, Q3 | 2, 3, 4 and 8, 9, 10 | 0.72 Hz |

The [TLC555](https://www.ti.com/lit/ds/symlink/tlc555.pdf) outputs charge
and discharge the timing capacitors through R13 and R14. Pins 2 and 6
sense the same voltage. Pin 7 on each timer is deliberately unused.
For near-rail output swings the period is approximately 2 × ln(2) × R × C.
C1 and C2 bypass the supply, C5 and C6 filter the two control pins.
Each LED has its own 330 Ω resistor. Expect roughly 7 mA per lit branch
and about 90 mA with all LEDs lit, based on the [nominal simulation](SOURCING.md).
Disconnect and inspect if the supply stays in current limit.
If one arc is dark, check the cathodes and its MOSFET. If two opposite
arcs are stuck, check the corresponding pin 3 output, timing resistor
and capacitor. Actual rates vary with supply and capacitor tolerance.

## Regenerate the outputs

Run from this directory with KiCad 10 on the path. Create a fresh output
directory. Inspect the Gerbers, drill alignment and stencil before ordering.
PCB and drill plots use the same absolute origin. Only the placement files
use the lower-left auxiliary origin.

```sh
mkdir fab
kicad-cli sch erc --severity-all --exit-code-violations -o erc.rpt pulse-12.kicad_sch
kicad-cli pcb drc --refill-zones --schematic-parity --severity-all --exit-code-violations -o drc.rpt pulse-12.kicad_pcb
kicad-cli pcb export gerbers --check-zones --layers F.Cu,B.Cu,F.Mask,B.Mask,F.Silkscreen,B.Silkscreen,F.Paste,Edge.Cuts -o fab/ pulse-12.kicad_pcb
kicad-cli pcb export drill --format excellon --drill-origin absolute --excellon-units mm -o fab/ pulse-12.kicad_pcb
kicad-cli pcb export pos --side front --format ascii --units mm --use-drill-file-origin --smd-only --exclude-dnp -o pulse-12-top.pos pulse-12.kicad_pcb
kicad-cli pcb export pos --side front --format csv --units mm --use-drill-file-origin --smd-only --exclude-dnp -o pulse-12-top.csv pulse-12.kicad_pcb
```

Check [the build and library terms](LICENSE.md) before sharing files.
