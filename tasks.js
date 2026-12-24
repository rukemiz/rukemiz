export class TasksManager {
  constructor(cloudSync, stores, searchEngine, onJumpToStore) {
    this.cloud = cloudSync;
    this.stores = stores;
    this.storesMap = new Map(stores.map(s => [s.storeCode, s]));
    this.searchEngine = searchEngine;
    this.onJumpToStore = onJumpToStore;
  }

  extractTicketFields(rawText) {
    const text = String(rawText || '').replace(/\r/g, '').trim();
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);

    const stopHeader = /^(?:Критичность|Номер|Статус|Дата|Выполнить|Подразделение|Адрес|Исполнитель|Ответственный|Источник|Описание|Тема|Проблема|Номера|Подробное|Что|ФИО|Местонахождение|Телефон|Местоположение|Направление|Контактный|Инициатор|Срок|Материалы)\b/i;

    // 1. Номер заявки (может быть на той же или на следующей строке после "Номер:")
    const smtMatch = text.match(/(?:SMT|СМТ)[-\s_]?([а-яА-Яa-zA-Z0-9]{5,14})/i);
    const ticketNumber = smtMatch ? `SMT-${smtMatch[1].toUpperCase()}` : 'Заявка';

    // 2. Подразделение / название магазина (например, «Серебреник»)
    let podrazdelenie = '';
    const podrIdx = lines.findIndex(l => /^Подразделение\s*:/i.test(l));
    if (podrIdx !== -1) {
      let val = lines[podrIdx].replace(/^Подразделение\s*:\s*/i, '').trim();
      if (!val && podrIdx + 1 < lines.length && !stopHeader.test(lines[podrIdx + 1])) {
        val = lines[podrIdx + 1];
      }
      podrazdelenie = val
        .replace(/Сибирский округ АО Тандер Кемеровский филиал/gi, '')
        .replace(/АО Тандер Кемеровский филиал/gi, '')
        .replace(/МД КемФ|ММ КемФ|МК КемФ/gi, '')
        .trim();
    }

    // 3. Поиск 6-значного кода магазина
    let matchedStore = null;
    const sixDigits = text.match(/\b\d{6}\b/g) || [];
    for (const code of sixDigits) {
      if (this.storesMap.has(code)) {
        matchedStore = this.storesMap.get(code);
        break;
      }
    }

    // 4. Многострочный сбор всех адресов (приоритет у Местонахождение / По адресу)
    const addrCandidates = [];
    for (let i = 0; i < lines.length; i++) {
      if (/^(?:Местонахождение|По адресу|Адрес объекта|Адрес)\s*:/i.test(lines[i])) {
        let val = lines[i].replace(/^(?:Местонахождение|По адресу|Адрес объекта|Адрес)\s*:\s*/i, '').trim();
        let j = i + 1;
        while (j < lines.length && !stopHeader.test(lines[j])) {
          val += ' ' + lines[j];
          j++;
        }
        val = val.replace(/^\d{6},\s*/, '').replace(/РЕКЛАМА/gi, '').replace(/\s+/g, ' ').trim();
        if (val) {
          const isPriority = /^(?:Местонахождение|По адресу)/i.test(lines[i]);
          addrCandidates.push({ val, score: val.length + (isPriority ? 50 : 0) });
        }
      }
    }
    addrCandidates.sort((a, b) => b.score - a.score);
    const extractedAddr = addrCandidates.length > 0 ? addrCandidates[0].val : '';

    if (!matchedStore) {
      const searchSources = [...addrCandidates.map(c => c.val), text];
      for (const src of searchSources) {
        const cleaned = src
          .replace(/(?:SMT|СМТ)[-\s_]?[а-яА-Яa-zA-Z0-9]+/gi, ' ')
          .replace(/\b65\d{4}\b/g, ' ')
          .replace(/Кемеровская область|Кузбасс|обл\.?|р-н|район|г\.?|ул\.?|улица|пр-кт|проспект|б-р|бульвар|пер\.?|переулок|д\.?|дом|корп\.?|стр\.?|пом\.?|№/gi, ' ')
          .replace(/[^\p{L}\p{N}\/\-]/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        const words = cleaned.split(' ').filter(w => w.length >= 2 || /^\d+$/.test(w));
        for (let len = Math.min(words.length, 4); len >= 2; len--) {
          for (let i = 0; i <= words.length - len; i++) {
            const phrase = words.slice(i, i + len).join(' ');
            if (!/\d/.test(phrase)) continue;
            const candidates = this.searchEngine.search(phrase, 1);
            if (candidates.length > 0) {
              matchedStore = candidates[0];
              break;
            }
          }
          if (matchedStore) break;
        }
        if (matchedStore) break;
      }
    }

       // 5. Точное чтение значения поля до следующего заголовка анкеты
      const nextFieldRegex = /^(?:Критичность|Номер|Статус|Дата|Выполнить до|Подразделение|Адрес|Исполнитель|Ответственный|Источник|Описание заявки|Тема|Описание|Проблема\/неисправность|Проблема|Номера приборов\/датчиков|Номера приборов|Подробное описание проблемы|Подробное описание|Что необходимо сделать|Что необходимо|ФИО заявителя|Местонахождение|Телефон для связи|Контактный телефон|Телефон|Местоположение|Направление|Инициатор|Срок|Материалы)\s*:?/i;

    const readBlock = (headerRegex) => {
      const idx = lines.findIndex(l => headerRegex.test(l));
      if (idx === -1) return '';
      let res = lines[idx].replace(headerRegex, '').trim();
      let j = idx + 1;
      while (j < lines.length && !nextFieldRegex.test(lines[j])) {
        res += ' ' + lines[j];
        j++;
      }
      return res.replace(/\s+/g, ' ').trim();
    };


    const deadline = readBlock(/^(?:Выполнить до для исполнителя|Срок выполнения заявки[^:]*|Выполнить до для ответственного|Выполнить до|Срок)\s*:\s*/i);
    const shortProblem = readBlock(/^(?:Проблема\/неисправность|Проблема)\s*:\s*/i);
    const detailProblem = readBlock(/^(?:Подробное описание проблемы|Описание проблемы)\s*:\s*/i);

    let fullProblem = '';
    if (shortProblem && detailProblem && !detailProblem.toLowerCase().includes(shortProblem.toLowerCase())) {
      fullProblem = `${shortProblem}. ${detailProblem}`;
    } else {
      fullProblem = detailProblem || shortProblem || text;
    }

    const phone = readBlock(/^(?:Телефон для связи|Контактный телефон|Номер телефона)\s*:\s*/i);

    const typeNames = { MM: 'Магнит у дома', MC: 'Магнит Косметик', DG: 'Моя Цена', GM: 'Гипермаркет' };
    const storeLabel = matchedStore
      ? `${typeNames[matchedStore.storeTypeV2] || matchedStore.storeTypeV2}${podrazdelenie ? ` «${podrazdelenie}»` : ''} (№${matchedStore.storeCode})`
      : (podrazdelenie ? `Магнит «${podrazdelenie}»` : '');

    return {
      ticketNumber,
      matchedStore,
      storeLabel,
      storeAddress: matchedStore ? matchedStore.fullAddress : (extractedAddr || 'Магазин не распознан'),
      deadline,
      problem: fullProblem,
      phone
    };
  }

  formatRecognizedTicket(rawText) {
    const info = this.extractTicketFields(rawText);
    const parts = [`Заявка: ${info.ticketNumber}`];
    if (info.storeLabel) parts.push(`Объект: ${info.storeLabel}`);
    parts.push(`Адрес: ${info.storeAddress}`);
    if (info.deadline) parts.push(`Срок: ${info.deadline}`);
    if (info.problem) parts.push(`Проблема: ${info.problem}`);
    if (info.phone) parts.push(`Телефон: ${info.phone}`);
    return parts.join('\n');
  }

  parseTicketText(rawText) {
    const info = this.extractTicketFields(rawText);
    const headerParts = [];
    if (info.storeLabel) headerParts.push(info.storeLabel);
    if (info.deadline) headerParts.push(`Срок: ${info.deadline}`);

    const bodyLines = [];
    if (headerParts.length > 0) bodyLines.push(headerParts.join(' | '));
    bodyLines.push(`[${info.ticketNumber}] ${info.problem}`);
    if (info.phone) bodyLines.push(`📞 Тел.: ${info.phone}`);

    return {
      ticketNumber: info.ticketNumber,
      storeCode: info.matchedStore ? info.matchedStore.storeCode : null,
      storeAddress: info.storeAddress,
      rawText: bodyLines.join('\n').trim()
    };
  }

  compressImageForOCR(file, maxSide = 1600, quality = 0.85) {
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
        resolve(canvas.toDataURL('image/jpeg', quality).split(',')[1]);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось открыть изображение')); };
      img.src = url;
    });
  }

      _escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }


  async recognizeScreenshot(file) {
    const statusEl = document.getElementById('ocrStatus');
    statusEl.classList.remove('hidden');
    statusEl.textContent = 'Распознавание через Яндекс Vision OCR...';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const imageBase64 = await this.compressImageForOCR(file);
               const ocrUrl = ['https://qwayvemxkvpuhgajzwlz.supabase.co', 'functions', 'v1', 'yandex-ocr'].join('/');

      const res = await fetch(ocrUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          apikey: this.cloud.apiKey,
          Authorization: `Bearer ${this.cloud.apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ imageBase64 })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `Ошибка вызова функции yandex-ocr (${res.status})`);
      if (data?.error) throw new Error(typeof data.error === 'string' ? data.error : JSON.stringify(data.error));
      const fullText = data?.text || '';
      if (!fullText.trim()) throw new Error('Текст на фото не обнаружен');
      return this.formatRecognizedTicket(fullText);
    } finally {
      clearTimeout(timer);
      statusEl.classList.add('hidden');
    }
  }


  async createFromText(rawText) {
    if (!rawText.trim()) return;
    const parsed = this.parseTicketText(rawText);
    await this.cloud.pushTask(parsed);
    await this.renderTasks();
  }

  async renderTasks() {
    const list = document.getElementById('tasksList');
    if (!list) return;
    list.innerHTML = `<div class="acts-empty">Синхронизация заявок с облаком...</div>`;
    const tasks = await this.cloud.getCloudTasks();

    if (tasks.length === 0) {
      list.innerHTML = `<div class="acts-empty">Активных заявок нет.<br>Вставьте текст сверху или добавьте заявку на телефоне — она сразу появится здесь.</div>`;
      return;
    }

    tasks.sort((a, b) => (a.is_done - b.is_done) || (new Date(b.created_at) - new Date(a.created_at)));
    list.innerHTML = '';

    tasks.forEach(task => {
      const store = task.store_code ? this.storesMap.get(task.store_code) : null;
      const dateStr = task.created_at
        ? new Date(task.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
        : '';

      const card = document.createElement('div');
      card.className = `task-card ${task.is_done ? 'done' : ''}`;
      card.innerHTML = [
        '<div class="task-header">',
          `<span class="badge">${this._escapeHtml(task.ticket_number)}</span>`,
          `<span class="task-code">${store ? `${this._escapeHtml(store.storeTypeV2)} #${this._escapeHtml(store.storeCode)}` : 'Без привязки'} • ${dateStr}</span>`,
        '</div>',
        `<p class="task-addr">${this._escapeHtml(task.store_address)}</p>`,
        `<div class="task-problem-box">${this._escapeHtml(task.raw_text)}</div>`,
        '<div class="task-actions">',
          store ? `<button class="btn btn-primary btn-sm jump-btn">🗺️ На карту</button>` : '',
          `<button class="btn btn-secondary btn-sm done-btn">${task.is_done ? '↩️ Вернуть в работу' : '✓ Завершить'}</button>`,
          `<button class="btn btn-outline btn-sm del-btn" style="flex: none; padding: 8px 12px;">🗑️</button>`,
        '</div>'
      ].join('');

      if (store) {
        card.querySelector('.jump-btn').onclick = () => { if (this.onJumpToStore) this.onJumpToStore(store); };
      }
      card.querySelector('.done-btn').onclick = async () => {
        await this.cloud.updateCloudTask(task.id, !task.is_done);
        await this.renderTasks();
      };
      card.querySelector('.del-btn').onclick = async () => {
        if (!confirm('Удалить заявку на телефоне и на ПК?')) return;
        await this.cloud.deleteCloudTask(task.id);
        await this.renderTasks();
      };
      list.appendChild(card);
    });
  }
}
      