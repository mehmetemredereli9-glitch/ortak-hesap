import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { createGroup, groups as fetchGroups, joinGroup, logout, me, session, setGroup, type GroupInfo } from '../src/api';
import { Button, notify, s } from '../src/ui';

export default function Groups() {
  const [list, setList] = useState<GroupInfo[]>([]);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  useFocusEffect(useCallback(() => {
    if (!session.token) return;
    fetchGroups().then(setList).catch((e: Error) => notify('Gruplar alınamadı', e.message));
    me().then((u) => setEmail(u.email)).catch(() => {});
  }, []));

  if (!session.token) return <Redirect href="/login" />;

  const open = (g: GroupInfo) => {
    setGroup(g.id);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const run = async (action: () => Promise<GroupInfo>, fail: string) => {
    try {
      open(await action());
    } catch (e) {
      notify(fail, (e as Error).message);
    }
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      {list.length > 0 && <Text style={s.section}>Gruplarım</Text>}
      {list.map((g) => (
        <Pressable key={g.id} style={s.card} onPress={() => open(g)} accessibilityRole="button">
          <Text style={s.title}>{g.id === session.groupId ? `✓ ${g.name}` : g.name}</Text>
        </Pressable>
      ))}

      <Text style={s.section}>Yeni grup</Text>
      <View style={s.row}>
        <TextInput style={[s.input, { flex: 1 }]} placeholder="Grup adı (ör. Ev)" value={name} onChangeText={setName} />
        <Button title="Oluştur" onPress={() => run(() => createGroup(name), 'Grup oluşturulamadı')} disabled={!name.trim()} />
      </View>

      <Text style={s.section}>Davet koduyla katıl</Text>
      <View style={s.row}>
        <TextInput style={[s.input, { flex: 1 }]} placeholder="Davet kodu" value={code} onChangeText={setCode} autoCapitalize="characters" />
        <Button title="Katıl" onPress={() => run(() => joinGroup(code), 'Katılınamadı')} disabled={!code.trim()} />
      </View>

      <Text style={s.muted}>{email ? `Giriş: ${email}` : ''}</Text>
      <Button title="Çıkış yap" danger onPress={logout} />
    </ScrollView>
  );
}
