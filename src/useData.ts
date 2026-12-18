import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { ApiError, flushQueue, load, session, type Data } from './api';
import { notify } from './ui';

const empty: Data = { name: '', people: [], expenses: [] };
const POLL_MS = 15_000;
// Son yüklenen veri: yeni açılan ekran (ör. harcama ekle) boş liste yerine bununla başlar.
let cache = { groupId: null as string | null, data: empty, offline: false };

// Ekran öndeyken önce internetsiz eklenenleri gönderir, sonra seçili grubun verisini çeker ve 15 sn'de bir tazeler
// (başka üyenin eklediği harcama sayfa yenilenmeden görünsün). İnternet yoksa cihazdaki son veri gösterilir, offline true olur.
// İkinci değer elle yenilemek için.
// shortcut: anlık güncelleme yerine yoklama; Faz 3'te realtime (SignalR) ile değişecek.
export function useData() {
  const initial = cache.groupId === session.groupId ? cache : { data: empty, offline: false };
  const [data, setData] = useState(initial.data);
  const [offline, setOffline] = useState(initial.offline);
  const reload = useCallback((silent = false) => {
    const groupId = session.groupId;
    if (!groupId) return;
    flushQueue()
      .then((problems) => problems.forEach((p) => notify('Bekleyen kayıt', p)))
      .then(() => load(groupId))
      .then(({ offline: off, ...d }) => {
        cache = { groupId, data: d, offline: off };
        setData(d);
        setOffline(off);
      })
      // Arka plan yoklaması hata penceresi açmaz; sunucu kapalıyken 15 sn'de bir uyarı yağmasın.
      .catch((e: ApiError) => !silent && e.status !== 401 && notify('Veri alınamadı', e.message));
  }, []);
  useFocusEffect(useCallback(() => {
    reload();
    const timer = setInterval(() => reload(true), POLL_MS);
    return () => clearInterval(timer);
  }, [reload]));
  return [data, () => reload(), offline] as const;
}
