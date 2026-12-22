// The offline vault: AES-256-GCM with a PBKDF2-SHA-256 key (200,000 iterations).
// The envelope is the same in every version: base64( salt[16] | iv[12] | ciphertext+tag ).
// Nothing here uses the network. The password is never stored; while the vault is open,
// the page holds only a key that cannot be exported.
const DB = "FinSecretary";
const STORE = "vault";
const FILES = "files"; // receipts and scans, each sealed on its own with the vault key
const HANDLES = "handles"; // the folders the family chose; the browser keeps them, and asks before reading
const ITERATIONS = 200000;

function toBase64(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
function fromBase64(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

export async function deriveKey(password, salt) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function seal(data, key, salt) {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // a fresh IV for every save
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(data))));
  const out = new Uint8Array(28 + body.length);
  out.set(salt, 0); out.set(iv, 16); out.set(body, 28);
  return toBase64(out);
}

/** Open an envelope. A wrong password or one changed byte throws. */
export async function unseal(envelope, password) {
  const bytes = fromBase64(envelope);
  const salt = bytes.slice(0, 16);
  const key = await deriveKey(password, salt);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(16, 28) }, key, bytes.slice(28));
  return { data: JSON.parse(new TextDecoder().decode(plain)), key, salt };
}

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 3);
    request.onupgradeneeded = () => {
      for (const name of [STORE, FILES, HANDLES]) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function run(mode, work, store = STORE) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const request = work(tx.objectStore(store));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export const storage = {
  read: () => run("readonly", (s) => s.get("main")),
  write: (envelope) => run("readwrite", (s) => s.put({ v: 5, e: envelope }, "main")),
  clear: async () => { await run("readwrite", (s) => s.clear(), FILES); await run("readwrite", (s) => s.clear(), HANDLES); return run("readwrite", (s) => s.delete("main")); },
  handles: {
    get: (id) => run("readonly", (s) => s.get(id), HANDLES),
    put: (id, handle) => run("readwrite", (s) => s.put(handle, id), HANDLES),
    delete: (id) => run("readwrite", (s) => s.delete(id), HANDLES),
  },
  files: {
    get: (id) => run("readonly", (s) => s.get(id), FILES),
    put: (id, envelope) => run("readwrite", (s) => s.put(envelope, id), FILES),
    delete: (id) => run("readwrite", (s) => s.delete(id), FILES),
    all: async () => { const keys = await run("readonly", (s) => s.getAllKeys(), FILES); return Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await storage.files.get(k)]))); },
    clear: () => run("readwrite", (s) => s.clear(), FILES),
  },
};

/** One open vault. `demo` sessions live in memory only and are never written to disk. */
export class VaultSession {
  constructor() { this.key = null; this.salt = null; this.last = undefined; this.queue = Promise.resolve(); }
  get open() { return !!this.key; }
  async create(password, data) {
    this.salt = crypto.getRandomValues(new Uint8Array(16));
    this.key = await deriveKey(password, this.salt);
    this.last = undefined;
    try { await this.save(data); } catch (e) { this.lock(); throw e; }
  }
  /** Always opens what is stored now, never a copy read earlier. */
  async unlock(password) {
    await this.queue.catch(() => {});
    const envelope = (await storage.read())?.e;
    const opened = await unseal(envelope, password);
    this.key = opened.key; this.salt = opened.salt; this.last = envelope;
    return opened.data;
  }
  /** Saves run one at a time, so an older save never lands on a newer one. */
  save(data) {
    if (!this.key) return Promise.resolve(false);
    const { key, salt } = this;
    const snapshot = structuredClone(data);
    this.queue = this.queue.catch(() => {}).then(async () => {
      // Another tab may have saved or erased the vault since. Never write over that.
      if ((await storage.read())?.e !== this.last) throw new Error("changed elsewhere");
      const envelope = await seal(snapshot, key, salt);
      await storage.write(envelope); this.last = envelope;
      return true;
    });
    return this.queue;
  }
  /** Seal one file with the vault key. `data` is base64. */
  async saveFile(id, file) {
    if (!this.key) throw new Error("The vault is locked.");
    await storage.files.put(id, await seal(file, this.key, this.salt));
  }
  async readFile(id) {
    if (!this.key) throw new Error("The vault is locked.");
    const envelope = await storage.files.get(id);
    if (!envelope) throw new Error("That file is not in this vault.");
    const bytes = Uint8Array.from(atob(envelope), (c) => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(16, 28) }, this.key, bytes.slice(28));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  lock() { this.key = null; this.salt = null; }
}
