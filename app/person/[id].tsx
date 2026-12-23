import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router';
import { claimPerson, deletePerson, hasLeft, myUserId, removeMember, renamePerson, session, setLeft, setLimit, unlinkPerson } from '../../src/api';
import { useData } from '../../src/useData';
import { monthSpending } from '../../src/domain/budget';
import { formatCents, ledger, summarize, type LedgerRow } from '../../src/domain/settle';
import { Screen } from '../../src/Screen';
import { AmountForm, Avatar, BudgetBar, Button, CategoryIcon, Loading, METHOD_LABEL, balanceColor, confirm, dayLabel, notify, s, signed, timeOf } from '../../src/ui';
import { HeroBackground } from '../../src/Decor';
import { t } from '../../src/i18n';

export default function PersonDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [{ name, people, expenses, ownerId }, reload] = useData();
  const [draft, setDraft] = useState('');
  if (!session.token || !session.groupId) return <Redirect href={session.token ? '/groups' : '/login'} />;
  if (!name) return <Loading onRetry={reload} />;
  const person = people.find((p) => p.id === id);
  if (!person) return <Text style={[s.content, s.muted]}>{t('Kişi bulunamadı.')}</Text>;

  const nameOf = (pid: string) => people.find((p) => p.id === pid)?.name ?? '?';
  const x = summarize(people, expenses).get(person.id)!;
  const rows = ledger(person.id, expenses);

  const describe = ({ expense: e, paid, share }: LedgerRow) => {
    if (e.kind === 'settlement') return paid ? t('Ödeme yaptı → {0}', nameOf(e.participantIds[0])) : t('Ödeme aldı ← {0}', nameOf(e.payerId));
    if (paid && share) return t('ödedi {0}, payı {1}', formatCents(paid), formatCents(share));
    if (paid) return t('ödedi {0} (kendisi dahil değil)', formatCents(paid));
    return t('payı {0} (ödeyen {1})', formatCents(share), nameOf(e.payerId));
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
      notify(t('Ad değiştirilemedi'), (e as Error).message);
    }
  };
  const onRemove = () => confirm(t('{0} gruptan çıkarılsın mı?', person.name),
    t('Grubu artık göremez, davet kodu da yenilenir. Harcamaları defterde kalır.'), t('Çıkar'), () => act(() => removeMember(person.id), t('Çıkarılamadı')), true);
  const iHaveRecords = !!me && ledger(me.id, expenses).length > 0;
  const onUnlink = () => confirm(person === me ? t('{0} sen değil misin?', person.name) : t('{0} adı hesabından ayrılsın mı?', person.name),
    t('{0} ve bütün kayıtları grupta kalır, gerçek sahibi davet koduyla katılırken bu adı seçebilir.{1}', person.name, isMember ? (person === me ? t(' Sana yeni bir kişi açılır.') : t(' Şu an bağlı olan üyeye yeni bir kişi açılır.')) : ''),
    t('Ayır'), () => act(() => unlinkPerson(person.id), t('Ayrılamadı')), true);
  const onClaim = () => confirm(t('{0} sen misin?', person.name),
    iHaveRecords ? t('İkinizin kayıtları tek kişide birleşir; ikiniz de aynı harcamadaysanız paylar toplanır, aranızdaki ödemeler silinir. Geri alınamaz.')
      : t('Bu kişinin bütün kayıtları senin olur.'), t('Evet, benim'), () => act(() => claimPerson(person.id), t('Bağlanamadı')));

  return (
    <Screen>
      <Stack.Screen options={{ title: person.name }} />
      <View style={s.hero}>
        <HeroBackground />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Avatar name={person.name} index={people.indexOf(person)} size={44} />
          <Text style={[s.heroValue, { fontSize: 22 }]} numberOfLines={1}>{hasLeft(person) ? t('{0} (ayrıldı)', person.name) : person.name}</Text>
        </View>
        <Text style={[s.heroLabel, { marginTop: 12 }]}>{x.balance > 0 ? t('Alacaklı') : x.balance < 0 ? t('Borçlu') : t('Ödeşik')}</Text>
        <Text style={s.heroValue}>{formatCents(Math.abs(x.balance))}</Text>
        <View style={s.heroStats}>
          <View style={s.heroStat}>
            <Text style={s.heroStatLabel}>{t('Toplam ödedi')}</Text>
            <Text style={s.heroStatValue}>{formatCents(x.paid)}</Text>
          </View>
          <View style={s.heroDivider} />
          <View style={s.heroStat}>
            <Text style={s.heroStatLabel}>{t('Toplam payı')}</Text>
            <Text style={s.heroStatValue}>{formatCents(x.share)}</Text>
          </View>
        </View>
      </View>

      {!!person.limitCents && <View style={s.card}><BudgetBar label={t('Bu ayki payı')} spent={monthSpending(expenses).shares.get(person.id) ?? 0} budget={person.limitCents} /></View>}

      {rows.length > 0 && <Text style={s.section} accessibilityRole="header">{t('Döküm · {0} kayıt', rows.length)}</Text>}
      {rows.length > 0 && (
        <View style={[s.card, s.table]}>
          {rows.map((r, i) => (
            <Pressable key={r.expense.id} style={({ pressed }) => [s.tr, i > 0 && s.trBorder, pressed && s.pressed]}
              onPress={() => router.push(`/expense/${r.expense.id}`)} accessibilityRole="button">
              <CategoryIcon category={r.expense.category} settlement={r.expense.kind === 'settlement'} />
              <View style={{ flex: 1 }}>
                <Text style={s.trTitle} numberOfLines={1}>{r.expense.kind === 'settlement' ? t('Ödeme') : r.expense.title}</Text>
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
          <Text style={s.muted}>{t('Bu kişinin henüz harcaması yok.')}</Text>
        </View>
      )}

      {(!person.userId || person === me || ownerId === myUserId()) && (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={s.label}>{t('Bu gruptaki adı')}</Text>
          <View style={s.row}>
            <TextInput style={[s.input, { flex: 1 }]} placeholder={person.name} value={draft} onChangeText={setDraft} maxLength={50} accessibilityLabel={t('Yeni ad')} onSubmitEditing={() => draft.trim() && rename()} />
            <Button small title={t('Kaydet')} label={t('Adı kaydet')} onPress={rename} disabled={!draft.trim()} />
          </View>
        </View>
      )}
      {me && !hasLeft(person) && <View style={s.card}><AmountForm label={t('Aylık limit (payı için uyarı)')} value={person.limitCents} onSave={(c) => setLimit(person.id, c).then(reload)} /></View>}
      {!person.userId && me && <Button title={t('🔗 Bu kişi benim')} secondary onPress={onClaim} />}
      {person.userId && (person === me || ownerId === myUserId()) && <Button title={person === me ? t('Bu kişi ben değilim') : t('Yanlış hesaba bağlı')} secondary onPress={onUnlink} />}
      {isMember && person !== me && ownerId === myUserId() && <Button title={t('Gruptan çıkar')} danger onPress={onRemove} />}
      {!person.userId && (hasLeft(person) || rows.length > 0) && <Button title={hasLeft(person) ? t('Geri döndü') : t('Gruptan ayrıldı')} secondary
        onPress={() => hasLeft(person) ? act(() => setLeft(person.id, false), t('Kaydedilemedi'))
          : confirm(t('{0} ayrıldı mı?', person.name), t('Kayıtları ve borcu kalır, yeni harcamalarda kendiliğinden seçilmez.'), t('Evet, ayrıldı'), () => act(() => setLeft(person.id, true), t('Kaydedilemedi')))} />}
      {rows.length === 0 && !isMember && <Button title={t('Kişiyi sil')} danger onPress={() => act(() => deletePerson(person.id), t('Silinemez'))} />}
    </Screen>
  );
}
