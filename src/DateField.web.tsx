import { MAX_DAYS_BACK, dayKey, shiftDay } from './domain/date';
import { colors } from './ui';
import { t } from './i18n';

// Web: tarayıcının kendi takvimi (iPhone ve Android'de yerel tarih seçici açılır).
export function DateField({ day, onChange }: { day: string; onChange: (day: string) => void }) {
  const today = dayKey(new Date());
  return (
    <input type="date" aria-label={t('Tarih')} value={day} max={today} min={shiftDay(today, -MAX_DAYS_BACK)}
      onChange={(e) => e.target.value && onChange(e.target.value)}
      style={{ font: 'inherit', fontFamily: 'system-ui, sans-serif', fontSize: 16, padding: '10px 12px', borderRadius: 14, border: `1px solid ${colors.border}`, background: colors.field, color: colors.text, boxSizing: 'border-box', width: '100%', minHeight: 44, WebkitAppearance: 'none' }} />
  );
}
