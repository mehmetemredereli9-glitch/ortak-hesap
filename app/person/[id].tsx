import { Pressable, ScrollView, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { deletePerson } from '../../src/api';
import { useData } from '../../src/useData';
import { formatCents, ledger, summarize, type LedgerRow } from '../../src/domain/settle';
import { Avatar, Button, CategoryIcon, METHOD_LABEL, balanceColor, dayLabel, notify, s, signed, timeOf } from '../../src/ui';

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

  const onDelete = async () => {
    try {
      await deletePerson(person.id);
      if (router.canGoBack()) router.back();
      else router.replace('/'); // sayfa doğrudan açıldıysa geri dönülecek ekran yok
    } catch (e) {
      notify('Silinemez', (e as Error).message);
    }
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <Stack.Screen options={{ title: person.name }} />
      <View style={s.hero}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Avatar name={person.name} index={people.indexOf(person)} size={44} />
          <Text style={[s.heroValue, { fontSize: 22 }]} numberOfLines={1}>{person.name}</Text>
        </View>
        <Text style={[s.heroLabel, { marginTop: 12 }]}>{x.balance > 0 ? 'Alacaklı' : x.balance < 0 ? 'Borçlu' : 'Ödeşik'}</Text>
        <Text style={s.heroValue}>{formatCents(Math.abs(x.balance))}</Text>
        <View style={s.heroStats}>
          <View style={s.heroStat}>
            <Text style={s.heroStatLabel}>Toplam ödedi</Text>
            <Text style={s.heroStatValue}>{formatCents(x.paid)}</Text>
          </View>
          <View style={s.heroDivider} />
          <View style={s.heroStat}>
            <Text style={s.heroStatLabel}>Toplam payı</Text>
            <Text style={s.heroStatValue}>{formatCents(x.share)}</Text>
          </View>
        </View>
      </View>

      {rows.length > 0 && <Text style={s.section}>{`Döküm · ${rows.length} kayıt`}</Text>}
      {rows.length > 0 && (
        <View style={[s.card, s.table]}>
          {rows.map((r, i) => (
            <Pressable key={r.expense.id} style={({ pressed }) => [s.tr, i > 0 && s.trBorder, pressed && s.pressed]}
              onPress={() => router.push(`/expense/${r.expense.id}`)} accessibilityRole="button">
              <CategoryIcon category={r.expense.category} settlement={r.expense.kind === 'settlement'} />
              <View style={{ flex: 1 }}>
                <Text style={s.trTitle} numberOfLines={1}>{r.expense.kind === 'settlement' ? 'Ödeme' : r.expense.title}</Text>
                <Text style={s.trSub} numberOfLines={2}>{describe(r)}</Text>
                <Text style={s.trSub} numberOfLines={1}>{`🕒 ${dayLabel(r.expense.date)} ${timeOf(r.expense.date)} · ${METHOD_LABEL[r.expense.method]}`}</Text>
              </View>
              <Text style={[s.trAmount, { color: balanceColor(r.delta) }]}>{signed(r.delta)}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {rows.length === 0 && (
        <View style={[s.card, { alignItems: 'center', paddingVertical: 24, gap: 6 }]}>
          <Text style={{ fontSize: 28 }}>📭</Text>
          <Text style={s.muted}>Bu kişinin henüz harcaması yok.</Text>
        </View>
      )}

      {rows.length === 0 && !person.userId && <Button title="Kişiyi sil" danger onPress={onDelete} />}
    </ScrollView>
  );
}
