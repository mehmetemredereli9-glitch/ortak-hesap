import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { resetPassword } from '../src/api';
import { Screen } from '../src/Screen';
import { Button, notify, s, colors } from '../src/ui';
import { t } from '../src/i18n';

// E-postadaki bağlantı buraya açılır: /reset?token=...
export default function ResetPassword() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (password.length < 8) return notify(t('Şifre en az 8 karakter olmalı'));
    if (password !== again) return notify(t('Şifreler aynı değil'));
    setBusy(true);
    try {
      await resetPassword(token ?? '', password);
      notify(t('Şifren yenilendi'), t('Yeni şifrenle giriş yapabilirsin. Açık olan diğer oturumlar kapatıldı.'));
      router.replace('/login');
    } catch (e) {
      notify(t('Şifre yenilenemedi'), (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Screen contentContainerStyle={{ paddingTop: 32 }}>
      <View style={[s.card, { gap: 10, padding: 18 }]}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text }}>{t('Yeni şifre belirle')}</Text>
        {!token ? (
          <Text style={s.muted}>{t('Bağlantı eksik. E-postadaki bağlantıyı yeniden aç ya da yeniden şifre sıfırlama iste.')}</Text>
        ) : (
          <>
            <Text style={s.label}>{t('Yeni şifre')}</Text>
            <TextInput style={s.input} placeholder={t('En az 8 karakter')} accessibilityLabel={t('Yeni şifre')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
            <Text style={s.label}>{t('Yeni şifre (tekrar)')}</Text>
            <TextInput style={s.input} accessibilityLabel={t('Yeni şifre (tekrar)')} value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" onSubmitEditing={submit} />
            <View style={{ marginTop: 6 }}>
              <Button title={busy ? t('Bekleyin…') : t('Şifreyi yenile')} onPress={submit} disabled={busy || !password || !again} />
            </View>
          </>
        )}
        <Button secondary title={t('Girişe dön')} onPress={() => router.replace('/login')} />
      </View>
    </Screen>
  );
}
