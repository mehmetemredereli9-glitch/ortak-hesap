import { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { demoLogin, discardWaiting, forgotPassword, groups, login, loginHint, register, setGroup, waitingOnDevice } from '../src/api';
import { Screen } from '../src/Screen';
import { Button, Check, colors, confirm, notify, s } from '../src/ui';

export default function Login() {
  const [isRegister, setIsRegister] = useState(!!loginHint.register);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [shared, setShared] = useState(false);
  const [waiting, setWaiting] = useState(waitingOnDevice);

  // Kayıtlı olsun olmasın aynı mesaj: sunucu da e-postanın kayıtlı olup olmadığını söylemez.
  const sendReset = async () => {
    setBusy(true);
    try {
      await forgotPassword(email);
      notify('E-postanı kontrol et', 'Bu e-posta kayıtlıysa şifre sıfırlama bağlantısı gönderildi. Bağlantı 30 dakika geçerli. Gelmediyse istenmeyen (spam) klasörüne bak; günde en çok 5 kez istenebilir.');
      setForgot(false);
    } catch (e) {
      notify('Gönderilemedi', (e as Error).message);
    }
    setBusy(false);
  };

  const submit = async () => {
    if (isRegister && password.length < 8) return notify('Şifre en az 8 karakter olmalı');
    setBusy(true);
    try {
      if (isRegister) await register(email, password, name, shared);
      else await login(email, password, shared);
      router.replace('/groups');
    } catch (e) {
      notify(isRegister ? 'Kayıt olunamadı' : 'Giriş yapılamadı', (e as Error).message);
      setBusy(false);
    }
  };

  // Form doldurmadan dene: kişiye özel geçici demo hesabıyla girip doğrudan örnek verili gruba açılır.
  const demo = async () => {
    setBusy(true);
    try {
      await demoLogin();
      const [first] = await groups();
      if (first) setGroup(first.id);
      router.replace(first ? '/' : '/groups');
    } catch (e) {
      notify('Demo açılamadı', (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Screen contentContainerStyle={{ paddingTop: 32 }}>
      <View style={st.brand}>
        <View style={st.logo}><Text style={st.logoText}>₺</Text></View>
        <Text style={st.appName}>Ortak Hesap</Text>
        <Text style={[s.muted, { textAlign: 'center' }]}>Ev arkadaşları ve gruplar için ortak harcama takibi</Text>
      </View>

      {loginHint.reason && <View style={s.card} accessibilityRole="alert"><Text style={s.trTitle}>{loginHint.reason}</Text></View>}

      {waiting > 0 && (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={s.trTitle}>{`⏳ Bu cihazda gönderilmemiş ${waiting} kayıt var`}</Text>
          <Text style={s.trSub}>İnternetsiz eklenmişti; ekleyen kişi giriş yapınca kendiliğinden gönderilir.</Text>
          <Button small secondary title="Bu kayıtları sil" onPress={() => confirm('Kayıtlar silinsin mi?', 'Sunucuya hiç gönderilmediler; silinirse geri gelmezler.', 'Sil', () => { discardWaiting(); setWaiting(0); }, true)} />
        </View>
      )}

      {!forgot && (
        <View style={[s.card, { gap: 8 }]}>
          <Button title={busy ? 'Bekleyin…' : '▶ Demo olarak dene'} onPress={demo} disabled={busy} />
          <Text style={[s.trSub, { textAlign: 'center' }]}>Kayıt gerekmez. Sana özel örnek hesap açılır, 24 saat sonra silinir.</Text>
        </View>
      )}

      {forgot ? (
        <View style={[s.card, { gap: 10, padding: 18 }]}>
          <Text style={st.formTitle} accessibilityRole="header">Şifremi unuttum</Text>
          <Text style={s.muted}>E-postanı yaz; şifreni yenilemen için bir bağlantı gönderelim.</Text>
          <Text style={s.label}>E-posta</Text>
          <TextInput style={s.input} placeholder="ornek@eposta.com" accessibilityLabel="E-posta" value={email} onChangeText={setEmail} autoCapitalize="none"
            keyboardType="email-address" autoComplete="email" onSubmitEditing={sendReset} />
          <View style={{ marginTop: 6 }}>
            <Button title={busy ? 'Bekleyin…' : 'Sıfırlama bağlantısı gönder'} onPress={sendReset} disabled={busy || !email.trim()} />
          </View>
          <Button secondary title="Girişe dön" onPress={() => setForgot(false)} />
        </View>
      ) : (<>
      <View style={[s.card, { gap: 10, padding: 18 }]}>
        <Text style={st.formTitle} accessibilityRole="header">{isRegister ? 'Hesap oluştur' : 'Giriş yap'}</Text>
        {isRegister && (
          <>
            <Text style={s.label}>Adınız</Text>
            <TextInput style={s.input} placeholder="Grupta görünür" accessibilityLabel="Adınız" maxLength={50} value={name} onChangeText={setName} autoComplete="name" />
          </>
        )}
        <Text style={s.label}>E-posta</Text>
        <TextInput style={s.input} placeholder="ornek@eposta.com" accessibilityLabel="E-posta" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
        <Text style={s.label}>Şifre</Text>
        <TextInput style={s.input} placeholder="En az 8 karakter" accessibilityLabel="Şifre" value={password} onChangeText={setPassword} secureTextEntry
          autoComplete={isRegister ? 'new-password' : 'current-password'} onSubmitEditing={submit} />
        {Platform.OS === 'web' && (
          <>
            <Check label="Bu ortak bir cihaz" checked={shared} onChange={setShared} />
            {shared && <Text style={[s.trSub, { marginTop: 0 }]}>Sekmeyi kapatınca bilgiler bu cihazdan silinir, oturum en geç 12 saatte biter. İnternetsiz kayıt yapılamaz.</Text>}
          </>
        )}
        <View style={{ marginTop: 6 }}>
          <Button title={busy ? 'Bekleyin…' : isRegister ? 'Kayıt ol' : 'Giriş yap'} onPress={submit}
            disabled={busy || !email.trim() || !password || (isRegister && !name.trim())} />
        </View>
        {!isRegister && <Button secondary title="Şifremi unuttum" onPress={() => setForgot(true)} />}
      </View>
      <Button secondary title={isRegister ? 'Hesabım var, giriş yap' : 'Hesabım yok, kayıt ol'} onPress={() => setIsRegister(!isRegister)} />
      </>)}
      <Text style={[s.trSub, { textAlign: 'center' }]}>Hangi bilgilerin neden saklandığını gizlilik sayfasında okuyabilirsin.</Text>
      <Button secondary title="Gizlilik" onPress={() => router.push('/privacy')} />
    </Screen>
  );
}

const st = StyleSheet.create({
  brand: { alignItems: 'center', gap: 6, marginBottom: 8 },
  logo: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  logoText: { color: '#fff', fontSize: 32, fontWeight: '800' },
  appName: { fontSize: 26, fontWeight: '800', color: '#111827', marginTop: 4 },
  formTitle: { fontSize: 20, fontWeight: '700', color: '#111827' },
});
