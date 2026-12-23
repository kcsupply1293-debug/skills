// Finished and pending shots, kept in this browser with IndexedDB.
// Falls back to memory where storage is blocked, such as private windows.
const memory = new Map();
let opening;

function open() {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open('keygrip', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('takes', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return opening;
}

async function run(mode, action) {
  const db = await open();
  if (!db) return undefined;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('takes', mode);
    const req = action(tx.objectStore('takes'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Storage failed'));
  });
}

/** Returns false when the take could only be kept until the page closes. */
export async function save(take) {
  memory.set(take.id, take);
  try { return (await run('readwrite', (s) => s.put(take))) !== undefined; } catch { return false; }
}
export async function remove(id) {
  memory.delete(id);
  try { await run('readwrite', (s) => s.delete(id)); } catch { /* already gone from memory */ }
}
export async function all() {
  let stored = [];
  try { stored = (await run('readonly', (s) => s.getAll())) ?? []; } catch { /* memory only */ }
  const merged = new Map(stored.map((t) => [t.id, t]));
  for (const [id, take] of memory) merged.set(id, take);
  return [...merged.values()].sort((a, b) => b.created - a.created);
}
