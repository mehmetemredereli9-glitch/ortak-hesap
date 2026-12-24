import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router';
import { addExpense, hasLeft, myUserId, rejected, session, updateExpense } from '../src/api';
import { useData } from '../src/useData';
import { DateField } from '../src/DateField';
import { pickReceipt } from '../src/pickReceipt';
import { atDay, dayInRange, dayKey } from '../src/domain/date';
import { CURRENCIES, lastRate, parseRate, rateText, toLira, type Currency } from '../src/domain/currency';
import { formatCents, parseAmount, parseShare, type Category, type PaymentMethod, splitCents } from '../src/domain/settle';
import { Screen } from '../src/Screen';
import { ShareBars } from '../src/ShareBars';
import { Avatar, Button, CATEGORY, CheckBox, Chip, Label, METHOD_ICON, METHOD_LABEL, Segment, colors, notify, s, toast } from '../src/ui';
import { t } from '../src/i18n';

const toText = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

export default function AddExpense() {
  if (!session.token || !session.groupId) return <Redirect href={session.token ? '/groups' : '/login'} />;
  return <AddExpenseScreen />;
}

function AddExpenseScreen() {
  // ?id= verilirse aynı ekran mevcut harcamayı düzenler (fiş, harcamanın kendi sayfasından değişir).
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [{ people, expenses }] = useData();
  const saved = id ? expenses.find((x) => x.id === id) : undefined; // gruptaki hâli
  // Sunucunun kabul etmediği kayıt, kullanıcının yazdığı hâliyle açılır. Sürüm gruptakinden: gördüğünün üstüne bilerek yazar.
  const fix = id ? rejected().find((q) => q.body.id === id && q.groupId === session.groupId)?.body : undefined;
  const editing = fix ? { ...fix, date: fix.date || saved?.date || '', version: saved?.version } : saved;
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>('TRY');
  const [rate, setRate] = useState('');
  const [payerId, setPayerId] = useState(people[0]?.id ?? '');
  const [method, setMethod] = useState<PaymentMethod>('card');
  const [category, setCategory] = useState<Category>('market');
  const [participants, setParticipants] = useState<string[]>([]);
  const [byAmount, setByAmount] = useState(false); // false: eşit böl; true: kişi başı tutar gir
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [day, setDay] = useState(() => dayKey(new Date()));
  const [receipt, setReceipt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [newId] = useState(randomUUID); // yeniden denemede aynı kimlik gider: cevabı kaybolan kayıt ikinci kez açılmaz
  const [version, setVersion] = useState<number>(); // formun doldurulduğu hâl; sonradan değişirse sunucu kaydetmez
  // Sayfa doğrudan açılınca (yenileme) veri sonradan gelir: alanları veri gelince bir kez doldur.
  const [ready, setReady] = useState(false);
  if (!ready && people.length > 0 && (!id || editing)) {
    setReady(true);
    if (editing) {
      setVersion(editing.version);
      setTitle(editing.title);
      setDay(dayKey(new Date(editing.date)));
      const foreign = editing.currency && editing.currency !== 'TRY' && editing.originalCents && editing.rateE4;
      setAmount(toText(foreign ? editing.originalCents! : editing.amountCents));
      if (foreign) {
        setCurrency(editing.currency as Currency);
        setRate(rateText(editing.rateE4!));
      }
      setPayerId(editing.payerId);
      setMethod(editing.method);
      setCategory(editing.category);
      setParticipants(editing.participantIds.filter((pid) => people.some((p) => p.id === pid))); // gönderilemeyen kayıttaki kişi silinmiş olabilir
      if (editing.shares) {
        setByAmount(true);
        setAmounts(Object.fromEntries(editing.participantIds.map((pid, i) => [pid, toText(editing.shares![i])])));
      }
    } else {
      // Harcamayı çoğunlukla ödeyen kişi ekler.
      setPayerId((people.find((p) => p.userId !== null && p.userId === myUserId()) ?? people[0]).id);
      setParticipants(people.filter((p) => !hasLeft(p)).map((p) => p.id)); // ayrılan istenirse elle seçilir
    }
  }

  const toggle = (id: string) =>
    setParticipants((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const pick = async (camera: boolean) => {
    const uri = await pickReceipt(camera);
    if (uri) setReceipt(uri);
  };

  const save = async () => {
    // Form açıkken başka üye sildiyse yeni kayıt açılmasın.
    if (id && !editing) return notify(t('Bu kayıt bulunamadı'), t('Başka bir üye silmiş olabilir.'));
    if (!title.trim()) return notify(t('Açıklama girin'));
    if (typed === null) return notify(t('Geçerli bir tutar girin'), t('Örnek: 300 veya 1.250,75'));
    if (cents === null) return notify(t('Geçerli bir kur girin'), t('Örnek: 41,25. En çok 4 ondalık.'));
    if (!people.some((p) => p.id === payerId)) return notify(t('Kimin ödediğini seçin'));
    if (participants.length === 0) return notify(t('En az bir kişi seçin'));
    if (byAmount && (shares === null || remaining !== 0))
      return notify(t('Kişi başı tutarlar toplamı tutmuyor'), remaining ? `${remaining > 0 ? t('Dağıtılmamış') : t('Fazla')}: ${formatCents(Math.abs(remaining))}` : t('Her kişi için geçerli bir tutar girin'));
    // Gün değişmediyse tarih gönderilmez: düzenlemede eski saat, yeni kayıtta kaydetme anı kalır.
    const now = new Date();
    const oldDate = editing ? new Date((saved ?? editing).date) : now;
    const dayChanged = day !== dayKey(oldDate);
    if (dayChanged && !dayInRange(day, now)) return notify(t('Geçerli bir tarih seçin'), t('Bugün ya da son bir yıl içinde bir gün olmalı.'));
    setSaving(true);
    try {
      // ordered: kişi listesindeki sıra; kalan kuruşun kime düşeceği böylece sabit kalır.
      const e = { title, amountCents: cents, currency, originalCents: currency === 'TRY' ? null : typed, rateE4: currency === 'TRY' ? null : rateE4, payerId, participantIds: ordered, method, category, shares: byAmount ? shares : null, ...(dayChanged && { date: atDay(day, oldDate, now) }) };
      if (editing) {
        const warning = await updateExpense(editing.id, { ...e, kind: editing.kind, version });
        if (warning) notify(t('Uyarı'), warning);
        else toast(t('Değişiklik kaydedildi'));
      }
      else {
        const warning = await addExpense({ ...e, kind: 'expense' }, receipt, newId);
        if (warning) notify(t('Uyarı'), warning);
        else toast(t('Harcama kaydedildi'));
      }
      if (router.canGoBack()) router.back();
      else router.replace('/'); // sayfa doğrudan açıldıysa geri dönülecek ekran yok
    } catch (err) {
      setSaving(false);
      notify(t('Kaydedilemedi'), (err as Error).message);
    }
  };

  // cents her zaman ₺: dövizde yazılan tutar kurla çevrilir, bölüşüm ₺ üzerinden yapılır.
  const typed = parseAmount(amount);
  const rateE4 = parseRate(rate);
  const cents = currency === 'TRY' ? typed : typed !== null && rateE4 !== null ? toLira(typed, rateE4) || null : null;
  const pickCurrency = (c: Currency) => {
    if (c === currency) return;
    setCurrency(c);
    const last = lastRate(expenses, c);
    setRate(last ? rateText(last) : '');
  };
  // Önizleme: sunucudaki bölüşümle aynı (splitCents); kalan kuruş ilk kişilere düşer.
  const perHead = cents !== null && participants.length > 0 ? Math.ceil(cents / participants.length) : null;
  // Tutarla bölme: kişi listesindeki sırayla; boş ya da geçersiz alan varsa null.
  const ordered = people.map((p) => p.id).filter((pid) => participants.includes(pid));
  // Hiçbir pay elle değiştirilmediyse alanlar ve çubuklar eşit payla dolu gelir, tutar ya da kişi değişince yenilenir.
  const equal = byAmount && cents !== null && ordered.length > 0 && ordered.every((pid) => amounts[pid] === undefined) ? splitCents(cents, ordered) : null;
  const shareText = (pid: string) => (equal?.has(pid) ? toText(equal.get(pid)!) : amounts[pid] ?? '');
  const parsed = ordered.map((pid) => parseShare(shareText(pid)));
  const shares = parsed.every((x) => x !== null) ? (parsed as number[]) : null;
  const remaining = cents !== null && shares ? cents - shares.reduce((t, x) => t + x, 0) : 0;

  return (
    <Screen>
      {id && <Stack.Screen options={{ title: t('Harcamayı düzenle') }} />}
      <View style={[s.card, { gap: 10, paddingVertical: 18 }]}>
        <Label icon="cash" text={t('Tutar')} />
        <View style={st.amountRow}>
          <Text style={st.currency}>{CURRENCIES[currency]}</Text>
          <TextInput style={st.amount} placeholder="0,00" accessibilityLabel={currency === 'TRY' ? t('Tutar (TL)') : t('Tutar ({0})', currency)} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholderTextColor={colors.muted} />
        </View>
        <Text style={s.label}>{t('Para birimi')}</Text>
        <View style={s.wrap}>
          {(Object.keys(CURRENCIES) as Currency[]).map((c) => <Chip key={c} label={c === 'TRY' ? '₺ TL' : CURRENCIES[c] === c ? c : `${CURRENCIES[c]} ${c}`} selected={currency === c} onPress={() => pickCurrency(c)} />)}
        </View>
        {currency !== 'TRY' && (
          <>
            <Text style={s.label}>{t('Kur: 1 {0} kaç ₺?', currency)}</Text>
            <TextInput style={s.input} placeholder={t('ör. 41,25')} accessibilityLabel={t('Kur: 1 {0} kaç ₺?', currency)} value={rate} onChangeText={setRate} keyboardType="decimal-pad" maxLength={10} />
            {cents !== null && <Text style={s.trSub}>{t('₺ karşılığı {0}. Kur bu harcamada sabit kalır.', formatCents(cents))}</Text>}
          </>
        )}
        <Label icon="pencil" text={t('Açıklama')} />
        <TextInput style={s.input} placeholder={t('ör. Market alışverişi')} accessibilityLabel={t('Açıklama')} maxLength={100} value={title} onChangeText={setTitle} />
        <Label icon="calendar" text={t('Tarih')} />
        <DateField day={day} onChange={setDay} />
      </View>

      <View style={[s.card, st.group]}>
        <Label icon="tag" text={t('Kategori')} />
        <View style={s.wrap}>
          {(Object.keys(CATEGORY) as Category[]).map((c) => (
            <Chip key={c} icon={CATEGORY[c].icon} label={CATEGORY[c].label} selected={category === c} onPress={() => setCategory(c)} />
          ))}
        </View>
      </View>

      <View style={[s.card, st.group]}>
        <Label icon="user" text={t('Kim ödedi?')} />
        <View style={s.wrap}>
          {people.map((p) => <Chip key={p.id} label={p.name} selected={payerId === p.id} onPress={() => setPayerId(p.id)} />)}
        </View>
        <Label icon="card" text={t('Nasıl ödedi?')} />
        <View style={s.wrap}>
          {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
            <Chip key={m} icon={METHOD_ICON[m]} label={METHOD_LABEL[m]} selected={method === m} onPress={() => setMethod(m)} />
          ))}
        </View>
      </View>

      <View style={[s.card, s.table]}>
        <View style={{ padding: 14, paddingBottom: 4, gap: 8 }}>
          <Label icon="users" text={t('Kimler paylaşıyor?')} />
          <Segment items={[['equal', t('Eşit')], ['amount', t('Tutarla')]]} value={byAmount ? 'amount' : 'equal'} onChange={(k) => setByAmount(k === 'amount')} />
        </View>
        {(byAmount || perHead !== null) && <View style={[s.tr, { paddingTop: 0 }]}>
          <Text style={[s.trSub, byAmount && remaining !== 0 && { color: colors.minus }]}>
            {!byAmount ? (perHead === null ? '' : t('Kişi başı ≈ {0}', formatCents(perHead)))
              : shares === null ? t('Geçersiz tutar var') : remaining === 0 ? t('✓ Tutarlar toplamı tutuyor') : `${remaining > 0 ? t('Dağıtılmamış') : t('Fazla')}: ${formatCents(Math.abs(remaining))}`}
          </Text>
        </View>}
        {byAmount && cents !== null && ordered.length > 1 && (
          <ShareBars total={cents} shares={parsed.map((x) => x ?? 0)}
            people={people.map((p, index) => ({ id: p.id, name: p.name, index })).filter((p) => ordered.includes(p.id)).sort((a, b) => ordered.indexOf(a.id) - ordered.indexOf(b.id))}
            onChange={(list) => setAmounts(Object.fromEntries(ordered.map((pid, i) => [pid, toText(list[i])])))} />
        )}
        {people.map((p, i) => {
          const on = participants.includes(p.id);
          return (
            // Tutar alanı seçim düğmesinin dışında: içinde olsaydı alana dokunmak kişiyi seçimden çıkarırdı.
            <View key={p.id} style={[s.tr, s.trBorder]}>
              <Pressable style={({ pressed }) => [st.pick, pressed && s.pressed]} onPress={() => toggle(p.id)}
                accessibilityRole="checkbox" aria-checked={on} accessibilityLabel={p.name}>
                <CheckBox on={on} />
                <Avatar name={p.name} index={i} size={32} />
                <Text style={[s.trTitle, { flex: 1 }, !on && { color: colors.muted }]}>{hasLeft(p) ? t('{0} (ayrıldı)', p.name) : p.name}</Text>
              </Pressable>
              {byAmount && on && (
                <TextInput style={[s.input, st.share]} placeholder="0,00" keyboardType="decimal-pad" value={shareText(p.id)}
                  onChangeText={(v) => setAmounts({ ...Object.fromEntries(ordered.map((pid) => [pid, shareText(pid)])), [p.id]: v })} accessibilityLabel={t('{0} payı', p.name)} />
              )}
            </View>
          );
        })}
      </View>

      {!id && <View style={[s.card, st.group]}>
        <Label icon="receipt" text={t('Fiş (isteğe bağlı)')} />
        {receipt && <Image source={{ uri: receipt }} style={s.receipt} accessibilityLabel={t('Fiş fotoğrafı')} />}
        <View style={s.row}>
          <View style={{ flex: 1 }}><Button small secondary icon="camera" title={t('Çek')} onPress={() => pick(true)} /></View>
          <View style={{ flex: 1 }}><Button small secondary icon="image" title={t('Galeri')} onPress={() => pick(false)} /></View>
          {receipt && <Button small title={t('Kaldır')} danger onPress={() => setReceipt(null)} />}
        </View>
      </View>}

      <Button icon="check" title={saving ? t('Kaydediliyor…') : id ? t('Değişiklikleri kaydet') : t('Harcamayı kaydet')} onPress={save} disabled={saving} />
    </Screen>
  );
}

const st = StyleSheet.create({
  group: { gap: 8 },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 6, borderBottomWidth: 2, borderBottomColor: colors.accent, paddingBottom: 4 },
  currency: { fontSize: 30, fontWeight: '700', color: colors.accent },
  amount: { flex: 1, minWidth: 0, fontSize: 34, fontWeight: '800', color: colors.text, paddingVertical: 4 },
  share: { width: 110, textAlign: 'right', paddingVertical: 8 },
  pick: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' },
});
