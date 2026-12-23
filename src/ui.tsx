import { useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { budgetState } from './domain/budget';
import { formatCents, parseAmount, type Category, type PaymentMethod } from './domain/settle';
import { reloadAppAsync } from 'expo';
import { notify } from './dialog';
import { Icon, type IconName } from './Icon';
import { lang, locale, saveOtherLang, t } from './i18n';
import { colors } from './theme';

export { confirm, notify, toast } from './dialog';
export { colors };

// Sıra, halka grafikteki sıradır: komşu renkler renk körlerince de ayırt edilir. Renk ya da sıra değişirse yeniden denetlenmeli.
export const CATEGORY: Record<Category, { label: string; icon: IconName; color: string }> = {
  market: { label: t('Market'), icon: 'cart', color: colors.market },
  food: { label: t('Yemek'), icon: 'fork', color: colors.food },
  bills: { label: t('Fatura'), icon: 'bulb', color: colors.bills },
  transport: { label: t('Ulaşım'), icon: 'car', color: colors.transport },
  rent: { label: t('Kira'), icon: 'home', color: colors.rent },
  fun: { label: t('Eğlence'), icon: 'ticket', color: colors.fun },
  other: { label: t('Diğer'), icon: 'box', color: colors.other },
};

// Her <Text> tek string alır: tarayıcı çevirisi metin düğümlerini değiştirince React çökmesin (insertBefore hatası).
export const signed = (cents: number) => (cents > 0 ? '+' : '') + formatCents(cents);

export const METHOD_LABEL: Record<PaymentMethod, string> = { card: t('Kart'), cash: t('Nakit'), transfer: t('Havale') };
export const METHOD_ICON: Record<PaymentMethod, IconName> = { card: 'card', cash: 'cash', transfer: 'bank' };

// Satır cümle gibi okunsun: "Bora nakit ödedi".
const METHOD_HOW: Record<PaymentMethod, string> = { card: t('kartla'), cash: t('nakit'), transfer: t('havaleyle') };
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
export const AVATAR = ['#0f766e', '#2563eb', '#7c3aed', '#db2777', '#c2410c', '#a16207'];
export const avatarColor = (index: number) => AVATAR[Math.max(index, 0) % AVATAR.length];

export function Avatar({ name, index, size = 36 }: { name: string; index: number; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: avatarColor(index), alignItems: 'center', justifyContent: 'center' }}>
      <Text allowFontScaling={false} style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.42 }}>{name.charAt(0).toLocaleUpperCase('tr')}</Text>
    </View>
  );
}

// Simge, kendi renginin açık tonunda bir karede durur.
export function IconTile({ name, color, size = 42 }: { name: IconName; color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 3, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.16 }]} />
      <Icon name={name} size={size * 0.52} color={color} />
    </View>
  );
}

export const CategoryIcon = ({ category, settlement }: { category: Category; settlement?: boolean }) =>
  <IconTile name={settlement ? 'swap' : CATEGORY[category].icon} color={settlement ? colors.plus : CATEGORY[category].color} />;

// Veri gelmeden "bulunamadı" ya da 0 ₺ yazmasın: gelecek ekranın iskeleti.
export function Loading({ onRetry }: { onRetry: () => void }) {
  const block = (height: number, width: `${number}%` = '100%') => <View style={{ height, width, borderRadius: 16, backgroundColor: colors.track }} />;
  return (
    <View style={{ flex: 1, backgroundColor: colors.header }}>
      <View style={[s.sheet, s.content]}>
        <View aria-hidden style={{ gap: 14 }}>
          {block(28, '45%')}
          {block(132)}
          {block(76)}
          {block(20, '35%')}
          {block(64)}
          {block(64)}
        </View>
        <Text style={[s.muted, { textAlign: 'center' }]}>{t('Yükleniyor…')}</Text>
        <Button secondary title={t('Yeniden dene')} onPress={onRetry} />
      </View>
    </View>
  );
}

// Liste boşken ya da yüklenemeyince: simge, başlık, açıklama, varsa düğme.
export function Empty({ icon, title, text, children }: { icon: IconName; title?: string; text?: string; children?: React.ReactNode }) {
  return (
    <View style={[s.card, { alignItems: 'center', paddingVertical: 28, gap: 8 }]}>
      <IconTile name={icon} color={colors.accent} size={56} />
      {!!title && <Text style={s.title}>{title}</Text>}
      {!!text && <Text style={[s.muted, { textAlign: 'center' }]}>{text}</Text>}
      {children}
    </View>
  );
}

export const balanceColor = (cents: number) => (cents > 0 ? colors.plus : cents < 0 ? colors.minus : colors.muted);

export function Chip({ label, icon, selected, onPress }: { label: string; icon?: IconName; selected: boolean; onPress: () => void }) {
  return (
    // aria-pressed: web'de accessibilityState yok sayılır, ekran okuyucu seçili olanı söyleyemezdi.
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} {...{ 'aria-pressed': selected }} style={[s.chip, selected && s.chipOn]}>
      {icon && <Icon name={icon} size={17} color={selected ? '#fff' : colors.text2} />}
      <Text style={[s.chipText, selected && s.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

// Form alanının adı, başında simgesiyle.
export const Label = ({ icon, text }: { icon: IconName; text: string }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 4 }}>
    <Icon name={icon} size={17} color={colors.accent} />
    <Text style={[s.label, { flexShrink: 1 }]}>{text}</Text>
  </View>
);

// Yan yana seçenekler: biri açıkken ötekiler kapalı.
export function Segment<K extends string>({ items, value, onChange }: { items: [K, string][]; value: K; onChange: (k: K) => void }) {
  return (
    <View style={st.segment} accessibilityRole="tablist">
      {items.map(([k, label]) => (
        <Pressable key={k} onPress={() => onChange(k)} style={[st.segmentItem, value === k && { backgroundColor: colors.primary }]} accessibilityRole="tab" aria-selected={value === k}>
          <Text style={[st.segmentText, value === k && { color: '#fff' }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export const CheckBox = ({ on, size = 24 }: { on: boolean; size?: number }) => (
  <View style={{ width: size, height: size, borderRadius: 7, borderWidth: 2, borderColor: on ? colors.primary : colors.muted, backgroundColor: on ? colors.primary : colors.field, alignItems: 'center', justifyContent: 'center' }}>
    {on && <Icon name="check" size={size * 0.68} color="#fff" />}
  </View>
);

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <Pressable onPress={() => onChange(!checked)} accessibilityRole="checkbox" accessibilityState={{ checked }} aria-checked={checked} accessibilityLabel={label}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }, pressed && s.pressed]}>
      <CheckBox on={checked} />
      <Text style={{ flex: 1, fontSize: 15, color: colors.text2 }}>{label}</Text>
    </Pressable>
  );
}

// label: yalnız simge olan ya da kısa yazan düğmede ekran okuyucunun söyleyeceği ad.
export function Button({ title, label, icon, onPress, disabled, danger, secondary, small }:
  { title?: string; label?: string; icon?: IconName; onPress: () => void; disabled?: boolean; danger?: boolean; secondary?: boolean; small?: boolean }) {
  const color = secondary ? colors.accent : '#fff';
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [s.button, secondary && s.buttonSecondary, small && s.buttonSmall, danger && { backgroundColor: colors.danger },
        pressed && { opacity: 0.8 }, disabled && { opacity: 0.4 }]}>
      {icon && <Icon name={icon} size={small ? 17 : 19} color={color} />}
      {!!title && <Text style={[s.buttonText, { color }, small && { fontSize: 14 }]}>{title}</Text>}
    </Pressable>
  );
}

// Listede başka ekrana götüren ya da altındaki bölümü açan satır.
export function LinkRow({ icon, title, sub, color = colors.accent, open, border, onPress }:
  { icon: IconName; title: string; sub?: string; color?: string; open?: boolean; border?: boolean; onPress: () => void }) {
  return (
    <Pressable style={({ pressed }) => [s.tr, border && s.trBorder, pressed && s.pressed]} onPress={onPress} accessibilityRole="button" aria-expanded={open}>
      <IconTile name={icon} color={color} size={38} />
      <View style={{ flex: 1 }}>
        <Text style={s.trTitle}>{title}</Text>
        {!!sub && <Text style={s.trSub}>{sub}</Text>}
      </View>
      <Icon name={open ? 'down' : 'right'} size={18} color={colors.muted} />
    </Pressable>
  );
}

// Dil değişince uygulama baştan yüklenir: metinler açılışta seçilir.
export const LanguageButton = () => (
  <Button secondary small icon="globe" title={lang === 'en' ? 'Türkçe' : 'English'} onPress={() => {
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
        <Text style={[st.percent, { color }]}>{`%${b.percent}`}</Text>
      </View>
      <View style={{ height: 10, borderRadius: 5, backgroundColor: colors.track, overflow: 'hidden' }}>
        <View style={{ height: '100%', borderRadius: 5, width: `${Math.min(b.percent, 100)}%`, backgroundColor: color }} />
      </View>
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <Text style={s.trSub}>{`${formatCents(spent)} / ${formatCents(budget!)}`}</Text>
        <Text style={[s.trSub, { color, fontWeight: '600' }]}>{b.level === 'over' ? t('{0} aşıldı', formatCents(-b.left)) : t('{0} kaldı', formatCents(b.left))}</Text>
      </View>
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

const st = StyleSheet.create({
  percent: { fontSize: 13, fontWeight: '700' },
  segment: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 16, padding: 4, borderWidth: 1, borderColor: colors.line },
  segmentItem: { flex: 1, minHeight: 44, justifyContent: 'center', borderRadius: 12, alignItems: 'center' },
  segmentText: { fontSize: 14, fontWeight: '600', color: colors.text2 },
});

export const s = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26 }, // koyu başlığın altına oturan yaprak
  content: { padding: 16, paddingTop: 20, gap: 14, paddingBottom: 48, width: '100%', maxWidth: 760, alignSelf: 'center' },
  section: { fontSize: 18, fontWeight: '700', color: colors.text, letterSpacing: -0.2, marginTop: 10 },
  card: { backgroundColor: colors.card, borderRadius: 20, padding: 16, gap: 4, borderWidth: 1, borderColor: colors.line, boxShadow: '0 1px 2px rgba(6,40,40,0.05), 0 6px 20px rgba(6,40,40,0.06)' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  title: { fontSize: 16, fontWeight: '600', color: colors.text },
  muted: { fontSize: 13, color: colors.muted },
  input: { minWidth: 0, minHeight: 46, backgroundColor: colors.field, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.field, minHeight: 44 }, // 44: parmakla rahat basılan en küçük boy
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, color: colors.text, flexShrink: 1 },
  chipTextOn: { color: '#fff', fontWeight: '600' },
  button: { flexDirection: 'row', gap: 8, backgroundColor: colors.primary, borderRadius: 16, paddingVertical: 13, paddingHorizontal: 16, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  buttonSecondary: { backgroundColor: colors.soft },
  buttonSmall: { paddingVertical: 7, paddingHorizontal: 14, borderRadius: 13, minHeight: 44 },
  receipt: { width: '100%', aspectRatio: 3 / 4, borderRadius: 12, backgroundColor: colors.track },
  // Ekranlar arası ortak tasarım: renkli üst kart ve tablo satırları.
  hero: { backgroundColor: colors.hero1, borderRadius: 24, padding: 20, gap: 4, overflow: 'hidden', boxShadow: '0 10px 28px rgba(6,60,56,0.25)' },
  heroLabel: { color: '#ccfbf1', fontSize: 14, fontWeight: '600' },
  heroValue: { color: '#fff', fontSize: 36, fontWeight: '800', letterSpacing: -1 },
  heroStats: { flexDirection: 'row', marginTop: 14, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, paddingVertical: 12 },
  heroStat: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  heroStatLabel: { color: '#fff', fontSize: 12 },
  heroStatValue: { color: '#fff', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  heroDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.2)' },
  table: { padding: 0, gap: 0, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48 },
  trBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  pressed: { backgroundColor: colors.pressed },
  trTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
  trSub: { fontSize: 12.5, color: colors.muted, marginTop: 2 },
  trAmount: { fontSize: 15, fontWeight: '700', color: colors.text },
  label: { fontSize: 13, fontWeight: '600', color: colors.text2 },
});

// Metin paylaş: telefonda sistem paylaşım penceresi; web'de tarayıcı destekliyorsa o, yoksa WhatsApp Web.
export function shareText(message: string) {
  if (Platform.OS !== 'web') return Share.share({ message }).catch(() => {});
  if (navigator.share) return navigator.share({ text: message }).catch(() => {});
  window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
}
