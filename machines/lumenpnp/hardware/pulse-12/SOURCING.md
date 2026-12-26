# Pulse 12 parts and feeder setup

[BOM.csv](BOM.csv) lists parts for one board. Buy spares for feeder setup
and retries. Rev B has **42 top-side placements** and **one hand-soldered
header**. FID1–FID3 are exposed copper targets. Leave them clean and free
of paste.

## Loading the eight tapes

The BOM gives suggested slots and nominal tape width and **pocket pitch** in
millimetres. Check both on the supplied tape before indexing. For a single
board, cut tape in [strip feeders](https://docs.opulo.io/guides/design-for-lumenpnp/) avoids
buying eight reels. For powered feeders allow enough leader or use
[Opulo's film extensions](https://docs.opulo.io/feeders/6-loading-tape/loading-tape/).
The full TLC555CDR reel measures 330 mm across. Check the reel holder
before ordering it.

| Slot | Part and carrier drawing | Width × pitch | Orientation on the PCB |
| --- | --- | --- | --- |
| 16 | [Panasonic 330 Ω 0603](https://industrial.panasonic.com/cdbs/www-data/pdf/RDM0000/DMM0000COL26.pdf#page=3) | 8 × 4 mm | Either end |
| 17 | [Würth amber LED](https://www.we-online.com/components/products/datasheet/150080AS75000.pdf#page=5) | 8 × 4 mm | Cathode mark to pad 1 |
| 18 | [Würth 0805 ceramic](https://www.we-online.com/components/products/datasheet/885012207078.pdf#page=3) | 8 × 4 mm | Either end |
| 19 | [AOS AO3400A](https://www.aosmd.com/sites/default/files/res/tape_reel/SOT23_0.pdf) | 8 × 4 mm | 1 gate, 2 source, 3 drain |
| 20 | [SMC B5819W](https://www.smc-diodes.com/propdf/B5817W-B5819W%20N1752%20REV.A.pdf#page=3) | 8 × 4 mm | Banded cathode to pad 1 |
| 21 | [TI TLC555CDR](https://www.ti.com/packaging/docs/carriermaterial/carrierlookup?OPN=TLC555CDR&state=details) | 12 × 8 mm | Pin 1 at the pin 1 mark |
| 22 | [Panasonic 680 kΩ 0603](https://industrial.panasonic.com/cdbs/www-data/pdf/RDM0000/DMM0000COL26.pdf#page=3) | 8 × 4 mm | Either end |
| 23 | [Panasonic 1 MΩ 0603](https://industrial.panasonic.com/cdbs/www-data/pdf/RDM0000/DMM0000COL26.pdf#page=3) | 8 × 4 mm | Either end |

Check the three 0603 resistor tapes by value before loading. R1–R12
(330 Ω) limit LED current. R13 (680 kΩ) sets the faster blink rate and
R14 (1 MΩ) sets the slower one.

Set the feeder rotation from the **actual pocket orientation**. Measure part
heights and teach pick positions on your machine. The two 0805 parts have
different heights, nominally 0.70 mm for the LED and 1.25 mm for the
capacitor. Test one pick of each package, check bottom vision and inspect
placement against the KiCad pad numbers. The LEDs rotate around the ring.
Verify cathodes on more than one arc before reflow. Follow the
[LED handling and reflow limits](https://www.we-online.com/components/products/datasheet/150080AS75000.pdf), including moisture sensitivity level 3.

## Substitutions and hand assembly

- Keep the [CMOS timer](https://www.ti.com/lit/ds/symlink/tlc555.pdf) in the narrow SOIC-8 package. The oscillator
  depends on the output swinging close to both rails. A bipolar NE555 can
  fail to charge the timing capacitor to threshold at this supply voltage.
- Match the [MOSFET pinout and 2.5 V gate rating](https://www.aosmd.com/sites/default/files/res/datasheets/AO3400A.pdf). Keep the
  [bridge diodes](https://www.smc-diodes.com/propdf/B5817W-B5819W%20N1752%20REV.A.pdf) in SOD-123. Check both package and polarity
  if sourcing another manufacturer's part.
- Use the same 1 µF X7R part for C1–C6. Actual capacitance changes with
  temperature and applied voltage, so expect the blink rates to vary.
- After reflow, solder [J1](https://www.we-online.com/components/products/datasheet/61300211121.pdf) or solder the two supply wires directly into its
  pads. Connect only a floating, regulated 5 V DC supply to J1. The
  bridge accepts either polarity. Neither input pad is the circuit ground.

## Timer startup check

This design uses a common 1 µF part even on the control pins. TI's
[TLC555 layout example](https://www.ti.com/lit/ds/symlink/tlc555.pdf#page=24)
shows 10 nF on CONT and a separate ceramic and electrolytic pair for the
supply. The larger CONT capacitor delays the comparator thresholds at
power-up. Check startup and supply transients on the first assembled board.

To repeat the timing check, extract `TLC555_6.LIB` from
[TI's SLFJ002E model](https://www.ti.com/lit/zip/slfj002) into a scratch
directory. Save this deck there as `timer.cir`. In ngspice 45.2 with XSPICE
models installed, enter `set ngbehavior=psa`, then `source timer.cir`,
`run` and `plot v(out) v(timing) v(cont)`. Run again with `Rtim` set to
`1Meg`. For the two other supply cases change the final point in the
voltage source to `10m 3.4` or `10m 4.7`.

```spice
Pulse 12 single-channel startup
.include TLC555_6.LIB
V1 cc 0 PWL(0 0 1m 4.3)
X1 timing cont timing cc out disc cc 0 TLC555_6
C1 cc 0 1u
C2 cont 0 1u
Rtim out timing 680k
C3 timing 0 1u
RG out 0 1G
Cload out 0 3n
Rstub disc 0 1G
.options method=gear reltol=1e-3 abstol=1e-12
.tran 100u 5 0 200u uic
.end
```

Both channels started in all three post-bridge voltage cases. At 4.3 V
the control pin reached 99% of its nominal final voltage in about 0.23 s.
The 680 kΩ and 1 MΩ circuits first switched low at 0.75 and 1.10 s, then
repeated every 0.94 and 1.39 s, respectively.

This isolated test uses nominal capacitors, a prescribed supply ramp and
a 3 nF approximation for the two MOSFET gates. It omits the bridge,
LED load and supply wiring. ngspice ignored the LAMBDA parameter on
three internal level-3 MOSFET instances in TI model 1.1. These timing
estimates still need bench verification.

## Check with the LEDs connected

A second ngspice check used the schematic netlist and the same TI
model for both timers. The source across J1 ramped from zero to +5 V
in 1 ms, then held steady for the rest of a six-second run. Repeating
the run with −5 V produced the same LED groups and similar currents.
Both groups lit together, each lit alone and both went dark. All 12
branch currents matched their assigned timer outside switching intervals.

| Groups lit | Internal VCC | Current per lit LED | Input current |
| --- | ---: | ---: | ---: |
| One | 4.34 V | 7.5 mA | 45 mA |
| Both | 4.29 V | 7.3 mA | 88 mA |

As the bridge drop changed with the load, the simulated A period varied
from 0.83 to 0.95 s and B from 1.21 to 1.37 s. These are nominal
simulation results. Actual diode drop, capacitance and supply impedance
will change them.

The following approximate device models replace the discrete semiconductors
for this check. Each FET has W = L = 1 µm, a 3 Ω internal gate resistor,
1.2 nF gate–source capacitance, 100 pF gate–drain and 100 pF drain–source.
These stand-ins estimate switching and LED current. Use measured values
for inrush, standby power and component limits.

```spice
.model Dbridge D(Is=1u N=1.17 Rs=0.1 Cjo=120p)
.model Damber D(Is=3e-18 N=2 Rs=5 Cjo=20p)
.model Mlogic NMOS(Level=1 Vto=1.05 KP=40 Rs=0.006 Rd=0.006)
```
