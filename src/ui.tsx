import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { budgetState } from './domain/budget';
import { formatCents, parseAmount, type Category, type PaymentMethod } from './domain/settle';
import { reloadAppAsync } from 'expo';
import { lang, locale, saveOtherLang, t } from './i18n';

// Renkler halka grafikte yan yana gelince renk körlerince de ayırt edilecek biçimde seçildi; değişirse yeniden denetlenmeli.
export const CATEGORY: Record<Category, { label: string; icon: string; color: string }> = {
  market: { label: t('Market'), icon: '🛒', color: '#00b894' },
  food: { label: t('Yemek'), icon: '🍽️', color: '#f47230' },
  bills: { label: t('Fatura'), icon: '💡', color: '#257de0' },
  rent: { label: t('Kira'), icon: '🏠', color: '#6a4ce2' },
  transport: { label: t('Ulaşım'), icon: '🚕', color: '#f2a600' },
  fun: { label: t('Eğlence'), icon: '🎉', color: '#e0559a' },
  other: { label: t('Diğer'), icon: '📦', color: '#6b7280' },
};

// Her <Text> tek string alır: tarayıcı çevirisi metin düğümlerini değiştirince React çökmesin (insertBefore hatası).
export const signed = (cents: number) => (cents > 0 ? '+' : '') + formatCents(cents);

// react-native-web'de Alert.alert hiçbir şey göstermez; web'de tarayıcının kendi penceresi kullanılır.
export function notify(title: string, message?: string) {
  if (Platform.OS === 'web') globalThis.alert(message ? `${title}\n${message}` : title);
  else Alert.alert(title, message);
}

export function confirm(title: string, message: string, okText: string, onOk: () => void, destructive = false) {
  if (Platform.OS === 'web') {
    if (globalThis.confirm(`${title}\n${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: t('Vazgeç'), style: 'cancel' },
    { text: okText, style: destructive ? 'destructive' : 'default', onPress: onOk },
  ]);
}

export const colors = { primary: '#0f766e', plus: '#15803d', minus: '#b91c1c', muted: '#566170', warn: '#b45309', border: '#dfe7e5', bg: '#f3f7f6', tint: '#cfeee8', dark: '#0b5f58' };

export const METHOD_LABEL: Record<PaymentMethod, string> = { card: t('💳 Kart'), cash: t('💵 Nakit'), transfer: t('🏦 Havale') };

// Satır cümle gibi okunsun: "Bora 💵 nakit ödedi".
const METHOD_HOW: Record<PaymentMethod, string> = { card: t('💳 kartla'), cash: t('💵 nakit'), transfer: t('🏦 havaleyle') };
export const paidBy = (name: string, method: PaymentMethod) => t('{0} {1} ödedi', name, METHOD_HOW[method]);

export const fullDate = (iso: string) =>
  new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long', hour: '2-digit', minute: '2-digit' });

// Liste gün başlığı: "Bugün", "Dün", "16 Aralık Çarşamba" (başka yılsa yıl da yazılır).
export function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return t('Bugün');
  if (d.toDateString() === yesterday.toDateString()) return t('Dün');
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'long', weekday: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

// Kişi rengi grup sırasından gelir: aynı kişi her ekranda aynı renkte görünür.
export const AVATAR = ['#0f766e', '#2563eb', '#7c3aed', '#db2777', '#ea580c', '#ca8a04'];
export const avatarColor = (index: number) => AVATAR[Math.max(index, 0) % AVATAR.length];

export function Avatar({ name, index, size = 36 }: { name: string; index: number; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: avatarColor(index), alignItems: 'center', justifyContent: 'center' }}>
      <Text allowFontScaling={false} style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.42 }}>{name.charAt(0).toLocaleUpperCase('tr')}</Text>
    </View>
  );
}

export function CategoryIcon({ category, settlement }: { category: Category; settlement?: boolean }) {
  const c = settlement ? { icon: '🤝', color: colors.plus } : CATEGORY[category];
  return (
    <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: c.color + '24', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: 18 }}>{c.icon}</Text>
    </View>
  );
}

// Veri gelmeden "bulunamadı" ya da 0 ₺ yazmasın.
export function Loading({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={[s.screen, s.content, { alignItems: 'center', paddingTop: 80 }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={s.muted}>{t('Yükleniyor…')}</Text>
      <Button secondary title={t('Yeniden dene')} onPress={onRetry} />
    </View>
  );
}

export const balanceColor = (cents: number) => (cents > 0 ? colors.plus : cents < 0 ? colors.minus : colors.muted);

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    // aria-pressed: web'de accessibilityState yok sayılır, ekran okuyucu seçili olanı söyleyemezdi.
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} {...{ 'aria-pressed': selected }} style={[s.chip, selected && s.chipOn]}>
      <Text style={[s.chipText, selected && s.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <Pressable onPress={() => onChange(!checked)} accessibilityRole="checkbox" accessibilityState={{ checked }} aria-checked={checked} accessibilityLabel={label}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }, pressed && s.pressed]}>
      <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.primary, backgroundColor: checked ? colors.primary : '#fff', alignItems: 'center', justifyContent: 'center' }}>
        {checked && <Text allowFontScaling={false} style={{ color: '#fff', fontSize: 14, fontWeight: '800', lineHeight: 18 }}>✓</Text>}
      </View>
      <Text style={{ flex: 1, fontSize: 15, color: '#374151' }}>{label}</Text>
    </Pressable>
  );
}

// label: yalnız simge yazan düğmede ekran okuyucunun söyleyeceği ad.
export function Button({ title, label, onPress, disabled, danger, secondary, small }:
  { title: string; label?: string; onPress: () => void; disabled?: boolean; danger?: boolean; secondary?: boolean; small?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [s.button, secondary && s.buttonSecondary, small && s.buttonSmall, danger && { backgroundColor: colors.minus },
        pressed && { opacity: 0.8 }, disabled && { opacity: 0.4 }]}>
      <Text style={[s.buttonText, { textAlign: 'center' }, secondary && { color: colors.primary }, small && { fontSize: 14 }]}>{title}</Text>
    </Pressable>
  );
}


// Dil değişince uygulama baştan yüklenir: metinler açılışta seçilir.
export const LanguageButton = () => (
  <Button secondary small title={lang === 'en' ? '🌐 Türkçe' : '🌐 English'} onPress={() => {
    saveOtherLang();
    if (Platform.OS === 'web') window.location.reload();
    else reloadAppAsync('dil').catch(() => {});
  }} />
);

// Bütçe ya da limit çubuğu. Renk tek başına anlam taşımaz: durum yazıyla da söylenir.
export function BudgetBar({ label, spent, budget }: { label: string; spent: number; budget: number | null | undefined }) {
  const b = budgetState(spent, budget);
  if (!b) return null;
  const color = b.level === 'over' ? colors.minus : b.level === 'near' ? colors.warn : colors.plus;
  return (
    <View style={{ gap: 6 }}>
      <View style={s.row}>
        <Text style={[s.trTitle, { flex: 1 }]}>{label}</Text>
        <Text style={s.trSub}>{`${formatCents(spent)} / ${formatCents(budget!)}`}</Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: '#f1f5f9', overflow: 'hidden' }}>
        <View style={{ height: '100%', borderRadius: 4, width: `${Math.min(b.percent, 100)}%`, backgroundColor: color }} />
      </View>
      <Text style={[s.trSub, { color, fontWeight: '600' }]}>{b.level === 'over' ? t('{0} aşıldı', formatCents(-b.left)) : t('{0} kaldı', formatCents(b.left))}</Text>
    </View>
  );
}

// Tutar yazılan küçük form: bütçe ve limit. Boş kaydedilirse kalkar.
export function AmountForm({ label, value, onSave }: { label: string; value: number | null | undefined; onSave: (cents: number | null) => Promise<unknown> }) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (cents: number | null) => {
    setBusy(true);
    try {
      await onSave(cents);
      setDraft('');
    } catch (e) {
      notify(t('Kaydedilemedi'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const cents = parseAmount(draft);
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.label}>{label}</Text>
      <View style={s.row}>
        <TextInput style={[s.input, { flex: 1 }]} placeholder={value ? formatCents(value) : t('Yok')} value={draft} onChangeText={setDraft} keyboardType="decimal-pad" maxLength={14} accessibilityLabel={label} />
        <Button title={t('Kaydet')} label={t('{0}: kaydet', label)} small onPress={() => save(cents)} disabled={busy || cents === null} />
        {!!value && <Button title={t('Kaldır')} label={t('{0}: kaldır', label)} small secondary onPress={() => save(null)} disabled={busy} />}
      </View>
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14, paddingBottom: 48, width: '100%', maxWidth: 760, alignSelf: 'center' },
  section: { fontSize: 18, fontWeight: '700', color: '#111827', letterSpacing: -0.2, marginTop: 10 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 16, gap: 4, boxShadow: '0 1px 2px rgba(11,79,74,0.08), 0 6px 20px rgba(11,79,74,0.07)' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  title: { fontSize: 16, fontWeight: '600', color: '#111827' },
  muted: { fontSize: 13, color: colors.muted },
  amount: { fontSize: 16, fontWeight: '700', color: '#111827' },
  input: { minWidth: 0, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#fff', minHeight: 44, justifyContent: 'center' }, // 44: parmakla rahat basılan en küçük boy
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, color: '#111827' },
  chipTextOn: { color: '#fff', fontWeight: '600' },
  button: { backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  buttonSecondary: { backgroundColor: '#ddf1ee' },
  buttonSmall: { paddingVertical: 7, paddingHorizontal: 14, borderRadius: 12, minHeight: 44, justifyContent: 'center' },
  receipt: { width: '100%', aspectRatio: 3 / 4, borderRadius: 10, backgroundColor: colors.border },
  // Ekranlar arası ortak tasarım: renkli üst kart ve tablo satırları.
  hero: { backgroundColor: colors.primary, borderRadius: 24, padding: 22, gap: 4, overflow: 'hidden', boxShadow: '0 10px 28px rgba(11,79,74,0.28)' },
  heroLabel: { color: '#ccfbf1', fontSize: 14, fontWeight: '600' },
  heroValue: { color: '#fff', fontSize: 40, fontWeight: '800', letterSpacing: -1 },
  heroStats: { flexDirection: 'row', marginTop: 14, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, paddingVertical: 12 },
  heroStat: { flex: 1, alignItems: 'center', gap: 2 },
  heroStatLabel: { color: '#fff', fontSize: 12 },
  heroStatValue: { color: '#fff', fontSize: 15, fontWeight: '700' },
  heroDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.2)' },
  table: { padding: 0, gap: 0, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  trBorder: { borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  pressed: { backgroundColor: '#f8fafc' },
  trTitle: { fontSize: 15, fontWeight: '600', color: '#111827' },
  trSub: { fontSize: 12.5, color: colors.muted, marginTop: 2 },
  trAmount: { fontSize: 15, fontWeight: '700', color: '#111827' },
  label: { fontSize: 13, fontWeight: '600', color: '#374151' },
});

// Metin paylaş: telefonda sistem paylaşım penceresi; web'de tarayıcı destekliyorsa o, yoksa WhatsApp Web.
export function shareText(message: string) {
  if (Platform.OS !== 'web') return Share.share({ message }).catch(() => {});
  if (navigator.share) return navigator.share({ text: message }).catch(() => {});
  window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
}
