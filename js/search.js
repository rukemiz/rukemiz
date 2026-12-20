export class SmartSearch {
  constructor(stores) {
    this.setStores(stores);
  }

  setStores(stores) {
    this.stores = stores.map(store => ({
      ...store,
      _searchIndex: this.normalize(`${store.storeCode} ${store.storeTypeV2} ${store.fullAddress}`)
    }));
  }

  normalize(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[,."«»()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  search(query, limit = 25) {
    const cleanQuery = this.normalize(query);
    if (!cleanQuery) return [];

    const tokens = cleanQuery.split(' ').filter(Boolean);

    const scored = [];

    for (const store of this.stores) {
      const idx = store._searchIndex;
      // Все слова/токены из запроса должны встретиться в индексе
      const allMatch = tokens.every(token => idx.includes(token));
      if (!allMatch) continue;

      let score = 0;

      // Приоритет 1: точное совпадение кода магазина или начало кода
      if (store.storeCode === cleanQuery) score += 100;
      else if (store.storeCode.startsWith(cleanQuery)) score += 60;

      // Приоритет 2: точное совпадение токена как отдельного слова/номера дома (например, "7" или "28/3")
      const words = idx.split(' ');
      for (const token of tokens) {
        if (words.includes(token)) score += 20;
      }

      // Непосещённые магазины поднимаем чуть выше при равном совпадении
      if (!store.visited) score += 2;

      scored.push({ store, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(item => item.store);
  }
}
