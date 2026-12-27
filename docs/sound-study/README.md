# What the workshop sounds like

Open [the listening comparison](index.html) locally. Try **Sherline → Cutter contact**,
then **Unimat → Brass contact**. The mill acquires a low, rhythmic growl. The lathe
barely changes level but gains a thin rasp. An on/off hiss for both machines
would miss the most useful cue to the operator.

The comparison synthesises short sketches from the frequencies and level changes
in [76 excerpts from 27 videos](measurements.csv). Each timestamp links to the
original. See [the live implementation and mix levels](#how-the-workshop-uses-the-measurements).
No video, source audio or third-party samples ship with the study.

## What changed in the recordings

All differences below are **total recorded RMS** within individual videos.
A positive number means the second action was louder. These observations include
the room, drive and any simultaneous changes in feed. They are starting points
for listening tests, with precision limited by camera gain and microphone placement.

| Action | Change | Most useful clue |
| --- | ---: | --- |
| Sherline 5400, lower → higher dial setting, empty table | +7.1 dB | 1–3 kHz rose 14.0 dB. Dial RPM unknown. |
| Sherline 5400, return → tool entry | +5.6 dB | 250 Hz–1 kHz rose 11.9 dB. |
| Sherline 5400, return → established cut | +3.5 dB | 250 Hz–1 kHz rose 9.9 dB, 4–10 kHz only 0.3 dB. A second pass gave +5.9 dB overall. |
| Unimat 3, slow → fast rocker | +1.8 dB | 1–3 kHz rose 8.3 dB. Tool loading is uncertain. |
| Unimat 3, tool clear → two light brass passes | +0.6 / +0.2 dB | 3–4 kHz rose 2.9 / 2.5 dB. Replacement drive. |
| Sherline lathe, light → heavy steel turning | +5.9 dB | Same nominal RPM. Stronger low-mid growl and more fluctuation. Load example only. |
| P1P, straight → diagonal travel | −0.1 dB | Pitch changes substantially at roughly the same level. |
| P1P, parked at chute → departure | +6.6 dB | Short mechanical burst above steady airflow. |
| P1P, edge travel → homing knock | +8.7 dB | Half-second windows. The knock is brief, with a 14.7 dB spread in 10 ms levels. |
| P1P, slower → faster PLA passage | +7.6 dB | 250 Hz–1 kHz rose 15.1 dB. Both passages are in the same speed mode. |
| D1 Pro 40 W, open → lid shut | −11.5 dB | Attenuates the fan bands strongly. The simulated D1 is open. |
| D1 accessory, room → air pump | +3.5 dB | The 1–10 kHz hiss rose 9.1 dB. The camera moved. Laser off. |

**Room levels.** [China-Gadgets](https://www.china-gadgets.de/bambu-lab-p1p-3d-drucker/)
reported 70 dB at 0.5 m on a printing P1P without part cooling, 72 dB with
cooling and 74 dB at maximum speed. [The Technology Man](https://thetechnologyman.com/xtool-d1-pro-40w-laser-engraver-review-what-can-it-do-air-assist-enclosure/)
reported about 65 dB at 1 m for the 40 W D1 Pro without pump or extractor,
about 28 dB above background. Enclosing it reduced the reading by about 10 dB.
The enclosed system with pump and extractor reached 63 dB. Distances, rooms,
firmware and measurement methods differ. We lack a comparable set of readings
for the mill and lathe. Keep cross-machine master gains adjustable.

**How to mix a difference.** For an unchanged background plus an independent new
layer, a total rise of Δ dB implies an added RMS amplitude relative to the
background of `sqrt(10^(Δ/10) − 1)`. For example, +2 dB total would put the
added layer at about −2.3 dB relative to the background. This approximation
breaks down when a cut shifts the original tones or the camera changes gain.
Match the **combined** signal per band before setting individual gains.

## Sherline 5400 mill

The [DC motor and belt](https://www.sherline.com/sherline-vertical-milling-machines/)
have a speed-dependent whine over a buzz.
[Anthony Hernandez, 4.5–6.5 and 16–19 s](https://www.youtube.com/watch?v=MrmYad9HI2c&t=4s)
shows 120/240/360 Hz at the lower setting, then a prominent 212 Hz line and a
cluster near 2.15–2.47 kHz. The persistent 120 Hz component may be supply or
drive related. It is a poor RPM reference.

In [rj teeter's repeated cuts](https://www.youtube.com/watch?v=MwPBPyxzo7U&t=72s),
the bit travels above the slot at 72–74 s. On entry around 76 s, new peaks
appear at 166, 248, 330 and 372 Hz. The established cut has lines near 166,
208, 290, 332, 372 and 414 Hz, consistent with multiples of about 41.4 Hz.
One plausible explanation is a spindle near 2,480 rpm with four cutting edges.
Neither RPM nor flute count is confirmed by the video. Use actual simulated
RPM and the visually modelled teeth to determine the rhythm.

### How far should the cutter rise above the drive?

On a small mill the drive can dominate a light pass. The clearest cue is
often a group of low and midrange tones that pulses as each tooth comes
round. The seven additional recordings below cover everything from a skim
to a full slot. The CSV groups them under the target machine and identifies
the actual setup in `match`. Compare levels **within each take**.

| Recording | Windows in seconds | Change in recorded RMS and spectrum |
| --- | --- | --- |
| [Tom Wade, facing a vice](https://www.youtube.com/watch?v=Okp3ehL3aJo&t=127s) | Mid-pass 86–90 and 200–204, last cuts 127–131 and 260–264, clear 133–135 and 266–268.5 | Relative to the feed continuing beyond the work, the middle of each pass adds 1.1 and 0.4 dB. Near the edge this rises to 7.8 and 8.3 dB. The 250 Hz–1 kHz band gains 13.2 and 15.8 dB, with peaks around 622–724 Hz and a 19.5 Hz pulse in both passes. |
| [Tom Wade, inside face](https://www.youtube.com/watch?v=8rVbazPrP0I&t=9s) | Approach 9–13, entry 14.5–18.5, cutting 20–24 and 45–49 | +5.1 dB on entry, +7.2 and +5.8 dB during the cut. The 250 Hz–1 kHz band gains 10–13 dB. Both cutting windows have peaks near 690 and 795 Hz and modulation at 28.75 Hz. |
| [Sherline Products, 6061 aluminium](https://www.youtube.com/watch?v=W01cPbOcdgE&t=201s) | Early engagement 201.5–202.5, roughing 204–208 | +10.7 dB as the four-flute end mill loads up. Strong 130, 258, 388 and 656 Hz lines. Both windows include cutting. |
| [gfixler, 5400 fly cutting acetal](https://www.youtube.com/watch?v=7_5lzJm1NzM&t=3s) | Before feed 3–5.5, cutting 7–11 and 15–19 | −1.4 and −1.3 dB overall even as 4–10 kHz rises 1.1 and 1.6 dB. The 994 Hz tone also appears during feed outside the cut. |
| [hansw33, Sieg X2](https://www.youtube.com/watch?v=KqnROcbzsJE&t=6s) | Before contact 6.5–9.5, cutting 29.5–32.5 and 44–47 | +1.3 and +1.7 dB. The strong 960 Hz tone remains as lower components near 274 and 350 Hz emerge. The motor sounds quieter after exit, so baseline selection matters. |
| [Soigeneris, Taig in aluminium](https://www.youtube.com/watch?v=RKludUU2f6c&t=45s) | Before feed 45.9–46.8, slot 54.5–57 and 57.5–59 | +1.4 and +1.6 dB. A two-flute cutter brings out a 214 Hz line and multiples near 428, 644, 860 and 1,072 Hz. Fluid obscures the exact point of contact. |
| [JL G, custom Taig frame in 1018 steel](https://www.youtube.com/watch?v=Z2ip_I0g2AM&t=57s) | Reversals 57–57.5 and 64.1–64.6, slot 58–61 and 65–68 | +13.0 and +15.1 dB, with roughly 60 Hz spacing. These short reversals are unusually quiet. This illustrates the range of a single-flute steel cut and is unsuitable for setting the Sherline gain. |

The metal in Wade's clips is unspecified. The changing level near an edge
could include workholding or resonance effects. We use removal rate as a
proxy for load and let the simulated tooth count and RPM set the rhythm.
We deliberately give a skim some extra presence under the site music.

| Input to synthesis | Response |
| --- | --- |
| `drive.rpm / 60` | Shaft rate in Hz. Follow acceleration and coast, with motor and belt partials above the fundamental. Use the 2.15 kHz region as a resonance to pass through. |
| Cutter, contact and RPM | [Tooth passage](https://ctemag.com/articles/finding-harmony-stable-cutting/) = shaft rate × teeth. [The mesh](../../engine/rendering/tooling.js) has four teeth for flat tools of radius ≥2 mm and two otherwise. At 1,000 rpm this gives 66.7 or 33.3 pulses/s. [Both use the same rule](../../engine/processes/cutters.js). |
| Fresh volume removed per second | Pulse a filtered cutting texture at the tooth rate. Add the second, fifth and tenth harmonics with some variation once per revolution. At 1,000 rpm with four flutes this places two strong components at 333 and 667 Hz. These orders are synthesis choices. The recordings establish the range and rhythm. |
| [CNC motion](../../machines/sherline-5400/simulation/definition.js) | For each axis use the absolute component of travel divided by segment seconds. At 200 steps per 1.27 mm, a single-axis 120 or 360 mm/min move gives 315 or 945 full steps/s. These are excitation rates. Driver harmonics are unverified. No stepper tone for hand feeds or dwell. |

### Material references

| Stock | What was recorded | What transfers |
| --- | --- | --- |
| [Brass](https://www.youtube.com/watch?v=2yaWRBD0hsk&t=7s) | 5400 conversion, 7–10 s, strong 140 and 666 Hz | Mixed cutting and feed. Try a grainy texture over the flute pulses. |
| [Aluminium](https://www.youtube.com/watch?v=Wa0fFaH59io&t=3s) | 5400 CNC, 3–5 s, groups near 1.01 and 1.63 kHz spaced about 48 Hz apart | A brighter harmonic texture. Keep the spacing speed dependent. |
| [Acetal](https://www.youtube.com/watch?v=LhOiddjlcGg&t=7s) | 5400 CNC Delrin dovetail, 7–12 s, 796/1,590 Hz prominent | Repeated withdrawal and re-entry, with the drive clearly audible. |
| [Copper](https://www.youtube.com/watch?v=bt39hpfwHPo&t=90s) | Different mini CNC, 90–95 s, peaks at 834/1,252/1,668/2,086 Hz | High-speed proxy only. Leave the copper-specific adjustment neutral. |

Do not bake those frequencies into material presets. Tools, speeds, workholding
and recordings differ. No matched four-stock sweep was available.

## Unimat 3 lathe

[The original two-speed arrangement](https://lathes.co.uk/emco-unimat-3-and-4/)
uses four belt positions. In [ltousig's demonstration](https://www.youtube.com/watch?v=8NLpuzIsIHk&t=56s)
the low setting has lines near 580, 664, 746 and 912 Hz. The high setting
has 826, 948, 1,062 and 1,302 Hz, plus a conspicuous 2,712 Hz component.
The first groups fit approximately the 7th, 8th, 9th and 11th multiples of
83 and 118 Hz. This describes spacing in the audio. It does not establish
motor shaft speed.

- Use `drive.setting` for the two families. Interpolate the spacing through
  the slow and fast RPM of the fitted belt. Let the belt and chuck follow
  spindle RPM separately. A belt change alone should not transpose the entire sound.
- [After a belt change](https://www.youtube.com/watch?v=8NLpuzIsIHk&t=127s)
  a switch click precedes a climbing whir. A ridge in the 2.6–4 kHz band
  rises from 2.89 kHz at 127.78 s to 3.33 at 128.28, 3.59 at 129 and
  3.73 at 130, settling near 3.87. On release it falls from 3.76 to 3.43 kHz
  in about 150 ms. Match the simulated ramp first. The actual video run-up
  lasts longer than the current shared spindle response.
- Continuous single-point turning gives a smoother rasp than milling.
  [Two shallow brass passes](https://www.youtube.com/watch?v=ihe-z932cm4&t=175s)
  bracket a short tool-clear interval. The extra 3–4 kHz energy repeats.
  This machine uses a replacement drill motor. Use its cutting difference only.
  [Delrin with automatic feed](https://www.youtube.com/watch?v=8NLpuzIsIHk&t=22s)
  is dominated by the drive family around 836–1,314 Hz.
- [Sherline's turning series](https://www.sherline.com/sherline-videos/test-cuts/)
  supplies supplementary observations at stated speeds. In [12L14 steel](https://www.youtube.com/watch?v=i249wX8QKq8&t=7s)
  the depth goes from 0.035 to 0.100 inches at the shoulder at 500 rpm.
  [Square then round maple](https://www.youtube.com/watch?v=8coQM26-R5U&t=8s)
  drops 4.8 dB as the interrupted cut becomes continuous. These show how
  engagement can matter independently of stock identity.
- Drive turning and grooving with removal rate, local diameter and tool width.
  Use the `drill` flag on bore removal for a separate two-lip pulse.
  End contact on parting, then trigger an impact only on physical collision.
  Drilling, parting, copper turning and cabinet effects still need matched samples.

## Bambu Lab P1P

**Motion.** [W Girt's right-edge move](https://www.youtube.com/watch?v=PsTsrjJtQgk&t=91s)
has peaks at 126, 250 and 500 Hz, then 708 and 1,414 Hz on the diagonal
at 94.15 s. At equal head speed, [CoreXY kinematics](https://www.klipper3d.org/Kinematics.html#corexy-robots)
predict one stationary motor and one turning √2 times faster on a 45° diagonal.
The measured 708/500 ratio is consistent with this. Actual feed is unknown.

We tracked the head cover in [124%](https://www.youtube.com/watch?v=8IKXk-bwgtw&t=475s)
and [166%](https://www.youtube.com/watch?v=hnCMtpDG2DE&t=474s) PLA prints.
After linearly aligning the selected 2.80 and 2.04 s windows, horizontal
positions correlate at 0.996. This is a descriptive check on a manually
selected match. A line moves 624 → 828 Hz (×1.327, versus ×1.339 commanded)
while another stays around 500 → 506 Hz. Preserve both moving tones and
fixed resonances. The two recordings cannot establish a gain ratio.

| Event | Acoustic cue and proposed control |
| --- | --- |
| XY motion | Use `abs(vx + vy)` and `abs(vx − vy)` separately, including both signed directions during jogs. Use timed print segments × `rate` and a separate transient on acceleration. Do not multiply by `timeScale`. |
| [Z bed lift](https://www.youtube.com/watch?v=i4zCE9P2N-c&t=28s) | Almost sinusoidal at 448–452 Hz with a weak half-frequency component. A separate Z voice avoids faking a pair of XY motors. The level varies with bed height in this recording. |
| Calibration | Three bursts at 19–23 and 61–65 s in the bed-lift clip and [96.5–101 s](https://www.youtube.com/watch?v=PsTsrjJtQgk&t=96s) in the PLA clip share **16 Hz amplitude modulation**, with a 472–480 Hz carrier. Pulse the volume of the audible buzz 16 times per second. |
| [Park, purge, wipe, home](https://www.youtube.com/watch?v=PsTsrjJtQgk&t=65s) | Steady air near 1.9–2.2 kHz, then a burst on departure and a short knock around 92.6 s. Keep the 4 s prime and 0.6 s wipe tied to the simulator. Purge, wiper and chute impacts need separate triggers. |
| Fans and extrusion | [Part and hotend fans](https://public-cdn.bambulab.com/store/bambulab-P1P-tech-specs.pdf) run separately. Use cover state and fan command for the first, nozzle above 50 °C for the second per the model. Use signed filament rate for feed vs retract. Avoid a constant sound for molten plastic. |
| [PETG print](https://www.youtube.com/watch?v=o4wO0PYVRcs&t=60s) | A 2025 print contains strong 1,240 and 4,768 Hz components. Different printer setup, cooling, speed and [possible firmware differences](https://overclock3d.net/news/misc/bambu-lab-delivers-quieter-3d-printing-with-new-p1-series/) prevent assigning them to PETG. |

## xTool D1 with 40 W module

The closest match is a **D1 Pro with the same 40 W module**. The frame and
controller may differ. [The head has two fans](https://mellowpine.com/40w-laser-module-xtool-d1-pro-review/).
[Open engraving without pump or extraction](https://www.youtube.com/watch?v=-ahESoIxiuQ&t=444s)
shows two close tones at 1,182 and 1,204 Hz with companions around 2,362 and
2,406 Hz. About 61% of measured power is between 1.6 and 3.2 kHz, including
35% between 2.55 and 3.2 kHz. Two slightly detuned fans are a plausible
explanation. We did not isolate each rotor.

- Jog, frame, travel and park use quiet independent X and Y motor voices.
  Read velocity from the current segment or the active jog or parking rate.
  The aiming mark is silent.
- While the module is commanded on, hold a bright fan wash with the two
  tonal families across brief gaps. Use a release envelope so raster lines
  do not chop the fan. [The lid demonstration](https://www.youtube.com/watch?v=-ahESoIxiuQ&t=685s)
  gives a useful damping comparison for an optional enclosure.
- [The separate pump](https://www.youtube.com/watch?v=eWl3ZfxZh1I&t=344s)
  has a low 60/120 Hz buzz plus hiss. The pre-existing 90 Hz room peak
  persists with the pump off. Keep the air layer independent of fan speed
  and quiet relative to the head. Mains frequency in this clip may differ
  from the user's machine.
- Reserve `firing` for material interaction, since it checks the actual sheet
  under the head. A moving sheet can leave the beam. Keep any additional
  cork, pine or plywood sound muted until measurable above airflow.
  Use `current.op` and commanded power separately for head cooling.

## How the workshop uses the measurements

[MachineSound](../../engine/audio/audio.js) reads the same model as the 3D
view. The speaker remembers its setting independently of music. Global pause,
help, a hidden tab or power-off fade machine audio and discard the previous
frame. A printer job pause can leave cooling audible.

The [shared device](../../website/audio-device.js) opens once per tab, with
music or while the model loads. Even a muted workshop prepares the device so
turning sound on during a job does not have to open it. The machine creates
its audio graph on the first operator gesture. When enabled, it prepares
the shared noise buffer during idle time where supported. Repeated handwheel
clicks reuse a waveform with slight changes in playback speed.

After the last sound dies away, the workshop stops its looping sources and
modulators. Leaving the workshop also disconnects its output. Music can
continue across both events. When neither channel needs the device, the
browser suspends the audio clock.

- [Mill and lathe](../../engine/audio/spindle.js) use spindle RPM, tool
  geometry, feed and the increase in removed volume on the same blank.
  Contact has a 12 ms attack and a 65 ms release. On the mill, a 55 ms
  moving average smooths the removal rate. Gaps in the sampled surface
  keep the tail alive for at most 100 ms and less than one grid cell.
  Lifting the cutter, undoing a cut or changing the stock ends that hold.
  The time-lapse factor applies to automatic feed. Handwheels use wall time.
  The lathe detects drilling from a changed bore profile.
  A winding change sweeps through the two measured line spacings on the
  current belt. The mill and renderer share the same tooth count.
- [P1P](../../engine/audio/printer.js) derives CoreXY rates from signed
  velocities. On straight moves both motors excite the same order, so a
  single oscillator carries their combined power. Direction changes excite
  the frame briefly. Bed motion, extrusion, calibration, the wiper and fans
  have separate voices.
- [D1](../../engine/audio/laser.js) uses independent axis speeds. Head
  cooling spans gaps up to 250 ms in commanded power, with a separate
  air-assist pump and nozzle. The crosshair and optical beam stay silent.
- [Handling](../../engine/audio/handling.js) uses actual control transitions
  and the strongest landing in a frame. It ignores held parts and small
  bounces. Switches, latches, tools, purge curls and plate release use
  short, damped impacts. These are estimates. Hovering and orbiting are silent.

The profiles request relative RMS from [the mixer](../../engine/audio/mixer.js).
It compensates for filter bandwidth and amplitude modulation, reuses voices
and rolls off omitted layers. The master scale is 0.00265 per unit RMS.
The mix is deliberately subordinate to the existing music. Nothing reads the
CSV or listening page at runtime. Those files are the editable study and
its listening aid, separate from the real-time synthesis.

### Checking playback performance

Run `npm run build`, then `node tools/audio/playback.mjs` in Chrome or add
`--firefox` for Playwright Firefox. The check times device creation during
loading and event handling for the first CNC input, mute and unmute.
These measure main-thread work. Speaker latency depends on the audio device.
The check compares three two-second windows of the same straight Sherline
cut with music off. It samples the signal at the machine output,
checks that the cut advances even when muted, and verifies that pausing
and leaving the workshop suspend the device. Frame times depend on the
display and renderer. Compare the three windows on the same system.

### Checking the balance

Run `node tools/audio/levels.mjs` from the repository root after `npm ci`,
with Chrome and FFmpeg available. Pass `--firefox` to use Playwright Firefox.
It renders three seconds of each steady pose plus moving mill passes at
60 frames/s through Web Audio at 48 kHz and compares the stereo output with the existing
music at its site gain. The check flags silence, a margin below 8 LU or
a sample peak above −29 dBFS. The table shows a Chrome run.
Small differences between runs are expected from the random noise.

| Representative action | Integrated level | Below music |
| --- | ---: | ---: |
| Music at 0.06 gain | −36.4 LUFS | — |
| Sherline spinning freely / cutting at 40 mm³/s | −53.9 / −47.2 LUFS | 17.5 / 10.8 LU |
| Sherline hand feed, 0.1 mm deep at 1 mm/s | −51.0 LUFS | 14.6 LU |
| Sherline sample slot, fresh / repeated on the same blank | −46.7 / −54.0 LUFS | 10.3 / 17.6 LU |
| Unimat fast, free / cutting at 100 mm³/s | −50.1 / −47.1 LUFS | 13.7 / 10.7 LU |
| P1P at 100 mm/s, straight / diagonal | −50.4 / −51.7 LUFS | 14.0 / 15.3 LU |
| P1P hotend and full part cooling | −53.1 LUFS | 16.7 LU |
| D1 framing | −55.8 LUFS | 19.4 LU |
| D1 cutting, pump off / on | −49.0 / −47.8 LUFS | 12.6 / 11.4 LU |

For the moving tests, fit the 6 mm end mill in brass at 1,000 rpm. The
slot measurement uses the middle 2.2 seconds of travel on each run.
The skim uses three seconds of X feed after the plunge settles. The check
requires the skim to exceed free spin by 1.5 LU, the slot to exceed the
skim by 2 LU and the repeat to stay within 0.6 LU of free spin.

In a Chrome comparison before and after the mill revision, we resampled
the mono renders to 24 kHz and applied the same Welch analysis used for
the recordings. Relative to free spin, the 250 Hz–1 kHz band rose by
**0.6 → 6.1 dB** on the skim and **7.7 → 11.9 dB** in the full slot.
The repeat stayed within 0.3 dB of the free spindle in this band. The
strongest new peaks fell in the 334 and 666 Hz bins.

These are digital levels for chosen operating points. Brief impacts and
other paths can differ. The relative balance across machines is a design
choice because the videos lack a common acoustic reference.

For calibration, record each real machine from the same marked position
at 1 m, with fixed gain, no automatic levelling and no soundtrack. Include
room tone and repeat the same pass three times. Log tool, RPM, load, speed,
material, firmware and fan settings. Prioritise air versus identical cutting
paths on the mill, both Unimat windings on the same belt, separate P1P fans
and extruder, and D1 head versus pump. A simultaneous calibrated meter reading
would allow defensible comparisons across machines.

## Reproducing the numbers

The first nine columns of [measurements.csv](measurements.csv) identify each
action by YouTube ID, uploader, model match, source seconds and optional reference.
Times are start-inclusive, end-exclusive, in increments of 10 ms. Use a local copy named
`<recording>.mp4` or a precisely trimmed `<id>.wav` starting at the indicated
time. Most measurements used AAC in 360p MP4. The Sieg and Taig excerpts
used the separate AAC stream and the D1 excerpts used 48 kHz Opus.
Other encodes may shift the short windows slightly.
Keep external recordings outside the repository.

With FFmpeg on PATH, Python 3, NumPy and SciPy, run from the repository root.
The optional optical check needs OpenCV and both 640 × 360, 30 fps PLA videos.

```sh
python3 -B tools/audio/test_analyse.py
python3 -B tools/audio/analyse.py /path/to/local/media --output /tmp/workshop-study
python3 -B tools/audio/match_path.py /path/to/local/media
```

- Mono at 24 kHz, no levelling. Overall RMS uses the full decoded window.
  Welch spectra use 500 ms Hann frames, 50% overlap, 2 Hz bins. Peak ranking
  uses local maxima at least 14 Hz apart. Each peak level sums its bin and two
  neighbours relative to the 40 Hz–10 kHz power. Bands include the lower edge
  and exclude the upper. Reported frequencies are bin centres.
- Spread is the 90th minus 10th percentile of 10 ms RMS levels. For windows
  ≥4 s, the modulation columns use an 80–600 Hz third-order Butterworth
  bandpass applied forward and backward, 1 ms RMS, then four-second Hann
  spectra. The fraction is the share of 4–100 Hz modulation power within
  ±0.25 Hz of its largest bin. The three 16 Hz results carry 37–50% each.
  Small isolated maxima may be incidental.
- For the Unimat sweep, take 50 ms Hann windows centred at the times above
  and locate the strongest line between 2.6 and 4 kHz. For the P1P path match
  use the [template coordinates and time mapping](../../tools/audio/match_path.py).
- The offline page stores each average spectrum at 0.5 dB resolution and
  a 10 ms level envelope. It generates new random phases, overlaps the frames,
  corrects their short-term level and applies the envelope. Comparisons last
  up to four seconds. It cannot recreate the original pitch trajectory or
  phase. Unpaired excerpts play at equal RMS by default.
