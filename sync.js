

const API_BASE = 'https://d5db5r6mi1odu1ldbmk4.pzzsjmlr.apigw.yandexcloud.net';
const SUPABASE_DIRECT = 'https://' + 'qwayvemxkvpuhgajzwlz.supabase.co';
const SUPABASE_KEY = 'sb_publishable_GTbTUIPp490Dv6X42F5B9w_UWC2Sf-H';

export class CloudSync {
  constructor() {
    
    this.baseUrl = API_BASE.includes('ВАШ_ДОМЕН') ? SUPABASE_DIRECT : API_BASE;
    this.apiKey = SUPABASE_KEY;

    this.supabase = {
      functions: {
        invoke: async (fnName, { body }) => {
          try {
            const res = await fetch(`${SUPABASE_DIRECT}/functions/v1/${fnName}`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_KEY,
                'Authorization': `Bearer ${SUPABASE_KEY}`
              },
              body: JSON.stringify(body)
            });
            const data = await res.json();
            if (!res.ok) return { data: null, error: { message: data?.error || `HTTP ${res.status}` } };
            return { data, error: null };
          } catch (err) {
            return { data: null, error: { message: String(err) } };
          }
        }
      }
    };
  }

   async _rest(path, options = {}, retries = 2) {
    const normalizedPath = path.startsWith('/rest/v1/')
      ? path
      : `/rest/v1/${path.replace(/^\/+/, '')}`;
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(`${this.baseUrl}${normalizedPath}`, {
          ...options,
          signal: controller.signal,
          headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`,
            'Content-Type': 'application/json',
            ...(options.headers || {})
          }
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          throw new Error(`HTTP ${res.status}: ${errText || res.statusText}`);
        }
        const text = await res.text();
        return text ? JSON.parse(text) : null;
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }


  // --- ПОСЕЩЕНИЯ ---
  async pushVisit(store) {
    try {
      const payload = {
        store_code: store.storeCode,
        visited: !!store.visited,
        updated_at: new Date().toISOString()
      };
      if (store.visited && store.visitedAt) {
        payload.visited_at = store.visitedAt;
      }
      await this._rest('stores_state', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(payload)
      });
    } catch (e) {
      console.warn('Ошибка отправки посещения в облако:', e);
    }
  }

  async pullVisits(localStores, db) {
    const data = await this._rest('/rest/v1/stores_state?select=*');
    if (!Array.isArray(data)) return localStores;

    const remoteMap = new Map(data.map(item => [item.store_code, item]));
    for (const store of localStores) {
      const remote = remoteMap.get(store.storeCode);
      if (remote && (store.visited !== remote.visited || store.visitedAt !== remote.visited_at)) {
        store.visited = remote.visited;
        store.visitedAt = remote.visited_at;
        await db.updateStore(store);
      }
    }
    return localStores;
  }

  // --- ФОТО АКТОВ ---
  async uploadActPhoto(storeCode, blob, comment = '') {
    const actId = crypto.randomUUID();
    const filePath = `${storeCode}/${actId}.jpg`;

    const upRes = await fetch(`${this.baseUrl}/storage/v1/object/acts-photos/${filePath}`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'image/jpeg'
      },
      body: blob
    });
    if (!upRes.ok) throw new Error('Ошибка загрузки фото в облако');

    const publicUrl = `${this.baseUrl}/storage/v1/object/public/acts-photos/${filePath}`;
    const rows = await this._rest('/rest/v1/acts', {
      method: 'POST',
      headers: { 'Prefer': 'return=representation' },
      body: JSON.stringify({
        id: actId,
        store_code: storeCode,
        file_path: filePath,
        public_url: publicUrl,
        comment: comment.trim(),
        updated_at: new Date().toISOString()
      })
    });
    if (!Array.isArray(rows) || !rows[0]) throw new Error('Ошибка сохранения записи акта');
    return rows[0];
  }

  _rewritePhotoUrl(row) {
    if (row && row.public_url && this.baseUrl !== SUPABASE_DIRECT) {
      row.public_url = row.public_url.replace(SUPABASE_DIRECT, this.baseUrl);
    }
    return row;
  }

  async getCloudActs(storeCode) {
    const filter = storeCode === 'UNASSIGNED'
      ? 'or=(store_code.eq.UNASSIGNED,store_code.is.null)'
      : `store_code=eq.${encodeURIComponent(storeCode)}`;
    const data = await this._rest(`/rest/v1/acts?select=*&deleted_at=is.null&${filter}&order=created_at.desc`);
    return Array.isArray(data) ? data.map(r => this._rewritePhotoUrl(r)) : [];
  }

  async getAllCloudActs() {
    const data = await this._rest('/rest/v1/acts?select=*&deleted_at=is.null&order=created_at.desc');
    return Array.isArray(data) ? data.map(r => this._rewritePhotoUrl(r)) : [];
  }

  async updateActComment(actId, comment) {
    await this._rest(`/rest/v1/acts?id=eq.${encodeURIComponent(actId)}`, {
      method: 'PATCH',
      headers: { 'Prefer': 'return=minimal' },
      body: JSON.stringify({
        comment: comment.trim(),
        updated_at: new Date().toISOString()
      })
    });
  }

  async deleteCloudAct(actRow) {
    if (actRow.file_path) {
      await fetch(`${this.baseUrl}/storage/v1/object/acts-photos/${actRow.file_path}`, {
        method: 'DELETE',
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`
        }
      }).catch(() => {});
    }
    await this._rest(`/rest/v1/acts?id=eq.${encodeURIComponent(actRow.id)}`, {
      method: 'PATCH',
      headers: { 'Prefer': 'return=minimal' },
      body: JSON.stringify({
        deleted_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
    });
  }

  // --- ЗАЯВКИ (SMT) ---
  async pushTask(task) {
    const rows = await this._rest('/rest/v1/tasks', {
      method: 'POST',
      headers: { 'Prefer': 'return=representation' },
      body: JSON.stringify({
        ticket_number: task.ticketNumber,
        store_code: task.storeCode,
        store_address: task.storeAddress,
        raw_text: task.rawText,
        is_done: false
      })
    });
    if (!Array.isArray(rows) || !rows[0]) throw new Error('Не удалось сохранить заявку');
    return rows[0];
  }

  async getCloudTasks() {
    const data = await this._rest('/rest/v1/tasks?select=*&order=created_at.desc');
    return Array.isArray(data) ? data : [];
  }

  async updateCloudTask(id, isDone) {
    await this._rest(`/rest/v1/tasks?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Prefer': 'return=minimal' },
      body: JSON.stringify({ is_done: isDone })
    });
  }

  async deleteCloudTask(id) {
    await this._rest(`/rest/v1/tasks?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Prefer': 'return=minimal' }
    });
  }
}
