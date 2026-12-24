import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { discardRejected, overwriteWithMine, rejected, resendPayment, retryRejected, session, type Data } from './api';
import { exhausted } from './domain/queue';
import { foreignText } from './domain/currency';
import { formatCents } from './domain/settle';
import { Icon } from './Icon';
import { Button, METHOD_LABEL, CATEGORY, colors, confirm, fullDate, s } from './ui';
import { t } from './i18n';

type Item = ReturnType<typeof rejected>[number];

// Çakışan düzenleme: benim yazdığım ile gruptaki hâl yan yana, yalnız farklı olan alanlar.
function Compare({ q, people, expenses }: { q: Item } & Pick<Data, 'people' | 'expenses'>) {
  const now = expenses.find((e) => e.id === q.body.id);
  if (!now) return null;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const names = (e: { participantIds: string[]; shares?: number[] | null }) => e.participantIds.map((id, i) => nameOf(id) + (e.shares ? ` ${formatCents(e.shares[i])}` : '')).join(', ');
  const rows = [
    [t('Açıklama'), q.body.title, now.title],
    [t('Tutar'), formatCents(q.body.amountCents), formatCents(now.amountCents)],
    [t('Döviz'), foreignText(q.body) ?? t('yok'), foreignText(now) ?? t('yok')],
    [t('Ödeyen'), nameOf(q.body.payerId), nameOf(now.payerId)],
    [t('Paylaşanlar'), names(q.body), names(now)],
    [t('Yöntem'), METHOD_LABEL[q.body.method], METHOD_LABEL[now.method]],
    [t('Kategori'), CATEGORY[q.body.category].label, CATEGORY[now.category].label],
    [t('Tarih'), fullDate(q.body.date || now.date), fullDate(now.date)],
  ].filter(([, a, b]) => a !== b);
  return (
    <View style={st.compare}>
      {rows.length === 0 && <Text style={s.trSub}>{t('İki hâl aynı; vazgeçebilirsin.')}</Text>}
      {rows.map(([k, a, b]) => (
        <View key={k} style={{ gap: 2 }}>
          <Text style={st.field}>{k}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Text style={s.trSub}>{t('Senin yazdığın')}</Text><Text style={st.value}>{a}</Text></View>
            <View style={{ flex: 1 }}><Text style={s.trSub}>{t('Gruptaki')}</Text><Text style={st.value}>{b}</Text></View>
          </View>
        </View>
      ))}
    </View>
  );
}

// Sunucunun kabul etmediği kayıtlar. Ana ekranda ve eşitleme ekranında aynı kart durur.
export function Rejected({ people, expenses, reload }: Pick<Data, 'people' | 'expenses'> & { reload: () => void }) {
  const failed = rejected();
  if (failed.length === 0) return null;
  return (
    <View style={[s.card, st.card]}>
      <View style={st.head}><Icon name="alert" size={20} color={colors.minus} /><Text style={st.title} accessibilityRole="header">{t('Gönderilemeyenler')}</Text></View>
      <Text style={s.trSub}>{t('Bakiyeye katılmaz; düzeltip yeniden gönder ya da vazgeç.')}</Text>
      {failed.map((q) => {
        const now = q.groupId === session.groupId ? expenses.find((e) => e.id === q.body.id) : undefined;
        const gone = q.op === 'edit' && q.groupId === session.groupId && !now; // düzenlenen harcamayı bu arada başkası silmiş
        const clash = q.conflict && q.op === 'edit' && now;
        return (
          <View key={q.body.id + q.op} style={{ gap: 6, marginTop: 6 }}>
            <Text style={s.trTitle}>{`${q.body.title} · ${formatCents(q.body.amountCents)}${q.op === 'edit' ? t(' (düzenleme)') : ''}`}</Text>
            <Text style={[s.trSub, { color: colors.minus }]}>{clash ? t('Çakışma: sen düzenlerken başkası da değiştirdi. Hangisi kalsın?') : `${q.error}${q.tries ? t(' {0} kez denendi.', q.tries) : ''}`}</Text>
            {clash && <Compare q={q} people={people} expenses={expenses} />}
            <View style={[s.row, { justifyContent: 'flex-start', flexWrap: 'wrap' }]}>
              {clash && <Button small title={t('Benimki kalsın')} onPress={() => { overwriteWithMine(q.body.id, now.version ?? 0); reload(); }} />}
              {exhausted(q) && <Button small title={t('Yeniden dene')} onPress={() => { retryRejected(q.body.id); reload(); }} />}
              {q.groupId === session.groupId && q.body.kind === 'expense' && (q.op !== 'edit' || now) &&
                <Button small secondary={!!clash} title={t('Düzelt')} onPress={() => router.push(`/add?id=${q.body.id}`)} />}
              {q.body.kind === 'settlement' && !exhausted(q) && <Button small title={t('Ayrı ödeme, gönder')} onPress={() => { resendPayment(q.body.id); reload(); }} />}
              <Button small secondary title={t('Vazgeç')} onPress={() => confirm(q.op === 'edit' ? t('Düzenlemen silinsin mi?') : t('Kayıt silinsin mi?'), gone ? t('Harcama gruptan silinmiş; yazdıkların da silinir.') : q.op === 'edit' ? t('Harcama, gruptaki hâliyle kalır.') : t('Sunucuya hiç gönderilmedi; silinirse geri gelmez.'), t('Sil'), () => { discardRejected(q.body.id); reload(); }, true)} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  card: { gap: 4, borderColor: colors.minus },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 16, fontWeight: '700', color: colors.text },
  compare: { gap: 10, backgroundColor: colors.pressed, borderRadius: 12, padding: 12 },
  field: { fontSize: 12.5, fontWeight: '700', color: colors.text2 },
  value: { fontSize: 14, fontWeight: '600', color: colors.text },
});
