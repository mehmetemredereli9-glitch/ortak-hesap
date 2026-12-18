import { useState } from 'react';
import { Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, Stack, router } from 'expo-router';
import { addExpense, addPerson, inviteCode, myUserId, session } from '../src/api';
import { useData } from '../src/useData';
import { formatCents, ledger, settle, summarize, type Transfer } from '../src/domain/settle';
import { Button, CATEGORY, balanceColor, confirm, dayLabel, notify, paidBy, s, signed } from '../src/ui';

export default function Home() {
  if (!session.token) return <Redirect href="/login" />;
  if (!session.groupId) return <Redirect href="/groups" />;
  return <GroupHome />;
}

// shortcut: ScrollView tüm listeyi çizer; yüzlerce harcamada FlatList'e geçilecek.
function GroupHome() {
  const [{ name: groupName, people, expenses }, reload] = useData();
  const [name, setName] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [raw, setRaw] = useState('');
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const summary = summarize(people, expenses);
  const transfers = settle(summary);
  // Her harcamanın bana etkisi (ödediğim − payım); listede "Alacağın / Borcun" olarak görünür.
  const me = people.find((p) => p.userId === myUserId());
  const myRows = new Map(me ? ledger(me.id, expenses).map((r) => [r.expense.id, r.delta]) : []);

  // Hata gösterip yeniden yükler; sunucu reddederse (ör. isim var) ekran yine güncel kalır.
  const act = async (fn: () => Promise<unknown>, fail: string) => {
    try {
      await fn();
    } catch (e) {
      notify(fail, (e as Error).message);
    }
    reload();
  };

  const onAddPerson = () => {
    const n = name.trim();
    if (!n) return;
    if (people.some((p) => p.name.toLocaleLowerCase('tr') === n.toLocaleLowerCase('tr'))) {
      notify('Bu isim zaten var');
      return;
    }
    setName('');
    act(() => addPerson(n), 'Kişi eklenemedi');
  };

  const onPaid = (t: Transfer) =>
    confirm('Ödendi olarak işaretle', `${nameOf(t.from)} → ${nameOf(t.to)} ${formatCents(t.amount)}`, 'Ödendi', () =>
      act(() => addExpense({ title: 'Ödeme', amountCents: t.amount, payerId: t.from, participantIds: [t.to], kind: 'settlement', method: 'transfer', category: 'other' }, null), 'Kaydedilemedi'));

  const getCode = async (renew: boolean) => {
    try {
      const r = await inviteCode(renew);
      setCode(`${r.code} · ${new Date(r.expiresAt).toLocaleDateString('tr-TR')} tarihine kadar geçerli`);
      setRaw(r.code);
    } catch (e) {
      notify('Davet kodu alınamadı', (e as Error).message);
    }
  };
  // Kod başkasının eline geçtiyse eskisi iptal edilir.
  const onRenew = () => confirm('Kod yenilensin mi?', 'Eski kod hemen geçersiz olur.', 'Yenile', () => getCode(true));

  // Web'de Share çoğu masaüstü tarayıcıda yok; kod ekranda seçilebilir duruyor.
  const onShare = () => Share.share({ message: `Ortak Hesap'ta "${groupName}" grubuna katıl. Davet kodu: ${raw}` }).catch(() => {});

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      <Stack.Screen options={{ title: groupName || 'Ortak Hesap' }} />
      {code ? (
        <View style={s.card}>
          <Text style={s.title} selectable>{`Davet kodu: ${code}`}</Text>
          <View style={s.row}>
            {Platform.OS !== 'web' && <View style={{ flex: 1 }}><Button title="Paylaş" onPress={onShare} /></View>}
            <View style={{ flex: 1 }}><Button title="Kodu yenile" onPress={onRenew} /></View>
          </View>
        </View>
      ) : (
        <Button title="Arkadaş davet et" onPress={() => getCode(false)} />
      )}

      <Text style={s.section}>Kişiler</Text>
      <View style={s.row}>
        <TextInput style={[s.input, { flex: 1 }]} placeholder="İsim ekle" value={name} onChangeText={setName} onSubmitEditing={onAddPerson} returnKeyType="done" />
        <Button title="Ekle" onPress={onAddPerson} disabled={!name.trim()} />
      </View>

      {people.length > 0 && <Text style={s.section}>Grup özeti</Text>}
      {people.map((p) => {
        const x = summary.get(p.id)!;
        return (
          <Pressable key={p.id} style={s.card} onPress={() => router.push(`/person/${p.id}`)} accessibilityRole="button">
            <View style={s.row}>
              <Text style={s.title}>{p.name}</Text>
              <Text style={[s.amount, { color: balanceColor(x.balance) }]}>{signed(x.balance)}</Text>
            </View>
            <Text style={s.muted}>{`Ödedi ${formatCents(x.paid)} · Payı ${formatCents(x.share)}`}</Text>
          </Pressable>
        );
      })}

      {transfers.length > 0 && <Text style={s.section}>Hesaplaşma</Text>}
      {transfers.map((t) => (
        <View key={t.from + t.to} style={[s.card, s.row]}>
          <Text style={[s.title, { flex: 1 }]}>{`${nameOf(t.from)} → ${nameOf(t.to)}  ${formatCents(t.amount)}`}</Text>
          <Button title="Ödendi" onPress={() => onPaid(t)} />
        </View>
      ))}

      <Button title="+ Harcama ekle" onPress={() => router.push('/add')} disabled={people.length === 0} />

      {expenses.length > 0 && <Text style={s.section}>Harcamalar</Text>}
      {expenses.map((e, i) => {
        const day = dayLabel(e.date);
        const mine = myRows.get(e.id) ?? 0;
        return (
          <View key={e.id} style={{ gap: 8 }}>
            {(i === 0 || dayLabel(expenses[i - 1].date) !== day) && <Text style={st.day}>{day}</Text>}
            <Pressable style={s.card} onPress={() => router.push(`/expense/${e.id}`)} accessibilityRole="button">
              <View style={s.row}>
                <Text style={[s.title, { flex: 1 }]}>{e.kind === 'settlement' ? `Ödeme: ${nameOf(e.payerId)} → ${nameOf(e.participantIds[0])}` : `${CATEGORY[e.category].icon} ${e.title}`}</Text>
                <Text style={s.amount}>{formatCents(e.amountCents)}</Text>
              </View>
              <View style={s.row}>
                <Text style={[s.muted, { flex: 1 }]}>{`${paidBy(nameOf(e.payerId), e.method)}${e.receiptUri ? ' · 🧾' : ''}`}</Text>
                {me && e.kind === 'expense' && (
                  <Text style={[s.muted, { color: balanceColor(mine), fontWeight: '600' }]}>
                    {!myRows.has(e.id) ? 'Dahil değilsin' : mine > 0 ? `Alacağın ${formatCents(mine)}` : mine < 0 ? `Borcun ${formatCents(-mine)}` : 'Ödeşik'}
                  </Text>
                )}
              </View>
            </Pressable>
          </View>
        );
      })}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  day: { fontSize: 13, fontWeight: '700', color: '#374151', marginTop: 4 },
});
