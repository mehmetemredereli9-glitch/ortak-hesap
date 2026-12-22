import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router';
import { claimPerson, deletePerson, hasLeft, myUserId, removeMember, renamePerson, session, setLeft, setLimit, unlinkPerson } from '../../src/api';
import { useData } from '../../src/useData';
import { monthSpending } from '../../src/domain/budget';
import { formatCents, ledger, summarize, type LedgerRow } from '../../src/domain/settle';
import { Screen } from '../../src/Screen';
import { AmountForm, Avatar, BudgetBar, Button, CategoryIcon, Loading, METHOD_LABEL, balanceColor, confirm, dayLabel, notify, s, signed, timeOf } from '../../src/ui';

export default function PersonDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [{ name, people, expenses, ownerId }, reload] = useData();
  const [draft, setDraft] = useState('');
  if (!session.token || !session.groupId) return <Redirect href={session.token ? '/groups' : '/login'} />;
  if (!name) return <Loading onRetry={reload} />;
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

  const me = people.find((p) => p.userId === myUserId());
  const isMember = person.userId !== null && !hasLeft(person);
  const act = async (f: () => Promise<unknown>, fail: string) => {
    try {
      await f();
      if (router.canGoBack()) router.back();
      else router.replace('/'); // sayfa doğrudan açıldıysa geri dönülecek ekran yok
    } catch (e) {
      notify(fail, (e as Error).message);
    }
  };
  const rename = async () => {
    try {
      await renamePerson(person.id, draft);
      setDraft('');
      reload();
    } catch (e) {
      notify('Ad değiştirilemedi', (e as Error).message);
    }
  };
  const onRemove = () => confirm(`${person.name} gruptan çıkarılsın mı?`,
    'Grubu artık göremez, davet kodu da yenilenir. Harcamaları defterde kalır.', 'Çıkar', () => act(() => removeMember(person.id), 'Çıkarılamadı'), true);
  const iHaveRecords = !!me && ledger(me.id, expenses).length > 0;
  const onUnlink = () => confirm(person === me ? `${person.name} sen değil misin?` : `${person.name} adı hesabından ayrılsın mı?`,
    `${person.name} ve bütün kayıtları grupta kalır, gerçek sahibi davet koduyla katılırken bu adı seçebilir.${isMember ? (person === me ? ' Sana yeni bir kişi açılır.' : ' Şu an bağlı olan üyeye yeni bir kişi açılır.') : ''}`,
    'Ayır', () => act(() => unlinkPerson(person.id), 'Ayrılamadı'), true);
  const onClaim = () => confirm(`${person.name} sen misin?`,
    iHaveRecords ? 'İkinizin kayıtları tek kişide birleşir; ikiniz de aynı harcamadaysanız paylar toplanır, aranızdaki ödemeler silinir. Geri alınamaz.'
      : 'Bu kişinin bütün kayıtları senin olur.', 'Evet, benim', () => act(() => claimPerson(person.id), 'Bağlanamadı'));

  return (
    <Screen>
      <Stack.Screen options={{ title: person.name }} />
      <View style={s.hero}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Avatar name={person.name} index={people.indexOf(person)} size={44} />
          <Text style={[s.heroValue, { fontSize: 22 }]} numberOfLines={1}>{hasLeft(person) ? `${person.name} (ayrıldı)` : person.name}</Text>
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

      {!!person.limitCents && <View style={s.card}><BudgetBar label="Bu ayki payı" spent={monthSpending(expenses).shares.get(person.id) ?? 0} budget={person.limitCents} /></View>}

      {rows.length > 0 && <Text style={s.section} accessibilityRole="header">{`Döküm · ${rows.length} kayıt`}</Text>}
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

      {(!person.userId || person === me || ownerId === myUserId()) && (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={s.label}>Bu gruptaki adı</Text>
          <View style={s.row}>
            <TextInput style={[s.input, { flex: 1 }]} placeholder={person.name} value={draft} onChangeText={setDraft} maxLength={50} accessibilityLabel="Yeni ad" onSubmitEditing={() => draft.trim() && rename()} />
            <Button small title="Kaydet" label="Adı kaydet" onPress={rename} disabled={!draft.trim()} />
          </View>
        </View>
      )}
      {me && !hasLeft(person) && <View style={s.card}><AmountForm label="Aylık limit (payı için uyarı)" value={person.limitCents} onSave={(c) => setLimit(person.id, c).then(reload)} /></View>}
      {!person.userId && me && <Button title="🔗 Bu kişi benim" secondary onPress={onClaim} />}
      {person.userId && (person === me || ownerId === myUserId()) && <Button title={person === me ? 'Bu kişi ben değilim' : 'Yanlış hesaba bağlı'} secondary onPress={onUnlink} />}
      {isMember && person !== me && ownerId === myUserId() && <Button title="Gruptan çıkar" danger onPress={onRemove} />}
      {!person.userId && (hasLeft(person) || rows.length > 0) && <Button title={hasLeft(person) ? 'Geri döndü' : 'Gruptan ayrıldı'} secondary
        onPress={() => hasLeft(person) ? act(() => setLeft(person.id, false), 'Kaydedilemedi')
          : confirm(`${person.name} ayrıldı mı?`, 'Kayıtları ve borcu kalır, yeni harcamalarda kendiliğinden seçilmez.', 'Evet, ayrıldı', () => act(() => setLeft(person.id, true), 'Kaydedilemedi'))} />}
      {rows.length === 0 && !isMember && <Button title="Kişiyi sil" danger onPress={() => act(() => deletePerson(person.id), 'Silinemez')} />}
    </Screen>
  );
}
