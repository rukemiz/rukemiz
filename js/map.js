export class MagnitMap {
  constructor(containerId, onStoreSelect) {
    this.containerId = containerId;
    this.onStoreSelect = onStoreSelect;
    this.map = null;
    this.objectManager = null;
    this.storesMap = new Map();
    this.userPlacemark = null;
  }

  async init(stores) {
    await new Promise(resolve => {
      const check = () => (window.ymaps ? ymaps.ready(resolve) : setTimeout(check, 50));
      check();
    });

    // Центр на Кемерово по умолчанию
    this.map = new ymaps.Map(this.containerId, {
      center: [55.354968, 86.087314],
      zoom: 11,
      controls: ['zoomControl']
    });

    this.objectManager = new ymaps.ObjectManager({
      clusterize: true,
      gridSize: 64,
      clusterDisableClickZoom: false,
      clusterIconLayout: 'default#pieChart'
    });

    // Клик по метке магазина (с поиском соседних точек в этом же здании)
    this.objectManager.objects.events.add('click', (e) => {
      const objectId = e.get('objectId');
      const store = this.storesMap.get(objectId);
      if (store && this.onStoreSelect) {
        const coLocated = this.findCoLocatedStores(store);
        this.onStoreSelect(store, coLocated);
      }
    });

    this.map.geoObjects.add(this.objectManager);
    this.renderStores(stores);

    // Автоподстройка карты при изменении размера окна браузера
    window.addEventListener('resize', () => {
      if (this.map) this.map.container.fitToViewport();
    });
  }

  // Поиск всех магазинов в радиусе ~35 метров (в одном ТЦ или жилом доме)
  findCoLocatedStores(targetStore) {
    const result = [];
    for (const s of this.storesMap.values()) {
      if (!s.isActive || !s.latitude || !s.longitude) continue;
      const dLat = Math.abs(s.latitude - targetStore.latitude);
      const dLon = Math.abs(s.longitude - targetStore.longitude);
      if (dLat < 0.00035 && dLon < 0.00055) {
        result.push(s);
      }
    }
    return result.length > 0 ? result : [targetStore];
  }

  getPreset(store) {
    if (store.visited) return 'islands#darkGreenDotIcon';
    switch (store.storeTypeV2) {
      case 'MM': return 'islands#redDotIcon';       // Магнит у дома
      case 'MC': return 'islands#violetDotIcon';    // Магнит Косметик
      case 'DG': return 'islands#orangeDotIcon';    // Дискаунтер / Моя Цена
      case 'GM': return 'islands#darkBlueDotIcon';  // Гипермаркет
      default:   return 'islands#blueDotIcon';
    }
  }

  renderStores(stores) {
    this.storesMap.clear();
    this.objectManager.removeAll();

    const features = stores
      .filter(s => s.isActive && s.latitude && s.longitude)
      .map(store => {
        this.storesMap.set(store.storeCode, store);
        return {
          type: 'Feature',
          id: store.storeCode,
          geometry: {
            type: 'Point',
            coordinates: [store.latitude, store.longitude]
          },
          properties: {
            hintContent: `${store.storeTypeV2} #${store.storeCode} • ${store.fullAddress}`
          },
          options: {
            preset: this.getPreset(store)
          }
        };
      });

    this.objectManager.add({
      type: 'FeatureCollection',
      features
    });
  }

  applyFilter(filterType) {
    this.objectManager.setFilter((obj) => {
      const s = this.storesMap.get(obj.id);
      if (!s) return false;
      if (filterType === 'ALL') return true;
      if (filterType === 'VISITED') return s.visited;
      if (filterType === 'UNVISITED') return !s.visited;
      return s.storeTypeV2 === filterType;
    });
  }

  focusOnStore(store) {
    if (!this.map) return;
    this.map.setCenter([store.latitude, store.longitude], 16, { duration: 300 });
  }

  locateUser() {
    if (!navigator.geolocation) return alert('Геолокация не поддерживается браузером');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = [pos.coords.latitude, pos.coords.longitude];
        this.map.setCenter(coords, 15, { duration: 300 });

        if (!this.userPlacemark) {
          this.userPlacemark = new ymaps.Placemark(
            coords,
            { hintContent: 'Ваше местоположение' },
            { preset: 'islands#blueCircleDotIcon' }
          );
          this.map.geoObjects.add(this.userPlacemark);
        } else {
          this.userPlacemark.geometry.setCoordinates(coords);
        }
      },
      () => alert('Не удалось определить местоположение. Проверьте разрешение GPS.')
    );
  }
}
