export class ActsManager {
  constructor(cloudSync, onCountChange, onJumpToStore = null) {
    this.cloud = cloudSync;
    this.onCountChange = onCountChange;
    this.onJumpToStore = onJumpToStore;
    this.storesMap = new Map();
    this.currentStore = null;
    this.cachedAllActs = [];
  }

  setStores(stores) {
    this.storesMap = new Map(stores.map(s => [s.storeCode, s]));
  }


  compressImage(file, maxSide = 1600, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);

      img.onload = () => {
        URL.revokeObjectURL(url);
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          if (width > height) {
            height = Math.round((height * maxSide) / width);
            width = maxSide;
          } else {
            width = Math.round((width * maxSide) / height);
            height = maxSide;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('Ошибка сжатия'))),
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Не удалось прочитать фото'));
      };
      img.src = url;
    });
  }

  async openModal(store) {
    this.currentStore = store;
    document.getElementById('actsModalTitle').textContent = `Акты • #${store.storeCode}`;
    document.getElementById('actsModalSub').textContent = store.fullAddress;
    document.getElementById('actsModal').classList.remove('hidden');
    await this.renderGallery();
  }

  closeModal() {
    document.getElementById('actsModal').classList.add('hidden');
  }

  async handleFilesUpload(fileList) {
    if (!this.currentStore || !fileList?.length) return;

    const noteInput = document.getElementById('actInitialNote');
    const initialComment = noteInput ? noteInput.value.trim() : '';

    const statusEl = document.getElementById('actsUploadStatus');
    statusEl.textContent = 'Сжатие и отправка в облако...';
    statusEl.classList.remove('hidden');

    try {
      for (const file of fileList) {
        if (!file.type.startsWith('image/')) continue;
        const compressedBlob = await this.compressImage(file);
        await this.cloud.uploadActPhoto(this.currentStore.storeCode, compressedBlob, initialComment);
      }
      if (noteInput) noteInput.value = '';
      await this.renderGallery();
    } catch (err) {
      alert('Ошибка загрузки в облако: ' + err.message);
    } finally {
      statusEl.classList.add('hidden');
    }
  }

  async renderGallery() {
    const grid = document.getElementById('actsGrid');
    grid.innerHTML = `<div class="acts-empty">Загрузка из облака...</div>`;

    const acts = await this.cloud.getCloudActs(this.currentStore.storeCode);

    if (this.onCountChange) {
      this.onCountChange(this.currentStore.storeCode, acts.length);
    }

    if (acts.length === 0) {
      grid.innerHTML = `<div class="acts-empty">Фотографий актов пока нет.<br>Сделайте снимок — он сразу появится на всех ваших устройствах.</div>`;
      return;
    }

    grid.innerHTML = '';
        acts.forEach(act => {
      const dateStr = new Date(act.created_at).toLocaleString('ru-RU', {
        day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit'
      });

      // Всегда строим актуальную ссылку напрямую из file_path
      const imgUrl = act.file_path
        ? this.cloud.supabase.storage.from('acts-photos').getPublicUrl(act.file_path).data.publicUrl
        : act.public_url;

      const card = document.createElement('div');
      card.className = 'act-card';
      card.innerHTML = `
        <img src="${imgUrl}" alt="Акт" loading="lazy">
        <div class="act-comment-box">
          <input type="text" class="act-comment-input" placeholder="Комментарий..." value="${(act.comment || '').replace(/"/g, '&quot;')}">
        </div>
        <div class="act-card-footer">
          <span>${dateStr}</span>
          <button class="act-del-btn" title="Удалить">🗑️</button>
        </div>
      `;

      // Просмотр фото на весь экран
      card.querySelector('img').onclick = () => this.openFullscreen(imgUrl, act);

      // Автосохранение комментария при потере фокуса или нажатии Enter
      const commentInput = card.querySelector('.act-comment-input');
      let lastSaved = act.comment || '';
      const saveNote = async () => {
        const val = commentInput.value.trim();
        if (val === lastSaved) return;
        commentInput.style.opacity = '0.5';
        try {
          await this.cloud.updateActComment(act.id, val);
          lastSaved = val;
          act.comment = val;
        } catch (e) {
          alert('Не удалось сохранить комментарий: ' + e.message);
        } finally {
          commentInput.style.opacity = '1';
        }
      };
      commentInput.onblur = saveNote;
      commentInput.onkeydown = (e) => {
        if (e.key === 'Enter') commentInput.blur();
      };

      // Удаление фото
      card.querySelector('.act-del-btn').onclick = async (e) => {
        e.stopPropagation();
        if (!confirm('Удалить фото акта со всех устройств?')) return;
        await this.cloud.deleteCloudAct(act);
        await this.renderGallery();
      };

      grid.appendChild(card);
    });
  }

  openFullscreen(url, act) {
    const viewer = document.getElementById('photoViewer');
    const img = document.getElementById('viewerImg');
    const downloadBtn = document.getElementById('viewerDownloadBtn');
    const captionEl = document.getElementById('viewerCaption');

    img.src = url;
    downloadBtn.href = url;
    downloadBtn.download = `Act_${act.store_code}.jpg`;
    if (captionEl) {
      captionEl.textContent = act.comment || '';
      captionEl.classList.toggle('hidden', !act.comment);
    }
    viewer.classList.remove('hidden');
  }
    async renderAllActsGallery(forceFetch = true) {
    const grid = document.getElementById('allActsGrid');
    const countEl = document.getElementById('allActsTotalCount');
    if (!grid) return;

    if (forceFetch) {
      grid.innerHTML = `<div class="acts-empty">Загрузка всех фотоактов из облака...</div>`;
      this.cachedAllActs = await this.cloud.getAllCloudActs();
    }

    const searchVal = (document.getElementById('allActsSearchInput')?.value || '').toLowerCase().trim();
    const filterVal = document.getElementById('allActsFilterSelect')?.value || 'ALL';

    const filtered = this.cachedAllActs.filter(act => {
      const isUnassigned = !act.store_code || act.store_code === 'UNASSIGNED';
      if (filterVal === 'ASSIGNED' && isUnassigned) return false;
      if (filterVal === 'UNASSIGNED' && !isUnassigned) return false;

      if (!searchVal) return true;
      const store = !isUnassigned ? this.storesMap.get(act.store_code) : null;
      const haystack = `${act.store_code || ''} ${store?.fullAddress || ''} ${act.comment || ''}`.toLowerCase();
      return haystack.includes(searchVal);
    });

    if (countEl) countEl.textContent = filtered.length;

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="acts-empty">Фотографий по выбранному фильтру не найдено.</div>`;
      return;
    }

    grid.innerHTML = '';
    filtered.forEach(act => {
      const isUnassigned = !act.store_code || act.store_code === 'UNASSIGNED';
      const store = !isUnassigned ? this.storesMap.get(act.store_code) : null;

      const dateStr = new Date(act.created_at).toLocaleString('ru-RU', {
        day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit'
      });

      const imgUrl = act.file_path
        ? this.cloud.supabase.storage.from('acts-photos').getPublicUrl(act.file_path).data.publicUrl
        : act.public_url;

      const storeLabel = isUnassigned
        ? 'Без привязки к магазину'
        : `${store ? store.storeTypeV2 : 'Магазин'} #${act.store_code}`;

      const addrLabel = isUnassigned
        ? 'Общий архив'
        : (store?.fullAddress || 'Адрес не найден');

      const card = document.createElement('div');
      card.className = 'act-card';
      card.innerHTML = `
        <div class="act-store-header">
          <div class="act-store-badge">${storeLabel}</div>
          <div class="act-store-addr" title="${addrLabel}">${addrLabel}</div>
        </div>
        <img src="${imgUrl}" alt="Акт" loading="lazy">
        <div class="act-comment-box">
          <input type="text" class="act-comment-input" placeholder="Комментарий..." value="${(act.comment || '').replace(/"/g, '&quot;')}">
        </div>
        <div class="act-card-footer">
          <span>${dateStr}</span>
          <div style="display: flex; gap: 4px; align-items: center;">
            ${store ? `<button class="act-jump-btn" title="Показать на карте">🗺️</button>` : ''}
            <button class="act-del-btn" title="Удалить">🗑️</button>
          </div>
        </div>
      `;

      card.querySelector('img').onclick = () => this.openFullscreen(imgUrl, act);

      if (store && this.onJumpToStore) {
        card.querySelector('.act-jump-btn').onclick = (e) => {
          e.stopPropagation();
          this.onJumpToStore(store);
        };
      }

      const commentInput = card.querySelector('.act-comment-input');
      let lastSaved = act.comment || '';
      const saveNote = async () => {
        const val = commentInput.value.trim();
        if (val === lastSaved) return;
        commentInput.style.opacity = '0.5';
        try {
          await this.cloud.updateActComment(act.id, val);
          lastSaved = val;
          act.comment = val;
        } catch (e) {
          alert('Ошибка сохранения комментария: ' + e.message);
        } finally {
          commentInput.style.opacity = '1';
        }
      };
      commentInput.onblur = saveNote;
      commentInput.onkeydown = (e) => { if (e.key === 'Enter') commentInput.blur(); };

      card.querySelector('.act-del-btn').onclick = async (e) => {
        e.stopPropagation();
        if (!confirm('Удалить фото акта со всех устройств?')) return;
        await this.cloud.deleteCloudAct(act);
        await this.renderAllActsGallery(true);
      };

      grid.appendChild(card);
    });
  }

}
