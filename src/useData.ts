import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { ApiError, load, session, type Data } from './api';
import { notify } from './ui';

const empty: Data = { name: '', people: [], expenses: [] };
// Son yüklenen veri: yeni açılan ekran (ör. harcama ekle) boş liste yerine bununla başlar.
let cache = { groupId: null as string | null, data: empty };

// Ekran her öne geldiğinde seçili grubun verisini sunucudan çeker; ikinci değer elle yenilemek için.
export function useData() {
  const [data, setData] = useState(() => (cache.groupId === session.groupId ? cache.data : empty));
  const reload = useCallback(() => {
    const groupId = session.groupId;
    if (!groupId) return;
    load(groupId)
      .then((d) => {
        cache = { groupId, data: d };
        setData(d);
      })
      .catch((e: ApiError) => e.status !== 401 && notify('Veri alınamadı', e.message));
  }, []);
  useFocusEffect(reload);
  return [data, reload] as const;
}
