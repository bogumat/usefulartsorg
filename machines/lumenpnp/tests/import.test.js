import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync } from 'three/addons/libs/fflate.module.js';
import { readBoardFile } from '../simulation/board-file.js';
import { readFile } from 'node:fs/promises';
import {
  assignFeeder, autoAssign, compatibleLanes, feederGroups, importJob, importRows, parsePlacements, validateImport,
} from '../simulation/import.js';
import { lanes, pulseBoard, pulsePlacements } from '../simulation/pulse.js';
import { slots, slotFor } from '../simulation/slots.js';

const header = 'Ref,Val,Package,PosX,PosY,Rot,Side';
const parse = (...lines) => parsePlacements([header, ...lines].join('\n'));

test('KiCad placements preserve spacing, rotation and quoted values when centred on the fixture', () => {
  const rows = parsePlacements('\uFEFF' + header + '\r\n' +
    '"U1","Driver, ""A""","SOIC-8_3.9x4.9mm_P1.27mm",123.5,-70,-90,top\r\n' +
    'C1,100n,Capacitor_SMD:C_0805_2012Metric,135.5,-75,45,Front\r\n');
  const job = importJob(rows);
  const [u, c] = job.placements;
  assert.equal(rows[0].angle, -90, 'the source angle is retained before conversion to the nozzle frame');
  assert.equal(u.value, 'Driver, "A"');
  assert.deepEqual([u.type, c.type, u.angle, c.angle], ['ic', 'capacitor', -180, 45]);
  assert.deepEqual([c.x - u.x, c.y - u.y], [12, -5]);
  assert.deepEqual([(u.x + c.x) / 2, (u.y + c.y) / 2], [pulseBoard.x, pulseBoard.y]);
  assert.deepEqual(validateImport(JSON.parse(JSON.stringify(job))), job);
});

test('Feeder mapping applies to a whole group and rejects invalid slots and shared reels', () => {
  const rows = parse('D1,Amber,StatusLight,0,0,0,top', 'D2,Amber,StatusLight,0,9,0,top');
  assert.throws(() => importJob(rows), /Choose a package/);
  const sizes = parse('C1,100n,0603,0,0,0,top', 'R1,330R,0603,5,0,0,top');
  assert.deepEqual(sizes.map(p => p.suggested), ['', 'resistor'], 'a size alone cannot identify a resistor');
  const job = importJob(rows, { [rows[0].group]: 'led' });
  assert.deepEqual(job.placements.map(p => p.type), ['led', 'led']);
  const resistors = parse('R1,100,R_0603,0,0,0,top', 'R2,330,R_0603,3,0,0,top');
  assert.throws(() => importJob(resistors, { [resistors[0].group]: 'slot51' }), /feeder slot for R1/);
  assert.throws(() => importJob(resistors, { [resistors[0].group]: 'resistor', [resistors[1].group]: 'resistor' }), /one value/);
});

test('CSV and restored jobs reject ambiguous rows, unsupported sides and unreachable placements', () => {
  assert.throws(() => parse(), /at least one/);
  assert.throws(() => parse('R1,A,R_0603,0,0,0,bottom'), /top side/);
  assert.throws(() => parse('R1,A,R_0603,,0,0,top'), /Invalid position/);
  assert.throws(() => parse('R1,"A,R_0603,0,0,0,top'), /closing quote/);
  assert.throws(() => parse('R1,A,R_0603,4,0,0,top', 'r1,A,R_0603,0,0,0,top'), /Duplicate/);
  const pair = (x, y) => importJob(parse('R1,A,R_0603,0,0,0,top', 'R2,A,R_0603,' + x + ',' + y + ',90,top'));
  assert.throws(() => pair(1, 1), /overlaps/);
  assert.throws(() => pair(78, 62), /fiducial/);
  assert.throws(() => pair(90, 0), /fixture/);
  const saved = pair(12, 12);
  saved.placements[0].angle = NaN;
  assert.throws(() => validateImport(saved), /Invalid position/);
});

test('0603 values select separate reels and old jobs can keep their original slot', () => {
  const rows = parse('R1,330R,R_0603,0,0,0,top', 'R2,680 kΩ,R_0603,3,0,0,top', 'R3,1M0,R_0603,6,0,0,top');
  const job = importJob(rows);
  assert.deepEqual(job.placements.map(p => p.type), ['resistor', 'r680k', 'r1m']);
  const { kind, ...oldPart } = job.placements[1];
  const legacy = { name: job.name, placements: [{ ...oldPart, type: 'resistor' }] };
  assert.deepEqual(validateImport(legacy).placements[0], { ...legacy.placements[0], kind });
  legacy.placements[0].type = 'slot50';
  assert.throws(() => validateImport(legacy), /Choose a package/);
});

test('Group assignments reserve Pulse values and swap complete feeders across widths and rails', () => {
  const rows = parse('C1,100n,C_0805,0,0,0,top', 'C2,1uF,C_0805,5,0,0,top', 'C3,100n,C_0805,10,0,0,top',
    'R1,47R,R_0603,15,0,0,top', 'R2,330R,R_0603,20,0,0,top', 'U1,Timer,SOIC-8,30,0,0,top');
  const groups = feederGroups(rows);
  const [bypass, timing] = groups;
  assert.deepEqual(bypass.refs, ['C1', 'C3']);
  const mapping = autoAssign(groups);
  assert.equal(new Set(Object.values(mapping).map(m => m.type)).size, groups.length);
  assert.equal(mapping[timing.group].type, 'capacitor');
  assert.equal(mapping[rows[4].group].type, 'resistor');
  const swap = assignFeeder(groups, mapping, bypass.group, { type: 'resistor' });
  assert.equal(swap[rows[4].group].type, mapping[bypass.group].type);
  const job = importJob(rows, swap);
  for (const i of [0, 2]) {
    assert.equal(job.placements[i].type, 'resistor');
    assert.equal(job.placements[i].kind, 'capacitor');
  }
  assert.deepEqual(validateImport(JSON.parse(JSON.stringify(job))), job);
  const rear = assignFeeder(groups, swap, bypass.group, { type: 'slot50' });
  const exchanged = assignFeeder(groups, rear, bypass.group, { type: 'ic' });
  const moved = importJob(rows, exchanged);
  assert.deepEqual(moved.placements.at(-1), { ...job.placements.at(-1), type: 'slot50' });
  for (const i of [0, 2]) {
    assert.deepEqual(moved.placements[i], { ...job.placements[i], type: 'ic' });
  }
  assert.deepEqual(importJob(importRows(moved), exchanged), moved);
  assert.equal(assignFeeder(groups, swap, bypass.group, { type: 'slot51' }), swap);
  const empty = assignFeeder(groups, swap, bypass.group, { type: '' });
  assert.throws(() => importJob(rows, empty), /feeder slot for C1/);
});

test('Changing a substitute preserves KiCad rotation and uses the new package size and tape', () => {
  const rows = parse('Q1,Driver,OddPart,0,0,180,top', 'R1,330,R_0603,3,0,0,top');
  const groups = feederGroups(rows), key = rows[0].group;
  const initial = autoAssign(groups);
  assert.deepEqual(initial[key], { type: '', kind: '' });
  const mapping = assignFeeder(groups, initial, key, { kind: 'transistor' });
  const swapped = assignFeeder(groups, mapping, key, { type: 'r1m' });
  assert.deepEqual(autoAssign(groups, swapped), mapping, 'auto-assign keeps the selected substitute');
  const job = importJob(rows, swapped);
  assert.equal(job.placements[0].angle, 90);
  const reopened = importRows(job);
  assert.deepEqual(importJob(reopened, swapped), job);
  const resistor = assignFeeder(groups, swapped, key, { kind: 'resistor' });
  assert.equal(importJob(reopened, resistor).placements[0].angle, 180);
  const ic = assignFeeder(groups, swapped, key, { kind: 'ic' });
  assert.equal(ic[key].type, 'r1m', 'changing the installed width preserves a manually chosen slot');
  assert.throws(() => importJob(reopened, ic), /overlaps/);
});

test('The two 25-position blades are mirrored and preserve the original Pulse slot keys', () => {
  assert.equal(slots.length, 50);
  for (let i = 0; i < 25; i++) {
    const front = slots[i], rear = slots[i + 25];
    assert.deepEqual([front.slot, front.rear, front.y], [i + 1, false, 36]);
    assert.deepEqual([rear.slot, rear.rear, rear.y], [i + 26, true, 420]);
    assert.ok(Math.abs(front.x - (30.8 + i * 15.6)) < 1e-8);
    assert.equal(rear.x, slots[24 - i].x);
  }
  for (const lane of lanes) {
    assert.equal(slotFor(lane.type).slot, lane.slot);
    assert.equal(slotFor(lane.type).x, lane.x);
  }
  assert.deepEqual(compatibleLanes('resistor'), slots);
  assert.deepEqual(compatibleLanes('ic'), slots);
  assert.deepEqual(compatibleLanes('unknown'), []);
});

test('Both rails accept 50 distinct SOIC reels and reject a 51st group', () => {
  const rows = parse(...Array.from({ length: 51 }, (_, i) =>
    `U${i + 1},IC${i + 1},SOIC-8,${i % 10 * 8},${Math.floor(i / 10) * 8},0,top`));
  const job = importJob(rows.slice(0, 50));
  const assigned = job.placements.map(p => slotFor(p.type));
  assert.equal(new Set(assigned).size, 50);
  assert.ok(assigned.slice(0, 25).every(slot => !slot.rear));
  assert.ok(assigned.slice(25).every(slot => slot.rear));
  assert.deepEqual(validateImport(JSON.parse(JSON.stringify(job))), job);
  const groups = feederGroups(rows);
  const mapping = autoAssign(groups);
  const last = groups[50].group, first = groups[0].group;
  assert.deepEqual(mapping[last], { type: '', kind: 'ic' });
  const changed = assignFeeder(groups, mapping, last, { type: mapping[first].type });
  assert.equal(changed[first].type, '');
  assert.throws(() => importJob(rows, changed), /51 feeders.*50 slots/);
});

test('Double-slot feeders stay on one blade, reserve both slots and can move after auto-assign', () => {
  const rows = parse('C1,47u,CP_Elec_Panasonic_FK_D6.3_H5.8,0,0,0,top', 'R1,10k,R_0603,12,0,0,top');
  const [cap, r] = rows.map(row => row.group);
  const groups = feederGroups(rows);
  const original = autoAssign(groups);
  assert.equal(original[cap].type, 'slot1');
  const move = (mapping, key, type) => assignFeeder(groups, mapping, key, { type });
  assert.equal(move(original, r, 'slot2'), original, 'second position is reserved');
  const front = move(original, cap, 'slot24');
  const rear = move(front, cap, 'slot49');
  assert.equal(importJob(rows, front).placements[0].type, 'slot24');
  assert.equal(importJob(rows, rear).placements[0].type, 'slot49');
  for (const type of ['slot25', 'slot50']) {
    assert.equal(move(original, cap, type), original);
    assert.throws(() => importJob(rows, { [cap]: type }), /two adjacent slots/);
  }
  assert.throws(() => importJob(rows, { ...rear, [r]: 'slot50' }), /Slot 50/);
  const withNeighbour = move(original, r, 'slot50');
  assert.equal(move(withNeighbour, cap, 'slot49'), withNeighbour, 'do not evict the neighbour');
  const swapped = move(move(original, r, 'slot49'), cap, 'slot49');
  assert.equal(swapped[cap].type, 'slot49');
  assert.equal(swapped[r].type, 'slot1');
});

test('Auto-assign packs twelve 16 mm feeders and a single on each blade', () => {
  const groups = Array.from({ length: 25 }, (_, i) => ({ group: 'can' + i, suggested: 'panasonicFK' }));
  const singles = ['a', 'b', 'c'].map(group => ({ group, suggested: 'c0603', value: group }));
  const mapping = autoAssign([...singles, ...groups]);
  assert.equal(slotFor(mapping.can11.type).slot, 23);
  assert.equal(mapping.can12.type, 'slot26');
  assert.equal(mapping.can23.type, 'slot48');
  assert.equal(mapping.can24.type, '');
  assert.deepEqual(singles.map(s => mapping[s.group].type), ['slot25', 'slot50', '']);
});

test('A saved substitution remains editable while a new import gets the native package', () => {
  const rows = parse('U1,ADS1115,VSSOP-10_3x3mm_P0.5mm,0,0,0,top');
  const job = importJob(rows);
  const old = { ...job, placements: [{ ...job.placements[0], kind: 'transistor' }] };
  assert.throws(() => validateImport(old), /VSSOP-10/);
  const saved = validateImport(old, true);
  assert.equal(saved.placements[0].substitute, true);
  assert.equal(importRows(saved)[0].suggested, '');
  assert.deepEqual(importJob(importRows(saved), { [rows[0].group]: saved.placements[0] }), saved);
});

test('The downloadable KiCad job lands all 42 parts in the built-in board’s nozzle frame', async () => {
  const file = new URL('../hardware/pulse-12/pulse-12-top.csv', import.meta.url);
  const rows = parsePlacements(await readFile(file, 'utf8'));
  const job = importJob(rows);
  assert.equal(job.placements.length, pulsePlacements.length);
  for (const target of pulsePlacements) {
    const p = job.placements.find(item => item.ref === target.ref);
    assert.equal(p?.type, target.type, target.ref);
    assert.ok(Math.hypot(p.x - target.x, p.y - target.y) < .000002, target.ref);
    assert.equal(p.angle, target.angle, target.ref);
  }
});

test('The project ZIP imports its placement CSV beside the BOM and keeps the plot origin on remap', async () => {
  const read = name => readFile(new URL('../hardware/pulse-12/' + name, import.meta.url));
  const names = JSON.parse(await read('archive.json'));
  const files = {};
  for (const name of names) files['pulse-12/' + name] = await read(name);
  const { name, rows, artwork } = readBoardFile(zipSync(files), 'pulse-12.zip');
  const job = importJob(rows, {}, name, artwork);
  assert.equal(job.placements.length, 42);
  assert.equal(job.artwork.holes.length, 26);
  const [one] = importRows(job);
  const sparse = importJob([one], {}, name, artwork);
  assert.deepEqual(sparse.placements[0], job.placements[0], 'a single part stays on its pads');
  assert.deepEqual(validateImport(JSON.parse(JSON.stringify(sparse))), sparse);
  const positions = files['pulse-12/pulse-12-top.csv'];
  assert.throws(() => readBoardFile(zipSync({ 'x.csv': positions }), name), /Edge.Cuts/);
  assert.throws(() => readBoardFile(zipSync({ 'x.csv': positions, 'y.csv': positions }), name), /one top-side/);
  assert.throws(() => readBoardFile(zipSync({ 'x.csv': new Uint8Array(65537) }), name), /64 KiB/);
  assert.throws(() => readBoardFile(positions, name), /ZIP/);
});
