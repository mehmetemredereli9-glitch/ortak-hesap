import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ApiError, changeEmail, changePassword, createGroup, deleteAccount, endSession, sessions, type DeviceSession, groups as fetchGroups, isDemo, joinGroup, joinPeople, logout, me, pendingCount, resendVerification, saveInvite, savedInvite, session, setGroup, type GroupInfo } from '../src/api';
import { disablePush, enablePush, pushState, type PushState } from '../src/push';
import type { Person } from '../src/domain/settle';
import { Screen } from '../src/Screen';
import { Avatar, Button, Check, LanguageButton, colors, confirm, dayLabel, notify, s, timeOf } from '../src/ui';
import { t } from '../src/i18n';

export default function Groups() {
  const [list, setList] = useState<GroupInfo[]>([]);
  const [email, setEmail] = useState('');
  const [unverified, setUnverified] = useState(false);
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
    fetchGroups().then(setList).catch((e: ApiError) => e.status !== 401 && notify(t('Gruplar alınamadı'), e.message)); // 401: giriş ekranı söyler
    me().then((u) => { setEmail(u.email); setUnverified(!!u.verifyEmail); }).catch(() => {});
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
      {list.length > 0 && <Text style={s.section} accessibilityRole="header">{t('Gruplarım · {0}', list.length)}</Text>}
      {list.length > 0 && (
        <View style={[s.card, s.table]}>
          {list.map((g, i) => {
            const current = g.id === session.groupId;
            return (
              <Pressable key={g.id} style={({ pressed }) => [s.tr, i > 0 && s.trBorder, pressed && s.pressed]} onPress={() => open(g)} accessibilityRole="button">
                <Avatar name={g.name} index={i} />
                <Text style={[s.trTitle, { flex: 1 }]} numberOfLines={1}>{g.name}</Text>
                {current ? <Text style={st.badge}>{t('Açık')}</Text> : <Text style={st.chevron}>›</Text>}
              </Pressable>
            );
          })}
        </View>
      )}

      <View style={[s.card, { gap: 8 }]}>
        <Text style={s.trTitle}>{t('➕ Yeni grup kur')}</Text>
        <Text style={s.trSub}>{t('Ev, tatil, iş yemeği… Kurduktan sonra davet kodunu arkadaşlarına gönder.')}</Text>
        <View style={s.row}>
          <TextInput style={[s.input, { flex: 1 }]} placeholder={t('Grup adı (ör. Ev)')} accessibilityLabel={t('Yeni grubun adı')} maxLength={50} value={name} onChangeText={setName} />
          <Button title={t('Oluştur')} onPress={() => run(() => createGroup(name), t('Grup oluşturulamadı'))} disabled={busy || !name.trim()} />
        </View>
      </View>

      <View style={[s.card, { gap: 8 }]}>
        <Text style={s.trTitle}>{t('🔑 Davet koduyla katıl')}</Text>
        <Text style={s.trSub}>{t('Arkadaşının gönderdiği 10 haneli kodu yaz.')}</Text>
        <View style={s.row}>
          <TextInput style={[s.input, { flex: 1, letterSpacing: 2 }]} placeholder="ABCD123456" accessibilityLabel={t('Davet kodu')} value={code} onChangeText={(v) => { setCode(v); setCandidates([]); }} autoCapitalize="characters" />
          <Button title={t('Katıl')} onPress={() => run(join, t('Katılınamadı'))} disabled={busy || !code.trim()} />
        </View>
        {candidates.length > 0 && (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>{t('Grupta hangisi sensin?')}</Text>
            <Text style={s.trSub}>{t('Adın zaten eklendiyse seç; önceki harcamaların sana bağlanır.')}</Text>
            {candidates.map((p) => <Button key={p.id} small secondary title={p.name} disabled={busy}
              onPress={() => confirm(t('{0} sen misin?', p.name), t('{0} adına yazılmış harcamalar ve borçlar senin olur.', p.name), t('Evet, benim'), () => run(() => joinGroup(code, p.id), t('Katılınamadı')))} />)}
            <Button small title={t('Hiçbiri, yeni kişi olarak katıl')} disabled={busy} onPress={() => run(() => joinGroup(code), t('Katılınamadı'))} />
          </View>
        )}
      </View>

      <Text style={s.section} accessibilityRole="header">{t('Hesap')}</Text>
      <View style={[s.card, s.table]}>
        <View style={s.tr}>
          <Text style={[s.muted, { flex: 1 }]}>{t('Giriş yapılan')}</Text>
          <Text style={s.trTitle} numberOfLines={1}>{isDemo() ? t('Demo hesabı') : email}</Text>
        </View>
        {unverified && (
          <View style={[s.tr, s.trBorder, { gap: 10 }]}>
            <Text style={[s.trSub, { flex: 1, marginTop: 0 }]}>{t('✉️ E-postan doğrulanmadı. Gönderdiğimiz bağlantıyı aç; adres yanlışsa aşağıdan düzelt, yoksa şifreni unutursan hesabına giremezsin.')}</Text>
            <Button small secondary title={t('Yeniden gönder')} onPress={() => resendVerification().then(() => notify(t('Doğrulama e-postası gönderildi'), t('Gelmediyse istenmeyen (spam) klasörüne bak.'))).catch((e: Error) => notify(t('Gönderilemedi'), e.message))} />
          </View>
        )}
        <Pressable style={({ pressed }) => [s.tr, s.trBorder, pressed && s.pressed]} onPress={() => (pendingCount() ? confirm(t('Çıkış yapılsın mı?'), t('{0} kayıt henüz gönderilmedi. Bu cihazda saklanır, tekrar giriş yapınca gönderilir.', pendingCount()), t('Çıkış yap'), () => logout()) : logout())} accessibilityRole="button">
          <Text style={[s.trTitle, { color: colors.minus }]}>{t('Çıkış yap')}</Text>
        </Pressable>
      </View>

      <Notifications />
      <LanguageButton />

      {/* Demo hesabının şifresi yok, 24 saat sonra kendiliğinden silinir. */}
      {!isDemo() && <AccountSecurity onEmail={(e) => { setEmail(e); me().then((u) => setUnverified(!!u.verifyEmail)).catch(() => {}); }} />}
    </Screen>
  );
}

// Bildirim bu tarayıcı için açılır. Desteklemeyen yerde hiç görünmez.
function Notifications() {
  const [state, setState] = useState<PushState>('unsupported');
  useEffect(() => { pushState().then(setState).catch(() => {}); }, []);
  if (state === 'unsupported') return null;
  const toggle = (on: boolean) => (on ? enablePush() : disablePush().then((): PushState => 'off')).then(setState).catch((e: Error) => notify(t('Bildirim ayarı değişmedi'), e.message));
  return (
    <View style={[s.card, { gap: 4 }]}>
      <Check label={t('Yeni harcama ve itirazda bildirim gönder')} checked={state === 'on'} onChange={toggle} />
      {state === 'blocked' && <Text style={s.trSub}>{t('Tarayıcı bu sitenin bildirimlerini engelliyor; tarayıcının site ayarlarından izin ver.')}</Text>}
    </View>
  );
}

// Hesabın açık olduğu cihazlar. Kaybolan telefon ya da açık unutulan bilgisayar buradan kapatılır.
function Devices() {
  const [list, setList] = useState<DeviceSession[] | null>(null);
  const reload = useCallback(() => { sessions().then(setList).catch((e: Error) => notify(t('Cihazlar alınamadı'), e.message)); }, []);
  useEffect(reload, [reload]);
  const end = (id?: string) => endSession(id).catch((e: Error) => notify(t('Çıkış yaptırılamadı'), e.message)).then(reload);
  return (
    <View style={st.form}>
      {list === null && <Text style={s.muted}>{t('Yükleniyor…')}</Text>}
      {list?.map((d) => (
        <View key={d.id} style={[s.row, { gap: 10 }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.trTitle}>{d.current ? t('{0} (bu cihaz)', d.device) : d.device}</Text>
            <Text style={s.trSub}>{t('Son kullanım: {0} {1}{2}', dayLabel(d.lastSeenAt), timeOf(d.lastSeenAt), d.shared ? t(' · ortak cihaz') : '')}</Text>
          </View>
          {!d.current && <Button small secondary title={t('Çıkış yaptır')} onPress={() => end(d.id)} />}
        </View>
      ))}
      {(list?.length ?? 0) > 2 && <Button small danger title={t('Diğer bütün cihazlardan çık')} onPress={() => end()} />}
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
      const push = await pushState().catch(() => 'off');
      await changePassword(current, next);
      if (push === 'on') await enablePush().catch(() => {}); // bütün oturumlar yenilendi, bildirim kaydı da gitti
      toggle('password');
      notify(t('Şifre değişti'), t('Diğer cihazlardaki oturumlar kapatıldı.'));
    } catch (e) {
      notify(t('Şifre değiştirilemedi'), (e as Error).message);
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
      notify(t('E-posta değişti'), t('Bundan sonra bu adresle giriş yap.'));
    } catch (e) {
      notify(t('E-posta değiştirilemedi'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    confirm(t('Hesap silinsin mi?'), t('Hesabın ve e-postan silinir, geri getirilemez. {0}; harcamalar diğer üyeler için kalır. Senden başka üyesi olmayan gruplar bütünüyle silinir.', removeName ? t('Gruplarda adının yerine "Silinen üye" yazılır') : t('Gruplardaki adın kalır')), t('Hesabı sil'), async () => {
      setBusy(true);
      try {
        await deleteAccount(current, removeName);
      } catch (e) {
        setBusy(false);
        notify(t('Hesap silinemedi'), (e as Error).message);
      }
    }, true);

  return (
    <>
      <Text style={s.section} accessibilityRole="header">{t('Güvenlik')}</Text>
      <View style={[s.card, s.table]}>
        <Pressable style={({ pressed }) => [s.tr, pressed && s.pressed]} onPress={() => toggle('password')} accessibilityRole="button">
          <Text style={[s.trTitle, { flex: 1 }]}>{t('🔒 Şifreyi değiştir')}</Text>
          <Text style={st.chevron}>{mode === 'password' ? '⌄' : '›'}</Text>
        </Pressable>
        {mode === 'password' && (
          <View style={st.form}>
            <TextInput style={s.input} placeholder={t('Mevcut şifre')} accessibilityLabel={t('Mevcut şifre')} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
            <TextInput style={s.input} placeholder={t('Yeni şifre (en az 8 karakter)')} accessibilityLabel={t('Yeni şifre')} value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" />
            <Button title={busy ? t('Kaydediliyor…') : t('Şifreyi değiştir')} onPress={savePassword} disabled={busy || !current || !next} />
          </View>
        )}
        <Pressable style={({ pressed }) => [s.tr, s.trBorder, pressed && s.pressed]} onPress={() => toggle('email')} accessibilityRole="button">
          <Text style={[s.trTitle, { flex: 1 }]}>{t('✉️ E-postayı değiştir')}</Text>
          <Text style={st.chevron}>{mode === 'email' ? '⌄' : '›'}</Text>
        </Pressable>
        {mode === 'email' && (
          <View style={st.form}>
            <TextInput style={s.input} placeholder={t('Yeni e-posta')} accessibilityLabel={t('Yeni e-posta')} value={next} onChangeText={setNext} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
            <TextInput style={s.input} placeholder={t('Şifre')} accessibilityLabel={t('Şifren')} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
            <Button title={busy ? t('Kaydediliyor…') : t('E-postayı değiştir')} onPress={saveEmail} disabled={busy || !current || !next.trim()} />
          </View>
        )}
        <Pressable style={({ pressed }) => [s.tr, s.trBorder, pressed && s.pressed]} onPress={() => toggle('devices')} accessibilityRole="button">
          <Text style={[s.trTitle, { flex: 1 }]}>{t('📱 Açık cihazlar')}</Text>
          <Text style={st.chevron}>{mode === 'devices' ? '⌄' : '›'}</Text>
        </Pressable>
        {mode === 'devices' && <Devices />}
        <Pressable style={({ pressed }) => [s.tr, s.trBorder, pressed && s.pressed]} onPress={() => toggle('delete')} accessibilityRole="button">
          <Text style={[s.trTitle, { flex: 1, color: colors.minus }]}>{t('🗑️ Hesabı sil')}</Text>
          <Text style={st.chevron}>{mode === 'delete' ? '⌄' : '›'}</Text>
        </Pressable>
        {mode === 'delete' && (
          <View style={st.form}>
            <Text style={s.trSub}>{t('Onaylamak için şifreni yaz. Bu işlem geri alınamaz.')}</Text>
            <TextInput style={s.input} placeholder={t('Şifre')} accessibilityLabel={t('Şifre')} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
            <Check label={t('Gruplardaki adımı da sil')} checked={removeName} onChange={setRemoveName} />
            <Button title={t('Hesabı kalıcı olarak sil')} danger onPress={remove} disabled={busy || !current} />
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
