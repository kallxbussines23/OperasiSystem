import type { InstalledNapp } from "../napp/types";

const DB_NAME = "nexos-local";
const DB_VERSION = 1;
const STORE_NAME = "installed-apps";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable in this browser context."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open NexOS storage."));
  });
}

export class AppStore {
  async list(): Promise<InstalledNapp[]> {
    const database = await openDatabase();
    try {
      return await new Promise((resolve, reject) => {
        const request = database.transaction(STORE_NAME, "readonly")
          .objectStore(STORE_NAME).getAll();
        request.onsuccess = () => resolve(request.result as InstalledNapp[]);
        request.onerror = () => reject(request.error);
      });
    } finally {
      database.close();
    }
  }

  async get(appId: string): Promise<InstalledNapp | undefined> {
    const database = await openDatabase();
    try {
      return await new Promise((resolve, reject) => {
        const request = database.transaction(STORE_NAME, "readonly")
          .objectStore(STORE_NAME).get(appId);
        request.onsuccess = () => resolve(request.result as InstalledNapp | undefined);
        request.onerror = () => reject(request.error);
      });
    } finally {
      database.close();
    }
  }

  async install(app: InstalledNapp): Promise<void> {
    const database = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).put(app);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error("Install transaction aborted."));
      });
    } finally {
      database.close();
    }
  }

  async uninstall(appId: string): Promise<void> {
    const database = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).delete(appId);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error("Uninstall transaction aborted."));
      });
    } finally {
      database.close();
    }
  }
}

export const appStore = new AppStore();
