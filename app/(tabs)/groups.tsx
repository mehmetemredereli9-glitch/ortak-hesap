import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ApiError, createGroup, groups as fetchGroups, hasLeft, joinGroup, joinPeople, myUserId, saveInvite, savedInvite, session, setGroup, useGroupId, useSignedIn, type GroupInfo } from '../../src/api';
import { useData } from '../../src/useData';
import { GroupSettings } from '../../src/GroupSettings';
import { summarize, type Person } from '../../src/domain/settle';
import { Icon } from '../../src/Icon';
import { Screen } from '../../src/Screen';
import { Avatar, Button, colors, confirm, notify, s } from '../../src/ui';
import { t } from '../../src/i18n';

export default function Groups() {
  const [list, setList] = useState<GroupInfo[]>([]);
  const groupId = useGroupId();
  const signedIn = useSignedIn();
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
    // Gruptan ayrılınca ekran zaten açıktır, liste yine yenilenmeli.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]));

  if (!signedIn) return <Redirect href="/login" />;

  const open = (g: GroupInfo) => {
    setGroup(g.id);
    router.navigate('/');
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
                {current ? <Text style={st.badge}>{t('Açık')}</Text> : <Icon name="right" size={18} color={colors.muted} />}
              </Pressable>
            );
          })}
        </View>
      )}

      <View style={[s.card, { gap: 8 }]}>
        <Text style={s.title}>{t('Yeni grup kur')}</Text>
        <Text style={s.trSub}>{t('Ev, tatil, iş yemeği… Kurduktan sonra davet kodunu arkadaşlarına gönder.')}</Text>
        <View style={s.row}>
          <TextInput style={[s.input, { flex: 1 }]} placeholder={t('Grup adı (ör. Ev)')} accessibilityLabel={t('Yeni grubun adı')} maxLength={50} value={name} onChangeText={setName} />
          <Button title={t('Oluştur')} onPress={() => run(() => createGroup(name), t('Grup oluşturulamadı'))} disabled={busy || !name.trim()} />
        </View>
      </View>

      <View style={[s.card, { gap: 8 }]}>
        <Text style={s.title}>{t('Davet koduyla katıl')}</Text>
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

      {groupId && <CurrentGroup key={groupId} />}
    </Screen>
  );
}

// Açık grubun ayarları.
function CurrentGroup() {
  const [{ name, people, expenses, budgetCents }, reload] = useData();
  if (!name) return null;
  const mine = people.find((p) => p.userId === myUserId());
  return <GroupSettings name={name} budgetCents={budgetCents} myBalance={mine ? summarize(people, expenses).get(mine.id)?.balance ?? 0 : null}
    alone={people.every((p) => !p.userId || p.userId === myUserId() || hasLeft(p))} onChanged={reload} />;
}

const st = StyleSheet.create({
  badge: { fontSize: 12, fontWeight: '700', color: colors.accent, backgroundColor: colors.soft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
});
