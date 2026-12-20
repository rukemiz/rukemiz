import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';


const SUPABASE_URL = 'https://qwayvemxkvpuhgajzwlz.supabase.co';
const SUPABASE_KEY = 'sb_publishable_GTbTUIPp490Dv6X42F5B9w_UWC2Sf-H';

export class CloudSync {
  constructor() {
    this.supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
  }

  // --- ПОСЕЩЕНИЯ ---
  async pushVisit(store) {
    const { error } = await this.supabase.from('stores_state').upsert({
      store_code: store.storeCode,
      visited: store.visited,
      visited_at: store.visitedAt,
      updated_at: new Date().toISOString()
    });
    if (error) console.error('Ошибка синхронизации посещения:', error);
  }

  async pullVisits(localStores, db) {
    const { data, error } = await this.supabase.from('stores_state').select('*');
    if (error || !data) return localStores;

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

  // --- ФОТО АКТОВ С КОММЕНТАРИЯМИ И UUID ---
  async uploadActPhoto(storeCode, blob, comment = '') {
    const actId = crypto.randomUUID();
    const filePath = `${storeCode}/${actId}.jpg`;

    const { error: upErr } = await this.supabase.storage
      .from('acts-photos')
      .upload(filePath, blob, { contentType: 'image/jpeg' });
    if (upErr) throw upErr;

    const { data: urlData } = this.supabase.storage
      .from('acts-photos')
      .getPublicUrl(filePath);

    const { data: row, error: dbErr } = await this.supabase
      .from('acts')
      .insert({
        id: actId,
        store_code: storeCode,
        file_path: filePath,
        public_url: urlData.publicUrl,
        comment: comment.trim(),
        updated_at: new Date().toISOString()
      })
      .select()
      .single();

    if (dbErr) throw dbErr;
    return row;
  }

  // Получаем только активные (не удалённые) акты
   // Получаем активные (не удалённые) акты для магазина или общие акты без привязки
  async getCloudActs(storeCode) {
    let query = this.supabase
      .from('acts')
      .select('*')
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (storeCode === 'UNASSIGNED') {
      query = query.or('store_code.eq.UNASSIGNED,store_code.is.null');
    } else {
      query = query.eq('store_code', storeCode);
    }

    const { data, error } = await query;
    return error ? [] : (data || []);
  }
  // Получаем ВСЕ активные акты по всем магазинам (включая UNASSIGNED)
  async getAllCloudActs() {
    const { data, error } = await this.supabase
      .from('acts')
      .select('*')
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    return error ? [] : (data || []);
  }


  // Обновление комментария к фото
  async updateActComment(actId, comment) {
    const { error } = await this.supabase
      .from('acts')
      .update({
        comment: comment.trim(),
        updated_at: new Date().toISOString()
      })
      .eq('id', actId);
    if (error) throw error;
  }

  // Мягкое удаление: стираем тяжёлый файл из Storage и ставим метку deleted_at в БД
  async deleteCloudAct(actRow) {
    if (actRow.file_path) {
      await this.supabase.storage.from('acts-photos').remove([actRow.file_path]);
    }
    await this.supabase
      .from('acts')
      .update({
        deleted_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq('id', actRow.id);
  }

  // --- ЗАЯВКИ (SMT) ---
  async pushTask(task) {
    const { data, error } = await this.supabase
      .from('tasks')
      .insert({
        ticket_number: task.ticketNumber,
        store_code: task.storeCode,
        store_address: task.storeAddress,
        raw_text: task.rawText,
        is_done: false
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async getCloudTasks() {
    const { data, error } = await this.supabase
      .from('tasks')
      .select('*')
      .order('created_at', { ascending: false });
    return error ? [] : (data || []);
  }

  async updateCloudTask(id, isDone) {
    await this.supabase.from('tasks').update({ is_done: isDone }).eq('id', id);
  }

  async deleteCloudTask(id) {
    await this.supabase.from('tasks').delete().eq('id', id);
  }
}
