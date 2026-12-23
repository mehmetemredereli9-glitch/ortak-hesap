import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router';
import { addExpense, hasLeft, myUserId, rejected, session, updateExpense } from '../src/api';
import { useData } from '../src/useData';
import { DateField } from '../src/DateField';
import { pickReceipt } from '../src/pickReceipt';
import { atDay, dayInRange, dayKey } from '../src/domain/date';
import { formatCents, parseAmount, type Category, type PaymentMethod } from '../src/domain/settle';
import { Screen } from '../src/Screen';
import { Avatar, Button, CATEGORY, Chip, METHOD_LABEL, colors, notify, s } from '../src/ui';
import { t } from '../src/i18n';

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
  const [payerId, setPayerId] = useState(people[0]?.id ?? '');
  const [method, setMethod] = useState<PaymentMethod>('card');
  const [category, setCategory] = useState<Category>('market');
  const [participants, setParticipants] = useState<string[]>([]);
  const [byAmount, setByAmount] = useState(false); // false: eşit böl; true: kişi başı tutar gir
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [day, setDay] = useState(() => dayKey(new Date()));
  const [receipt, setReceipt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState<number>(); // formun doldurulduğu hâl; sonradan değişirse sunucu kaydetmez
  // Sayfa doğrudan açılınca (yenileme) veri sonradan gelir: alanları veri gelince bir kez doldur.
  const [ready, setReady] = useState(false);
  if (!ready && people.length > 0 && (!id || editing)) {
    setReady(true);
    if (editing) {
      setVersion(editing.version);
      setTitle(editing.title);
      setDay(dayKey(new Date(editing.date)));
      setAmount((editing.amountCents / 100).toFixed(2).replace('.', ','));
      setPayerId(editing.payerId);
      setMethod(editing.method);
      setCategory(editing.category);
      setParticipants(editing.participantIds.filter((pid) => people.some((p) => p.id === pid))); // gönderilemeyen kayıttaki kişi silinmiş olabilir
      if (editing.shares) {
        setByAmount(true);
        setAmounts(Object.fromEntries(editing.participantIds.map((pid, i) => [pid, (editing.shares![i] / 100).toFixed(2).replace('.', ',')])));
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
    if (cents === null) return notify(t('Geçerli bir tutar girin'), t('Örnek: 300 veya 1.250,75'));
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
      const e = { title, amountCents: cents, payerId, participantIds: ordered, method, category, shares: byAmount ? shares : null, ...(dayChanged && { date: atDay(day, oldDate, now) }) };
      if (editing) {
        const warning = await updateExpense(editing.id, { ...e, kind: editing.kind, version });
        if (warning) notify(t('Uyarı'), warning);
      }
      else {
        const warning = await addExpense({ ...e, kind: 'expense' }, receipt);
        if (warning) notify(t('Uyarı'), warning);
      }
      if (router.canGoBack()) router.back();
      else router.replace('/'); // sayfa doğrudan açıldıysa geri dönülecek ekran yok
    } catch (err) {
      setSaving(false);
      notify(t('Kaydedilemedi'), (err as Error).message);
    }
  };

  const cents = parseAmount(amount);
  // Önizleme: sunucudaki bölüşümle aynı (splitCents); kalan kuruş ilk kişilere düşer.
  const perHead = cents !== null && participants.length > 0 ? Math.ceil(cents / participants.length) : null;
  // Tutarla bölme: kişi listesindeki sırayla; boş ya da geçersiz alan varsa null.
  const ordered = people.map((p) => p.id).filter((pid) => participants.includes(pid));
  const parsed = ordered.map((pid) => (amounts[pid]?.trim() ? parseAmount(amounts[pid]) : 0));
  const shares = parsed.every((x) => x !== null) ? (parsed as number[]) : null;
  const remaining = cents !== null && shares ? cents - shares.reduce((t, x) => t + x, 0) : 0;

  return (
    <Screen>
      {id && <Stack.Screen options={{ title: t('Harcamayı düzenle') }} />}
      <View style={[s.card, { gap: 10, paddingVertical: 18 }]}>
        <Text style={s.label}>{t('Tutar')}</Text>
        <View style={st.amountRow}>
          <Text style={st.currency}>₺</Text>
          <TextInput style={st.amount} placeholder="0,00" accessibilityLabel={t('Tutar (TL)')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholderTextColor="#868e9b" />
        </View>
        <Text style={s.label}>{t('Açıklama')}</Text>
        <TextInput style={s.input} placeholder={t('ör. Market alışverişi')} accessibilityLabel={t('Açıklama')} maxLength={100} value={title} onChangeText={setTitle} />
        <Text style={s.label}>{t('Tarih')}</Text>
        <DateField day={day} onChange={setDay} />
      </View>

      <View style={[s.card, st.group]}>
        <Text style={s.label}>{t('Kategori')}</Text>
        <View style={s.wrap}>
          {(Object.keys(CATEGORY) as Category[]).map((c) => (
            <Chip key={c} label={`${CATEGORY[c].icon} ${CATEGORY[c].label}`} selected={category === c} onPress={() => setCategory(c)} />
          ))}
        </View>
      </View>

      <View style={[s.card, st.group]}>
        <Text style={s.label}>{t('Kim ödedi?')}</Text>
        <View style={s.wrap}>
          {people.map((p) => <Chip key={p.id} label={p.name} selected={payerId === p.id} onPress={() => setPayerId(p.id)} />)}
        </View>
        <Text style={[s.label, { marginTop: 6 }]}>{t('Nasıl ödedi?')}</Text>
        <View style={s.wrap}>
          {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
            <Chip key={m} label={METHOD_LABEL[m]} selected={method === m} onPress={() => setMethod(m)} />
          ))}
        </View>
      </View>

      <View style={[s.card, s.table]}>
        <View style={[s.tr, { paddingBottom: 4 }]}>
          <Text style={[s.label, { flex: 1 }]}>{t('Kimler arasında?')}</Text>
          <Chip label={t('Eşit')} selected={!byAmount} onPress={() => setByAmount(false)} />
          <Chip label={t('Tutarla')} selected={byAmount} onPress={() => setByAmount(true)} />
        </View>
        <View style={[s.tr, { paddingTop: 0 }]}>
          <Text style={[s.trSub, byAmount && remaining !== 0 && { color: colors.minus }]}>
            {!byAmount ? (perHead === null ? '' : t('Kişi başı ≈ {0}', formatCents(perHead)))
              : shares === null ? t('Geçersiz tutar var') : remaining === 0 ? t('✓ Tutarlar toplamı tutuyor') : `${remaining > 0 ? t('Dağıtılmamış') : t('Fazla')}: ${formatCents(Math.abs(remaining))}`}
          </Text>
        </View>
        {people.map((p, i) => {
          const on = participants.includes(p.id);
          return (
            // Tutar alanı seçim düğmesinin dışında: içinde olsaydı alana dokunmak kişiyi seçimden çıkarırdı.
            <View key={p.id} style={[s.tr, s.trBorder]}>
              <Pressable style={({ pressed }) => [st.pick, pressed && s.pressed]} onPress={() => toggle(p.id)}
                accessibilityRole="checkbox" aria-checked={on} accessibilityLabel={p.name}>
                <View style={[st.check, on && st.checkOn]}><Text allowFontScaling={false} style={st.checkMark}>{on ? '✓' : ''}</Text></View>
                <Avatar name={p.name} index={i} size={32} />
                <Text style={[s.trTitle, { flex: 1 }, !on && { color: colors.muted }]}>{hasLeft(p) ? t('{0} (ayrıldı)', p.name) : p.name}</Text>
              </Pressable>
              {byAmount && on && (
                <TextInput style={[s.input, st.share]} placeholder="0,00" keyboardType="decimal-pad" value={amounts[p.id] ?? ''}
                  onChangeText={(v) => setAmounts((cur) => ({ ...cur, [p.id]: v }))} accessibilityLabel={t('{0} payı', p.name)} />
              )}
            </View>
          );
        })}
      </View>

      {!id && <View style={[s.card, st.group]}>
        <Text style={s.label}>{t('Fiş (isteğe bağlı)')}</Text>
        {receipt && <Image source={{ uri: receipt }} style={s.receipt} accessibilityLabel={t('Fiş fotoğrafı')} />}
        <View style={s.row}>
          <View style={{ flex: 1 }}><Button small secondary title={t('📷 Çek')} onPress={() => pick(true)} /></View>
          <View style={{ flex: 1 }}><Button small secondary title={t('🖼 Galeri')} onPress={() => pick(false)} /></View>
          {receipt && <Button small title={t('Kaldır')} danger onPress={() => setReceipt(null)} />}
        </View>
      </View>}

      <Button title={saving ? t('Kaydediliyor…') : id ? t('Değişiklikleri kaydet') : t('Harcamayı kaydet')} onPress={save} disabled={saving} />
    </Screen>
  );
}

const st = StyleSheet.create({
  group: { gap: 8 },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 6, borderBottomWidth: 2, borderBottomColor: colors.primary, paddingBottom: 4 },
  currency: { fontSize: 30, fontWeight: '700', color: colors.primary },
  amount: { flex: 1, minWidth: 0, fontSize: 34, fontWeight: '800', color: '#111827', paddingVertical: 4 },
  check: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkMark: { color: '#fff', fontWeight: '800', fontSize: 14 },
  share: { width: 110, textAlign: 'right', paddingVertical: 8 },
  pick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' },
});
