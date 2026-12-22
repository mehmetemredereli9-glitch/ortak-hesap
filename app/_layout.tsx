import { useEffect } from 'react';
import { Platform, Pressable, Text } from 'react-native';
import { ErrorBoundary as DefaultBoundary, Stack, router, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { colors } from '../src/ui';
import { reportError, watchErrors } from '../src/errors';

// Web: sayfa dili Türkçe; yoksa tarayıcı büyük harfe çevirirken "kişi"yi "KIŞI" yapar, ekran okuyucu da yanlış okur.
if (Platform.OS === 'web') {
  document.documentElement.lang = 'tr';
  // Örnek yazılar doldurulmuş alan sanılmasın: bazı tarayıcılarda siyah görünüyordu.
  document.head.appendChild(document.createElement('style')).textContent = `::placeholder { color: ${colors.muted}; opacity: 1; }`;
  // Site internet yokken de açılsın (public/sw.js). Geliştirmede eski paketi göstermesin diye yalnız yayında.
  if (process.env.NODE_ENV === 'production') navigator.serviceWorker?.register('/sw.js').catch(() => {});
}

// Bir ekran çökerse beyaz sayfa yerine hata ve "yeniden dene" gösterilir.
export function ErrorBoundary(props: ErrorBoundaryProps) {
  useEffect(() => reportError(props.error), [props.error]);
  return <DefaultBoundary {...props} />;
}
watchErrors();

const HeaderLink = ({ label, to }: { label: string; to: '/stats' | '/groups' }) => (
  <Pressable onPress={() => router.push(to)} accessibilityRole="button" accessibilityLabel={label} hitSlop={10} style={{ paddingHorizontal: 12 }}>
    <Text style={{ color: colors.primary, fontSize: 16, fontWeight: '600' }}>{label}</Text>
  </Pressable>
);

export default function Layout() {
  return (<>
    <StatusBar style="dark" />
    <Stack screenOptions={{ headerTintColor: colors.primary }}>
      <Stack.Screen name="index" options={{
        title: 'Ortak Hesap',
        headerLeft: () => <HeaderLink label="👥 Gruplar" to="/groups" />,
        headerRight: () => <HeaderLink label="📊 İstatistik" to="/stats" />,
      }} />
      <Stack.Screen name="login" options={{ title: 'Ortak Hesap' }} />
      <Stack.Screen name="reset" options={{ title: 'Şifre sıfırlama' }} />
      <Stack.Screen name="privacy" options={{ title: 'Gizlilik' }} />
      <Stack.Screen name="groups" options={{ title: 'Gruplar' }} />
      <Stack.Screen name="add" options={{ title: 'Yeni harcama', presentation: 'modal' }} />
      <Stack.Screen name="pay" options={{ title: 'Ödeme kaydet', presentation: 'modal' }} />
      <Stack.Screen name="stats" options={{ title: 'İstatistik' }} />
      <Stack.Screen name="activity" options={{ title: 'Değişiklik geçmişi' }} />
      <Stack.Screen name="person/[id]" options={{ title: 'Kişi' }} />
      <Stack.Screen name="expense/[id]" options={{ title: 'Harcama' }} />
    </Stack>
  </>);
}
