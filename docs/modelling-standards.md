# Modelling standards

- Export a self-contained binary glTF in metres. +Y is up, +Z faces the
  operator. The model kit accepts millimetres and exports metres.
- Put local origins at pivots. Parent parts to the assembly that carries
  them. Keep moving nodes and their stable names when compressing the GLB.
- Keep the initial pose clear of stock and the camera. Check the full
  rotation, silhouette, textures, hover targets and moving clearances.
- Use a transparent 1200 × 900 WebP still. The poster tool uses the actual
  turntable lighting and camera. Check the result against the first frame.
- The build reports triangle counts and file sizes and rejects empty geometry,
  missing model assets, invalid identifiers and missing base or slide nodes.
  Compare the size and rendering cost with a similar machine before merging.
