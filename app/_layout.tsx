import { useEffect } from 'react';
import { Platform, Pressable } from 'react-native';
import { ErrorBoundary as DefaultBoundary, Stack, router, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Dialogs } from '../src/Dialogs';
import { Icon } from '../src/Icon';
import { colors } from '../src/ui';
import { reportError, watchErrors } from '../src/errors';
import { lang, t } from '../src/i18n';

// Web: sayfa dili yazılır; yoksa tarayıcı büyük harfe çevirirken "kişi"yi "KIŞI" yapar, ekran okuyucu da yanlış okur.
if (Platform.OS === 'web') {
  document.documentElement.lang = lang;
  // Site internet yokken de açılsın (public/sw.js). Geliştirmede eski paketi göstermesin diye yalnız yayında.
  if (process.env.NODE_ENV === 'production') navigator.serviceWorker?.register('/sw.js').catch(() => {});
}

// Bir ekran çökerse beyaz sayfa yerine hata ve "yeniden dene" gösterilir.
export function ErrorBoundary(props: ErrorBoundaryProps) {
  useEffect(() => reportError(props.error), [props.error]);
  return <DefaultBoundary {...props} />;
}
watchErrors();

// Web'de hazır geri düğmesi ekran okuyucuya İngilizce söyler; telefonda sistemin kendi düğmesi kalır.
const webBack = Platform.OS === 'web' ? {
  headerLeft: ({ canGoBack }: { canGoBack?: boolean }) => canGoBack ? (
    <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('Geri')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="left" size={22} color="#fff" />
    </Pressable>
  ) : null,
} : {};

export default function Layout() {
  return (<>
    <StatusBar style="light" />
    <Stack screenOptions={{ headerTintColor: '#fff', headerStyle: { backgroundColor: colors.header }, headerShadowVisible: false, contentStyle: { backgroundColor: colors.header }, ...webBack }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false, title: t('Ana Sayfa') }} />
      <Stack.Screen name="login" options={{ title: 'Ortak Hesap' }} />
      <Stack.Screen name="verify" options={{ title: t('E-posta doğrulama') }} />
      <Stack.Screen name="reset" options={{ title: t('Şifre sıfırlama') }} />
      <Stack.Screen name="privacy" options={{ title: t('Gizlilik') }} />
      <Stack.Screen name="status" options={{ title: t('Sistem durumu') }} />
      <Stack.Screen name="add" options={{ title: t('Yeni harcama'), presentation: 'modal' }} />
      <Stack.Screen name="pay" options={{ title: t('Ödeme kaydet'), presentation: 'modal' }} />
      <Stack.Screen name="settle" options={{ title: t('Hesaplaşma') }} />
      <Stack.Screen name="sync" options={{ title: t('Eşitleme durumu') }} />
      <Stack.Screen name="activity" options={{ title: t('Değişiklik geçmişi') }} />
      <Stack.Screen name="person/[id]" options={{ title: t('Kişi') }} />
      <Stack.Screen name="expense/[id]" options={{ title: t('Harcama') }} />
    </Stack>
    <Dialogs />
  </>);
}
