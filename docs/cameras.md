# Workshop cameras

Set `camera: [azimuth, elevation]` in `simulation/definition.js` in degrees.
The shared viewer fits the visible model and handles orbit, pan, zoom,
resize and picking. An inspection model needs no camera module.

For a close-up, add a view name in `capabilities` and use the same name
in the optional `cameras.views` map. For example, a fixture might have
one fixed view and another that follows a moving jaw.

```js
export const cameras = {
  views: {
    'Work view': { angles: [30, 25], target: [0, 100, 0], frame: [210, 164] },
    Jaw: { angles: [15, 35], node: 'MovingJaw', frame: [95, 70], follow: true },
  },
};
```

Import `cameras` in the machine definition and include it alongside
`capabilities: { workView: 'Work view', views: ['Jaw'] }`. A preset can
also be a function of the machine returning the same fields.

- `frame` gives width and height in mm. Omit it to fit visible geometry.
  Unspecified presets fall back to the fitted view. Front, Right and Top
  have built-in angles. Fit selects Machine by default.
- `target` is a point in mm, in world axes or relative to the named
  `node` and its orientation. `offset` adds a world-axis displacement in mm.
- `follow` tracks node translation until the user moves the camera.
  A predicate `(machine, held) => boolean` may suspend tracking during a drag.
  Set `keepManual` to preserve manual framing when a job reselects the same view.
- `adjust(machine, frame)` can change `width`, `height` and `offsetY` in mm
  as the work moves. Each update starts with the original frame. Positive
  `offsetY` moves the camera up in screen space.
- `monitor: true` routes the full view to the rig's optional
  `monitor(renderer, scene, width, height, resizePending, name)` method.
  The preset name distinguishes multiple lenses on the same machine.

A rig can also provide `renderInsets(renderer, scene, width, height)` for
picture-in-picture views. It runs after the main render and highlights,
using the same pose. Dimensions are in CSS pixels. Restrict clears to
the inset rectangles and restore renderer state before returning. See
[LumenPnP](../machines/lumenpnp/simulation/vision.js) for an example.

See [P1P](../machines/bambu-p1p/simulation/cameras.js) for a moving bed
and monitor feed, [Unimat](../machines/unimat-3/simulation/cameras.js) for
custom overview bounds and hardware preparation, and
[Sherline](../machines/sherline-5400/simulation/cameras.js) for reusable
cutting and tool rack views. When a preset moves hardware, declare
`movesHardware` on the corresponding view in `capabilities` and check
the paused flag in `prepare`.
