import { Stack } from 'expo-router';
import { colors } from '../src/ui';

// Bir ekran çökerse beyaz sayfa yerine hata ve "yeniden dene" gösterilir.
export { ErrorBoundary } from 'expo-router';

export default function Layout() {
  return (
    <Stack screenOptions={{ headerTintColor: colors.primary }}>
      <Stack.Screen name="index" options={{ title: 'Ortak Hesap' }} />
      <Stack.Screen name="add" options={{ title: 'Yeni harcama', presentation: 'modal' }} />
      <Stack.Screen name="person/[id]" options={{ title: 'Kişi' }} />
      <Stack.Screen name="expense/[id]" options={{ title: 'Harcama' }} />
    </Stack>
  );
}
