import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { addExpense, ApiError, myUserId, session } from '../src/api';
import { useData } from '../src/useData';
import { formatCents, parseAmount, type PaymentMethod } from '../src/domain/settle';
import { Screen } from '../src/Screen';
import { Button, Chip, confirm, Label, Loading, METHOD_ICON, METHOD_LABEL, notify, s, toast } from '../src/ui';
import { t } from '../src/i18n';

// Ödeme kaydet: hesaplaşma satırından (kim, kime, borç dolu gelir) ya da boş açılır. Tutar değişebilir: borcun bir kısmı ödenmiş olabilir.
export default function Pay() {
  const { from, to, cents } = useLocalSearchParams<{ from?: string; to?: string; cents?: string }>();
  const [{ name, people }, reload] = useData();
  const debt = Number(cents) || 0;
  const [payer, setPayer] = useState(from);
  const [receiver, setReceiver] = useState(to);
  const [amount, setAmount] = useState(debt ? (debt / 100).toFixed(2).replace('.', ',') : '');
  const [method, setMethod] = useState<PaymentMethod>('transfer');
  const [saving, setSaving] = useState(false);
  const [newId] = useState(randomUUID); // yeniden denemede aynı kimlik gider: cevabı kaybolan ödeme ikinci kez açılmaz
  if (!session.token || !session.groupId) return <Redirect href={session.token ? '/groups' : '/login'} />;
  if (!name) return <Loading onRetry={reload} />;

  const payerId = payer ?? people.find((p) => p.userId === myUserId())?.id;
  const value = parseAmount(amount);
  const rest = debt && value && payerId === from && receiver === to ? debt - value : 0;

  // confirmed: aynı görünen ödeme varken kullanıcı bunun ayrı olduğunu söyledi.
  const save = async (confirmed = false) => {
    if (!payerId || !receiver) return notify(t('Kimin kime ödediğini seçin'));
    if (payerId === receiver) return notify(t('Ödeyen ve alan aynı kişi olamaz'));
    if (value === null) return notify(t('Geçerli bir tutar girin'), t('Örnek: 300 veya 1.250,75'));
    setSaving(true);
    try {
      const warning = await addExpense({ title: 'Ödeme', amountCents: value, payerId, participantIds: [receiver], kind: 'settlement', method, category: 'other', confirmed }, null, newId);
      if (warning) notify(t('Uyarı'), warning);
      else toast(t('Ödeme kaydedildi'));
      if (router.canGoBack()) router.back();
      else router.replace('/'); // sayfa doğrudan açıldıysa geri dönülecek ekran yok
    } catch (e) {
      setSaving(false);
      if ((e as ApiError).status === 409 && !confirmed) return confirm(t('Aynı ödeme mi?'), `${(e as Error).message}\n${t('Bu ayrı bir ödemeyse yine de kaydedilsin mi?')}`, t('Yine de kaydet'), () => save(true));
      notify(t('Kaydedilemedi'), (e as Error).message);
    }
  };

  return (
    <Screen>
      <View style={[s.card, { gap: 8 }]}>
        <Label icon="user" text={t('Kim ödedi?')} />
        <View style={s.wrap}>
          {people.map((p) => <Chip key={p.id} label={p.name} selected={payerId === p.id} onPress={() => setPayer(p.id)} />)}
        </View>
        <Label icon="users" text={t('Kime?')} />
        <View style={s.wrap}>
          {people.filter((p) => p.id !== payerId).map((p) => <Chip key={p.id} label={p.name} selected={receiver === p.id} onPress={() => setReceiver(p.id)} />)}
        </View>
      </View>
      <View style={[s.card, { gap: 8 }]}>
        <Label icon="cash" text={t('Ödenen tutar')} />
        <TextInput style={s.input} placeholder="0,00" accessibilityLabel={t('Ödenen tutar (TL)')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        {debt > 0 && <Text style={s.trSub}>{rest > 0 ? t('Borcun {0} kadarı kalır.', formatCents(rest)) : rest < 0 ? t('Borçtan {0} fazla.', formatCents(-rest)) : t('Bir kısmı ödendiyse tutarı değiştir.')}</Text>}
        <Label icon="card" text={t('Nasıl ödedi?')} />
        <View style={s.wrap}>
          {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <Chip key={m} icon={METHOD_ICON[m]} label={METHOD_LABEL[m]} selected={method === m} onPress={() => setMethod(m)} />)}
        </View>
      </View>
      <Button icon="check" title={saving ? t('Kaydediliyor…') : t('Ödemeyi kaydet')} onPress={() => save()} disabled={saving} />
    </Screen>
  );
}
