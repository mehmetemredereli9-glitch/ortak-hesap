import { useEffect, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { deleteExpense, receiptDataUrl } from '../../src/api';
import { useData } from '../../src/useData';
import { formatCents, splitCents } from '../../src/domain/settle';
import { Button, CATEGORY, METHOD_LABEL, confirm, notify, s } from '../../src/ui';

export default function ExpenseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [{ people, expenses }] = useData();
  const e = expenses.find((x) => x.id === id);
  const [receipt, setReceipt] = useState<string | null>(null);
  const path = e?.receiptUri;
  useEffect(() => {
    if (path) receiptDataUrl(path).then(setReceipt).catch(() => {});
  }, [path]);
  if (!e) return <Text style={[s.content, s.muted]}>Harcama bulunamadı.</Text>;

  const nameOf = (pid: string) => people.find((p) => p.id === pid)?.name ?? '?';
  const shares = splitCents(e.amountCents, e.participantIds);
  const excluded = people.filter((p) => !shares.has(p.id));

  const onDelete = () =>
    confirm('Silinsin mi?', 'Bu kayıt ve fişi kalıcı olarak silinir.', 'Sil', async () => {
      try {
        await deleteExpense(e);
        router.back();
      } catch (err) {
        notify('Silinemedi', (err as Error).message);
      }
    }, true);

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <Stack.Screen options={{ title: e.kind === 'settlement' ? 'Ödeme' : e.title }} />
      <View style={s.card}>
        <View style={s.row}>
          <Text style={s.title}>{`${nameOf(e.payerId)} ödedi`}</Text>
          <Text style={s.amount}>{formatCents(e.amountCents)}</Text>
        </View>
        <Text style={s.muted}>{`${CATEGORY[e.category].icon} ${CATEGORY[e.category].label} · ${METHOD_LABEL[e.method]} · ${new Date(e.date).toLocaleString('tr-TR')}`}</Text>
      </View>

      <Text style={s.section}>{e.kind === 'settlement' ? 'Alan' : 'Paylar'}</Text>
      <View style={s.card}>
        {[...shares].map(([pid, cents]) => (
          <View key={pid} style={s.row}>
            <Text style={s.title}>{nameOf(pid)}</Text>
            <Text style={s.amount}>{formatCents(cents)}</Text>
          </View>
        ))}
        {excluded.length > 0 && <Text style={s.muted}>{`Dahil değil: ${excluded.map((p) => p.name).join(', ')}`}</Text>}
      </View>

      {path && (
        <>
          <Text style={s.section}>Fiş</Text>
          <Image source={receipt ? { uri: receipt } : undefined} style={s.receipt} resizeMode="contain" accessibilityLabel="Fiş fotoğrafı" />
        </>
      )}

      <Button title="Sil" danger onPress={onDelete} />
    </ScrollView>
  );
}
