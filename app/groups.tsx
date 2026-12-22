import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ApiError, changeEmail, changePassword, createGroup, deleteAccount, endSession, sessions, type DeviceSession, groups as fetchGroups, isDemo, joinGroup, joinPeople, logout, me, pendingCount, saveInvite, savedInvite, session, setGroup, type GroupInfo } from '../src/api';
import { disablePush, enablePush, pushState, type PushState } from '../src/push';
import type { Person } from '../src/domain/settle';
import { Screen } from '../src/Screen';
import { Avatar, Button, Check, colors, confirm, dayLabel, notify, s, timeOf } from '../src/ui';

export default function Groups() {
  const [list, setList] = useState<GroupInfo[]>([]);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const { code: linkCode } = useLocalSearchParams<{ code?: string }>(); // davet bağlantısı
  const [code, setCode] = useState(() => linkCode ?? savedInvite() ?? '');
  const [busy, setBusy] = useState(false); // iki kez basınca iki grup açılmasın
  const [candidates, setCandidates] = useState<Person[]>([]); // "Hangisi sensin?"
  useEffect(() => {
    if (session.token) saveInvite(null); // alana yazıldı, bir daha gerekmez
    else if (linkCode) saveInvite(linkCode);
  }, [linkCode]);

  useFocusEffect(useCallback(() => {
    if (!session.token) return;
    fetchGroups().then(setList).catch((e: ApiError) => e.status !== 401 && notify('Gruplar alınamadı', e.message)); // 401: giriş ekranı söyler
    me().then((u) => setEmail(u.email)).catch(() => {});
  }, []));

  if (!session.token) return <Redirect href="/login" />;

  const open = (g: GroupInfo) => {
    setGroup(g.id);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  // Boş dönerse grup henüz açılmaz (önce kişi seçilecek).
  const run = async (action: () => Promise<GroupInfo | void>, fail: string) => {
    setBusy(true);
    try {
      const g = await action();
      if (g) open(g);
    } catch (e) {
      setCandidates([]);
      notify(fail, (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const join = async () => {
    const people = await joinPeople(code);
    if (people.length === 0) return joinGroup(code);
    setCandidates(people);
  };

  return (
    <Screen>
      {list.length > 0 && <Text style={s.section} accessibilityRole="header">{`Gruplarım · ${list.length}`}</Text>}
      {list.length > 0 && (
        <View style={[s.card, s.table]}>
          {list.map((g, i) => {
            const current = g.id === session.groupId;
            return (
              <Pressable key={g.id} style={({ pressed }) => [s.tr, i > 0 && s.trBorder, pressed && s.pressed]} onPress={() => open(g)} accessibilityRole="button">
                <Avatar name={g.name} index={i} />
                <Text style={[s.trTitle, { flex: 1 }]} numberOfLines={1}>{g.name}</Text>
                {current ? <Text style={st.badge}>Açık</Text> : <Text style={st.chevron}>›</Text>}
              </Pressable>
            );
          })}
        </View>
      )}

      <View style={[s.card, { gap: 8 }]}>
        <Text style={s.trTitle}>➕ Yeni grup kur</Text>
        <Text style={s.trSub}>Ev, tatil, iş yemeği… Kurduktan sonra davet kodunu arkadaşlarına gönder.</Text>
        <View style={s.row}>
          <TextInput style={[s.input, { flex: 1 }]} placeholder="Grup adı (ör. Ev)" accessibilityLabel="Yeni grubun adı" maxLength={50} value={name} onChangeText={setName} />
          <Button title="Oluştur" onPress={() => run(() => createGroup(name), 'Grup oluşturulamadı')} disabled={busy || !name.trim()} />
        </View>
      </View>

      <View style={[s.card, { gap: 8 }]}>
        <Text style={s.trTitle}>🔑 Davet koduyla katıl</Text>
        <Text style={s.trSub}>Arkadaşının gönderdiği 10 haneli kodu yaz.</Text>
        <View style={s.row}>
          <TextInput style={[s.input, { flex: 1, letterSpacing: 2 }]} placeholder="ABCD123456" accessibilityLabel="Davet kodu" value={code} onChangeText={(v) => { setCode(v); setCandidates([]); }} autoCapitalize="characters" />
          <Button title="Katıl" onPress={() => run(join, 'Katılınamadı')} disabled={busy || !code.trim()} />
        </View>
        {candidates.length > 0 && (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>Grupta hangisi sensin?</Text>
            <Text style={s.trSub}>Adın zaten eklendiyse seç; önceki harcamaların sana bağlanır.</Text>
            {candidates.map((p) => <Button key={p.id} small secondary title={p.name} disabled={busy}
              onPress={() => confirm(`${p.name} sen misin?`, `${p.name} adına yazılmış harcamalar ve borçlar senin olur.`, 'Evet, benim', () => run(() => joinGroup(code, p.id), 'Katılınamadı'))} />)}
            <Button small title="Hiçbiri, yeni kişi olarak katıl" disabled={busy} onPress={() => run(() => joinGroup(code), 'Katılınamadı')} />
          </View>
        )}
      </View>

      <Text style={s.section} accessibilityRole="header">Hesap</Text>
      <View style={[s.card, s.table]}>
        <View style={s.tr}>
          <Text style={[s.muted, { flex: 1 }]}>Giriş yapılan</Text>
          <Text style={s.trTitle} numberOfLines={1}>{isDemo() ? 'Demo hesabı' : email}</Text>
        </View>
        <Pressable style={({ pressed }) => [s.tr, s.trBorder, pressed && s.pressed]} onPress={() => (pendingCount() ? confirm('Çıkış yapılsın mı?', `${pendingCount()} kayıt henüz gönderilmedi. Bu cihazda saklanır, tekrar giriş yapınca gönderilir.`, 'Çıkış yap', () => logout()) : logout())} accessibilityRole="button">
          <Text style={[s.trTitle, { color: colors.minus }]}>Çıkış yap</Text>
        </Pressable>
      </View>

      <Notifications />

      {/* Demo hesabının şifresi yok, 24 saat sonra kendiliğinden silinir. */}
      {!isDemo() && <AccountSecurity onEmail={setEmail} />}
    </Screen>
  );
}

// Bildirim bu tarayıcı için açılır. Desteklemeyen yerde hiç görünmez.
function Notifications() {
  const [state, setState] = useState<PushState>('unsupported');
  useEffect(() => { pushState().then(setState).catch(() => {}); }, []);
  if (state === 'unsupported') return null;
  const toggle = (on: boolean) => (on ? enablePush() : disablePush().then((): PushState => 'off')).then(setState).catch((e: Error) => notify('Bildirim ayarı değişmedi', e.message));
  return (
    <View style={[s.card, { gap: 4 }]}>
      <Check label="Yeni harcama ve itirazda bildirim gönder" checked={state === 'on'} onChange={toggle} />
      {state === 'blocked' && <Text style={s.trSub}>Tarayıcı bu sitenin bildirimlerini engelliyor; tarayıcının site ayarlarından izin ver.</Text>}
    </View>
  );
}

// Hesabın açık olduğu cihazlar. Kaybolan telefon ya da açık unutulan bilgisayar buradan kapatılır.
function Devices() {
  const [list, setList] = useState<DeviceSession[] | null>(null);
  const reload = useCallback(() => { sessions().then(setList).catch((e: Error) => notify('Cihazlar alınamadı', e.message)); }, []);
  useEffect(reload, [reload]);
  const end = (id?: string) => endSession(id).catch((e: Error) => notify('Çıkış yaptırılamadı', e.message)).then(reload);
  return (
    <View style={st.form}>
      {list === null && <Text style={s.muted}>Yükleniyor…</Text>}
      {list?.map((d) => (
        <View key={d.id} style={[s.row, { gap: 10 }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.trTitle}>{d.current ? `${d.device} (bu cihaz)` : d.device}</Text>
            <Text style={s.trSub}>{`Son kullanım: ${dayLabel(d.lastSeenAt)} ${timeOf(d.lastSeenAt)}${d.shared ? ' · ortak cihaz' : ''}`}</Text>
          </View>
          {!d.current && <Button small secondary title="Çıkış yaptır" onPress={() => end(d.id)} />}
        </View>
      ))}
      {(list?.length ?? 0) > 2 && <Button small danger title="Diğer bütün cihazlardan çık" onPress={() => end()} />}
    </View>
  );
}

// Şifre, e-posta, açık cihazlar ve hesap silme. Cihazlar dışında hepsi mevcut şifreyi ister.
type Mode = 'password' | 'email' | 'devices' | 'delete';
function AccountSecurity({ onEmail }: { onEmail: (email: string) => void }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [removeName, setRemoveName] = useState(true);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const toggle = (m: Mode) => {
    setMode(mode === m ? null : m);
    setCurrent('');
    setNext('');
  };

  const savePassword = async () => {
    setBusy(true);
    try {
      await changePassword(current, next);
      toggle('password');
      notify('Şifre değişti', 'Diğer cihazlardaki oturumlar kapatıldı.');
    } catch (e) {
      notify('Şifre değiştirilemedi', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveEmail = async () => {
    setBusy(true);
    try {
      await changeEmail(next, current);
      onEmail(next.trim().toLowerCase());
      toggle('email');
      notify('E-posta değişti', 'Bundan sonra bu adresle giriş yap.');
    } catch (e) {
      notify('E-posta değiştirilemedi', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    confirm('Hesap silinsin mi?', `Hesabın ve e-postan silinir, geri getirilemez. ${removeName ? 'Gruplarda adının yerine "Silinen üye" yazılır' : 'Gruplardaki adın kalır'}; harcamalar diğer üyeler için kalır. Senden başka üyesi olmayan gruplar bütünüyle silinir.`, 'Hesabı sil', async () => {
      setBusy(true);
      try {
        await deleteAccount(current, removeName);
      } catch (e) {
        setBusy(false);
        notify('Hesap silinemedi', (e as Error).message);
      }
    }, true);

  return (
    <>
      <Text style={s.section} accessibilityRole="header">Güvenlik</Text>
      <View style={[s.card, s.table]}>
        <Pressable style={({ pressed }) => [s.tr, pressed && s.pressed]} onPress={() => toggle('password')} accessibilityRole="button">
          <Text style={[s.trTitle, { flex: 1 }]}>🔒 Şifreyi değiştir</Text>
          <Text style={st.chevron}>{mode === 'password' ? '⌄' : '›'}</Text>
        </Pressable>
        {mode === 'password' && (
          <View style={st.form}>
            <TextInput style={s.input} placeholder="Mevcut şifre" accessibilityLabel="Mevcut şifre" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
            <TextInput style={s.input} placeholder="Yeni şifre (en az 8 karakter)" accessibilityLabel="Yeni şifre" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" />
            <Button title={busy ? 'Kaydediliyor…' : 'Şifreyi değiştir'} onPress={savePassword} disabled={busy || !current || !next} />
          </View>
        )}
        <Pressable style={({ pressed }) => [s.tr, s.trBorder, pressed && s.pressed]} onPress={() => toggle('email')} accessibilityRole="button">
          <Text style={[s.trTitle, { flex: 1 }]}>✉️ E-postayı değiştir</Text>
          <Text style={st.chevron}>{mode === 'email' ? '⌄' : '›'}</Text>
        </Pressable>
        {mode === 'email' && (
          <View style={st.form}>
            <TextInput style={s.input} placeholder="Yeni e-posta" accessibilityLabel="Yeni e-posta" value={next} onChangeText={setNext} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
            <TextInput style={s.input} placeholder="Şifre" accessibilityLabel="Şifren" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
            <Button title={busy ? 'Kaydediliyor…' : 'E-postayı değiştir'} onPress={saveEmail} disabled={busy || !current || !next.trim()} />
          </View>
        )}
        <Pressable style={({ pressed }) => [s.tr, s.trBorder, pressed && s.pressed]} onPress={() => toggle('devices')} accessibilityRole="button">
          <Text style={[s.trTitle, { flex: 1 }]}>📱 Açık cihazlar</Text>
          <Text style={st.chevron}>{mode === 'devices' ? '⌄' : '›'}</Text>
        </Pressable>
        {mode === 'devices' && <Devices />}
        <Pressable style={({ pressed }) => [s.tr, s.trBorder, pressed && s.pressed]} onPress={() => toggle('delete')} accessibilityRole="button">
          <Text style={[s.trTitle, { flex: 1, color: colors.minus }]}>🗑️ Hesabı sil</Text>
          <Text style={st.chevron}>{mode === 'delete' ? '⌄' : '›'}</Text>
        </Pressable>
        {mode === 'delete' && (
          <View style={st.form}>
            <Text style={s.trSub}>Onaylamak için şifreni yaz. Bu işlem geri alınamaz.</Text>
            <TextInput style={s.input} placeholder="Şifre" accessibilityLabel="Şifre" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
            <Check label="Gruplardaki adımı da sil" checked={removeName} onChange={setRemoveName} />
            <Button title="Hesabı kalıcı olarak sil" danger onPress={remove} disabled={busy || !current} />
          </View>
        )}
      </View>
    </>
  );
}

const st = StyleSheet.create({
  badge: { fontSize: 12, fontWeight: '700', color: colors.primary, backgroundColor: '#e6f2f1', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  chevron: { fontSize: 22, color: colors.muted },
  form: { gap: 8, paddingHorizontal: 14, paddingBottom: 14 },
});
