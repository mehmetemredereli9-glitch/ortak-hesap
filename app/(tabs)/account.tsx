import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { changeEmail, changePassword, deleteAccount, endSession, sessions, type DeviceSession, isDemo, logout, me, pendingCount, resendVerification, useSignedIn } from '../../src/api';
import { disablePush, enablePush, pushState, type PushState } from '../../src/push';
import { Screen } from '../../src/Screen';
import { Icon } from '../../src/Icon';
import { Button, Check, IconTile, LanguageButton, LinkRow, colors, confirm, dayLabel, notify, s, timeOf, toast } from '../../src/ui';
import { t } from '../../src/i18n';

export default function Account() {
  const signedIn = useSignedIn();
  const [email, setEmail] = useState('');
  const [unverified, setUnverified] = useState(false);
  useFocusEffect(useCallback(() => {
    if (signedIn) me().then((u) => { setEmail(u.email); setUnverified(!!u.verifyEmail); }).catch(() => {});
  }, [signedIn]));
  if (!signedIn) return <Redirect href="/login" />;

  return (
    <Screen>
      <View style={[s.card, s.table]}>
        <View style={s.tr}>
          <IconTile name="user" color={colors.accent} />
          <View style={{ flex: 1 }}>
            <Text style={s.muted}>{t('Giriş yapılan')}</Text>
            <Text style={s.trTitle} numberOfLines={1}>{isDemo() ? t('Demo hesabı') : email}</Text>
          </View>
        </View>
        {unverified && (
          <View style={[s.tr, s.trBorder, { gap: 10 }]}>
            <Text style={[s.trSub, { flex: 1, marginTop: 0 }]}>{t('E-postan doğrulanmadı. Gönderdiğimiz bağlantıyı aç; adres yanlışsa aşağıdan düzelt, yoksa şifreni unutursan hesabına giremezsin.')}</Text>
            <Button small secondary title={t('Yeniden gönder')} onPress={() => resendVerification().then(() => notify(t('Doğrulama e-postası gönderildi'), t('Gelmediyse istenmeyen (spam) klasörüne bak.'))).catch((e: Error) => notify(t('Gönderilemedi'), e.message))} />
          </View>
        )}
        <Pressable style={({ pressed }) => [s.tr, s.trBorder, pressed && s.pressed]} onPress={() => (pendingCount() ? confirm(t('Çıkış yapılsın mı?'), t('{0} kayıt henüz gönderilmedi. Bu cihazda saklanır, tekrar giriş yapınca gönderilir.', pendingCount()), t('Çıkış yap'), () => logout()) : logout())} accessibilityRole="button">
          <Icon name="logout" size={20} color={colors.minus} />
          <Text style={[s.trTitle, { color: colors.minus }]}>{t('Çıkış yap')}</Text>
        </Pressable>
      </View>

      <Notifications />
      <LanguageButton />

      {/* Demo hesabının şifresi yok, 24 saat sonra kendiliğinden silinir. */}
      {!isDemo() && <AccountSecurity onEmail={(e) => { setEmail(e); me().then((u) => setUnverified(!!u.verifyEmail)).catch(() => {}); }} />}
      <View style={[s.card, s.table]}>
        <LinkRow icon="swap" title={t('Eşitleme durumu')} sub={t('Gönderilmeyi bekleyen kayıtlar')} onPress={() => router.push('/sync')} />
        <LinkRow icon="pulse" title={t('Sistem durumu')} sub={t('Sunucunun hızı ve hataları')} border onPress={() => router.push('/status')} />
        <LinkRow icon="shield" title={t('Gizlilik')} sub={t('Hangi bilgi neden saklanıyor')} border onPress={() => router.push('/privacy')} />
      </View>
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
      toast(t('Şifre değişti, diğer cihazlardan çıkıldı'));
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
        <LinkRow icon="lock" title={t('Şifreyi değiştir')} open={mode === 'password'} onPress={() => toggle('password')} />
        {mode === 'password' && (
          <View style={st.form}>
            <TextInput style={s.input} placeholder={t('Mevcut şifre')} accessibilityLabel={t('Mevcut şifre')} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
            <TextInput style={s.input} placeholder={t('Yeni şifre (en az 8 karakter)')} accessibilityLabel={t('Yeni şifre')} value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" />
            <Button title={busy ? t('Kaydediliyor…') : t('Yeni şifreyi kaydet')} onPress={savePassword} disabled={busy || !current || !next} />
          </View>
        )}
        <LinkRow icon="mail" title={t('E-postayı değiştir')} open={mode === 'email'} border onPress={() => toggle('email')} />
        {mode === 'email' && (
          <View style={st.form}>
            <TextInput style={s.input} placeholder={t('Yeni e-posta')} accessibilityLabel={t('Yeni e-posta')} value={next} onChangeText={setNext} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
            <TextInput style={s.input} placeholder={t('Şifre')} accessibilityLabel={t('Şifren')} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
            <Button title={busy ? t('Kaydediliyor…') : t('Yeni e-postayı kaydet')} onPress={saveEmail} disabled={busy || !current || !next.trim()} />
          </View>
        )}
        <LinkRow icon="phone" title={t('Açık cihazlar')} open={mode === 'devices'} border onPress={() => toggle('devices')} />
        {mode === 'devices' && <Devices />}
        <LinkRow icon="trash" title={t('Hesabı sil')} open={mode === 'delete'} border color={colors.minus} onPress={() => toggle('delete')} />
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
  form: { gap: 10, paddingHorizontal: 14, paddingBottom: 14 },
});
