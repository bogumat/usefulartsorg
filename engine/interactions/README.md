# Binding 3D controls

For a single button, use the generated [vice](../../tools/scaffolding/vice/ui/controls.jsx.tpl). Register its mesh and supply a dynamic hint and click action.

```js
const targets = new Map([[jaw, {
  object: jaw, kind: 'button', component: model,
  hint: () => ['Sliding jaw', model.command],
  activate: () => model.toggle(),
}]]);
```

For several related controls, export a table from the machine's
`interactions/controls.js` and include it as `interactions` in the simulation
definition. Register each interactive assembly once in the binding.

```js
import { ControlTargets } from '../../../engine/interactions/interactions.js';

const targets = new ControlTargets(machine);
targets.set(door, { object: door, kind: 'latch', component: latch });
```

`ControlTargets` supplies the machine to every action, including those added
after startup. The nearest registered ancestor of a picked mesh wins.
The local handler for that kind takes precedence over the
[shared defaults](interactions.js).

```js
export const interactions = {
  latch: {
    hint: ({ component }) => ['Latch', component.reason || 'Click to release'],
    cursor: ({ component }) => component.reason ? 'not-allowed' : 'pointer',
    activate: ({ component }) => component.release(),
  },
};
```

Keep availability checks in the model. Use the same reason in the sidebar
and the hint, and enforce the check in the command itself.
The viewer manages pointer capture, touch cancellation, orbiting and redraws.

| Handler | Behaviour |
| --- | --- |
| `hint(action, current)` | Return a two-element array with the label and instruction. |
| `activate(action, { current, view, actions })` | Apply a click. Use `view(name)` to change the camera or `actions.inspect(piece)` to inspect a part. |
| `paused(action, current)` | Describe a read-only destination with `{ view }` or `{ piece }`. Without one, the control stays inert during simulation pause. |
| `pick(action, hit, { rig, paused })` | Return the action, optionally with local coordinates. Return `null` to pass through a handle or `undefined` to block the ray. |
| `drag(action, context)` | Capture the initial pose and return a function of `(dx, dy, event)` in pixels, positive right and up. The context provides `planeDrag`, `slideProjection`, `dialDrag` and `mmPerPixel`. |
| `finish(action, released)` | End a gesture. `released` is false for cancellation. |
| `wheel(action, event, current)` | Return true when the control consumed the wheel. Otherwise it zooms the camera. |
| `hold(action)` | Return a callback for a 650 ms hold, or no callback when unavailable. |

For examples see the [mill encoder](../../machines/sherline-5400/interactions/controls.js),
[lathe indicator](../../machines/unimat-3/interactions/controls.js),
[plate and LCD](../../machines/bambu-p1p/interactions/controls.js) and
[laser focus](../../machines/xtool-d1/interactions/controls.js). Test local
handlers in the machine's `tests/` directory. Include locked and paused
states as well as normal use.
