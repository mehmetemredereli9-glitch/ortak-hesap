import { useState } from 'react';
import { Image, ScrollView, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { addExpense } from '../src/api';
import { useData } from '../src/useData';
import { parseAmount, type Category, type PaymentMethod } from '../src/domain/settle';
import { Button, CATEGORY, Chip, METHOD_LABEL, notify, s } from '../src/ui';

export default function AddExpense() {
  const [{ people }] = useData();
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [payerId, setPayerId] = useState(people[0]?.id ?? '');
  const [method, setMethod] = useState<PaymentMethod>('card');
  const [category, setCategory] = useState<Category>('market');
  const [participants, setParticipants] = useState<string[]>(people.map((p) => p.id));
  const [receipt, setReceipt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const toggle = (id: string) =>
    setParticipants((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const pick = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      notify('İzin gerekli', camera ? 'Fiş çekmek için kamera izni verin.' : 'Fiş seçmek için galeri izni verin.');
      return;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6 };
    // Arka kamera: web'de standart capture="environment" olur (kütüphanenin varsayılanı standart dışı "camera").
    const res = camera
      ? await ImagePicker.launchCameraAsync({ ...opts, cameraType: ImagePicker.CameraType.back })
      : await ImagePicker.launchImageLibraryAsync(opts);
    if (!res.canceled) setReceipt(res.assets[0].uri);
  };

  const save = async () => {
    const cents = parseAmount(amount);
    if (!title.trim()) return notify('Açıklama girin');
    if (cents === null) return notify('Geçerli bir tutar girin', 'Örnek: 300 veya 1.250,75');
    if (participants.length === 0) return notify('En az bir kişi seçin');
    setSaving(true);
    try {
      // Sıra kişi listesindeki sırayla aynı tutulur; kalan kuruşun kime düşeceği böylece sabit kalır.
      const ordered = people.map((p) => p.id).filter((id) => participants.includes(id));
      const warning = await addExpense({ title, amountCents: cents, payerId, participantIds: ordered, kind: 'expense', method, category }, receipt);
      if (warning) notify(warning);
      router.back();
    } catch (err) {
      setSaving(false);
      notify('Kaydedilemedi', (err as Error).message);
    }
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <TextInput style={s.input} placeholder="Açıklama (ör. Market)" value={title} onChangeText={setTitle} />
      <TextInput style={s.input} placeholder="Tutar (₺)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />

      <Text style={s.section}>Kategori</Text>
      <View style={s.wrap}>
        {(Object.keys(CATEGORY) as Category[]).map((c) => (
          <Chip key={c} label={`${CATEGORY[c].icon} ${CATEGORY[c].label}`} selected={category === c} onPress={() => setCategory(c)} />
        ))}
      </View>

      <Text style={s.section}>Ödeyen</Text>
      <View style={s.wrap}>
        {people.map((p) => <Chip key={p.id} label={p.name} selected={payerId === p.id} onPress={() => setPayerId(p.id)} />)}
      </View>

      <Text style={s.section}>Ödeme yöntemi</Text>
      <View style={s.wrap}>
        {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
          <Chip key={m} label={METHOD_LABEL[m]} selected={method === m} onPress={() => setMethod(m)} />
        ))}
      </View>

      <Text style={s.section}>Kimler arasında (eşit)</Text>
      <View style={s.wrap}>
        {people.map((p) => <Chip key={p.id} label={p.name} selected={participants.includes(p.id)} onPress={() => toggle(p.id)} />)}
      </View>

      <Text style={s.section}>Fiş</Text>
      {receipt && <Image source={{ uri: receipt }} style={s.receipt} accessibilityLabel="Fiş fotoğrafı" />}
      <View style={s.row}>
        <View style={{ flex: 1 }}><Button title="📷 Çek" onPress={() => pick(true)} /></View>
        <View style={{ flex: 1 }}><Button title="🖼 Galeri" onPress={() => pick(false)} /></View>
        {receipt && <Button title="Kaldır" danger onPress={() => setReceipt(null)} />}
      </View>

      <Button title={saving ? 'Kaydediliyor…' : 'Kaydet'} onPress={save} disabled={saving} />
    </ScrollView>
  );
}
