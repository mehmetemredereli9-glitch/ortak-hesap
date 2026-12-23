import { useEffect } from 'react';
import { Platform, Pressable, Text } from 'react-native';
import { ErrorBoundary as DefaultBoundary, Stack, router, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { colors } from '../src/ui';
import { reportError, watchErrors } from '../src/errors';
import { lang, t } from '../src/i18n';

// Web: sayfa dili yazılır; yoksa tarayıcı büyük harfe çevirirken "kişi"yi "KIŞI" yapar, ekran okuyucu da yanlış okur.
if (Platform.OS === 'web') {
  document.documentElement.lang = lang;
  // Örnek yazılar doldurulmuş alan sanılmasın: bazı tarayıcılarda siyah görünüyordu.
  document.head.appendChild(document.createElement('style')).textContent = `::placeholder { color: ${colors.muted} !important; opacity: 1; }`;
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
    <Text style={{ color: colors.dark, fontSize: 16, fontWeight: '600' }}>{label}</Text>
  </Pressable>
);

export default function Layout() {
  return (<>
    <StatusBar style="dark" />
    <Stack screenOptions={{ headerTintColor: colors.dark, headerStyle: { backgroundColor: colors.tint }, headerShadowVisible: false }}>
      <Stack.Screen name="index" options={{
        title: 'Ortak Hesap',
        headerLeft: () => <HeaderLink label={t('👥 Gruplar')} to="/groups" />,
        headerRight: () => <HeaderLink label={t('📊 İstatistik')} to="/stats" />,
      }} />
      <Stack.Screen name="login" options={{ title: 'Ortak Hesap' }} />
      <Stack.Screen name="verify" options={{ title: t('E-posta doğrulama') }} />
      <Stack.Screen name="reset" options={{ title: t('Şifre sıfırlama') }} />
      <Stack.Screen name="privacy" options={{ title: t('Gizlilik') }} />
      <Stack.Screen name="groups" options={{ title: t('Gruplar') }} />
      <Stack.Screen name="add" options={{ title: t('Yeni harcama'), presentation: 'modal' }} />
      <Stack.Screen name="pay" options={{ title: t('Ödeme kaydet'), presentation: 'modal' }} />
      <Stack.Screen name="stats" options={{ title: t('İstatistik') }} />
      <Stack.Screen name="activity" options={{ title: t('Değişiklik geçmişi') }} />
      <Stack.Screen name="person/[id]" options={{ title: t('Kişi') }} />
      <Stack.Screen name="expense/[id]" options={{ title: t('Harcama') }} />
    </Stack>
  </>);
}
