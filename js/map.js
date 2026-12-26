export class MagnitMap {
  constructor(containerId, onStoreSelect) {
    this.containerId = containerId;
    this.onStoreSelect = onStoreSelect;
    this.map = null;
    this.objectManager = null;
    this.storesMap = new Map();
    this.userPlacemark = null;
    this._resizeTimer = null;
  }

  async init(stores) {
    await new Promise((resolve, reject) => {
      let attempts = 0;
      const check = () => {
        if (window.ymaps) return ymaps.ready(resolve);
        if (++attempts > 200) return reject(new Error('Yandex Maps API не загрузилось'));
        setTimeout(check, 50);
      };
      check();
    });

    this.map = new ymaps.Map(
      this.containerId,
      {
        center: [55.354968, 86.087314],
        zoom: 11,
        controls: ['zoomControl']
      },
      {
        minZoom: 8,
        maxZoom: 19
      }
    );

    this.objectManager = new ymaps.ObjectManager({
      clusterize: true,
      gridSize: 64,
      clusterDisableClickZoom: false,
      clusterOpenBalloonOnClick: false,
      clusterIconLayout: 'default#pieChart'
    });

    this.objectManager.objects.events.add('click', (e) => {
      const objectId = String(e.get('objectId'));
      const store = this.storesMap.get(objectId);
      if (store && this.onStoreSelect) {
        const coLocated = this.findCoLocatedStores(store);
        this.onStoreSelect(store, coLocated);
      }
    });

    this.map.geoObjects.add(this.objectManager);
    this.renderStores(stores);

    window.addEventListener('resize', () => {
      clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(() => {
        if (this.map) this.map.container.fitToViewport();
      }, 150);
    });
  }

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
      case 'MM': return 'islands#redDotIcon';
      case 'MC': return 'islands#violetDotIcon';
      case 'DG': return 'islands#orangeDotIcon';
      case 'GM': return 'islands#darkBlueDotIcon';
      default:   return 'islands#blueDotIcon';
    }
  }

  renderStores(stores) {
    if (!this.objectManager || !Array.isArray(stores)) return;
    this.storesMap.clear();
    this.objectManager.removeAll();

    const features = stores
      .filter(s => s.isActive && Number.isFinite(Number(s.latitude)) && Number.isFinite(Number(s.longitude)))
      .map(store => {
        const id = String(store.storeCode);
        this.storesMap.set(id, store);
        return {
          type: 'Feature',
          id,
          geometry: {
            type: 'Point',
            coordinates: [Number(store.latitude), Number(store.longitude)]
          },
          properties: {
            hintContent: `${store.storeTypeV2} #${id} • ${store.fullAddress}`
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

  updateStore(store) {
    if (!this.objectManager || !store) return;
    const id = String(store.storeCode);
    this.storesMap.set(id, store);
    this.objectManager.objects.setObjectOptions(id, {
      preset: this.getPreset(store)
    });
  }

  applyFilter(filterType) {
    if (!this.objectManager) return;
    this.objectManager.setFilter((obj) => {
      const s = this.storesMap.get(String(obj.id));
      if (!s) return false;
      if (filterType === 'ALL') return true;
      if (filterType === 'VISITED') return s.visited;
      if (filterType === 'UNVISITED') return !s.visited;
      return s.storeTypeV2 === filterType;
    });
  }

  focusOnStore(store) {
    if (!this.map || !store) return;
    const zoom = Math.max(this.map.getZoom(), 16);
    this.map.setCenter([Number(store.latitude), Number(store.longitude)], zoom, { duration: 300 });
  }

  locateUser() {
    if (!this.map) return;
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
      (err) => {
        const msg = {
          1: 'Доступ к геолокации запрещён',
          2: 'Местоположение недоступно',
          3: 'Превышено время ожидания GPS'
        }[err.code] || 'Не удалось определить местоположение. Проверьте разрешение GPS.';
        alert(msg);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }
}
