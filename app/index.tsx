import { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, Stack, router } from 'expo-router';
import { addPerson, discardRejected, hasLeft, inviteCode, inviteLink, isDemo, logout, myUserId, pendingCount, rejected, resendPayment, retryRejected, session, useGroupId, useSignedIn } from '../src/api';
import { useData } from '../src/useData';
import { GroupSettings } from '../src/GroupSettings';
import { monthSpending } from '../src/domain/budget';
import { exhausted } from '../src/domain/queue';
import { formatCents, ledger, settle, summarize } from '../src/domain/settle';
import { Screen } from '../src/Screen';
import { Avatar, BudgetBar, Button, CategoryIcon, Loading, balanceColor, colors, confirm, dayLabel, notify, paidBy, s, shareText, signed, timeOf } from '../src/ui';
import { HeroBackground } from '../src/Decor';
import { t, locale } from '../src/i18n';

export default function Home() {
  const signedIn = useSignedIn();
  const groupId = useGroupId();
  if (!signedIn) return <Redirect href="/login" />;
  if (!groupId) return <Redirect href="/groups" />;
  return <GroupHome key={groupId} />; // grup değişince baştan: açık davet kodu, yarım yazı eski gruptan kalmasın
}

const PAGE = 50; // harcama listesi parça parça çizilir; hesaplar ve arama her zaman bütün kayıtlara bakar

function GroupHome() {
  const [{ name: groupName, people, expenses, budgetCents }, reload, offline] = useData();
  const failed = rejected();
  const waiting = pendingCount() - failed.length; // kuyruktaki ekleme, düzenleme ve silmeler (silinen listede görünmez)
  const [name, setName] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [raw, setRaw] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  // Grubun adı boş olamaz: boşsa veri henüz gelmedi. "0,00 ₺" göstermek hesap silinmiş sanılmasına yol açar.
  if (!groupName) return <Loading onRetry={reload} />;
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
      notify(t('Bu isim zaten var'));
      return;
    }
    setName('');
    act(() => addPerson(n), t('Kişi eklenemedi'));
  };

  const getCode = async (renew: boolean) => {
    try {
      const r = await inviteCode(renew);
      setCode(t('{0} tarihine kadar geçerli', new Date(r.expiresAt).toLocaleDateString(locale)));
      setRaw(r.code);
    } catch (e) {
      notify(t('Davet kodu alınamadı'), (e as Error).message);
    }
  };
  // Kod başkasının eline geçtiyse eskisi iptal edilir.
  const onRenew = () => confirm(t('Kod yenilensin mi?'), t('Eski kod hemen geçersiz olur.'), t('Yenile'), () => getCode(true));

  const onShare = () => shareText(t('Ortak Hesap\'ta "{0}" grubuna katıl:\n{1}\nDavet kodu: {2}', groupName, inviteLink(raw), raw));

  const indexOf = (id: string) => people.findIndex((p) => p.id === id);
  const spent = expenses.filter((e) => e.kind === 'expense');
  const month = monthSpending(expenses);
  const myBalance = me ? summary.get(me.id)?.balance ?? 0 : null;
  // Liste gün gün gruplanır (harcamalar sunucudan yeniden eskiye gelir); başlıkta o günün harcama toplamı durur.
  // Arama: açıklama, ödeyen ya da katılan kişi adında geçenler (Türkçe büyük-küçük harf duyarsız).
  const q = query.trim().toLocaleLowerCase('tr');
  const shown = q ? expenses.filter((e) => [e.title, nameOf(e.payerId), ...e.participantIds.map(nameOf)].some((t) => t.toLocaleLowerCase('tr').includes(q))) : expenses;
  const allDays: { label: string; total: number; items: typeof expenses }[] = [];
  for (const e of shown) {
    const label = dayLabel(e.date);
    if (allDays.at(-1)?.label !== label) allDays.push({ label, total: 0, items: [] });
    allDays.at(-1)!.items.push(e);
    if (e.kind === 'expense') allDays.at(-1)!.total += e.amountCents;
  }
  // Gün bölünmez: başlıktaki toplam, altındaki satırlarla tutsun.
  let drawn = 0;
  const days = allDays.filter((d) => (drawn < limit ? (drawn += d.items.length, true) : false));

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      <Stack.Screen options={{ title: groupName || 'Ortak Hesap' }} />
      {(offline || waiting > 0) && (
        <View style={[s.card, st.offline]}>
          <Text style={st.offlineTitle}>{offline ? t('📴 İnternet yok') : t('⏳ Gönderiliyor')}</Text>
          <Text style={s.trSub}>
            {offline ? t('Son kaydedilen veriler gösteriliyor. Değişiklikler bu cihazda tutulur, bağlantı gelince gönderilir.') : ''}
            {waiting > 0 ? t('{0}{1} değişiklik gönderilmeyi bekliyor.', offline ? ' ' : '', waiting) : ''}
          </Text>
        </View>
      )}

      {failed.length > 0 && (
        <View style={[s.card, st.offline]}>
          <Text style={st.offlineTitle} accessibilityRole="header">{t('⚠️ Gönderilemeyenler')}</Text>
          <Text style={s.trSub}>{t('Bakiyeye katılmaz; düzeltip yeniden gönder ya da vazgeç.')}</Text>
          {failed.map((q) => (
            <View key={q.body.id + q.op} style={{ gap: 6, marginTop: 6 }}>
              <Text style={s.trTitle}>{`${q.body.title} · ${formatCents(q.body.amountCents)}${q.op === 'edit' ? t(' (düzenleme)') : ''}`}</Text>
              <Text style={s.trSub}>{q.error}</Text>
              <View style={[s.row, { justifyContent: 'flex-start' }]}>
                {exhausted(q) && <Button small title={t('Yeniden dene')} onPress={() => { retryRejected(q.body.id); reload(); }} />}
                {q.groupId === session.groupId && q.body.kind === 'expense' && (q.op !== 'edit' || expenses.some((e) => e.id === q.body.id)) &&
                  <Button small title={t('Düzelt')} onPress={() => router.push(`/add?id=${q.body.id}`)} />}
                {q.body.kind === 'settlement' && !exhausted(q) && <Button small title={t('Ayrı ödeme, gönder')} onPress={() => { resendPayment(q.body.id); reload(); }} />}
                <Button small secondary title={t('Vazgeç')} onPress={() => confirm(q.op === 'edit' ? t('Düzenlemen silinsin mi?') : t('Kayıt silinsin mi?'), q.op === 'edit' ? t('Harcama, gruptaki hâliyle kalır.') : t('Sunucuya hiç gönderilmedi; silinirse geri gelmez.'), t('Sil'), () => { discardRejected(q.body.id); reload(); }, true)} />
              </View>
            </View>
          ))}
        </View>
      )}

      {isDemo() && (
        <View style={[s.card, s.row]}>
          <Text style={[s.trSub, { flex: 1, marginTop: 0 }]}>{t('👀 Demo hesabı. Açıldıktan 24 saat sonra eklediklerinle birlikte silinir.')}</Text>
          <Button small secondary title={t('Kayıt ol')} onPress={() => logout({ register: true })} />
        </View>
      )}

      <View style={s.hero}>
        <HeroBackground />
        <Text style={s.heroLabel}>{myBalance === null ? t('Grup toplamı') : myBalance > 0 ? t('Alacağın') : myBalance < 0 ? t('Borcun') : t('Bakiyen')}</Text>
        <Text style={s.heroValue}>{myBalance === null ? formatCents(spent.reduce((t, e) => t + e.amountCents, 0)) : myBalance === 0 ? t('Ödeşiksin') : formatCents(Math.abs(myBalance))}</Text>
        <View style={s.heroStats}>
          <View style={s.heroStat}>
            <Text style={s.heroStatLabel}>{t('Bu ay')}</Text>
            <Text style={s.heroStatValue}>{formatCents(month.total)}</Text>
          </View>
          <View style={s.heroDivider} />
          <View style={s.heroStat}>
            <Text style={s.heroStatLabel}>{t('Harcama')}</Text>
            <Text style={s.heroStatValue}>{t('{0} adet', spent.length)}</Text>
          </View>
          <View style={s.heroDivider} />
          <View style={s.heroStat}>
            <Text style={s.heroStatLabel}>{t('Kişi')}</Text>
            <Text style={s.heroStatValue}>{t('{0} kişi', people.length)}</Text>
          </View>
        </View>
      </View>

      {(!!budgetCents || !!me?.limitCents) && (
        <View style={[s.card, { gap: 12 }]}>
          <BudgetBar label={t('Bu ayın bütçesi')} spent={month.total} budget={budgetCents} />
          <BudgetBar label={t('Bu ayki payın')} spent={month.shares.get(me?.id ?? '') ?? 0} budget={me?.limitCents} />
        </View>
      )}

      <View style={s.row}>
        <View style={{ flex: 1 }}><Button title={t('+ Harcama ekle')} onPress={() => router.push('/add')} disabled={people.length === 0} /></View>
        {!code && <View style={{ flex: 1 }}><Button secondary title={t('Arkadaş davet et')} onPress={() => getCode(false)} /></View>}
      </View>

      {code && (
        <View style={s.card}>
          <Text style={s.muted}>{t('Davet kodu')}</Text>
          <Text style={st.code} selectable>{raw}</Text>
          <Text style={s.muted}>{code}</Text>
          <View style={[s.row, { marginTop: 6 }]}>
            <View style={{ flex: 1 }}><Button small title={t('Daveti paylaş')} onPress={onShare} /></View>
            <View style={{ flex: 1 }}><Button small secondary title={t('Kodu yenile')} onPress={onRenew} /></View>
          </View>
        </View>
      )}

      {transfers.length > 0 && (
        <>
          <View style={s.row}>
            <Text style={[s.section, { flex: 1 }]} accessibilityRole="header">{t('Hesaplaşma')}</Text>
            <Button small secondary title={t('📤 Paylaş')} onPress={() => shareText([t('Ortak Hesap · {0}', groupName), t('Hesaplaşma:'), ...transfers.map((x) => `• ${nameOf(x.from)} → ${nameOf(x.to)}: ${formatCents(x.amount)}`)].join('\n'))} />
          </View>
          <View style={[s.card, s.table]}>
            {transfers.map((x, i) => (
              <View key={x.from + x.to} style={[s.tr, i > 0 && s.trBorder]}>
                <Avatar name={nameOf(x.from)} index={indexOf(x.from)} />
                <View style={{ flex: 1 }}>
                  <Text style={s.trTitle} numberOfLines={2}>{`${nameOf(x.from)} → ${nameOf(x.to)}`}</Text>
                  <Text style={[s.trSub, { color: colors.minus, fontWeight: '600' }]}>{formatCents(x.amount)}</Text>
                </View>
                <Button small title={t('Ödendi')} onPress={() => router.push(`/pay?from=${x.from}&to=${x.to}&cents=${x.amount}`)} />
              </View>
            ))}
          </View>
        </>
      )}
      {people.length > 1 && <Button small secondary title={t('🤝 Ödeme ekle')} onPress={() => router.push('/pay')} />}

      <Text style={s.section} accessibilityRole="header">{t('Kişiler')}</Text>
      <View style={[s.card, s.table]}>
        {people.map((p, i) => {
          const x = summary.get(p.id)!;
          return (
            <Pressable key={p.id} style={({ pressed }) => [s.tr, i > 0 && s.trBorder, pressed && s.pressed]}
              onPress={() => router.push(`/person/${p.id}`)} accessibilityRole="button">
              <Avatar name={p.name} index={i} />
              <View style={{ flex: 1 }}>
                <Text style={s.trTitle} numberOfLines={1}>{p.id === me?.id ? t('{0} (sen)', p.name) : hasLeft(p) ? t('{0} (ayrıldı)', p.name) : p.name}</Text>
                <Text style={s.trSub}>{t('Ödedi {0} · Payı {1}', formatCents(x.paid), formatCents(x.share))}</Text>
              </View>
              <Text style={[s.trAmount, { color: balanceColor(x.balance) }]}>{signed(x.balance)}</Text>
            </Pressable>
          );
        })}
        <View style={[s.tr, people.length > 0 && s.trBorder]}>
          <TextInput style={[s.input, { flex: 1, paddingVertical: 8 }]} placeholder={t('Kişi ekle')} accessibilityLabel={t('Eklenecek kişinin adı')} maxLength={50} value={name} onChangeText={setName}
            onSubmitEditing={onAddPerson} returnKeyType="done" />
          <Button small title={t('Ekle')} onPress={onAddPerson} disabled={!name.trim()} />
        </View>
      </View>

      <Pressable style={({ pressed }) => [s.card, s.table, pressed && s.pressed]} onPress={() => router.push('/activity')} accessibilityRole="button">
        <View style={s.tr}>
          <Text style={{ fontSize: 20 }}>🕘</Text>
          <View style={{ flex: 1 }}>
            <Text style={s.trTitle}>{t('Değişiklik geçmişi')}</Text>
            <Text style={s.trSub}>{t('Kim neyi ne zaman ekledi veya sildi')}</Text>
          </View>
          <Text style={{ fontSize: 22, color: colors.muted }}>›</Text>
        </View>
      </Pressable>

      {expenses.length > 0 && <Text style={s.section} accessibilityRole="header">{t('Harcamalar')}</Text>}
      {expenses.length > 0 && (
        <TextInput style={s.input} placeholder={t('🔍 Harcama ya da kişi ara')} value={query} onChangeText={setQuery} accessibilityLabel={t('Harcama ara')} clearButtonMode="while-editing" />
      )}
      {q !== '' && shown.length === 0 && <Text style={[s.muted, { textAlign: 'center' }]}>{t('"{0}" ile eşleşen harcama yok.', query.trim())}</Text>}
      {days.map((d) => (
        <View key={d.label} style={{ gap: 6 }}>
          <View style={s.row}>
            <Text style={st.day}>{d.label}</Text>
            {d.total > 0 && <Text style={st.dayTotal}>{formatCents(d.total)}</Text>}
          </View>
          <View style={[s.card, s.table]}>
            {d.items.map((e, i) => {
              const mine = myRows.get(e.id) ?? 0;
              const settlement = e.kind === 'settlement';
              return (
                <Pressable key={e.id} style={({ pressed }) => [s.tr, i > 0 && s.trBorder, pressed && s.pressed]}
                  onPress={() => router.push(`/expense/${e.id}`)} accessibilityRole="button">
                  <CategoryIcon category={e.category} settlement={settlement} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.trTitle} numberOfLines={2}>{settlement ? t('{0} → {1} ödeme', nameOf(e.payerId), nameOf(e.participantIds[0])) : e.title}</Text>
                    <Text style={s.trSub} numberOfLines={2}>{paidBy(nameOf(e.payerId), e.method)}</Text>
                    <Text style={s.trSub}>{`🕒 ${timeOf(e.date)}${e.receiptUri ? t(' · 🧾 fiş var') : ''}`}{e.dispute && <Text style={st.disputed}>{t(' · ⚠️ itiraz var')}</Text>}{e.pending && <Text style={st.disputed}>{t(' · ⏳ gönderilmedi')}</Text>}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={s.trAmount}>{formatCents(e.amountCents)}</Text>
                    {me && !settlement && (
                      <Text style={[s.trSub, { color: myRows.has(e.id) ? balanceColor(mine) : colors.muted, fontWeight: '600' }]}>
                        {!myRows.has(e.id) ? t('Dahil değilsin') : mine > 0 ? t('Alacağın {0}', formatCents(mine)) : mine < 0 ? t('Borcun {0}', formatCents(-mine)) : t('Ödeşik')}
                      </Text>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      {days.length < allDays.length && <Button secondary title={t('Daha eski harcamalar ({0})', shown.length - drawn)} onPress={() => setLimit(drawn + PAGE)} />}
      {days.length === 0 && people.length > 0 && (
        <View style={[s.card, { alignItems: 'center', paddingVertical: 28, gap: 6 }]}>
          <Text style={{ fontSize: 32 }}>🧾</Text>
          <Text style={s.title}>{t('Henüz harcama yok')}</Text>
          <Text style={[s.muted, { textAlign: 'center' }]}>{t('İlk harcamayı ekleyin; kimin ne kadar ödeyeceği kendiliğinden hesaplanır.')}</Text>
        </View>
      )}

      <GroupSettings name={groupName} budgetCents={budgetCents} myBalance={myBalance} alone={people.every((p) => !p.userId || p.userId === myUserId() || hasLeft(p))} onChanged={reload} />
    </Screen>
  );
}

const st = StyleSheet.create({
  code: { fontSize: 26, fontWeight: '800', letterSpacing: 3, color: '#111827' },
  disputed: { color: colors.warn, fontWeight: '700' },
  offline: { backgroundColor: '#fffbeb', borderColor: '#fcd34d', borderWidth: 1, gap: 4 },
  offlineTitle: { fontSize: 15, fontWeight: '700', color: '#92400e' },
  day: { fontSize: 13, fontWeight: '700', color: '#374151', marginTop: 4 },
  dayTotal: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: 4 },
});
