import { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { demoLogin, discardWaiting, forgotPassword, groups, login, loginHint, register, setGroup, waitingOnDevice } from '../src/api';
import { Screen } from '../src/Screen';
import { LanguageButton, Button, Check, colors, confirm, notify, s } from '../src/ui';
import { t } from '../src/i18n';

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
      notify(t('E-postanı kontrol et'), t('Bu e-posta kayıtlıysa şifre sıfırlama bağlantısı gönderildi. Bağlantı 30 dakika geçerli. Gelmediyse istenmeyen (spam) klasörüne bak; günde en çok 5 kez istenebilir.'));
      setForgot(false);
    } catch (e) {
      notify(t('Gönderilemedi'), (e as Error).message);
    }
    setBusy(false);
  };

  const submit = async () => {
    if (isRegister && password.length < 8) return notify(t('Şifre en az 8 karakter olmalı'));
    setBusy(true);
    try {
      if (isRegister) await register(email, password, name, shared);
      else await login(email, password, shared);
      router.replace('/groups');
    } catch (e) {
      notify(isRegister ? t('Kayıt olunamadı') : t('Giriş yapılamadı'), (e as Error).message);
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
      notify(t('Demo açılamadı'), (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Screen contentContainerStyle={{ paddingTop: 32 }}>
      <View style={st.brand}>
        <View style={st.logo}><Text style={st.logoText}>₺</Text></View>
        <Text style={st.appName}>Ortak Hesap</Text>
        <Text style={[s.muted, { textAlign: 'center' }]}>{t('Ev arkadaşları ve gruplar için ortak harcama takibi')}</Text>
      </View>

      {loginHint.reason && <View style={s.card} accessibilityRole="alert"><Text style={s.trTitle}>{loginHint.reason}</Text></View>}

      {waiting > 0 && (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={s.trTitle}>{t('Bu cihazda gönderilmemiş {0} kayıt var', waiting)}</Text>
          <Text style={s.trSub}>{t('İnternetsiz eklenmişti; ekleyen kişi giriş yapınca kendiliğinden gönderilir.')}</Text>
          <Button small secondary title={t('Bu kayıtları sil')} onPress={() => confirm(t('Kayıtlar silinsin mi?'), t('Sunucuya hiç gönderilmediler; silinirse geri gelmezler.'), t('Sil'), () => { discardWaiting(); setWaiting(0); }, true)} />
        </View>
      )}

      {!forgot && (
        <View style={[s.card, { gap: 8 }]}>
          <Button icon="play" title={busy ? t('Bekleyin…') : t('Demo olarak dene')} onPress={demo} disabled={busy} />
          <Text style={[s.trSub, { textAlign: 'center' }]}>{t('Kayıt gerekmez. Sana özel örnek hesap açılır, en erken 24 saat sonra silinir.')}</Text>
        </View>
      )}

      {forgot ? (
        <View style={[s.card, { gap: 10, padding: 18 }]}>
          <Text style={st.formTitle} accessibilityRole="header">{t('Şifremi unuttum')}</Text>
          <Text style={s.muted}>{t('E-postanı yaz; şifreni yenilemen için bir bağlantı gönderelim.')}</Text>
          <Text style={s.label}>{t('E-posta')}</Text>
          <TextInput style={s.input} placeholder="ornek@eposta.com" accessibilityLabel={t('E-posta')} value={email} onChangeText={setEmail} autoCapitalize="none"
            keyboardType="email-address" autoComplete="email" onSubmitEditing={sendReset} />
          <View style={{ marginTop: 6 }}>
            <Button title={busy ? t('Bekleyin…') : t('Sıfırlama bağlantısı gönder')} onPress={sendReset} disabled={busy || !email.trim()} />
          </View>
          <Button secondary title={t('Girişe dön')} onPress={() => setForgot(false)} />
        </View>
      ) : (<>
      <View style={[s.card, { gap: 10, padding: 18 }]}>
        <Text style={st.formTitle} accessibilityRole="header">{isRegister ? t('Hesap oluştur') : t('Giriş yap')}</Text>
        {isRegister && (
          <>
            <Text style={s.label}>{t('Adınız')}</Text>
            <TextInput style={s.input} placeholder={t('Grupta görünür')} accessibilityLabel={t('Adınız')} maxLength={50} value={name} onChangeText={setName} autoComplete="name" />
          </>
        )}
        <Text style={s.label}>{t('E-posta')}</Text>
        <TextInput style={s.input} placeholder="ornek@eposta.com" accessibilityLabel={t('E-posta')} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
        <Text style={s.label}>{t('Şifre')}</Text>
        <TextInput style={s.input} placeholder={t('En az 8 karakter')} accessibilityLabel={t('Şifre')} value={password} onChangeText={setPassword} secureTextEntry
          autoComplete={isRegister ? 'new-password' : 'current-password'} onSubmitEditing={submit} />
        {Platform.OS === 'web' && (
          <>
            <Check label={t('Bu ortak bir cihaz')} checked={shared} onChange={setShared} />
            {shared && <Text style={[s.trSub, { marginTop: 0 }]}>{t('Sekmeyi kapatınca bilgiler bu cihazdan silinir, oturum en geç 12 saatte biter. İnternetsiz kayıt yapılamaz.')}</Text>}
          </>
        )}
        <View style={{ marginTop: 6 }}>
          <Button title={busy ? t('Bekleyin…') : isRegister ? t('Kayıt ol') : t('Giriş yap')} onPress={submit}
            disabled={busy || !email.trim() || !password || (isRegister && !name.trim())} />
        </View>
        {!isRegister && <Button secondary title={t('Şifremi unuttum')} onPress={() => setForgot(true)} />}
      </View>
      <Button secondary title={isRegister ? t('Hesabım var, giriş yap') : t('Hesabım yok, kayıt ol')} onPress={() => setIsRegister(!isRegister)} />
      </>)}
      <Text style={[s.trSub, { textAlign: 'center' }]}>{t('Hangi bilgilerin neden saklandığını gizlilik sayfasında okuyabilirsin.')}</Text>
      <Button secondary title={t('Gizlilik')} onPress={() => router.push('/privacy')} />
      <LanguageButton />
    </Screen>
  );
}

const st = StyleSheet.create({
  brand: { alignItems: 'center', gap: 6, marginBottom: 8 },
  logo: { width: 76, height: 76, borderRadius: 24, backgroundColor: colors.primary, boxShadow: '0 10px 24px rgba(11,79,74,0.3)', alignItems: 'center', justifyContent: 'center' },
  logoText: { color: '#fff', fontSize: 38, fontWeight: '800' },
  appName: { fontSize: 30, fontWeight: '800', color: colors.text, letterSpacing: -0.5, marginTop: 8 },
  formTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
});
