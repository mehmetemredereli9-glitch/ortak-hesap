import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ApiError, flushQueue, forgetGroup, load, renewSession, session, useGroupId, type Data } from './api';
import { notify } from './ui';
import { t } from './i18n';

const empty: Data = { name: '', people: [], expenses: [] };
const POLL_MS = 15_000;
// Son yüklenen veri: yeni açılan ekran (ör. harcama ekle) boş liste yerine bununla başlar.
let cache = { groupId: null as string | null, data: empty, offline: false };

// Ekran öndeyken önce internetsiz eklenenleri gönderir, sonra seçili grubun verisini çeker ve 15 sn'de bir tazeler
// (başka üyenin eklediği harcama sayfa yenilenmeden görünsün). İnternet yoksa cihazdaki son veri gösterilir, offline true olur.
// İkinci değer elle yenilemek için.
// shortcut: anlık güncelleme yerine yoklama; Faz 3'te realtime (SignalR) ile değişecek.
export function useData() {
  const groupId = useGroupId();
  const [last, setLast] = useState(cache);
  // Grup değiştiyse eskisinin verisi yenisininmiş gibi görünmesin: yenisi gelene kadar boş (Yükleniyor).
  const { data, offline } = [last, cache].find((x) => x.groupId === groupId) ?? { data: empty, offline: false };
  const reload = useCallback((silent = false) => {
    if (!groupId) return;
    flushQueue()
      .then((problems) => problems.forEach((p) => notify(t('Bekleyen kayıt'), p)))
      .then(() => load(groupId))
      .then(({ offline: off, ...d }) => {
        if (session.groupId !== groupId) return; // beklerken başka gruba geçildi
        cache = { groupId, data: d, offline: off };
        setLast(cache);
        if (!off) void renewSession();
      })
      // Arka plan yoklaması hata penceresi açmaz; sunucu kapalıyken 15 sn'de bir uyarı yağmasın.
      .catch((e: ApiError) => {
        if (session.groupId !== groupId) return;
        if (e.status === 403) { // gruptan çıkarılmış
          forgetGroup(groupId);
          router.replace('/groups');
          notify(t('Grup açılamadı'), e.message);
        } else if (!silent && e.status !== 401) notify(t('Veri alınamadı'), e.message);
      });
  }, [groupId]);
  useFocusEffect(useCallback(() => {
    reload();
    // Arka plandaki sekme ya da uygulama sormaz: unutulan bir sekme veritabanını hiç uyutmaz, ücretsiz süreyi bitirirdi.
    const timer = setInterval(() => AppState.currentState === 'active' && reload(true), POLL_MS);
    const back = AppState.addEventListener('change', (state) => state === 'active' && reload(true));
    return () => { clearInterval(timer); back.remove(); };
  }, [reload]));
  return [data, () => reload(), offline] as const;
}
