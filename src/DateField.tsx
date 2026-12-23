import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, View } from 'react-native';
import { MAX_DAYS_BACK, dayInRange, dayKey, shiftDay } from './domain/date';
import { Button, dayLabel, s } from './ui';
import { t, locale } from './i18n';

const noon = (day: string) => new Date(`${day}T12:00:00`);

// Telefon uygulaması: oklarla gün gün, ortadaki düğmeyle takvimden. Web karşılığı DateField.web.tsx.
export function DateField({ day, onChange }: { day: string; onChange: (day: string) => void }) {
  const [prev, next] = [shiftDay(day, -1), shiftDay(day, 1)];
  const now = new Date();
  const today = dayKey(now);
  const options = {
    value: noon(day), minimumDate: noon(shiftDay(today, -MAX_DAYS_BACK)), maximumDate: noon(today),
    onValueChange: (_: unknown, d: Date) => onChange(dayKey(d)),
  };
  return (
    <View style={s.row}>
      <Button small secondary icon="left" label={t('Önceki gün')} onPress={() => onChange(prev)} disabled={!dayInRange(prev, now)} />
      {Platform.OS === 'ios'
        ? <DateTimePicker mode="date" display="compact" locale={locale} {...options} />
        : <View style={{ flex: 1 }}><Button small secondary icon="calendar" title={`${dayLabel(`${day}T12:00:00`)}`} onPress={() => DateTimePickerAndroid.open({ mode: 'date', ...options })} /></View>}
      <Button small secondary icon="right" label={t('Sonraki gün')} onPress={() => onChange(next)} disabled={next > today} />
    </View>
  );
}
