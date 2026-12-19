import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router';
import { deleteExpense, disputeExpense, receiptDataUrl, resolveDispute, session, uploadReceipt } from '../../src/api';
import { useData } from '../../src/useData';
import { pickReceipt } from '../../src/pickReceipt';
import { formatCents, sharesOf } from '../../src/domain/settle';
import { Avatar, Button, CATEGORY, CategoryIcon, Loading, METHOD_LABEL, confirm, notify, paidBy, s, timeOf } from '../../src/ui';

export default function ExpenseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [{ name, people, expenses }, reload] = useData();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const e = expenses.find((x) => x.id === id);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const path = e?.receiptUri;
  const [attempt, setAttempt] = useState(0); // "Yeniden dene" artırır
  useEffect(() => {
    if (path) receiptDataUrl(path).then((r) => { setReceipt(r); setReceiptError(null); }).catch((err: Error) => setReceiptError(err.message));
  }, [path, attempt]);
  if (!session.token || !session.groupId) return <Redirect href={session.token ? '/groups' : '/login'} />;
  if (!name) return <Loading onRetry={reload} />;
  if (!e) return <Text style={[s.content, s.muted]}>Harcama bulunamadı.</Text>;

  const nameOf = (pid: string) => people.find((p) => p.id === pid)?.name ?? '?';
  const shares = sharesOf(e);
  const excluded = people.filter((p) => !shares.has(p.id));

  const onDelete = () =>
    confirm('Silinsin mi?', 'Bu kayıt ve fişi kalıcı olarak silinir.', 'Sil', async () => {
      try {
        const warning = await deleteExpense(e);
        if (warning) notify('Uyarı', warning);
        if (router.canGoBack()) router.back();
        else router.replace('/'); // sayfa doğrudan açıldıysa geri dönülecek ekran yok
      } catch (err) {
        notify('Silinemedi', (err as Error).message);
      }
    }, true);

  // İtiraz aç/kaldır sonrası hemen tazele; yoklama turunu bekleme.
  const run = async (f: () => Promise<unknown>, fail: string) => {
    setBusy(true);
    try {
      await f();
      setNote('');
      reload();
    } catch (err) {
      notify(fail, (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const changeReceipt = async (camera: boolean) => {
    const uri = await pickReceipt(camera);
    if (uri) await run(async () => { await uploadReceipt(e.id, uri); setReceipt(uri); }, 'Fiş yüklenemedi');
  };

  const settlement = e.kind === 'settlement';
  const indexOf = (pid: string) => people.findIndex((p) => p.id === pid);
  const info: [string, string][] = [
    ['Ödeyen', nameOf(e.payerId)],
    ['Ödeme yöntemi', METHOD_LABEL[e.method]],
    ['Tarih', new Date(e.date).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' })],
    ['Saat', timeOf(e.date)],
    ...(settlement ? [] : [['Kategori', `${CATEGORY[e.category].icon} ${CATEGORY[e.category].label}`] as [string, string]]),
  ];

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <Stack.Screen options={{ title: settlement ? 'Ödeme' : e.title }} />
      <View style={[s.card, st.top]}>
        <CategoryIcon category={e.category} settlement={settlement} />
        <Text style={st.topTitle}>{settlement ? `${nameOf(e.payerId)} → ${nameOf(e.participantIds[0])}` : e.title}</Text>
        <Text style={st.topAmount}>{formatCents(e.amountCents)}</Text>
        <Text style={s.muted}>{paidBy(nameOf(e.payerId), e.method)}</Text>
      </View>

      {e.dispute ? (
        <View style={[s.card, st.dispute]}>
          <Text style={st.disputeTitle}>{`⚠️ ${e.dispute.name} itiraz etti`}</Text>
          <Text style={st.disputeNote}>{`“${e.dispute.note}”`}</Text>
          <Text style={s.trSub}>{`${new Date(e.dispute.at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} · 🕒 ${timeOf(e.dispute.at)}`}</Text>
          <Text style={s.trSub}>Kayıt yanlışsa aşağıdaki Düzenle ile düzeltin; sorun kalmadıysa itirazı kaldırın.</Text>
          <Button title="İtirazı kaldır" small secondary disabled={busy} onPress={() => run(() => resolveDispute(e), 'Kaldırılamadı')} />
        </View>
      ) : e.pending ? (
        <View style={[s.card, st.dispute]}>
          <Text style={st.disputeTitle}>{e.error ? '⚠️ Gönderilemedi' : '⏳ Henüz gönderilmedi'}</Text>
          <Text style={s.trSub}>{e.error ? `${e.error} Düzenleyip kaydedince yeniden gönderilir.` : 'İnternet yokken eklendi ya da değiştirildi; bağlantı gelince kendiliğinden gönderilir. İtiraz o zaman açılır.'}</Text>
        </View>
      ) : !settlement && (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={s.trTitle}>Bu kayıtta yanlışlık mı var?</Text>
          <TextInput style={s.input} value={note} onChangeText={setNote} maxLength={200}
            placeholder="Örn. tutar 450 değil 405" accessibilityLabel="İtiraz nedeni" />
          <Button title="İtiraz et" small secondary disabled={busy || !note.trim()} onPress={() => run(() => disputeExpense(e, note), 'İtiraz gönderilemedi')} />
        </View>
      )}

      <Text style={s.section} accessibilityRole="header">Ayrıntılar</Text>
      <View style={[s.card, s.table]}>
        {info.map(([k, v], i) => (
          <View key={k} style={[s.tr, i > 0 && s.trBorder]}>
            <Text style={[s.muted, { flex: 1 }]}>{k}</Text>
            <Text style={s.trTitle}>{v}</Text>
          </View>
        ))}
      </View>

      <Text style={s.section} accessibilityRole="header">{settlement ? 'Alan' : `Paylar · ${shares.size} kişi${e.shares ? ', tutarla' : ' eşit'}`}</Text>
      <View style={[s.card, s.table]}>
        {[...shares].map(([pid, cents], i) => (
          <View key={pid} style={[s.tr, i > 0 && s.trBorder]}>
            <Avatar name={nameOf(pid)} index={indexOf(pid)} size={32} />
            <Text style={[s.trTitle, { flex: 1 }]}>{nameOf(pid)}</Text>
            <Text style={s.trAmount}>{formatCents(cents)}</Text>
          </View>
        ))}
        {excluded.length > 0 && (
          <View style={[s.tr, s.trBorder]}>
            <Text style={s.trSub}>{`Dahil değil: ${excluded.map((p) => p.name).join(', ')}`}</Text>
          </View>
        )}
      </View>

      {(path || !e.pending) && (
        <>
          <Text style={s.section} accessibilityRole="header">Fiş</Text>
          <View style={[s.card, { padding: 8, gap: 8 }]}>
            {receipt && <Image source={{ uri: receipt }} style={s.receipt} resizeMode="contain" accessibilityLabel="Fiş fotoğrafı" />}
            {path && !receipt && !receiptError && <Text style={[s.muted, { padding: 6 }]}>Fiş yükleniyor…</Text>}
            {path && !receipt && receiptError && (
              <View style={s.row}>
                <Text style={[s.muted, { flex: 1, paddingLeft: 6 }]}>{`Fiş açılamadı: ${receiptError}`}</Text>
                <Button small secondary title="Yeniden dene" onPress={() => { setReceiptError(null); setAttempt(attempt + 1); }} />
              </View>
            )}
            {!e.pending && (
              <View style={s.row}>
                <Text style={[s.label, { flex: 1, paddingLeft: 6 }]}>{busy ? 'Bekleyin…' : path || receipt ? 'Fişi değiştir' : 'Fiş ekle'}</Text>
                <Button small secondary title="📷 Çek" onPress={() => changeReceipt(true)} disabled={busy} />
                <Button small secondary title="🖼 Galeri" onPress={() => changeReceipt(false)} disabled={busy} />
              </View>
            )}
          </View>
        </>
      )}

      {!settlement && <Button title="✏️ Düzenle" secondary onPress={() => router.push(`/add?id=${e.id}`)} />}
      <Button title="Kaydı sil" danger onPress={onDelete} />
    </ScrollView>
  );
}

const st = StyleSheet.create({
  top: { alignItems: 'center', paddingVertical: 22, gap: 6 },
  topTitle: { fontSize: 18, fontWeight: '700', color: '#111827', marginTop: 4 },
  topAmount: { fontSize: 34, fontWeight: '800', color: '#111827', letterSpacing: -0.5 },
  dispute: { backgroundColor: '#fffbeb', borderColor: '#fcd34d', borderWidth: 1, gap: 6 },
  disputeTitle: { fontSize: 15, fontWeight: '700', color: '#92400e' },
  disputeNote: { fontSize: 15, color: '#111827', fontStyle: 'italic' },
});
