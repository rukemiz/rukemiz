const TYPE_ALIASES = {
  MM: 'мм у дома',
  MC: 'мк косметик',
  DG: 'мд моя цена дискаунтер',
  GM: 'гм гипермаркет',
  ME: 'мэ экстра'
};
const STOP_WORDS = new Set(['ул', 'улица', 'г', 'город', 'д', 'дом']);

export class SmartSearch {
  constructor(stores) {
    this.setStores(stores);
  }

  setStores(stores) {
    this.entries = (stores || []).map(store => {
      const code = this.normalize(store.storeCode);
      const index = this.normalize(
        [code, store.storeTypeV2, TYPE_ALIASES[store.storeTypeV2], store.fullAddress]
          .filter(Boolean)
          .join(' ')
      );
      return { store, code, index, words: new Set(index.split(' ')) };
    });
  }

  normalize(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[,."«»()#№;:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  search(query, limit = 25, predicate = () => true) {
    const cleanQuery = this.normalize(query);
    if (!cleanQuery) return [];

    const all = cleanQuery.split(' ');
    const meaningful = all.filter(t => !STOP_WORDS.has(t));
    const tokens = meaningful.length ? meaningful : all;
    const scored = [];

    for (const { store, code, index, words } of this.entries) {
      if (!store.isActive || !predicate(store)) continue;
      if (!tokens.every(t => index.includes(t))) continue;

      let score = store.visited ? 0 : 2;
      if (code === cleanQuery) score += 100;
      else if (cleanQuery.length >= 3 && code.startsWith(cleanQuery)) score += 60;
      score += tokens.filter(t => words.has(t)).length * 20;

      scored.push({ store, score });
    }

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(item => item.store);
  }
}
