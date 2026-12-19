import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { resetPassword } from '../src/api';
import { Button, notify, s } from '../src/ui';

// E-postadaki bağlantı buraya açılır: /reset?token=...
export default function ResetPassword() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (password.length < 8) return notify('Şifre en az 8 karakter olmalı');
    if (password !== again) return notify('Şifreler aynı değil');
    setBusy(true);
    try {
      await resetPassword(token ?? '', password);
      notify('Şifren yenilendi', 'Yeni şifrenle giriş yapabilirsin. Açık olan diğer oturumlar kapatıldı.');
      router.replace('/login');
    } catch (e) {
      notify('Şifre yenilenemedi', (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={[s.content, { paddingTop: 32 }]} keyboardShouldPersistTaps="handled">
      <View style={[s.card, { gap: 10, padding: 18 }]}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: '#111827' }}>Yeni şifre belirle</Text>
        {!token ? (
          <Text style={s.muted}>Bağlantı eksik. E-postadaki bağlantıyı yeniden aç ya da yeniden şifre sıfırlama iste.</Text>
        ) : (
          <>
            <Text style={s.label}>Yeni şifre</Text>
            <TextInput style={s.input} placeholder="En az 8 karakter" accessibilityLabel="Yeni şifre" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
            <Text style={s.label}>Yeni şifre (tekrar)</Text>
            <TextInput style={s.input} accessibilityLabel="Yeni şifre (tekrar)" value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" onSubmitEditing={submit} />
            <View style={{ marginTop: 6 }}>
              <Button title={busy ? 'Bekleyin…' : 'Şifreyi yenile'} onPress={submit} disabled={busy || !password || !again} />
            </View>
          </>
        )}
        <Button secondary title="Girişe dön" onPress={() => router.replace('/login')} />
      </View>
    </ScrollView>
  );
}
