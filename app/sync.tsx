import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { discardPending, lastSync, pendingItems, rejected, sendNow, session } from '../src/api';
import { useData } from '../src/useData';
import { formatCents } from '../src/domain/settle';
import { Rejected } from '../src/Rejected';
import { Screen } from '../src/Screen';
import { Button, CategoryIcon, Empty, colors, confirm, dayLabel, s, timeOf } from '../src/ui';
import { t } from '../src/i18n';

const OP = { add: t('Ekleme'), edit: t('Düzenleme'), delete: t('Silme') };
const when = (ms: number) => { const iso = new Date(ms).toISOString(); return `${dayLabel(iso)} ${timeOf(iso)}`; };

export default function SyncStatus() {
  if (!session.token || !session.groupId) return <Redirect href={session.token ? '/groups' : '/login'} />;
  return <SyncScreen />;
}

// İnternetsiz kayıtların durumu: ne bekliyor, ne gönderilemedi, son ne zaman eşitlendi.
function SyncScreen() {
  const [{ people, expenses }, reload, offline] = useData();
  const waiting = pendingItems();
  const seen = lastSync();
  return (
    <Screen refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      <View style={[s.card, { gap: 8 }]}>
        <View style={s.row}>
          <View style={st.state}>
            <View style={[st.dot, { backgroundColor: offline ? colors.warn : colors.plus }]} />
            <Text style={st.title} accessibilityRole="header">{offline ? t('Çevrimdışı') : t('Bağlı')}</Text>
          </View>
          <Button small icon="swap" title={t('Şimdi eşitle')} disabled={offline} onPress={() => { sendNow(); reload(); }} />
        </View>
        <Text style={s.trSub}>{offline ? t('Değişiklikler bu cihazda tutulur, bağlantı gelince kendiliğinden gönderilir.') : t('Değişiklikler kendiliğinden gönderilir.')}</Text>
        {seen && <Text style={s.trSub}>{t('Son eşitleme: {0}', when(seen))}</Text>}
      </View>

      <Rejected people={people} expenses={expenses} reload={reload} />

      <Text style={s.section} accessibilityRole="header">{t('Bekleyenler ({0})', waiting.length)}</Text>
      {waiting.length === 0 ? <Empty icon="check" title={t('Bekleyen kayıt yok')} text={rejected().length > 0 ? t('Gönderilemeyenler dışında her şey sunucuda.') : t('Bu cihazdaki her şey sunucuda.')} /> : (
        <View style={[s.card, s.table]}>
          {waiting.map((q, i) => {
            const op = OP[q.op ?? 'add'];
            return (
              <View key={q.body.id + q.op} style={[s.tr, i > 0 && s.trBorder]}>
                <CategoryIcon category={q.body.category} settlement={q.body.kind === 'settlement'} />
                <View style={{ flex: 1 }}>
                  <Text style={s.trTitle} numberOfLines={2}>{`${q.body.title} · ${formatCents(q.body.amountCents)}`}</Text>
                  <Text style={s.trSub}>{`${op}${q.at ? ` · ${when(q.at)}` : ''}`}</Text>
                  <Text style={[s.trSub, { color: colors.warn }]}>{q.tries && q.nextAt ? t('{0} kez denendi, sonraki deneme {1}', q.tries, timeOf(new Date(q.nextAt).toISOString())) : offline ? t('Bağlantı bekliyor') : t('Sırada')}</Text>
                </View>
                <Button small secondary icon="close" label={t('{0}: göndermekten vazgeç', q.body.title)} onPress={() =>
                  confirm(t('Göndermekten vazgeç?'), t('Bu değişiklik cihazdan silinir ve geri gelmez.'), t('Sil'), () => { discardPending(q); reload(); }, true)} />
              </View>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  state: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  title: { fontSize: 18, fontWeight: '700', color: colors.text },
});
