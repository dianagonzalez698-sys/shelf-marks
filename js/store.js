// IndexedDB wrapper. Every call resolves or rejects — nothing throws
// synchronously — and every failure is reported through onStorageError so the
// UI can show a banner instead of silently losing a book.

const DB_NAME = 'shelf-marks';
const DB_VERSION = 5;   // 5 added: literary notebook entries
// The upgrade handler creates any store missing from this list, so adding a
// name here plus bumping DB_VERSION is a safe, data-preserving migration.
export const STORES = [
  'books', 'settings', 'challenges', 'unlocks', 'images', 'meta',
  'assets',   // your uploaded photographs, paintings, textures and cutouts
  'layouts',  // the editorial section arrangement for each page
  'words',    // a word of the year/season, and where you met it
  'canvas',   // independent, movable text and artwork on each editorial page
  'notebook', // essays, quotations and reflections separate from book metadata
];

let dbPromise = null;
let lastError = null;
const errorListeners = new Set();

// The published site is read-only. Rather than audit every caller, writes are
// refused here: a visitor's stray tap resolves successfully and changes
// nothing, so the page they are reading can never drift from what was
// published. Reads are untouched -- nothing calls them in public mode anyway.
let readOnly = false;

export function setReadOnly(value) { readOnly = !!value; }
export function isReadOnly() { return readOnly; }

export function onStorageError(fn) {
  errorListeners.add(fn);
  if (lastError) fn(lastError);
  return () => errorListeners.delete(fn);
}

function reportError(message, err) {
  lastError = { message, detail: err ? String(err.message || err) : '' };
  if (err) console.error('[shelf-marks]', message, err);
  errorListeners.forEach((fn) => {
    try { fn(lastError); } catch (_) { /* a broken listener must not break storage */ }
  });
}

function friendly(err) {
  const name = err && err.name;
  if (name === 'QuotaExceededError') {
    return 'The device is out of storage space. Remove a bookmark photo or two and try again.';
  }
  if (name === 'InvalidStateError' || name === 'SecurityError') {
    return 'This browser is blocking local storage. Private Browsing on Safari does this — open Shelf Marks in a normal tab.';
  }
  if (name === 'VersionError') {
    return 'This device has a newer version of the Shelf Marks database. Reload the page.';
  }
  return 'Could not reach local storage on this device.';
}

export function open() {
  if (readOnly) return Promise.reject(new Error('Public mode does not open the private database'));
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    let request;
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        throw Object.assign(new Error('IndexedDB unavailable'), { name: 'InvalidStateError' });
      }
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reportError(friendly(err), err);
      reject(err);
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' });
        }
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        // A newer tab/version may upgrade the database. Close this connection
        // and clear the cached promise so the next operation can reopen it.
        db.close();
        if (dbPromise) dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      const err = request.error || new Error('open failed');
      reportError(friendly(err), err);
      reject(err);
    };
    request.onblocked = () => {
      reportError('Another Shelf Marks tab is holding the database open. Close it and reload.');
    };
  });

  // A failed open should not poison every later attempt.
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

function run(storeName, mode, work) {
  return open().then((db) => new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(storeName, mode);
    } catch (err) {
      reportError(friendly(err), err);
      reject(err);
      return;
    }
    let result;
    try {
      result = work(tx.objectStore(storeName));
    } catch (err) {
      reportError(friendly(err), err);
      try { tx.abort(); } catch (_) {}
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
    tx.onerror = tx.onabort = () => {
      const err = tx.error || new Error('transaction failed');
      reportError(friendly(err), err);
      reject(err);
    };
  }));
}

export async function getAll(storeName) {
  try {
    const req = await run(storeName, 'readonly', (s) => ({ __req: s.getAll() }));
    return Array.isArray(req) ? req : [];
  } catch (_) {
    return [];
  }
}

export async function get(storeName, id) {
  try {
    return await run(storeName, 'readonly', (s) => ({ __req: s.get(id) }));
  } catch (_) {
    return undefined;
  }
}

export async function put(storeName, value) {
  if (readOnly) return value;
  await run(storeName, 'readwrite', (s) => { s.put(value); });
  return value;
}

export async function putMany(storeName, values) {
  if (readOnly) return 0;
  if (!values.length) return 0;
  await run(storeName, 'readwrite', (s) => { values.forEach((v) => s.put(v)); });
  return values.length;
}

/**
 * Commit writes across multiple stores in one IndexedDB transaction.
 * If any write fails, IndexedDB aborts the whole transaction.
 */
export async function putManyAcross(groups) {
  if (readOnly) return 0;
  const valid = (groups || []).filter((g) => g && Array.isArray(g.values) && g.values.length);
  if (!valid.length) return 0;
  const names = [...new Set(valid.map((g) => g.storeName))];
  const db = await open();
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(names, 'readwrite');
      for (const group of valid) {
        const target = tx.objectStore(group.storeName);
        for (const value of group.values) target.put(value);
      }
    } catch (err) {
      try { if (tx) tx.abort(); } catch (_) {}
      reportError(friendly(err), err);
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(valid.reduce((n, g) => n + g.values.length, 0));
    tx.onerror = tx.onabort = () => {
      const err = tx.error || new Error('multi-store transaction failed');
      reportError(friendly(err), err);
      reject(err);
    };
  });
}

export async function remove(storeName, id) {
  if (readOnly) return;
  await run(storeName, 'readwrite', (s) => { s.delete(id); });
}

export async function clear(storeName) {
  if (readOnly) return;
  await run(storeName, 'readwrite', (s) => { s.clear(); });
}

export async function estimate() {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const { usage, quota } = await navigator.storage.estimate();
      return { usage, quota };
    }
  } catch (_) { /* not supported — not worth surfacing */ }
  return null;
}
