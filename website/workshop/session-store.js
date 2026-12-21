// Keep the existing per-tab key. Large snapshots spill to IndexedDB, with
// only an opaque pointer in the tab. Never publish a pointer before commit.
const key = id => 'usefularts:shop:v1:' + id;
const prefix = 'idb:';
const writes = new Map();
const failed = new Map();
const unsaved = 'Work could not be saved. Keep this tab open and retry.';
const unavailable = 'Saved work unavailable. Retry before starting over.';
let database;

function open() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open('usefularts-workshop', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('snapshots').createIndex('time', 'time');
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { database = null; db.close(); };
      resolve(db);
    };
    request.onblocked = request.onerror = () => reject(Error('Storage unavailable'));
  }).catch(error => { database = null; throw error; });
  return database;
}

async function transaction(mode, execute) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', mode);
    const request = execute(tx.objectStore('snapshots'));
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error);
  });
}

const remove = token => transaction('readwrite', store => store.delete(token)).catch(() => {});
function pointer(id) {
  const stored = sessionStorage.getItem(key(id));
  return stored?.startsWith(prefix) ? stored : null;
}

export function clearSession(id) {
  writes.delete(id);
  failed.delete(id);
  try {
    const previous = pointer(id);
    sessionStorage.removeItem(key(id));
    if (previous) void remove(previous);
  } catch { /* Storage may be disabled. Reset still clears the in-memory session. */ }
}

export function saveSnapshot(id, snapshot) {
  let json, previous;
  try {
    json = JSON.stringify({ schema: 2, snapshot });
    previous = pointer(id);
    sessionStorage.setItem(key(id), json);
    writes.delete(id);
    failed.delete(id);
    if (previous) void remove(previous);
    return '';
  } catch {
    if (!json) return unsaved;
  }

  const current = writes.get(id);
  if (current?.json === json) return current.done;
  const entry = { json };
  writes.set(id, entry);
  entry.done = (async () => {
    let token;
    try {
      token = prefix + crypto.randomUUID();
      await transaction('readwrite', store => {
        // Sweep abandoned tab data on large writes, without scanning the values.
        const stale = store.index('time').openKeyCursor(IDBKeyRange.upperBound(Date.now() - 7 * 86400000));
        stale.onsuccess = () => {
          const cursor = stale.result;
          if (!cursor) return;
          if (cursor.primaryKey !== previous) store.delete(cursor.primaryKey);
          cursor.continue();
        };
        return store.put({ json, time: Date.now() }, token);
      });
      if (writes.get(id) !== entry) { void remove(token); return ''; }
      sessionStorage.setItem(key(id), token);
      if (previous) void remove(previous);
      failed.delete(id);
      return '';
    } catch {
      if (token) void remove(token);
      if (writes.get(id) === entry) {
        writes.delete(id);
        failed.set(id, json);
        return unsaved;
      }
      return '';
    }
  })();
  return entry.done;
}

export function decodeSnapshot(json) {
  const data = JSON.parse(json ?? 'null');
  if (data?.schema == null) return data;
  if (data.schema !== 2) throw Error('Incompatible session');
  return data.snapshot;
}

export function readSnapshot(id) {
  return decodeSnapshot(sessionStorage.getItem(key(id)));
}

export async function loadSnapshot(id) {
  await writes.get(id)?.done;
  if (failed.has(id)) return { data: decodeSnapshot(failed.get(id)), warning: unsaved };
  let json;
  try { json = sessionStorage.getItem(key(id)); }
  catch { return { data: null, warning: unsaved }; }
  try {
    if (json?.startsWith(prefix)) {
      const row = await transaction('readonly', store => store.get(json));
      if (!row) throw Error('Save missing');
      json = row.json;
    }
    return { data: decodeSnapshot(json) };
  } catch {
    // Do not let a transient database failure overwrite a recoverable save.
    return { error: unavailable };
  }
}
