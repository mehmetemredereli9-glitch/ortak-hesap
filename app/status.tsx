import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { serverStatus, type ServerStatus } from '../src/api';
import { TARGET, errorBudget, hourly } from '../src/domain/health';
import { Screen } from '../src/Screen';
import { Button, Empty, IconTile, colors, s } from '../src/ui';
import { locale, t } from '../src/i18n';

// Sunucunun ölçüm panosu: yalnız toplam sayılar, kişi ya da grup bilgisi yok.
export default function Status() {
  const [data, setData] = useState<ServerStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => { setError(null); serverStatus().then(setData).catch((e: Error) => setError(e.message)); }, []);
  useFocusEffect(reload);
  if (!data) return <Screen><Empty icon={error ? 'alert' : 'pulse'} title={error ? t('Ölçümler alınamadı') : t('Yükleniyor…')} text={error ?? ''}>{error && <Button small title={t('Tekrar dene')} onPress={reload} />}</Empty></Screen>;

  const { metrics: m, version } = data;
  const b = errorBudget(m.history);
  const hours = hourly(m.history);
  const good = b.left > 0;
  const n = (x: number) => x.toLocaleString(locale);
  const ms = (x: number) => t('{0} ms', x < 10 ? n(Math.round(x * 10) / 10) : n(Math.round(x)));
  return (
    <Screen refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      <View style={[s.card, s.row, { gap: 14 }]}>
        <IconTile name={good ? 'check' : 'alert'} color={good ? colors.plus : colors.minus} size={48} />
        <View style={{ flex: 1 }}>
          <Text style={s.title} accessibilityRole="header">{good ? t('Sistem çalışıyor') : t('Hata payı bitti')}</Text>
          <Text style={s.trSub}>{t('Sürüm {0} · {1} dakikadır açık', version ?? '–', m.uptimeMinutes.toLocaleString(locale))}</Text>
        </View>
      </View>
      <View style={st.tiles}>
        {[[t('Yanıt, ortanca'), ms(m.p50Ms)], [t('Yanıt, en yavaş %5'), ms(m.p95Ms)], [t('Başarılı istek'), `%${b.success.toLocaleString(locale)}`], [t('24 saatte istek'), b.requests.toLocaleString(locale)]].map(([k, v]) => (
          <View key={k} style={[s.card, st.tile]}><Text style={s.trSub}>{k}</Text><Text style={st.value}>{v}</Text></View>
        ))}
      </View>
      <View style={[s.card, { gap: 8 }]}>
        <View style={s.row}><Text style={s.title}>{t('Kalan hata payı')}</Text><Text style={[s.trAmount, { color: good ? colors.plus : colors.minus }]}>{`%${b.left}`}</Text></View>
        <View style={st.track}><View style={{ height: '100%', width: `${b.left}%`, backgroundColor: good ? colors.plus : colors.minus }} /></View>
        <Text style={s.trSub}>{t('Hedef: isteklerin %{0} başarılı. Son 24 saatte {1} sunucu hatası oldu.', TARGET.toLocaleString(locale), b.errors)}</Text>
      </View>
      <Hours title={t('Yanıt süresi, saat saat (p95)')} note={t('Saatin en yavaş on dakikası. Kırmızı: o saatte hata oldu.')} bars={hours.map((h) => ({ start: h.start, value: h.p95, text: ms(h.p95), bad: h.errors > 0 }))} />
      <Hours title={t('Hata oranı, saat saat')} bars={hours.map((h) => ({ start: h.start, value: h.requests ? (h.errors / h.requests) * 100 : 0, text: t('%{0} · {1} hata', (h.requests ? Math.round((h.errors / h.requests) * 1000) / 10 : 0).toLocaleString(locale), h.errors), bad: h.errors > 0 }))} />
      <Hours title={t('İstek sayısı, saat saat')} bars={hours.map((h) => ({ start: h.start, value: h.requests, text: t('{0} istek', h.requests.toLocaleString(locale)), bad: false }))} />
      {m.spread && (
        <View style={[s.card, { gap: 10 }]}>
          <Text style={s.title}>{t('Yanıt süresi dağılımı')}</Text>
          {m.spread.map((x, i) => (
            <Meter key={i} label={x.underMs === null ? t('1 sn ve üstü') : i === 0 ? t('{0} ms altı', x.underMs) : `${m.spread![i - 1].underMs}–${x.underMs} ms`} value={x.count} of={Math.max(...m.spread!.map((y) => y.count), 1)} text={n(x.count)} />
          ))}
        </View>
      )}
      {!!m.routes?.length && (
        <View style={[s.card, { gap: 12 }]}>
          <Text style={s.title}>{t('En çok kullanılan uçlar')}</Text>
          {m.routes.map((r) => (
            <View key={r.route} style={{ gap: 4 }}>
              <Meter label={r.route} value={r.count} of={m.routes![0].count} text={n(r.count)} mono />
              <Text style={[s.trSub, { marginTop: 0 }]}>{t('Ortalama {0} · en uzun {1} · {2} hata', ms(r.avgMs), ms(r.maxMs), r.errors)}</Text>
            </View>
          ))}
        </View>
      )}
      {m.database && (
        <View style={[s.card, { gap: 10 }]}>
          <Text style={s.title}>{t('Veritabanı')}</Text>
          <Facts rows={[[t('Sorgu'), n(m.database.queries)], [t('Ortanca'), ms(m.database.p50Ms)], [t('En yavaş %5'), ms(m.database.p95Ms)], [t('En uzun'), ms(m.database.maxMs)], [t('{0} ms üstü', m.database.slowMs), n(m.database.slow)], [t('Hatalı'), n(m.database.errors)]]} />
        </View>
      )}
      <View style={[s.card, { gap: 10 }]}>
        <Text style={s.title}>{t('Hatalar ve sunucu')}</Text>
        <Facts rows={[[t('Sunucu hatası (3 saat)'), n(m.recentServerErrors)], [t('Uygulama hatası (3 saat)'), n(m.recentClientErrors)], ...(m.process ? [[t('Bellek'), `${n(m.process.memoryMb)} MB`], [t('İşlemci, ortalama'), `%${m.process.cpuPercent.toLocaleString(locale)}`]] : [])]} />
      </View>
      <Text style={s.trSub}>{t('Ölçümler sunucunun belleğinde durur; sunucu yeniden başlayınca sıfırdan başlar.')}</Text>
    </Screen>
  );
}

const Meter = ({ label, value, of, text, mono }: { label: string; value: number; of: number; text: string; mono?: boolean }) => (
  <View style={{ gap: 4 }}>
    <View style={s.row}><Text style={[st.label, mono && st.mono]}>{label}</Text><Text style={st.count}>{text}</Text></View>
    <View style={[st.track, { height: 6 }]}><View style={{ height: '100%', borderRadius: 3, width: `${(value / of) * 100}%`, backgroundColor: colors.accent }} /></View>
  </View>
);

const Facts = ({ rows }: { rows: string[][] }) => (
  <View style={st.tiles}>{rows.map(([k, v]) => <View key={k} style={{ flexGrow: 1, flexBasis: '45%' }}><Text style={s.trSub}>{k}</Text><Text style={st.count}>{v}</Text></View>)}</View>
);

function Hours({ title, note, bars }: { title: string; note?: string; bars: { start: Date; value: number; text: string; bad: boolean }[] }) {
  const [at, setAt] = useState(bars.length - 1);
  const top = Math.max(...bars.map((b) => b.value), 1);
  const hour = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:00`;
  return (
    <View style={[s.card, { gap: 8 }]}>
      <View style={[s.row, { flexWrap: 'wrap' }]}><Text style={s.title}>{title}</Text><Text style={[s.trSub, { fontWeight: '700' }]}>{`${hour(bars[at].start)} · ${bars[at].text}`}</Text></View>
      <View style={st.plot} accessible accessibilityRole="image" accessibilityLabel={`${title}: ${bars.filter((b) => b.value > 0).map((b) => `${hour(b.start)} ${b.text}`).join(', ')}`}>
        {bars.map((b, i) => (
          <Pressable key={i} style={st.column} onPress={() => setAt(i)} onHoverIn={() => setAt(i)} tabIndex={-1} accessible={false}>
            <View style={{ height: Math.max((b.value / top) * 110, 2), borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: b.bad ? colors.minus : i === at ? colors.accent : colors.barHover }} />
          </Pressable>
        ))}
      </View>
      <View style={s.row}><Text style={s.trSub}>{hour(bars[0].start)}</Text><Text style={s.trSub}>{hour(bars[12].start)}</Text><Text style={s.trSub}>{hour(bars[23].start)}</Text></View>
      {!!note && <Text style={s.trSub}>{note}</Text>}
    </View>
  );
}

const st = StyleSheet.create({
  label: { flex: 1, minWidth: 0, fontSize: 13, color: colors.text2 },
  mono: { fontFamily: 'monospace', fontSize: 12 },
  count: { fontSize: 15, fontWeight: '700', color: colors.text },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '45%', gap: 2 },
  value: { fontSize: 20, fontWeight: '800', color: colors.text },
  track: { height: 10, borderRadius: 5, backgroundColor: colors.track, overflow: 'hidden' },
  plot: { flexDirection: 'row', height: 112, alignItems: 'flex-end', gap: 2, borderBottomWidth: 1, borderBottomColor: colors.border },
  column: { flex: 1, height: '100%', justifyContent: 'flex-end' },
});
