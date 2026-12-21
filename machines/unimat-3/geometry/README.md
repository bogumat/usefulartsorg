# EMCO Unimat 3

This reconstruction depicts the Austrian bench lathe with a GeTeG two-speed
motor, three-jaw chuck and optional longitudinal fine feed. The feed housing
and plate are visual details. The carriage is hand-fed in the simulator.

## References

- [EMCO parts catalogue](https://www.vapeuretmodelesavapeur.com/telechargements/emco-unimat-3-vue-des-composants.pdf),
  pp. 2–8. The exploded views establish the bed, drive, spindle, tailstock,
  saddle, slide, tool block and chuck assemblies.
- [Machine Tool Archive](https://lathes.co.uk/emco-unimat-3-and-4/).
  The spindle sits 46 mm above the ways and has a 10.2 mm through-bore.
  The tailstock has 23 mm travel. There are eight spindle speeds.
- [Marathon OS CAD views](https://marathon-os.com/library/emco-unimat-3-6a2cca8fe79c140f37a08133).
  The public orthographic projections informed proportions and offsets.
  The meshes are generated from profiles in millimetres. Undimensioned
  casting contours, clearances and fasteners are estimates.
- [Auctionet lot 854415](https://auctionet.com/de/854415-drehmaschine-emco-unimat-3)
  and its [headstock close-up](https://images.auctionet.com/thumbs/large_item_854415_e9c0802a62.JPG).
  The artwork follows the silver and black speed plate with the pulley
  diagram, square EMCO mark and Austrian origin line.
- Niels Machines photographs of the [motor](https://cdn.webshopapp.com/shops/36767/files/22878685/emco-unimat-3-motor.jpg)
  and [drive end](https://cdn.webshopapp.com/shops/36767/files/13356942/emco-unimat-3-drehbank-mit-fraes-und-bohrvorrichtu.jpg).
  The red 220 V rating plate wraps around the motor. The serial field is
  blank. The belt guard carries raised lettering.

## Regeneration

Run from the repository root with the site's dependencies installed.
The generator uses the root Three.js installation. Its other dependencies
are local to this directory and are unnecessary for the normal site build.

```sh
npm ci --prefix machines/unimat-3/geometry --legacy-peer-deps
node machines/unimat-3/geometry/model.mjs
npm run build
npm test
```

The generator reads the existing `machines/unimat-3/assets/cabinet.glb` to retain
the custom cabinet, doors and tool racks. It replaces the Unimat subtree
and writes both that file and `machines/unimat-3/assets/model.glb`. The GLBs embed all
markings and surface textures. Tiled grain uses repeating UVs, so the
exporter leaves those coordinates in floating point.

Render `machines/unimat-3/assets/preview.webp` from the gallery turntable at the catalogue
angles on a transparent 1200 × 900 canvas. Check the rocker, handwheels,
tool changes and sample cut in the workshop.
