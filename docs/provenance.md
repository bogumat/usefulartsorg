# Machine levels and credits

Use the most complete level you can demonstrate. Change the level in
`manifest.json` when new work meets the next level. Preserve the machine ID.

| Level | Review example |
| --- | --- |
| `modelled` | The whole assembly can be inspected. Check scale, pose and silhouette against the reference. |
| `articulated` | Controls move the correct components. Check pivots, travel and stops. |
| `simulated` | An operation affects work or material. Test one reference operation, the resulting state and reset. |

The build compares the level with the presence of a working rig. Reviewers
decide whether an operation warrants the simulated label. Older entries
without an explicit level default to modelled for inspection or articulated
for operable machines. Missing credits do not prevent older entries loading.

Replace the [starter credits](../machines/_template/sources.json) with your
own. Use the names or handles contributors want displayed. The gallery shows
the level. Help links to the machine folder with the authors' names. Inspection
models put that link next to the title.

- `authors` lists contributors to the workshop reconstruction.
- `licence` describes the asset terms. Include the original permission or
  notice if required. A reference URL alone gives no information on permissions.
- `geometry` is `generated` for a generator, `binary` for a supplied model,
  or `hybrid` for generation with a separate CAD or binary input.
- Each entry in `sources` records a title, its basis and an optional URL.
  Identify measured, estimated and illustrative details. Include key
  dimensions, units, variant and known limitations in the machine README.
- For a STEP input add `"input": "step"` and a lowercase SHA-256 digest
  under `sha256`. The [P1P](../machines/bambu-p1p/sources.json) uses this
  to catch upstream CAD revisions before regenerating its assets.

For work in progress, open a [machine issue](https://github.com/bogumat/usefulartsorg/issues/new?template=machine.md)
and link the existing machine folder, target level and missing capabilities.
