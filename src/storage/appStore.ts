import type { InstalledNapp } from "../napp/types";

const DB_NAME = "nexos-local";
const DB_VERSION = 2;
const STORE_NAME = "installed-apps";
const DATA_STORE = "app-data";

interface AppDataRecord { id: string; appId: string; key: string; value: unknown; }

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB is unavailable in this browser context.")); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: "id" });
      if (!database.objectStoreNames.contains(DATA_STORE)) database.createObjectStore(DATA_STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open NexOS storage."));
  });
}

export class AppStore {
  async list(): Promise<InstalledNapp[]> {
    const database = await openDatabase();
    try { return await new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result as InstalledNapp[]);
      request.onerror = () => reject(request.error);
    }); } finally { database.close(); }
  }
  async get(appId: string): Promise<InstalledNapp | undefined> {
    const database = await openDatabase();
    try { return await new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(appId);
      request.onsuccess = () => resolve(request.result as InstalledNapp | undefined);
      request.onerror = () => reject(request.error);
    }); } finally { database.close(); }
  }
  async install(app: InstalledNapp): Promise<void> {
    const database = await openDatabase();
    try { await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(app);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Install transaction aborted."));
    }); } finally { database.close(); }
  }
  async uninstall(appId: string): Promise<void> {
    const database = await openDatabase();
    try { await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction([STORE_NAME, DATA_STORE], "readwrite");
      transaction.objectStore(STORE_NAME).delete(appId);
      const data = transaction.objectStore(DATA_STORE);
      const request = data.getAllKeys();
      request.onsuccess = () => request.result.forEach((key) => { if (String(key).startsWith(appId + "::")) data.delete(key); });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Uninstall transaction aborted."));
    }); } finally { database.close(); }
  }
  async getData(appId: string, key: string): Promise<unknown> {
    const database = await openDatabase();
    try { return await new Promise((resolve, reject) => {
      const request = database.transaction(DATA_STORE, "readonly").objectStore(DATA_STORE).get(appId + "::" + key);
      request.onsuccess = () => resolve((request.result as AppDataRecord | undefined)?.value);
      request.onerror = () => reject(request.error);
    }); } finally { database.close(); }
  }
  async setData(appId: string, key: string, value: unknown): Promise<void> {
    const database = await openDatabase();
    try { await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(DATA_STORE, "readwrite");
      transaction.objectStore(DATA_STORE).put({ id: appId + "::" + key, appId, key, value } satisfies AppDataRecord);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    }); } finally { database.close(); }
  }
  async removeData(appId: string, key: string): Promise<void> {
    const database = await openDatabase();
    try { await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(DATA_STORE, "readwrite");
      transaction.objectStore(DATA_STORE).delete(appId + "::" + key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    }); } finally { database.close(); }
  }
}
export const appStore = new AppStore();
