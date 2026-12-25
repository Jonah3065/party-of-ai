/** Characters and sessions in IndexedDB. Settings in localStorage. Both stay on device. */

const DB_NAME = "party-of-ai";
const DB_VERSION = 1;
const SETTINGS_KEY = "poa.settings";

export const DEFAULT_SETTINGS = {
  apiKey: "",
  model: "gemini-3.8-flash",
  theme: "system",
  muted: false,
  rulesId: "dnd5e",
};

function openDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error("IndexedDB is not available."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("characters")) db.createObjectStore("characters", { keyPath: "id" });
      if (!db.objectStoreNames.contains("sessions")) db.createObjectStore("sessions", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open storage."));
  });
}

function storeAction(storeName, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error || new Error("Storage failed."));
    };
    try {
      const result = fn(store);
      if (result && typeof result.then === "function") result.then(finish, fail);
      else tx.oncomplete = () => finish(result);
    } catch (error) {
      fail(error);
    }
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error || new Error("Storage aborted."));
  }));
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  const next = { ...DEFAULT_SETTINGS, ...settings };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  return next;
}

export async function loadCharacters() {
  try {
    const rows = await storeAction("characters", "readonly", (store) => requestAll(store));
    return rows.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  } catch {
    return readLocalArray("poa.characters");
  }
}

export async function saveCharacter(character) {
  character.updatedAt = new Date().toISOString();
  try {
    await storeAction("characters", "readwrite", (store) => store.put(character));
  } catch {
    const all = readLocalArray("poa.characters").filter((row) => row.id !== character.id);
    all.push(character);
    localStorage.setItem("poa.characters", JSON.stringify(all));
  }
  return character;
}

export async function deleteCharacter(id) {
  try {
    await storeAction("characters", "readwrite", (store) => store.delete(id));
  } catch {
    const all = readLocalArray("poa.characters").filter((row) => row.id !== id);
    localStorage.setItem("poa.characters", JSON.stringify(all));
  }
}

export async function loadSessions() {
  try {
    const rows = await storeAction("sessions", "readonly", (store) => requestAll(store));
    return rows.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  } catch {
    return readLocalArray("poa.sessions");
  }
}

export async function saveSession(session) {
  session.updatedAt = new Date().toISOString();
  try {
    await storeAction("sessions", "readwrite", (store) => store.put(session));
  } catch {
    const all = readLocalArray("poa.sessions").filter((row) => row.id !== session.id);
    all.push(session);
    localStorage.setItem("poa.sessions", JSON.stringify(all));
  }
  return session;
}

export async function deleteSession(id) {
  try {
    await storeAction("sessions", "readwrite", (store) => store.delete(id));
  } catch {
    const all = readLocalArray("poa.sessions").filter((row) => row.id !== id);
    localStorage.setItem("poa.sessions", JSON.stringify(all));
  }
}

export function exportPayload(characters, sessions) {
  return {
    app: "party-of-ai",
    version: 1,
    exportedAt: new Date().toISOString(),
    characters,
    sessions,
  };
}

export function parseImport(data) {
  if (!data || typeof data !== "object") throw new Error("That file is empty.");
  const characters = Array.isArray(data.characters) ? data.characters.filter((row) => row && row.id && row.name) : [];
  const sessions = Array.isArray(data.sessions) ? data.sessions.filter((row) => row && row.id) : [];
  if (!characters.length && !sessions.length) throw new Error("No characters or sessions were in that file.");
  return { characters, sessions };
}

function requestAll(store) {
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

function readLocalArray(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
