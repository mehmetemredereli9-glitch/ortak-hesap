import { useState } from 'react';
import { Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, Stack, router } from 'expo-router';
import { addExpense, addPerson, inviteCode, myUserId, session } from '../src/api';
import { useData } from '../src/useData';
import { formatCents, ledger, settle, summarize, type Transfer } from '../src/domain/settle';
import { Avatar, Button, CategoryIcon, balanceColor, colors, confirm, dayLabel, notify, paidBy, s, signed, timeOf } from '../src/ui';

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
      setCode(`${new Date(r.expiresAt).toLocaleDateString('tr-TR')} tarihine kadar geçerli`);
      setRaw(r.code);
    } catch (e) {
      notify('Davet kodu alınamadı', (e as Error).message);
    }
  };
  // Kod başkasının eline geçtiyse eskisi iptal edilir.
  const onRenew = () => confirm('Kod yenilensin mi?', 'Eski kod hemen geçersiz olur.', 'Yenile', () => getCode(true));

  // Web'de Share çoğu masaüstü tarayıcıda yok; kod ekranda seçilebilir duruyor.
  const onShare = () => Share.share({ message: `Ortak Hesap'ta "${groupName}" grubuna katıl. Davet kodu: ${raw}` }).catch(() => {});

  const indexOf = (id: string) => people.findIndex((p) => p.id === id);
  const spent = expenses.filter((e) => e.kind === 'expense');
  const now = new Date();
  const monthTotal = spent.filter((e) => { const d = new Date(e.date); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); })
    .reduce((t, e) => t + e.amountCents, 0);
  const myBalance = me ? summary.get(me.id)?.balance ?? 0 : null;
  // Liste gün gün gruplanır (harcamalar sunucudan yeniden eskiye gelir); başlıkta o günün harcama toplamı durur.
  const days: { label: string; total: number; items: typeof expenses }[] = [];
  for (const e of expenses) {
    const label = dayLabel(e.date);
    if (days.at(-1)?.label !== label) days.push({ label, total: 0, items: [] });
    days.at(-1)!.items.push(e);
    if (e.kind === 'expense') days.at(-1)!.total += e.amountCents;
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      <Stack.Screen options={{ title: groupName || 'Ortak Hesap' }} />

      <View style={st.hero}>
        <Text style={st.heroLabel}>{myBalance === null ? 'Grup toplamı' : myBalance > 0 ? 'Alacağın' : myBalance < 0 ? 'Borcun' : 'Bakiyen'}</Text>
        <Text style={st.heroValue}>{myBalance === null ? formatCents(spent.reduce((t, e) => t + e.amountCents, 0)) : myBalance === 0 ? 'Ödeşiksin' : formatCents(Math.abs(myBalance))}</Text>
        <View style={st.heroStats}>
          <View style={st.heroStat}>
            <Text style={st.heroStatLabel}>Bu ay</Text>
            <Text style={st.heroStatValue}>{formatCents(monthTotal)}</Text>
          </View>
          <View style={st.heroDivider} />
          <View style={st.heroStat}>
            <Text style={st.heroStatLabel}>Harcama</Text>
            <Text style={st.heroStatValue}>{`${spent.length} adet`}</Text>
          </View>
          <View style={st.heroDivider} />
          <View style={st.heroStat}>
            <Text style={st.heroStatLabel}>Kişi</Text>
            <Text style={st.heroStatValue}>{`${people.length} kişi`}</Text>
          </View>
        </View>
      </View>

      <View style={s.row}>
        <View style={{ flex: 1 }}><Button title="+ Harcama ekle" onPress={() => router.push('/add')} disabled={people.length === 0} /></View>
        {!code && <View style={{ flex: 1 }}><Button secondary title="Arkadaş davet et" onPress={() => getCode(false)} /></View>}
      </View>

      {code && (
        <View style={s.card}>
          <Text style={s.muted}>Davet kodu</Text>
          <Text style={st.code} selectable>{raw}</Text>
          <Text style={s.muted}>{code}</Text>
          <View style={[s.row, { marginTop: 6 }]}>
            {Platform.OS !== 'web' && <View style={{ flex: 1 }}><Button small title="Paylaş" onPress={onShare} /></View>}
            <View style={{ flex: 1 }}><Button small secondary title="Kodu yenile" onPress={onRenew} /></View>
          </View>
        </View>
      )}

      {transfers.length > 0 && (
        <>
          <Text style={s.section}>Hesaplaşma</Text>
          <View style={[s.card, st.table]}>
            {transfers.map((t, i) => (
              <View key={t.from + t.to} style={[st.tr, i > 0 && st.trBorder]}>
                <Avatar name={nameOf(t.from)} index={indexOf(t.from)} />
                <View style={{ flex: 1 }}>
                  <Text style={st.trTitle} numberOfLines={1}>{`${nameOf(t.from)} → ${nameOf(t.to)}`}</Text>
                  <Text style={[st.trSub, { color: colors.minus, fontWeight: '600' }]}>{formatCents(t.amount)}</Text>
                </View>
                <Button small title="Ödendi" onPress={() => onPaid(t)} />
              </View>
            ))}
          </View>
        </>
      )}

      <Text style={s.section}>Kişiler</Text>
      <View style={[s.card, st.table]}>
        {people.map((p, i) => {
          const x = summary.get(p.id)!;
          return (
            <Pressable key={p.id} style={({ pressed }) => [st.tr, i > 0 && st.trBorder, pressed && st.pressed]}
              onPress={() => router.push(`/person/${p.id}`)} accessibilityRole="button">
              <Avatar name={p.name} index={i} />
              <View style={{ flex: 1 }}>
                <Text style={st.trTitle} numberOfLines={1}>{p.name}</Text>
                <Text style={st.trSub}>{`Ödedi ${formatCents(x.paid)} · Payı ${formatCents(x.share)}`}</Text>
              </View>
              <Text style={[st.trAmount, { color: balanceColor(x.balance) }]}>{signed(x.balance)}</Text>
            </Pressable>
          );
        })}
        <View style={[st.tr, people.length > 0 && st.trBorder]}>
          <TextInput style={[s.input, { flex: 1, paddingVertical: 8 }]} placeholder="Kişi ekle" value={name} onChangeText={setName}
            onSubmitEditing={onAddPerson} returnKeyType="done" />
          <Button small title="Ekle" onPress={onAddPerson} disabled={!name.trim()} />
        </View>
      </View>

      {days.length > 0 && <Text style={s.section}>Harcamalar</Text>}
      {days.map((d) => (
        <View key={d.label} style={{ gap: 6 }}>
          <View style={s.row}>
            <Text style={st.day}>{d.label}</Text>
            {d.total > 0 && <Text style={st.dayTotal}>{formatCents(d.total)}</Text>}
          </View>
          <View style={[s.card, st.table]}>
            {d.items.map((e, i) => {
              const mine = myRows.get(e.id) ?? 0;
              const settlement = e.kind === 'settlement';
              return (
                <Pressable key={e.id} style={({ pressed }) => [st.tr, i > 0 && st.trBorder, pressed && st.pressed]}
                  onPress={() => router.push(`/expense/${e.id}`)} accessibilityRole="button">
                  <CategoryIcon category={e.category} settlement={settlement} />
                  <View style={{ flex: 1 }}>
                    <Text style={st.trTitle} numberOfLines={1}>{settlement ? `${nameOf(e.payerId)} → ${nameOf(e.participantIds[0])} ödeme` : e.title}</Text>
                    <Text style={st.trSub} numberOfLines={1}>{paidBy(nameOf(e.payerId), e.method)}</Text>
                    <Text style={st.trSub}>{`🕒 ${timeOf(e.date)}${e.receiptUri ? ' · 🧾 fiş var' : ''}`}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={st.trAmount}>{formatCents(e.amountCents)}</Text>
                    {me && !settlement && (
                      <Text style={[st.trSub, { color: myRows.has(e.id) ? balanceColor(mine) : colors.muted, fontWeight: '600' }]}>
                        {!myRows.has(e.id) ? 'Dahil değilsin' : mine > 0 ? `Alacağın ${formatCents(mine)}` : mine < 0 ? `Borcun ${formatCents(-mine)}` : 'Ödeşik'}
                      </Text>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      {days.length === 0 && people.length > 0 && (
        <View style={[s.card, { alignItems: 'center', paddingVertical: 28, gap: 6 }]}>
          <Text style={{ fontSize: 32 }}>🧾</Text>
          <Text style={s.title}>Henüz harcama yok</Text>
          <Text style={[s.muted, { textAlign: 'center' }]}>İlk harcamayı ekleyin; kimin ne kadar ödeyeceği kendiliğinden hesaplanır.</Text>
        </View>
      )}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  hero: { backgroundColor: colors.primary, borderRadius: 20, padding: 20, gap: 4 },
  heroLabel: { color: '#ccfbf1', fontSize: 14, fontWeight: '600' },
  heroValue: { color: '#fff', fontSize: 34, fontWeight: '800', letterSpacing: -0.5 },
  heroStats: { flexDirection: 'row', marginTop: 14, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 12, paddingVertical: 10 },
  heroStat: { flex: 1, alignItems: 'center', gap: 2 },
  heroStatLabel: { color: '#ccfbf1', fontSize: 12 },
  heroStatValue: { color: '#fff', fontSize: 15, fontWeight: '700' },
  heroDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.2)' },
  code: { fontSize: 26, fontWeight: '800', letterSpacing: 3, color: '#111827' },
  table: { padding: 0, gap: 0, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  trBorder: { borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  pressed: { backgroundColor: '#f8fafc' },
  trTitle: { fontSize: 15, fontWeight: '600', color: '#111827' },
  trSub: { fontSize: 12.5, color: colors.muted, marginTop: 2 },
  trAmount: { fontSize: 15, fontWeight: '700', color: '#111827' },
  day: { fontSize: 13, fontWeight: '700', color: '#374151', marginTop: 4 },
  dayTotal: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: 4 },
});
