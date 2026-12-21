import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeSnapshot, loadSnapshot, saveSnapshot, clearSession } from '../website/workshop/session-store.js';

test('old tab snapshots still load and unknown schemas are rejected', () => {
  const legacy = { version: 3, slot: 1 };
  assert.deepEqual(decodeSnapshot(JSON.stringify(legacy)), legacy);
  assert.throws(() => decodeSnapshot('{"schema": 100}'), /Incompatible/);
});

test('failed overflow saves report an error, preserve prior storage and let the tab retry', async t => {
  let blocked = false;
  const store = new Map();
  globalThis.sessionStorage = {
    getItem: key => store.get(key),
    setItem(key, data) {
      if (blocked) throw Error('Quota exceeded');
      store.set(key, data);
    },
    removeItem: key => store.delete(key),
  };
  t.after(() => { delete globalThis.sessionStorage; });
  assert.equal(await saveSnapshot('test', { count: 5 }), '');
  const old = [...store.values()];
  blocked = true;
  assert.match(await saveSnapshot('test', { count: 6 }), /could not be saved/);
  assert.deepEqual([...store.values()], old);
  assert.equal((await loadSnapshot('test')).data.count, 6);
  blocked = false;
  assert.equal(await saveSnapshot('test', { count: 7 }), '');
  assert.deepEqual(await loadSnapshot('test'), { data: { count: 7 } });
  clearSession('test');
  assert.deepEqual(await loadSnapshot('test'), { data: null });
});
