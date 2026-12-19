import { StyleSheet, Text, View } from 'react-native';
import { dayInRange, dayKey, shiftDay } from './domain/date';
import { Button, dayLabel, s } from './ui';

// Telefon uygulaması: gün gün ileri geri. Web karşılığı (tarayıcının takvimi) DateField.web.tsx.
// shortcut: uzak tarihe çok dokunuş gerekir; gerekirse yerel takvim modülü eklenir (yeni uygulama derlemesi ister).
export function DateField({ day, onChange }: { day: string; onChange: (day: string) => void }) {
  const [prev, next] = [shiftDay(day, -1), shiftDay(day, 1)];
  const now = new Date();
  return (
    <View style={s.row}>
      <Button small secondary title="‹ Önceki" onPress={() => onChange(prev)} disabled={!dayInRange(prev, now)} />
      <Text style={[s.trTitle, st.label]}>{dayLabel(`${day}T12:00:00`)}</Text>
      <Button small secondary title="Sonraki ›" onPress={() => onChange(next)} disabled={next > dayKey(now)} />
    </View>
  );
}

const st = StyleSheet.create({ label: { flex: 1, textAlign: 'center' } });
