import { ControlTargets } from '../interactions/interactions.js';
import { bindParts } from '../rendering/part-mesh.js';
import { bindIndicator } from '../processes/turning/indicator-mesh.js';
import { bindMillRack } from '../processes/milling/mill-rack.js';
import { bindCutters, bindPost } from '../processes/turning/tool-rack.js';
import { mm, tau } from './mechanics.js';
import { discard, fixtures, makeTool, mount } from '../rendering/tooling.js';
import { makeStock } from '../rendering/stock-mesh.js';
import { fitStepper } from './stepper.js';
import { createController } from './controller.js';
import { bindChips } from '../rendering/chip-mesh.js';
import { bindAttachment } from '../processes/turning/attachments.js';

// Resolve all named glTF links at load time. Bind relative motions to each
// part's imported neutral pose, rather than copying its CAD offsets into JS.
export function bindMachine(model, machine) {
  const { spec } = machine;
  const node = name => {
    const part = model.getObjectByName(name);
    if (!part) throw Error('Missing model part: ' + name);
    return part;
  };
  for (const name of spec.hide ?? []) node(name).visible = false;
  const base = node(spec.base);
  const targets = new ControlTargets(machine);
  const animations = [];
  function translate({ node: name, axis, sign }, distance) {
    const position = node(name).position, origin = position[axis];
    animations.push(() => { position[axis] = origin + sign * distance() * mm; });
  }
  function rotate({ node: name, axis, sign = 1 }, angle, absolute = false) {
    const object = node(name), origin = object.quaternion.clone();
    if (absolute) origin.identity();
    // Rotate about a local axis from the same pose each frame. Imported Y
    // angles beyond 90° can have equivalent Euler angles with flipped X and Z.
    const direction = object.position.clone().set(0, 0, 0);
    direction[axis] = 1;
    animations.push(frameOpen => {
      object.quaternion.copy(origin);
      object.rotateOnAxis(direction, sign * angle(frameOpen));
    });
  }
  function control(object, kind, component) {
    targets.set(object, { object, kind, component });
  }
  for (const axis of Object.values(machine.axes)) {
    const { slide, wheel } = axis.spec;
    translate(slide, () => axis.position);
    rotate(wheel, () => axis.angle);
    control(node(wheel.node), 'axis', axis);
    const motor = spec.cnc?.axes[axis.spec.id];
    if (motor) {
      // The manual variant does not need to build any stepper geometry.
      let fit;
      animations.push(() => {
        if (machine.cnc) fit ??= fitStepper(node(wheel.node), motor, axis, node);
        fit?.(machine.cnc);
      });
    }
  }
  if (spec.cnc?.controller) {
    let updateBox;
    animations.push(() => {
      if (machine.cnc) updateBox ??= createController(base, machine, node, control);
      updateBox?.();
    });
  }
  for (const slide of Object.values(machine.slides)) {
    if (slide.spec.angular) continue;
    const { travel, bolt } = slide.spec;
    const body = node(travel.node);
    const head = node(bolt.node);
    head.name = slide.spec.name + ' bolt';
    const height = head.position.y;
    translate(travel, () => slide.offset);
    control(body, 'slide', slide);
    control(head, 'bolt', slide);
    for (const tool of slide.spec.socket?.tools ?? []) {
      animations.push(bindAttachment(machine, slide, tool, node, control));
    }
    animations.push(() => {
      head.rotation.y = bolt.turns * tau * slide.clamp.value;
      head.position.y = height + bolt.lift * slide.clamp.value * mm;
    });
  }
  for (const motor of Object.values(machine.motors)) {
    const { shaft, power, dial, range } = motor.spec;
    rotate(shaft, () => motor.angle);
    if (power) {
      const object = node(power.node);
      control(object, 'power', motor);
      rotate(power, () => power.angle(motor), true);
    }
    if (dial) {
      const object = node(dial.node);
      control(object, 'speed', motor);
      rotate(dial, () => dial.sweep * (.5 - (motor.target - range[0]) / (range[1] - range[0])), true);
    }
  }
  // Close-ups need a clear sight line without changing saved door positions.
  // Dragging a temporarily opened panel takes over from its visible pose.
  const panelControls = [];
  for (const panel of Object.values(machine.panels)) {
    const handle = {
      spec: panel.spec, heldOpen: false,
      get value() { return this.heldOpen ? 1 : panel.value; },
      get target() { return this.heldOpen ? 1 : panel.target; },
      set(value, animate) {
        if (this.heldOpen) panel.set(1);
        this.heldOpen = false;
        panel.set(value, animate);
      },
    };
    panelControls.push(handle);
    for (const link of panel.spec.links) {
      const object = node(link.node);
      control(object, 'panel', handle);
      rotate(link, opening => link.angle(opening ?? handle.value), true);
    }
  }
  const indicator = machine.gauge && bindIndicator(machine, base, node, control);
  if (indicator) animations.push(indicator.update);
  const work = mount(node(spec.fixture.node), 'Workholding');
  if (machine.chips) animations.push(bindChips(base, machine));
  const tools = mount(node(spec.toolMount), 'Tooling');
  if (spec.toolRack?.type === 'mill') animations.push(bindMillRack(machine, tools, node, control));
  else if (spec.toolRack) {
    animations.push(bindPost(machine, tools, node, control));
    animations.push(bindCutters(machine, tools, node, control));
  }
  for (const name of spec.fixture.jaws ?? []) control(node(name), 'grip', machine.fixture);
  const boreSteps = Object.values(machine.slides).reduce((sum, slide) =>
    sum + (slide.spec.socket?.tools.reduce((n, t) => n + (t.bits?.length ?? 0), 0) ?? 0), 0);
  const { updateParts, partMesh } = bindParts(base, machine.parts, targets, stock => {
    const shape = makeStock(stock, boreSteps);
    shape.update();
    return shape.mesh;
  });
  let stock, tool, blank, fixture, cutter;
  function update(panelOpening) {
    if (!spec.toolRack && machine.tool !== tool) {
      discard(cutter);
      tool = machine.tool;
      cutter = makeTool(tools, tool);
    }
    if (stock !== machine.stock) {
      if (blank) {
        targets.delete(blank.mesh);
        blank.mesh.material.dispose();
        discard(blank.mesh);
      }
      if (fixture?.root) {
        for (const { base } of fixture.straps) targets.delete(base);
        discard(fixture.root);
      }
      stock = machine.stock;
      blank = stock && makeStock(stock, boreSteps);
      if (blank) {
        if (spec.shadows) blank.mesh.castShadow = blank.mesh.receiveShadow = true;
        work.add(blank.mesh);
        blank.mesh.position.x = spec.fixture.stockOffset ?? 0;
      }
      fixture = fixtures[spec.fixture.type](work, node, spec.fixture, stock);
      if (stock?.setup) {
        control(blank.mesh, 'block', machine);
        for (const { base, stud } of fixture.straps) {
          targets.set(base, { object: base, kind: 'grip', component: machine.fixture, stud, machine });
        }
      }
    }
    if (stock?.setup) blank.mesh.position.set(stock.setup.x, 0, stock.setup.z);
    fixture?.set(machine.fixture.value);
    blank?.update();
    updateParts();
    for (const apply of animations) apply(panelOpening);
    model.updateMatrixWorld(true);
  }
  // Keep the cabinet's scene graph intact so door poses survive view changes.
  function showCabinet(show, { rack = false, closeUp = rack } = {}) {
    if (!spec.enclosure) return;
    for (const handle of panelControls) handle.heldOpen = show && closeUp;
    indicator?.show(show, rack);
    if (machine.chips) machine.chips.tray = show;
    for (const child of node(spec.enclosure.root).children) child.visible = child === base || show;
  }
  showCabinet(machine.cabinet);
  update();
  return { node, base, targets, update, showCabinet, partMesh };
}
