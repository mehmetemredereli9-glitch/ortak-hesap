import { useState } from 'react';
import { ScrollView, Text, TextInput } from 'react-native';
import { router } from 'expo-router';
import { demoLogin, groups, login, register, setGroup } from '../src/api';
import { Button, notify, s } from '../src/ui';

export default function Login() {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (isRegister && password.length < 8) return notify('Şifre en az 8 karakter olmalı');
    setBusy(true);
    try {
      if (isRegister) await register(email, password, name);
      else await login(email, password);
      router.replace('/groups');
    } catch (e) {
      notify(isRegister ? 'Kayıt olunamadı' : 'Giriş yapılamadı', (e as Error).message);
      setBusy(false);
    }
  };

  // Form doldurmadan dene: ortak demo hesabıyla girip doğrudan örnek verili gruba açılır.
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
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      {__DEV__ && (
        <>
          <Button title={busy ? 'Bekleyin…' : '▶ Demo olarak dene'} onPress={demo} disabled={busy} />
          <Text style={s.muted}>Ortak deneme hesabı, örnek harcamalarla. Gerçek veri girmeyin.</Text>
        </>
      )}
      <Text style={s.section}>{isRegister ? 'Kayıt ol' : 'Giriş yap'}</Text>
      {isRegister && <TextInput style={s.input} placeholder="Adınız (grupta görünür)" value={name} onChangeText={setName} autoComplete="name" />}
      <TextInput style={s.input} placeholder="E-posta" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <TextInput style={s.input} placeholder="Şifre (en az 8 karakter)" value={password} onChangeText={setPassword} secureTextEntry
        autoComplete={isRegister ? 'new-password' : 'current-password'} onSubmitEditing={submit} />
      <Button title={busy ? 'Bekleyin…' : isRegister ? 'Kayıt ol' : 'Giriş yap'} onPress={submit}
        disabled={busy || !email.trim() || !password || (isRegister && !name.trim())} />
      <Button title={isRegister ? 'Hesabım var, giriş yap' : 'Hesabım yok, kayıt ol'} onPress={() => setIsRegister(!isRegister)} />
    </ScrollView>
  );
}
