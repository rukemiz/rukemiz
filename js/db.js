const DB_NAME = 'MagnitKuzbassDB';
const DB_VERSION = 1;

export class StoreDB {
  constructor() {
    this.db = null;
  }

  async init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('stores')) {
          db.createObjectStore('stores', { keyPath: 'storeCode' });
        }
      };

      request.onsuccess = (e) => {
        this.db = e.target.result;
        resolve();
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async seedInitialDataIfEmpty(forceReload = false) {
    if (!forceReload) {
      const existing = await this.getAllStores();
      if (existing.length > 0) return existing;
    }

    const [storesRes, geoRes] = await Promise.all([
      fetch('./data/stores_merged.json'),
      fetch('./data/geocoded_addresses.json')
    ]);

    const storesRaw = await storesRes.json();
    const geoCache = await geoRes.json();

    const merged = storesRaw
      .filter(s => s.isActive !== false)
      .map(store => {
        const rawAddr = store.address || geoCache[store.storeCode] || 'Адрес не указан';
        const cleanAddr = rawAddr.replace(/\\\//g, '/').replace(/\\\\/g, '/');

        return {
          ...store,
          fullAddress: cleanAddr,
          visited: false,
          visitedAt: null,
          comment: ''
        };
      });

    await this.saveStoresBulk(merged, forceReload);
    return merged;
  }

  async saveStoresBulk(stores, clearFirst = false) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('stores', 'readwrite');
      const storeObj = tx.objectStore('stores');
      if (clearFirst) storeObj.clear();
      stores.forEach(s => storeObj.put(s));
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }

  async getAllStores() {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('stores', 'readonly');
      const req = tx.objectStore('stores').getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  async updateStore(store) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('stores', 'readwrite');
      tx.objectStore('stores').put(store);
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }
}
