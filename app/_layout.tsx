import { Pressable, Text } from 'react-native';
import { Stack, router } from 'expo-router';
import { colors } from '../src/ui';

// Bir ekran çökerse beyaz sayfa yerine hata ve "yeniden dene" gösterilir.
export { ErrorBoundary } from 'expo-router';

const StatsButton = () => (
  <Pressable onPress={() => router.push('/stats')} accessibilityRole="button" accessibilityLabel="İstatistik" hitSlop={10} style={{ paddingHorizontal: 12 }}>
    <Text style={{ color: colors.primary, fontSize: 16, fontWeight: '600' }}>📊 İstatistik</Text>
  </Pressable>
);

export default function Layout() {
  return (
    <Stack screenOptions={{ headerTintColor: colors.primary }}>
      <Stack.Screen name="index" options={{ title: 'Ortak Hesap', headerRight: StatsButton }} />
      <Stack.Screen name="add" options={{ title: 'Yeni harcama', presentation: 'modal' }} />
      <Stack.Screen name="stats" options={{ title: 'İstatistik' }} />
      <Stack.Screen name="person/[id]" options={{ title: 'Kişi' }} />
      <Stack.Screen name="expense/[id]" options={{ title: 'Harcama' }} />
    </Stack>
  );
}
