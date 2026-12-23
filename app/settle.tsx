import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { session } from '../src/api';
import { useData } from '../src/useData';
import { formatCents, settle, summarize } from '../src/domain/settle';
import { Screen } from '../src/Screen';
import { Avatar, Button, Empty, Loading, Segment, balanceColor, colors, s, shareText, signed } from '../src/ui';
import { Icon } from '../src/Icon';
import { t } from '../src/i18n';

// En az ödemeyle hesabı kapatma önerisi ve kişilerin özeti.
export default function Settle() {
  const [{ name, people, expenses }, reload] = useData();
  const [tab, setTab] = useState<'plan' | 'summary'>('plan');
  if (!session.token || !session.groupId) return <Redirect href={session.token ? '/groups' : '/login'} />;
  if (!name) return <Loading onRetry={reload} />;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const indexOf = (id: string) => people.findIndex((p) => p.id === id);
  const summary = summarize(people, expenses);
  const transfers = settle(summary);
  const share = () => shareText([t('Ortak Hesap · {0}', name), t('Hesaplaşma:'), ...transfers.map((x) => `• ${nameOf(x.from)} → ${nameOf(x.to)}: ${formatCents(x.amount)}`)].join('\n'));

  return (
    <Screen>
      <Segment items={[['plan', t('Önerilen')], ['summary', t('Özet')]]} value={tab} onChange={setTab} />
      {tab === 'plan' && (transfers.length === 0
        ? <Empty icon="check" title={t('Herkes ödeşik')} text={t('Şu an kimsenin kimseye borcu yok.')} />
        : <>
          <View style={[s.card, st.note]}>
            <Icon name="scales" size={24} color={colors.accent} />
            <Text style={st.noteText}>{t('{0} ödeme ile herkesin bakiyesi sıfırlanır.', transfers.length)}</Text>
          </View>
          {transfers.map((x) => (
            <View key={x.from + x.to} style={[s.card, { gap: 12 }]}>
              <View style={[s.row, { alignItems: 'flex-start' }]}>
                <View style={st.side}><Avatar name={nameOf(x.from)} index={indexOf(x.from)} size={44} /><Text style={st.name} numberOfLines={2}>{nameOf(x.from)}</Text></View>
                <View style={{ alignItems: 'center', gap: 4, paddingTop: 6 }}>
                  <Text style={st.amount}>{formatCents(x.amount)}</Text>
                  <Icon name="right" size={20} color={colors.accent} />
                </View>
                <View style={st.side}><Avatar name={nameOf(x.to)} index={indexOf(x.to)} size={44} /><Text style={st.name} numberOfLines={2}>{nameOf(x.to)}</Text></View>
              </View>
              <Button small icon="check" title={t('Ödendi')} label={t('Ödendi: {0} → {1}', nameOf(x.from), nameOf(x.to))} onPress={() => router.push(`/pay?from=${x.from}&to=${x.to}&cents=${x.amount}`)} />
            </View>
          ))}
          <Button secondary icon="share" title={t('Listeyi paylaş')} onPress={share} />
        </>)}
      {tab === 'summary' && (
        <View style={[s.card, s.table]}>
          {people.map((p, i) => {
            const x = summary.get(p.id)!;
            return (
              <View key={p.id} style={[s.tr, i > 0 && s.trBorder]}>
                <Avatar name={p.name} index={i} />
                <View style={{ flex: 1 }}>
                  <Text style={s.trTitle} numberOfLines={1}>{p.name}</Text>
                  <Text style={s.trSub}>{t('Ödedi {0} · Payı {1}', formatCents(x.paid), formatCents(x.share))}</Text>
                </View>
                <Text style={[s.trAmount, { color: balanceColor(x.balance) }]}>{signed(x.balance)}</Text>
              </View>
            );
          })}
        </View>
      )}
      {people.length > 1 && <Button icon="plus" secondary={transfers.length > 0} title={t('Başka ödeme kaydet')} onPress={() => router.push('/pay')} />}
    </Screen>
  );
}

const st = StyleSheet.create({
  note: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.soft },
  noteText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  side: { flex: 1, alignItems: 'center', gap: 6 },
  name: { fontSize: 14, fontWeight: '600', color: colors.text, textAlign: 'center' },
  amount: { fontSize: 18, fontWeight: '800', color: colors.text },
});
