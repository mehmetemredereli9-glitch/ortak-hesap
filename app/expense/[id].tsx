import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router';
import { deleteExpense, disputeExpense, receiptDataUrl, resolveDispute, session, uploadReceipt } from '../../src/api';
import { useData } from '../../src/useData';
import { pickReceipt } from '../../src/pickReceipt';
import { foreignText } from '../../src/domain/currency';
import { formatCents, sharesOf } from '../../src/domain/settle';
import { Screen } from '../../src/Screen';
import { Avatar, Button, CATEGORY, CategoryIcon, Loading, METHOD_LABEL, colors, confirm, notify, paidBy, s, timeOf, toast } from '../../src/ui';
import { t, locale } from '../../src/i18n';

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
  if (!e) return <Text style={[s.content, s.muted]}>{t('Harcama bulunamadı.')}</Text>;

  const nameOf = (pid: string) => people.find((p) => p.id === pid)?.name ?? '?';
  const shares = sharesOf(e);
  const excluded = people.filter((p) => !shares.has(p.id));

  const onDelete = () =>
    confirm(t('Silinsin mi?'), t('Bu kayıt ve fişi kalıcı olarak silinir.'), t('Sil'), async () => {
      try {
        const warning = await deleteExpense(e);
        if (warning) notify(t('Uyarı'), warning);
        else toast(t('Kayıt silindi'));
        if (router.canGoBack()) router.back();
        else router.replace('/'); // sayfa doğrudan açıldıysa geri dönülecek ekran yok
      } catch (err) {
        notify(t('Silinemedi'), (err as Error).message);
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
    if (uri) await run(async () => { await uploadReceipt(e.id, uri); setReceipt(uri); }, t('Fiş yüklenemedi'));
  };

  const settlement = e.kind === 'settlement';
  const indexOf = (pid: string) => people.findIndex((p) => p.id === pid);
  const info: [string, string][] = [
    [t('Ödeyen'), nameOf(e.payerId)],
    [t('Ödeme yöntemi'), METHOD_LABEL[e.method]],
    [t('Tarih'), new Date(e.date).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' })],
    [t('Saat'), timeOf(e.date)],
    ...(settlement ? [] : [[t('Kategori'), CATEGORY[e.category].label] as [string, string]]),
  ];

  return (
    <Screen>
      <Stack.Screen options={{ title: settlement ? t('Ödeme') : e.title }} />
      <View style={[s.card, st.top]}>
        <CategoryIcon category={e.category} settlement={settlement} />
        <Text style={st.topTitle}>{settlement ? `${nameOf(e.payerId)} → ${nameOf(e.participantIds[0])}` : e.title}</Text>
        <Text style={st.topAmount}>{formatCents(e.amountCents)}</Text>
        {foreignText(e) && <Text style={s.trSub}>{foreignText(e)}</Text>}
        <Text style={s.muted}>{paidBy(nameOf(e.payerId), e.method)}</Text>
      </View>

      {e.dispute ? (
        <View style={[s.card, st.dispute]}>
          <Text style={st.disputeTitle}>{t('{0} itiraz etti', e.dispute.name)}</Text>
          <Text style={st.disputeNote}>{`“${e.dispute.note}”`}</Text>
          <Text style={s.trSub}>{`${new Date(e.dispute.at).toLocaleDateString(locale, { day: 'numeric', month: 'long' })} · ${timeOf(e.dispute.at)}`}</Text>
          <Text style={s.trSub}>{t('Kayıt yanlışsa aşağıdaki Düzenle ile düzeltin; sorun kalmadıysa itirazı kaldırın.')}</Text>
          <Button title={t('İtirazı kaldır')} small secondary disabled={busy} onPress={() => run(() => resolveDispute(e), t('Kaldırılamadı'))} />
        </View>
      ) : e.pending ? (
        <View style={[s.card, st.dispute]}>
          <Text style={st.disputeTitle}>{t('Henüz gönderilmedi')}</Text>
          <Text style={s.trSub}>{t('İnternet yokken eklendi ya da değiştirildi; bağlantı gelince kendiliğinden gönderilir. İtiraz o zaman açılır.')}</Text>
        </View>
      ) : !settlement && (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={s.trTitle}>{t('Bu kayıtta yanlışlık mı var?')}</Text>
          <TextInput style={s.input} value={note} onChangeText={setNote} maxLength={200}
            placeholder={t('Örn. tutar 450 değil 405')} accessibilityLabel={t('İtiraz nedeni')} />
          <Button title={t('İtiraz et')} small secondary disabled={busy || !note.trim()} onPress={() => run(() => disputeExpense(e, note), t('İtiraz gönderilemedi'))} />
        </View>
      )}

      <Text style={s.section} accessibilityRole="header">{t('Ayrıntılar')}</Text>
      <View style={[s.card, s.table]}>
        {info.map(([k, v], i) => (
          <View key={k} style={[s.tr, i > 0 && s.trBorder]}>
            <Text style={s.muted}>{k}</Text>
            <Text style={[s.trTitle, { flex: 1, textAlign: 'right' }]}>{v}</Text>
          </View>
        ))}
      </View>

      <Text style={s.section} accessibilityRole="header">{settlement ? t('Alan') : t('Paylar · {0} kişi{1}', shares.size, e.shares ? t(', tutarla') : t(' eşit'))}</Text>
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
            <Text style={s.trSub}>{t('Dahil değil: {0}', excluded.map((p) => p.name).join(', '))}</Text>
          </View>
        )}
      </View>

      {(path || !e.pending) && (
        <>
          <Text style={s.section} accessibilityRole="header">{t('Fiş')}</Text>
          <View style={[s.card, { padding: 8, gap: 8 }]}>
            {receipt && <Image source={{ uri: receipt }} style={s.receipt} resizeMode="contain" accessibilityLabel={t('Fiş fotoğrafı')} />}
            {path && !receipt && !receiptError && <Text style={[s.muted, { padding: 6 }]}>{t('Fiş yükleniyor…')}</Text>}
            {path && !receipt && receiptError && (
              <View style={s.row}>
                <Text style={[s.muted, { flex: 1, paddingLeft: 6 }]}>{t('Fiş açılamadı: {0}', receiptError)}</Text>
                <Button small secondary title={t('Yeniden dene')} onPress={() => { setReceiptError(null); setAttempt(attempt + 1); }} />
              </View>
            )}
            {!e.pending && (
              <View style={s.row}>
                <Text style={[s.label, { flex: 1, paddingLeft: 6 }]}>{busy ? t('Bekleyin…') : path || receipt ? t('Fişi değiştir') : t('Fiş ekle')}</Text>
                <Button small secondary icon="camera" title={t('Çek')} onPress={() => changeReceipt(true)} disabled={busy} />
                <Button small secondary icon="image" title={t('Galeri')} onPress={() => changeReceipt(false)} disabled={busy} />
              </View>
            )}
          </View>
        </>
      )}

      {!settlement && <Button icon="pencil" title={t('Düzenle')} secondary onPress={() => router.push(`/add?id=${e.id}`)} />}
      <Button icon="trash" title={t('Kaydı sil')} danger onPress={onDelete} />
    </Screen>
  );
}

const st = StyleSheet.create({
  top: { alignItems: 'center', paddingVertical: 22, gap: 6 },
  topTitle: { fontSize: 18, fontWeight: '700', color: colors.text, marginTop: 4 },
  topAmount: { fontSize: 34, fontWeight: '800', color: colors.text, letterSpacing: -0.5 },
  dispute: { backgroundColor: colors.warnBg, borderColor: colors.warnBorder, gap: 6 },
  disputeTitle: { fontSize: 15, fontWeight: '700', color: colors.warnText },
  disputeNote: { fontSize: 15, color: colors.text, fontStyle: 'italic' },
});
