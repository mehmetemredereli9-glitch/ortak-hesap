import { ScrollView, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { deletePerson } from '../../src/db';
import { useData } from '../../src/useData';
import { formatCents, ledger, summarize, type LedgerRow } from '../../src/domain/settle';
import { Button, balanceColor, notify, s } from '../../src/ui';

export default function PersonDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [{ people, expenses }] = useData();
  const person = people.find((p) => p.id === id);
  if (!person) return <Text style={[s.content, s.muted]}>Kişi bulunamadı.</Text>;

  const nameOf = (pid: string) => people.find((p) => p.id === pid)?.name ?? '?';
  const x = summarize(people, expenses).get(person.id)!;
  const rows = ledger(person.id, expenses);

  const describe = ({ expense: e, paid, share }: LedgerRow) => {
    if (e.kind === 'settlement') return paid ? `Ödeme yaptı → ${nameOf(e.participantIds[0])}` : `Ödeme aldı ← ${nameOf(e.payerId)}`;
    if (paid && share) return `ödedi ${formatCents(paid)}, payı ${formatCents(share)}`;
    if (paid) return `ödedi ${formatCents(paid)} (kendisi dahil değil)`;
    return `payı ${formatCents(share)} (ödeyen ${nameOf(e.payerId)})`;
  };

  const onDelete = () => {
    try {
      deletePerson(person.id);
      router.back();
    } catch {
      notify('Silinemez', 'Bu kişinin harcaması var.');
    }
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <Stack.Screen options={{ title: person.name }} />
      <View style={s.card}>
        <View style={s.row}>
          <Text style={s.title}>Bakiye</Text>
          <Text style={[s.amount, { color: balanceColor(x.balance) }]}>{x.balance > 0 ? '+' : ''}{formatCents(x.balance)}</Text>
        </View>
        <Text style={s.muted}>Toplam ödedi {formatCents(x.paid)} · Toplam payı {formatCents(x.share)}</Text>
      </View>

      {rows.length > 0 && <Text style={s.section}>Döküm</Text>}
      {rows.map((r) => (
        <View key={r.expense.id} style={s.card}>
          <View style={s.row}>
            <Text style={s.title}>{r.expense.kind === 'settlement' ? 'Ödeme' : r.expense.title}</Text>
            <Text style={[s.amount, { color: balanceColor(r.delta) }]}>{r.delta > 0 ? '+' : ''}{formatCents(r.delta)}</Text>
          </View>
          <Text style={s.muted}>{describe(r)}</Text>
        </View>
      ))}

      {rows.length === 0 && <Button title="Kişiyi sil" danger onPress={onDelete} />}
    </ScrollView>
  );
}
