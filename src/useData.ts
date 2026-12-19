import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ApiError, flushQueue, forgetGroup, load, renewSession, session, type Data } from './api';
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
        if (!off) void renewSession();
      })
      // Arka plan yoklaması hata penceresi açmaz; sunucu kapalıyken 15 sn'de bir uyarı yağmasın.
      .catch((e: ApiError) => {
        if (e.status === 403 && session.groupId === groupId) { // gruptan çıkarılmış
          forgetGroup(groupId);
          router.replace('/groups');
          notify('Grup açılamadı', e.message);
        } else if (!silent && e.status !== 401 && e.status !== 403) notify('Veri alınamadı', e.message);
      });
  }, []);
  useFocusEffect(useCallback(() => {
    reload();
    // Arka plandaki sekme ya da uygulama sormaz: unutulan bir sekme veritabanını hiç uyutmaz, ücretsiz süreyi bitirirdi.
    const timer = setInterval(() => AppState.currentState === 'active' && reload(true), POLL_MS);
    const back = AppState.addEventListener('change', (state) => state === 'active' && reload(true));
    return () => { clearInterval(timer); back.remove(); };
  }, [reload]));
  return [data, () => reload(), offline] as const;
}
