import { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { addPerson, discardRejected, hasLeft, inviteCode, inviteLink, isDemo, logout, myUserId, pendingCount, rejected, resendPayment, retryRejected, session, useGroupId, useSignedIn } from '../../src/api';
import { useData } from '../../src/useData';
import { ExpenseRows } from '../../src/ExpenseList';
import { Icon, type IconName } from '../../src/Icon';
import { monthSpending } from '../../src/domain/budget';
import { exhausted } from '../../src/domain/queue';
import { formatCents, summarize } from '../../src/domain/settle';
import { Screen } from '../../src/Screen';
import { Avatar, BudgetBar, Button, Empty, Loading, balanceColor, colors, confirm, notify, s, shareText, signed, toast } from '../../src/ui';
import { HeroBackground } from '../../src/Decor';
import { t, locale } from '../../src/i18n';

export default function Home() {
  const signedIn = useSignedIn();
  const groupId = useGroupId();
  if (!signedIn) return <Redirect href="/login" />;
  if (!groupId) return <Redirect href="/groups" />;
  return <GroupHome key={groupId} />; // grup değişince baştan: açık davet kodu, yarım yazı eski gruptan kalmasın
}

const RECENT = 5; // son harcamalar; tamamı Harcamalar sekmesinde

const Quick = ({ icon, label, onPress, disabled, open }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; open?: boolean }) => (
  <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} aria-expanded={open} style={({ pressed }) => [st.quick, pressed && s.pressed, disabled && { opacity: 0.4 }]}>
    <View style={st.quickIcon}><Icon name={icon} size={22} color="#fff" /></View>
    <Text style={st.quickText}>{label}</Text>
  </Pressable>
);

function GroupHome() {
  const [{ name: groupName, people, expenses, budgetCents }, reload, offline] = useData();
  const failed = rejected();
  const waiting = pendingCount() - failed.length; // kuyruktaki ekleme, düzenleme ve silmeler (silinen listede görünmez)
  const [name, setName] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [raw, setRaw] = useState('');
  const [adding, setAdding] = useState(false);
  // Grubun adı boş olamaz: boşsa veri henüz gelmedi. "0,00 ₺" göstermek hesap silinmiş sanılmasına yol açar.
  if (!groupName) return <Loading onRetry={reload} />;
  const summary = summarize(people, expenses);
  const me = people.find((p) => p.userId === myUserId());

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
    act(() => addPerson(n).then(() => toast(t('{0} eklendi', n))), t('Kişi eklenemedi'));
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

  const spent = expenses.filter((e) => e.kind === 'expense');
  const month = monthSpending(expenses);
  const myBalance = me ? summary.get(me.id)?.balance ?? 0 : null;
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      {(offline || waiting > 0) && (
        <View style={[s.card, st.offline]}>
          <View style={st.offlineRow}><Icon name={offline ? 'offline' : 'clock'} size={20} color={colors.warnText} /><Text style={st.offlineTitle}>{offline ? t('İnternet yok') : t('Gönderiliyor')}</Text></View>
          <Text style={s.trSub}>
            {offline ? t('Son kaydedilen veriler gösteriliyor. Değişiklikler bu cihazda tutulur, bağlantı gelince gönderilir.') : ''}
            {waiting > 0 ? t('{0}{1} değişiklik gönderilmeyi bekliyor.', offline ? ' ' : '', waiting) : ''}
          </Text>
        </View>
      )}

      {failed.length > 0 && (
        <View style={[s.card, st.offline]}>
          <View style={st.offlineRow}><Icon name="alert" size={20} color={colors.warnText} /><Text style={st.offlineTitle} accessibilityRole="header">{t('Gönderilemeyenler')}</Text></View>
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
          <Text style={[s.trSub, { flex: 1, marginTop: 0 }]}>{t('Demo hesabı. Açıldıktan 24 saat sonra eklediklerinle birlikte silinir.')}</Text>
          <Button small secondary title={t('Kayıt ol')} onPress={() => logout({ register: true })} />
        </View>
      )}

      <View style={s.row}>
        <Pressable onPress={() => router.navigate('/groups')} accessibilityRole="button" accessibilityLabel={t('Grubu değiştir: {0}', groupName)} style={st.group}>
          <Text style={st.groupName} numberOfLines={1}>{groupName}</Text>
          <Icon name="down" size={18} color={colors.text2} />
        </Pressable>
        <View style={st.count}><Icon name="users" size={17} color={colors.muted} /><Text style={s.muted}>{t('{0} kişi', people.length)}</Text></View>
      </View>

      <View style={s.hero}>
        <HeroBackground />
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.heroLabel}>{myBalance === null ? t('Grup toplamı') : t('Net bakiyen')}</Text>
            <Text style={s.heroValue} numberOfLines={1} adjustsFontSizeToFit>{myBalance === null ? formatCents(spent.reduce((t, e) => t + e.amountCents, 0)) : signed(myBalance)}</Text>
            {myBalance !== null && <Text style={s.heroLabel}>{myBalance > 0 ? t('Alacağınız var') : myBalance < 0 ? t('Borcunuz var') : t('Ödeşiksin')}</Text>}
          </View>
          <View style={st.scales}><Icon name="scales" size={34} color="#a7f3d0" /></View>
        </View>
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
        </View>
      </View>

      {(!!budgetCents || !!me?.limitCents) && (
        <View style={[s.card, { gap: 14 }]}>
          <BudgetBar label={t('Bu ayın bütçesi')} spent={month.total} budget={budgetCents} />
          <BudgetBar label={t('Bu ayki payın')} spent={month.shares.get(me?.id ?? '') ?? 0} budget={me?.limitCents} />
        </View>
      )}

      <View style={[s.card, st.quicks]}>
        <Quick icon="plus" label={t('Harcama ekle')} onPress={() => router.push('/add')} disabled={people.length === 0} />
        <Quick icon="swap" label={t('Ödendi')} onPress={() => router.push('/settle')} disabled={people.length < 2} />
        <Quick icon="userPlus" label={t('Kişi ekle')} onPress={() => setAdding(!adding)} open={adding} />
        <Quick icon="share" label={t('Davet et')} onPress={() => getCode(false)} />
      </View>

      {adding && (
        <View style={[s.card, s.row]}>
          <TextInput style={[s.input, { flex: 1 }]} placeholder={t('Adı')} accessibilityLabel={t('Eklenecek kişinin adı')} maxLength={50} value={name} onChangeText={setName}
            onSubmitEditing={onAddPerson} returnKeyType="done" autoFocus />
          <Button small title={t('Ekle')} onPress={onAddPerson} disabled={!name.trim()} />
        </View>
      )}

      {code && (
        <View style={s.card}>
          <Text style={s.muted}>{t('Davet kodu')}</Text>
          <Text style={st.code} selectable>{raw}</Text>
          <Text style={s.muted}>{code}</Text>
          <View style={[s.row, { marginTop: 6 }]}>
            <View style={{ flex: 1 }}><Button small icon="share" title={t('Daveti paylaş')} onPress={onShare} /></View>
            <View style={{ flex: 1 }}><Button small secondary title={t('Kodu yenile')} onPress={onRenew} /></View>
          </View>
        </View>
      )}

      <Text style={s.section} accessibilityRole="header">{t('Kişi bakiyeleri')}</Text>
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
              <Icon name="right" size={16} color={colors.muted} />
            </Pressable>
          );
        })}
      </View>

      {expenses.length > 0 ? (
        <>
          <View style={s.row}>
            <Text style={[s.section, { flex: 1 }]} accessibilityRole="header">{t('Son harcamalar')}</Text>
            <Button small secondary title={t('Tümü')} label={t('Tümü: harcamalar')} onPress={() => router.navigate('/expenses')} />
          </View>
          <View style={[s.card, s.table]}><ExpenseRows expenses={expenses.slice(0, RECENT)} people={people} withDay /></View>
        </>
      ) : <Empty icon="receipt" title={t('Henüz harcama yok')} text={t('İlk harcamayı ekleyin; kimin ne kadar ödeyeceği kendiliğinden hesaplanır.')} />}
    </Screen>
  );
}

const st = StyleSheet.create({
  code: { fontSize: 26, fontWeight: '800', letterSpacing: 3, color: colors.text },
  offline: { backgroundColor: colors.warnBg, borderColor: colors.warnBorder, gap: 4 },
  offlineRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  offlineTitle: { fontSize: 15, fontWeight: '700', color: colors.warnText },
  group: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, flexShrink: 1 },
  groupName: { fontSize: 20, fontWeight: '700', color: colors.text, flexShrink: 1 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  scales: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  quicks: { flexDirection: 'row', gap: 4, paddingHorizontal: 6, paddingVertical: 14 },
  quick: { flex: 1, alignItems: 'center', gap: 8, borderRadius: 14, paddingVertical: 4 },
  quickIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  quickText: { fontSize: 12, fontWeight: '600', color: colors.text, textAlign: 'center' },
});
