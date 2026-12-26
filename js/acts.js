export class ActsManager {
  constructor(cloudSync, onCountChange, onJumpToStore = null) {
    this.cloud = cloudSync;
    this.onCountChange = onCountChange;
    this.onJumpToStore = onJumpToStore;
    this.storesMap = new Map();
    this.currentStore = null;
    this.cachedAllActs = [];
    this._requestId = 0;
  }

  setStores(stores) {
    this.storesMap = new Map(stores.map(s => [s.storeCode, s]));
  }

  _escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = String(str || '');
    return div.innerHTML;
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
    const noteInput = document.getElementById('actInitialNote');
    if (noteInput) noteInput.value = '';
    document.getElementById('actsModalTitle').textContent = `Акты • #${store.storeCode}`;
    document.getElementById('actsModalSub').textContent = store.fullAddress;
    document.getElementById('actsModal').classList.remove('hidden');
    await this.renderGallery();
  }

  closeModal() {
    document.getElementById('actsModal').classList.add('hidden');
  }

  async handleFilesUpload(fileList) {
    const files = Array.from(fileList || []).filter(f => f.type.startsWith('image/'));
    const storeCode = this.currentStore?.storeCode;
    if (!storeCode || !files.length) return;

    const noteInput = document.getElementById('actInitialNote');
    const comment = noteInput?.value.trim() || '';
    const statusEl = document.getElementById('actsUploadStatus');
    statusEl.classList.remove('hidden');
    const failed = [];

    for (const [i, file] of files.entries()) {
      statusEl.textContent = `Отправка ${i + 1} из ${files.length}...`;
      try {
        const blob = await this.compressImage(file);
        await this.cloud.uploadActPhoto(storeCode, blob, comment);
      } catch (err) {
        failed.push(`${file.name}: ${err.message}`);
      }
    }

    statusEl.classList.add('hidden');
    this.cachedAllActs = [];
    if (!failed.length && noteInput) noteInput.value = '';
    if (this.currentStore?.storeCode === storeCode) {
      await this.renderGallery();
    }
    if (failed.length) {
      alert(`Не удалось загрузить:\n${failed.join('\n')}`);
    }
  }

  _buildImageUrl(act) {
    if (act.public_url) return act.public_url;
    if (act.file_path) return `${this.cloud.baseUrl}/storage/v1/object/public/acts-photos/${act.file_path}`;
    return '';
  }

  async renderGallery() {
    const grid = document.getElementById('actsGrid');
    const storeCode = this.currentStore?.storeCode;
    if (!grid || !storeCode) return;

    grid.innerHTML = `<div class="acts-empty">Загрузка из облака...</div>`;
    const requestId = ++this._requestId;

    let acts;
    try {
      acts = await this.cloud.getCloudActs(storeCode);
    } catch {
      if (requestId === this._requestId) {
        grid.innerHTML = `<div class="acts-empty">Не удалось загрузить фото. Проверьте интернет.</div>`;
      }
      return;
    }
    if (requestId !== this._requestId) return;

    if (this.onCountChange) {
      this.onCountChange(storeCode, acts.length);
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
      const imgUrl = this._buildImageUrl(act);

      const card = document.createElement('div');
      card.className = 'act-card';
      card.innerHTML = `
        <img src="${this._escapeHtml(imgUrl)}" alt="Акт" loading="lazy">
        <div class="act-comment-box">
          <input type="text" class="act-comment-input" placeholder="Комментарий..." value="${this._escapeHtml(act.comment)}">
        </div>
        <div class="act-card-footer">
          <span>${dateStr}</span>
          <button class="act-del-btn" title="Удалить">🗑️</button>
        </div>
      `;

      card.querySelector('img').onclick = () => this.openFullscreen(imgUrl, act);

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
          this.cachedAllActs = [];
        } catch (e) {
          alert('Не удалось сохранить комментарий: ' + e.message);
        } finally {
          commentInput.style.opacity = '1';
        }
      };
      commentInput.onblur = saveNote;
      commentInput.onkeydown = (e) => { if (e.key === 'Enter') commentInput.blur(); };

      const delBtn = card.querySelector('.act-del-btn');
      delBtn.onclick = async (e) => {
        e.stopPropagation();
        if (!confirm('Удалить фото акта со всех устройств?')) return;
        delBtn.disabled = true;
        try {
          await this.cloud.deleteCloudAct(act);
          this.cachedAllActs = [];
          await this.renderGallery();
        } catch (err) {
          delBtn.disabled = false;
          alert('Ошибка удаления: ' + err.message);
        }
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
    downloadBtn.download = `Act_${act.store_code || 'photo'}.jpg`;
    downloadBtn.onclick = async (e) => {
      e.preventDefault();
      try {
        const res = await fetch(url);
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `Act_${act.store_code || 'photo'}.jpg`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
      } catch {
        window.open(url, '_blank');
      }
    };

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
      try {
        this.cachedAllActs = await this.cloud.getAllCloudActs();
      } catch {
        grid.innerHTML = `<div class="acts-empty">Не удалось загрузить фотоархив. Проверьте интернет.</div>`;
        return;
      }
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

      const imgUrl = this._buildImageUrl(act);
      const storeLabel = isUnassigned
        ? 'Без привязки к магазину'
        : `${store ? store.storeTypeV2 : 'Магазин'} #${act.store_code}`;
      const addrLabel = isUnassigned
        ? 'Общий архив'
        : (store?.fullAddress || 'Адрес не найден');

            const card = document.createElement('div');
      card.className = 'act-card';
      card.innerHTML = [
        '<div class="act-store-header">',
          `<div class="act-store-badge">${this._escapeHtml(storeLabel)}</div>`,
          `<div class="act-store-addr" title="${this._escapeHtml(addrLabel)}">${this._escapeHtml(addrLabel)}</div>`,
        '</div>',
        `<img src="${this._escapeHtml(imgUrl)}" alt="Акт" loading="lazy">`,
        '<div class="act-comment-box">',
          `<input type="text" class="act-comment-input" placeholder="Комментарий..." value="${this._escapeHtml(act.comment)}">`,
        '</div>',
        '<div class="act-card-footer">',
          `<span>${dateStr}</span>`,
          '<div style="display: flex; gap: 4px; align-items: center;">',
            store ? '<button class="act-jump-btn" title="Показать на карте">🗺️</button>' : '',
            '<button class="act-del-btn" title="Удалить">🗑️</button>',
          '</div>',
        '</div>'
      ].join('');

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

      const delBtn = card.querySelector('.act-del-btn');
      delBtn.onclick = async (e) => {
        e.stopPropagation();
        if (!confirm('Удалить фото акта со всех устройств?')) return;
        delBtn.disabled = true;
        try {
          await this.cloud.deleteCloudAct(act);
          await this.renderAllActsGallery(true);
        } catch (err) {
          delBtn.disabled = false;
          alert('Ошибка удаления: ' + err.message);
        }
      };
      grid.appendChild(card);
    });
  }
}
