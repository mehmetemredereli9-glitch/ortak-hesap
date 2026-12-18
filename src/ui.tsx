import { Alert, Platform, Pressable, StyleSheet, Text } from 'react-native';
import { formatCents, type Category, type PaymentMethod } from './domain/settle';

export const CATEGORY: Record<Category, { label: string; icon: string; color: string }> = {
  market: { label: 'Market', icon: '🛒', color: '#0f766e' },
  food: { label: 'Yemek', icon: '🍽️', color: '#ea580c' },
  bills: { label: 'Fatura', icon: '💡', color: '#2563eb' },
  rent: { label: 'Kira', icon: '🏠', color: '#7c3aed' },
  transport: { label: 'Ulaşım', icon: '🚕', color: '#ca8a04' },
  fun: { label: 'Eğlence', icon: '🎉', color: '#db2777' },
  other: { label: 'Diğer', icon: '📦', color: '#6b7280' },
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
    { text: 'Vazgeç', style: 'cancel' },
    { text: okText, style: destructive ? 'destructive' : 'default', onPress: onOk },
  ]);
}

export const colors = { primary: '#0f766e', plus: '#15803d', minus: '#b91c1c', muted: '#6b7280', border: '#e5e7eb', bg: '#f9fafb' };

export const METHOD_LABEL: Record<PaymentMethod, string> = { card: '💳 Kart', cash: '💵 Nakit', transfer: '🏦 Havale' };

// Satır cümle gibi okunsun: "Bora 💵 nakit ödedi".
const METHOD_HOW: Record<PaymentMethod, string> = { card: '💳 kartla', cash: '💵 nakit', transfer: '🏦 havaleyle' };
export const paidBy = (name: string, method: PaymentMethod) => `${name} ${METHOD_HOW[method]} ödedi`;

export const fullDate = (iso: string) =>
  new Date(iso).toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long', hour: '2-digit', minute: '2-digit' });

// Liste gün başlığı: "Bugün", "Dün", "16 Aralık Çarşamba" (başka yılsa yıl da yazılır).
export function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Bugün';
  if (d.toDateString() === yesterday.toDateString()) return 'Dün';
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

export const balanceColor = (cents: number) => (cents > 0 ? colors.plus : cents < 0 ? colors.minus : colors.muted);

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} style={[s.chip, selected && s.chipOn]}>
      <Text style={[s.chipText, selected && s.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function Button({ title, onPress, disabled, danger }: { title: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={[s.button, danger && { backgroundColor: colors.minus }, disabled && { opacity: 0.4 }]}>
      <Text style={s.buttonText}>{title}</Text>
    </Pressable>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12, paddingBottom: 48 },
  section: { fontSize: 13, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', marginTop: 8 },
  card: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  title: { fontSize: 16, fontWeight: '600', color: '#111827' },
  muted: { fontSize: 13, color: colors.muted },
  amount: { fontSize: 16, fontWeight: '700', color: '#111827' },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#fff' },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, color: '#111827' },
  chipTextOn: { color: '#fff', fontWeight: '600' },
  button: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  receipt: { width: '100%', aspectRatio: 3 / 4, borderRadius: 10, backgroundColor: colors.border },
});
