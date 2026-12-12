let connection;

function openLibrary() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open('vanguard-workshop', 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('maps', { keyPath: 'id' });
        store.createIndex('updated', 'updated');
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          connection = null;
        };
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      connection = null;
      throw error;
    });
  }
  return connection;
}

async function run(mode, action) {
  const db = await openLibrary();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('maps', mode);
    const request = action(tx.objectStore('maps'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

// A content key keeps concurrent imports idempotent, even across tabs.
export const isImported = id => id.startsWith('shared-');

async function importShared(map) {
  const canonical = JSON.stringify(map, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b, 'en')));
  });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const id = 'shared-' + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  const db = await openLibrary();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('maps', 'readwrite');
    const store = tx.objectStore('maps');
    const keys = store.getAllKeys(IDBKeyRange.bound('shared-', 'shared-\uffff'));
    let result;
    keys.onsuccess = () => {
      const exists = keys.result.includes(id);
      if (!exists && keys.result.length >= 100) return;
      if (!exists) store.add({ id, map, updated: Date.now() });
      result = { id, exists };
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
  });
}

export const library = {
  importShared,
  save: (id, map) => run('readwrite', store => store.put({ id, map, updated: Date.now() })),
  get: id => run('readonly', store => store.get(id)),
  remove: id => run('readwrite', store => store.delete(id)),
  list: async () => {
    const db = await openLibrary();
    return new Promise((resolve, reject) => {
      const rows = [];
      const tx = db.transaction('maps');
      const request = tx.objectStore('maps').index('updated').openCursor(null, 'prev');
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const { id, map, updated } = cursor.value;
        rows.push({ id, name: map.name, updated });
        cursor.continue();
      };
      tx.oncomplete = () => resolve(rows);
      tx.onabort = () => reject(tx.error);
    });
  },
};
