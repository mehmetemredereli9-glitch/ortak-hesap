import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { addExpense, addPerson } from '../src/db';
import { useData } from '../src/useData';
import { formatCents, settle, summarize, type Transfer } from '../src/domain/settle';
import { Button, CATEGORY, METHOD_LABEL, balanceColor, confirm, notify, s, signed } from '../src/ui';

// shortcut: ScrollView tüm listeyi çizer; yüzlerce harcamada FlatList'e geçilecek.
export default function Home() {
  const [{ people, expenses }, reload] = useData();
  const [name, setName] = useState('');
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const summary = summarize(people, expenses);
  const transfers = settle(summary);

  const onAddPerson = () => {
    const n = name.trim();
    if (!n) return;
    if (people.some((p) => p.name.toLocaleLowerCase('tr') === n.toLocaleLowerCase('tr'))) {
      notify('Bu isim zaten var');
      return;
    }
    addPerson(n);
    setName('');
    reload();
  };

  const onPaid = (t: Transfer) =>
    confirm('Ödendi olarak işaretle', `${nameOf(t.from)} → ${nameOf(t.to)} ${formatCents(t.amount)}`, 'Ödendi', async () => {
      await addExpense({ title: 'Ödeme', amountCents: t.amount, payerId: t.from, participantIds: [t.to], kind: 'settlement', method: 'transfer', category: 'other' }, null);
      reload();
    });

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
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
      {expenses.map((e) => (
        <Pressable key={e.id} style={s.card} onPress={() => router.push(`/expense/${e.id}`)} accessibilityRole="button">
          <View style={s.row}>
            <Text style={s.title}>{e.kind === 'settlement' ? `Ödeme: ${nameOf(e.payerId)} → ${nameOf(e.participantIds[0])}` : `${CATEGORY[e.category].icon} ${e.title}`}</Text>
            <Text style={s.amount}>{formatCents(e.amountCents)}</Text>
          </View>
          <Text style={s.muted}>
            {`${nameOf(e.payerId)} ödedi · ${METHOD_LABEL[e.method]} · ${new Date(e.date).toLocaleDateString('tr-TR')}${e.receiptUri ? ' · 🧾' : ''}`}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
