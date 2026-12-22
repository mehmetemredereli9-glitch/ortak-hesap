import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { exportCsv, leaveGroup, renameGroup, setBudget } from './api';
import { AmountForm, Button, colors, confirm, notify, s } from './ui';
import { t } from './i18n';

// Ana ekranın altında: grup adını değiştir, gruptan ayrıl. myBalance: ayrılmadan önce uyarmak için. alone: hesabı olan başka üye
// yok; ayrılınca gruba kimse ulaşamayacağı için grup silinir.
export function GroupSettings({ name, budgetCents, myBalance, alone, onChanged }: { name: string; budgetCents: number | null | undefined; myBalance: number | null; alone: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const rename = async () => {
    setBusy(true);
    try {
      await renameGroup(draft);
      setDraft('');
      onChanged();
    } catch (e) {
      notify(t('Ad değiştirilemedi'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const leave = () =>
    confirm(alone ? t('Grup silinsin mi?') : t('Gruptan ayrılınsın mı?'),
      alone ? t('Bu grupta hesabı olan başka kimse yok. Ayrılırsan grup, bütün harcamaları ve fişleriyle kalıcı olarak silinir; geri getirilemez.') :
      t('{0}Grubu artık göremezsin. Harcamaların defterde kalır; davet koduyla geri dönersen kaldığın yerden devam edersin.', myBalance ? t('Bakiyen sıfır değil; önce hesaplaşmanız iyi olur. ') : ''),
      alone ? t('Ayrıl ve grubu sil') : t('Ayrıl'), async () => {
        try {
          await leaveGroup(alone);
          router.replace('/groups');
        } catch (e) {
          notify(t('Ayrılınamadı'), (e as Error).message);
        }
      }, true);

  return (
    <View style={[s.card, s.table]}>
      <Pressable style={({ pressed }) => [s.tr, pressed && s.pressed]} onPress={() => setOpen(!open)} accessibilityRole="button">
        <Text style={[s.trTitle, { flex: 1 }]}>{t('⚙️ Grup ayarları')}</Text>
        <Text style={st.chevron}>{open ? '⌄' : '›'}</Text>
      </Pressable>
      {open && (
        <View style={st.body}>
          <Text style={s.label}>{t('Grup adı')}</Text>
          <View style={s.row}>
            <TextInput style={[s.input, { flex: 1 }]} placeholder={name} value={draft} onChangeText={setDraft} maxLength={50} accessibilityLabel={t('Yeni grup adı')} />
            <Button title={t('Kaydet')} small onPress={rename} disabled={busy || !draft.trim()} />
          </View>
          <AmountForm label={t('Aylık bütçe')} value={budgetCents} onSave={(c) => setBudget(c).then(onChanged)} />
          <Button title={t('📤 Dışa aktar (Excel, CSV)')} secondary onPress={() => exportCsv(name).catch((e: Error) => notify(t('Dışa aktarılamadı'), e.message))} />
          <Button title={t('🚪 Gruptan ayrıl')} danger onPress={leave} />
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  chevron: { fontSize: 22, color: colors.muted },
  body: { gap: 8, paddingHorizontal: 14, paddingBottom: 14 },
});
