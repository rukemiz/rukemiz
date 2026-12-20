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
        if (!db.objectStoreNames.contains('acts')) {
          const actStore = db.createObjectStore('acts', { keyPath: 'id', autoIncrement: true });
          actStore.createIndex('storeCode', 'storeCode', { unique: false });
        }
        if (!db.objectStoreNames.contains('tasks')) {
          db.createObjectStore('tasks', { keyPath: 'id', autoIncrement: true });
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

    await this.saveStoresBulk(merged);
    return merged;
  }

  async saveStoresBulk(stores) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('stores', 'readwrite');
      const storeObj = tx.objectStore('stores');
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

  // Добавить фото акта к магазину
  async addActPhoto(storeCode, blob, note = '') {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('acts', 'readwrite');
      const req = tx.objectStore('acts').add({
        storeCode,
        blob,
        note,
        createdAt: new Date().toISOString()
      });
      req.onsuccess = () => resolve(req.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  // Получить все фото актов для конкретного магазина
  async getActsByStore(storeCode) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('acts', 'readonly');
      const index = tx.objectStore('acts').index('storeCode');
      const req = index.getAll(storeCode);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  // Удалить фото акта по ID
  async deleteActPhoto(id) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('acts', 'readwrite');
      tx.objectStore('acts').delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }
    // Добавить новую заявку
  async addTask(task) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('tasks', 'readwrite');
      const req = tx.objectStore('tasks').add({
        ...task,
        isDone: false,
        createdAt: new Date().toISOString()
      });
      req.onsuccess = () => resolve(req.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  // Получить все заявки
  async getAllTasks() {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('tasks', 'readonly');
      const req = tx.objectStore('tasks').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  // Обновить заявку (например, отметить выполненной)
  async updateTask(task) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('tasks', 'readwrite');
      tx.objectStore('tasks').put(task);
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }

  // Удалить заявку
  async deleteTask(id) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('tasks', 'readwrite');
      tx.objectStore('tasks').delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }

}
