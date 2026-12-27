import { supabase } from '../supabaseClient';

export function isSupabaseConfigured(): boolean {
  return true;
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const updateLocalTableCache = (tableName: string, updater: (list: any[]) => any[]) => {
  if (typeof window === 'undefined' || tableName === 'appointments') return;
  try {
    const localKey = `medflow_local_${tableName}`;
    const existing = localStorage.getItem(localKey);
    const list: any[] = existing ? JSON.parse(existing) : [];
    const next = updater(Array.isArray(list) ? list : []);
    localStorage.setItem(localKey, JSON.stringify(next));
  } catch (e) {}
};

const CACHE_DAY_PREFIX = 'medflow_local_appts_';

export const cacheActiveDateAppointments = (dateStr: string, appts: any[]) => {
  if (typeof window === 'undefined' || !dateStr || !Array.isArray(appts)) return;
  try {
    // Keep only the active date cached to stay well within localStorage quota
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_DAY_PREFIX) && k !== `${CACHE_DAY_PREFIX}${dateStr}`) {
        localStorage.removeItem(k);
      }
    }
    localStorage.setItem(`${CACHE_DAY_PREFIX}${dateStr}`, JSON.stringify(appts));
  } catch (e) {}
};

export async function fetchSupabaseAppointmentsByDate<T>(dateStr: string): Promise<T[] | null> {
  if (!dateStr) return null;
  try {
    let all: any[] = [];
    let from = 0;
    const step = 1000;
    while (true) {
      const res = await supabase
        .from('appointments')
        .select('*')
        .filter('data->>date', 'eq', dateStr)
        .range(from, from + step - 1);

      if (res.error) {
        console.warn(`[Supabase fetch] Date query error on appointments (${dateStr}):`, res.error.message);
        return null;
      }
      if (!res.data || res.data.length === 0) break;
      all = all.concat(res.data);
      if (res.data.length < step) break;
      from += step;
    }

    const mapped = all.map(row => {
      if (row.data && typeof row.data === 'object') {
        return { ...row.data, id: row.id };
      }
      return row;
    }) as T[];

    cacheActiveDateAppointments(dateStr, mapped);
    return mapped;
  } catch (err: any) {
    console.warn(`[Supabase fetch] Date query exception on appointments (${dateStr}):`, err?.message || err);
    return null;
  }
}

export async function fetchSupabaseDoctorExamsByDate<T>(dateStr: string): Promise<T[] | null> {
  if (!dateStr) return null;
  try {
    let all: any[] = [];
    let from = 0;
    const step = 1000;
    while (true) {
      const res = await supabase
        .from('templates')
        .select('id, data')
        .like('id', 'sys_docexam_%')
        .filter('data->>date', 'eq', dateStr)
        .range(from, from + step - 1);

      if (res.error) {
        console.warn(`[Supabase fetch] Date query error on doctor exams (${dateStr}):`, res.error.message);
        return null;
      }
      if (!res.data || res.data.length === 0) break;
      all = all.concat(res.data);
      if (res.data.length < step) break;
      from += step;
    }

    return all.map(row => {
      if (row.data && typeof row.data === 'object') {
        return { ...row.data, id: row.id };
      }
      return row;
    }) as T[];
  } catch (err: any) {
    console.warn(`[Supabase fetch] Date query exception on doctor exams (${dateStr}):`, err?.message || err);
    return null;
  }
}

export async function fetchSupabaseDoctorExamsByIds<T>(ids: string[]): Promise<Map<string, T> | null> {
  const result = new Map<string, T>();
  const validIds = (ids || []).filter(id => typeof id === 'string' && id.startsWith('sys_docexam_'));
  if (validIds.length === 0) return result;
  try {
    const CHUNK_SIZE = 100;
    for (let i = 0; i < validIds.length; i += CHUNK_SIZE) {
      const chunk = validIds.slice(i, i + CHUNK_SIZE);
      const { data, error } = await supabase
        .from('templates')
        .select('id, data')
        .in('id', chunk);

      if (error) {
        console.warn('[Supabase fetch] ID query error on doctor exams:', error.message);
        return null;
      }
      if (Array.isArray(data)) {
        data.forEach(row => {
          if (row?.id && row?.data && typeof row.data === 'object') {
            result.set(row.id, { ...row.data, id: row.id } as T);
          }
        });
      }
    }
    return result;
  } catch (err: any) {
    console.warn('[Supabase fetch] ID query exception on doctor exams:', err?.message || err);
    return null;
  }
}


export async function fetchSupabaseTable<T>(tableName: string): Promise<T[] | null> {
  try {
    const step = 1000;
    const buildQuery = () => {
      let qb = supabase.from(tableName).select('*', { count: 'exact' });
      if (tableName === 'templates') {
        qb = qb.not('id', 'like', 'snap_%').not('id', 'like', 'bkp_%').not('id', 'like', 'sys_%');
      }
      return qb;
    };

    // Fetch first page + exact total row count in a single round-trip
    const firstRes = await buildQuery().range(0, step - 1);
    if (firstRes.error) {
      console.warn(`[Supabase fetch] Error on ${tableName}:`, firstRes.error.message);
      return null;
    }

    let all: any[] = firstRes.data ? [...firstRes.data] : [];
    const totalCount = typeof firstRes.count === 'number' ? firstRes.count : null;

    if (firstRes.data && firstRes.data.length === step) {
      if (totalCount !== null && totalCount > step) {
        // Fetch remaining pages concurrently in parallel batches (6x faster for large tables like appointments)
        const offsets: number[] = [];
        for (let offset = step; offset < totalCount; offset += step) {
          offsets.push(offset);
        }

        const CONCURRENCY = 6;
        for (let i = 0; i < offsets.length; i += CONCURRENCY) {
          const batchOffsets = offsets.slice(i, i + CONCURRENCY);
          const batchResults = await Promise.all(
            batchOffsets.map(offset => {
              let qb = supabase.from(tableName).select('*');
              if (tableName === 'templates') {
                qb = qb.not('id', 'like', 'snap_%').not('id', 'like', 'bkp_%').not('id', 'like', 'sys_%');
              }
              return qb.range(offset, offset + step - 1);
            })
          );

          for (const res of batchResults) {
            if (res.error) {
              console.warn(`[Supabase fetch] Parallel page error on ${tableName}:`, res.error.message);
              return null;
            }
            if (res.data && res.data.length > 0) {
              all = all.concat(res.data);
            }
          }
        }
      } else {
        // Fallback sequential pagination if count was unavailable
        let from = step;
        while (true) {
          let qb = supabase.from(tableName).select('*');
          if (tableName === 'templates') {
            qb = qb.not('id', 'like', 'snap_%').not('id', 'like', 'bkp_%').not('id', 'like', 'sys_%');
          }
          const res = await qb.range(from, from + step - 1);
          if (res.error) {
            console.warn(`[Supabase fetch] Error on ${tableName}:`, res.error.message);
            return null;
          }
          if (!res.data || res.data.length === 0) break;
          all = all.concat(res.data);
          if (res.data.length < step) break;
          from += step;
        }
      }
    }

    const mapped = all.map(row => {
      if (row.data && typeof row.data === 'object') {
        return { ...row.data, id: row.id };
      }
      return row;
    }) as T[];

    // Sync local cache with authoritative server state (excluding appointments to avoid quota/freeze)
    if (typeof window !== 'undefined' && tableName !== 'appointments') {
      try {
        localStorage.setItem(`medflow_local_${tableName}`, JSON.stringify(mapped));
      } catch (e) {}
    }

    return mapped;
  } catch (err: any) {
    console.warn(`[Supabase fetch] Exception on ${tableName}:`, err?.message || err);
    return null;
  }
}

export async function saveSupabaseItem(tableName: string, id: string, itemData: any): Promise<boolean> {
  // Save to local storage as continuous fallback (skip appointments and prefixed backup/snapshot rows in templates)
  if (!(tableName === 'templates' && (id.startsWith('snap_') || id.startsWith('bkp_') || id.startsWith('sys_')))) {
    updateLocalTableCache(tableName, list => {
      const filtered = list.filter(item => item.id !== id);
      filtered.push({ ...itemData, id });
      return filtered;
    });
  }

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      // Standard format: tables are structured with a JSONB 'data' column
      const { error } = await supabase.from(tableName).upsert({ id, data: itemData });
      if (!error) {
        return true;
      }
      console.warn(`[Supabase saveItem] Attempt ${attempt}/${maxAttempts} failed on ${tableName}/${id}:`, error.message);
    } catch (err: any) {
      console.warn(`[Supabase saveItem] Attempt ${attempt}/${maxAttempts} exception on ${tableName}/${id}:`, err?.message || err);
    }
    if (attempt < maxAttempts) {
      await wait(attempt * 300);
    }
  }
  return false;
}

export async function saveSupabaseBatch(tableName: string, items: Array<{ id: string; data: any }>): Promise<boolean> {
  if (!items || items.length === 0) return true;

  const cacheableItems = tableName === 'templates'
    ? items.filter(i => i?.id && !i.id.startsWith('snap_') && !i.id.startsWith('bkp_') && !i.id.startsWith('sys_'))
    : items;

  if (cacheableItems.length > 0) {
    updateLocalTableCache(tableName, list => {
      const incomingMap = new Map(cacheableItems.map(i => [i.id, { ...i.data, id: i.id }]));
      const kept = list.filter(item => !incomingMap.has(item.id));
      return [...kept, ...Array.from(incomingMap.values())];
    });
  }

  let allSucceeded = true;
  try {
    const CHUNK_SIZE = 100;
    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      const chunk = items.slice(i, i + CHUNK_SIZE).map(item => ({
        id: item.id,
        data: item.data
      }));
      const { error } = await supabase.from(tableName).upsert(chunk);
      if (error) {
        console.warn(`Supabase batch upsert note on ${tableName} (chunk ${i}): ${error.message}`);
        await wait(250);
        const retryRes = await supabase.from(tableName).upsert(chunk);
        if (retryRes.error) {
          // Fallback to individual upsert if chunk still failed
          for (const singleItem of chunk) {
            const singleRes = await supabase.from(tableName).upsert(singleItem);
            if (singleRes.error) {
              console.warn(`Supabase single fallback failed on ${tableName}/${singleItem.id}:`, singleRes.error.message);
              allSucceeded = false;
            }
          }
        }
      }
    }
    return allSucceeded;
  } catch (err: any) {
    console.warn(`Supabase batch save catch note on ${tableName}:`, err);
    return false;
  }
}

export async function deleteSupabaseItem(tableName: string, id: string): Promise<boolean> {
  if (!(tableName === 'templates' && (id.startsWith('snap_') || id.startsWith('bkp_') || id.startsWith('sys_')))) {
    updateLocalTableCache(tableName, list => list.filter(item => item.id !== id));
  }

  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const { error } = await supabase.from(tableName).delete().eq('id', id);
      if (!error) {
        return true;
      }
      console.warn(`Supabase delete note for ${tableName}/${id} (attempt ${attempt}): ${error.message}`);
    } catch (err: any) {
      console.warn(`Supabase delete note for ${tableName}/${id} (attempt ${attempt}): ${err?.message || err}`);
    }
    if (attempt < maxAttempts) {
      await wait(300);
    }
  }
  return false;
}

export async function deleteSupabaseBatch(tableName: string, ids: string[]): Promise<boolean> {
  if (!ids || ids.length === 0) return true;

  const cacheableIds = tableName === 'templates'
    ? ids.filter(id => id && !id.startsWith('snap_') && !id.startsWith('bkp_') && !id.startsWith('sys_'))
    : ids;

  if (cacheableIds.length > 0) {
    const idSet = new Set(cacheableIds);
    updateLocalTableCache(tableName, list => list.filter(item => !idSet.has(item.id)));
  }

  let allSucceeded = true;
  try {
    const CHUNK_SIZE = 100;
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const chunkIds = ids.slice(i, i + CHUNK_SIZE);
      const { error } = await supabase.from(tableName).delete().in('id', chunkIds);
      if (error) {
        console.warn(`Supabase batch delete note on ${tableName}: ${error.message}`);
        await wait(250);
        const retryRes = await supabase.from(tableName).delete().in('id', chunkIds);
        if (retryRes.error) {
          allSucceeded = false;
        }
      }
    }
    return allSucceeded;
  } catch (err: any) {
    console.warn(`Supabase batch delete catch note on ${tableName}:`, err);
    return false;
  }
}

export async function resetSupabaseDatabase(): Promise<boolean> {
  try {
    const tables = ['patients', 'staff', 'appointments', 'machine_shifts', 'attendance', 'procedures', 'users', 'templates'];
    for (const tableName of tables) {
      const { error } = await supabase.from(tableName).delete().neq('id', 'dummy_nonexistent_id');
      if (error) {
        console.warn(`Error resetting table ${tableName} on Supabase:`, error.message);
      }
    }
    return true;
  } catch (err: any) {
    console.warn("Catch error in resetSupabaseDatabase:", err?.message || err);
    return false;
  }
}

export async function fetchScheduleSnapshotsFromSupabase(): Promise<any[] | null> {
  try {
    // 1. Fetch from templates table where id starts with snap_
    const { data: tmplSnaps, error: tmplErr } = await supabase
      .from('templates')
      .select('*')
      .like('id', 'snap_%');

    if (tmplErr) {
      console.warn('Error fetching snapshots from Supabase:', tmplErr.message);
      return null;
    }

    if (tmplSnaps && tmplSnaps.length > 0) {
      const mapped = tmplSnaps.map(row => {
        const rawId = row.id.replace(/^snap_/, '');
        if (row.data && typeof row.data === 'object') {
          return { ...row.data, id: rawId };
        }
        return { ...row, id: rawId };
      });
      if (typeof window !== 'undefined') {
        try {
          const trimmed = mapped.slice(-30);
          localStorage.setItem('medflow_schedule_snapshots', JSON.stringify(trimmed));
          localStorage.setItem('medflow_local_schedule_snapshots', JSON.stringify(trimmed));
        } catch (e) {}
      }
      return mapped;
    }

    return [];
  } catch (e) {
    console.warn('Error fetching snapshots from Supabase:', e);
    return null;
  }
}

export async function saveScheduleSnapshotToSupabase(snapshot: any): Promise<boolean> {
  try {
    const rawSnapId = snapshot.id?.replace(/^snap_/, '') || `${snapshot.deptId}_${snapshot.date}`;
    const cleanSnapshot = {
      ...snapshot,
      id: rawSnapId,
      deptId: snapshot.deptId,
      date: snapshot.date,
      createdAt: snapshot.createdAt || new Date().toISOString(),
      createdBy: snapshot.createdBy || 'Hệ thống'
    };

    // Save to local storage for immediate browser persistence
    if (typeof window !== 'undefined') {
      try {
        const localKey = 'medflow_schedule_snapshots';
        const existing = localStorage.getItem(localKey);
        let list: any[] = existing ? JSON.parse(existing) : [];
        list = list.filter(item => !(item.deptId === cleanSnapshot.deptId && item.date === cleanSnapshot.date));
        list.push(cleanSnapshot);
        const trimmed = list.slice(-30);
        localStorage.setItem(localKey, JSON.stringify(trimmed));
        localStorage.setItem('medflow_local_schedule_snapshots', JSON.stringify(trimmed));
      } catch (e) {}
    }

    // Save to templates table as reliable JSONB store (with retry)
    for (let attempt = 1; attempt <= 2; attempt++) {
      const { error: tmplErr } = await supabase.from('templates').upsert({
        id: `snap_${rawSnapId}`,
        data: cleanSnapshot
      });
      if (!tmplErr) {
        return true;
      }
      console.warn(`Error saving snapshot to Supabase templates (attempt ${attempt}):`, tmplErr.message);
      if (attempt < 2) await wait(300);
    }
    return false;
  } catch (e) {
    console.warn('Error in saveScheduleSnapshotToSupabase:', e);
    return false;
  }
}

export async function deleteScheduleSnapshotFromSupabase(snapshotId: string): Promise<boolean> {
  try {
    const rawSnapId = snapshotId.replace(/^snap_/, '');
    const { error } = await supabase.from('templates').delete().eq('id', `snap_${rawSnapId}`);
    return !error;
  } catch (e) {
    return false;
  }
}

export async function fetchBackupsFromSupabase<T>(): Promise<T[] | null> {
  try {
    const { data: bkpRows, error } = await supabase
      .from('templates')
      .select('*')
      .like('id', 'bkp_%');

    if (error) {
      console.warn('Error fetching backups from Supabase:', error.message);
      return null;
    }

    if (bkpRows && bkpRows.length > 0) {
      return bkpRows.map(row => {
        const rawId = row.id.replace(/^bkp_/, '');
        if (row.data && typeof row.data === 'object') {
          return { ...row.data, id: rawId };
        }
        return { ...row, id: rawId };
      }) as T[];
    }

    return [];
  } catch (e) {
    console.warn('Error fetching backups from Supabase:', e);
    return null;
  }
}

