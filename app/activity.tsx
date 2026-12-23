import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, useFocusEffect } from 'expo-router';
import { ACTIVITY_PAGE, activity, myUserId, session, type Activity } from '../src/api';
import { formatCents } from '../src/domain/settle';
import { Avatar, Button, colors, dayLabel, notify, s, timeOf } from '../src/ui';
import { Backdrop } from '../src/Decor';
import { t } from '../src/i18n';

// Her tür için simge, renk ve cümle; bilinmeyen tür (ileride eklenen) düz metinle görünür.
const KIND: Record<string, { icon: string; color: string; verb: string }> = {
  group_created: { icon: '🏠', color: colors.primary, verb: t('grubu kurdu') },
  member_joined: { icon: '👋', color: '#2563eb', verb: t('gruba katıldı') },
  member_left: { icon: '🚪', color: colors.muted, verb: t('hesabını silip gruptan ayrıldı') },
  member_left_group: { icon: '🚪', color: colors.muted, verb: t('gruptan ayrıldı') },
  member_removed: { icon: '🚫', color: colors.minus, verb: t('üyeyi gruptan çıkardı') },
  person_claimed: { icon: '🔗', color: '#2563eb', verb: t('listedeki kişinin kendisi olduğunu belirtti') },
  person_left: { icon: '👋', color: colors.muted, verb: t('ayrıldı olarak işaretledi') },
  person_returned: { icon: '👋', color: colors.muted, verb: t('geri döndü olarak işaretledi') },
  person_unlinked: { icon: '✂️', color: colors.muted, verb: t('kişiyi hesabından ayırdı') },
  group_renamed: { icon: '✏️', color: colors.primary, verb: t('grubun adını değiştirdi') },
  person_added: { icon: '➕', color: '#7c3aed', verb: t('kişi ekledi') },
  person_renamed: { icon: '✏️', color: '#7c3aed', verb: t('kişinin adını değiştirdi') },
  person_deleted: { icon: '➖', color: '#6b7280', verb: t('kişiyi sildi') },
  expense_added: { icon: '🧾', color: colors.plus, verb: t('harcama ekledi') },
  expense_deleted: { icon: '🗑️', color: colors.minus, verb: t('harcamayı sildi') },
  expense_edited: { icon: '✏️', color: colors.primary, verb: t('harcamayı düzenledi') },
  expense_disputed: { icon: '⚠️', color: colors.warn, verb: t('harcamaya itiraz etti') },
  dispute_resolved: { icon: '✅', color: colors.plus, verb: t('itirazı kaldırdı') },
  receipt_changed: { icon: '🧾', color: colors.primary, verb: t('fişi değiştirdi') },
  settlement_added: { icon: '🤝', color: colors.plus, verb: t('ödeme kaydetti') },
  settlement_deleted: { icon: '↩️', color: colors.minus, verb: t('ödemeyi sildi') },
  budget_set: { icon: '🎯', color: colors.primary, verb: t('aylık bütçeyi değiştirdi') },
  person_limit_set: { icon: '🎯', color: '#7c3aed', verb: t('kişinin aylık limitini değiştirdi') },
  invite_renewed: { icon: '🔑', color: '#ca8a04', verb: t('davet kodunu yeniledi') },
};

export default function ActivityScreen() {
  if (!session.token || !session.groupId) return <Redirect href={session.token ? '/groups' : '/login'} />;
  return <ActivityList />;
}

function ActivityList() {
  const [list, setList] = useState<Activity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false); // son sayfa doluysa daha eski kayıt olabilir
  const [loadingMore, setLoadingMore] = useState(false);
  // Hata pencere yerine sayfada yazar: telefonda boş sayfa kalmasın, ne olduğu görünsün.
  const reload = useCallback(() => {
    setError(null);
    activity().then((l) => { setList(l); setMore(l.length === ACTIVITY_PAGE); }).catch((e: Error) => setError(e.message));
  }, []);
  useFocusEffect(reload);
  const older = async () => {
    setLoadingMore(true);
    try {
      const l = await activity(list!.at(-1));
      setList([...list!, ...l]);
      setMore(l.length === ACTIVITY_PAGE);
    } catch (e) {
      notify(t('Daha eski kayıtlar alınamadı'), (e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  };
  const me = myUserId();
  // Kullanıcıya göre sabit renk: aynı kişi her satırda aynı renkte.
  const users = [...new Set((list ?? []).map((a) => a.userId))];

  const days: { label: string; items: Activity[] }[] = [];
  for (const a of list ?? []) {
    const label = dayLabel(a.at);
    if (days.at(-1)?.label !== label) days.push({ label, items: [] });
    days.at(-1)!.items.push(a);
  }

  return (
    <ScrollView tabIndex={0} style={s.screen} contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      <Backdrop />
      <Text style={s.trSub}>{t('Grupta kim neyi ne zaman ekledi veya sildi. Silinen kayıtlar da burada kalır.')}</Text>
      {days.map((d) => (
        <View key={d.label} style={{ gap: 6 }}>
          <Text style={st.day}>{d.label}</Text>
          <View style={[s.card, s.table]}>
            {d.items.map((a, i) => {
              const k = KIND[a.kind] ?? { icon: '•', color: colors.muted, verb: a.kind };
              const deleted = a.kind.endsWith('_deleted');
              return (
                <View key={a.id} style={[s.tr, i > 0 && s.trBorder, { alignItems: 'flex-start' }]}>
                  <View>
                    <Avatar name={a.actor} index={users.indexOf(a.userId)} size={34} />
                    <View style={[st.badge, { backgroundColor: k.color }]}><Text style={st.badgeIcon}>{k.icon}</Text></View>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={st.line}>{`${a.userId === me ? t('{0} (sen)', a.actor) : a.actor} ${k.verb}`}</Text>
                    {a.title !== null && (
                      <Text style={[s.trTitle, deleted && st.struck]} numberOfLines={1}>
                        {a.amountCents === null ? a.title : `${a.title} · ${formatCents(a.amountCents)}`}
                      </Text>
                    )}
                    {a.title === null && a.amountCents !== null && <Text style={s.trTitle}>{formatCents(a.amountCents)}</Text>}
                    {!!a.detail && <Text style={s.trSub}>{a.detail}</Text>}
                    <Text style={s.trSub}>{`🕒 ${timeOf(a.at)}`}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ))}
      {more && !error && <Button secondary title={loadingMore ? t('Yükleniyor…') : t('Daha eski kayıtlar')} onPress={older} disabled={loadingMore} />}
      {(error || list === null || list.length === 0) && (
        <View style={[s.card, { alignItems: 'center', paddingVertical: 28, gap: 8 }]}>
          <Text style={{ fontSize: 32 }}>{error ? '⚠️' : list === null ? '⏳' : '🕘'}</Text>
          <Text style={s.title}>{error ? t('Geçmiş yüklenemedi') : list === null ? t('Yükleniyor…') : t('Henüz kayıt yok')}</Text>
          <Text style={[s.muted, { textAlign: 'center' }]}>
            {error ?? (list === null ? '' : t('Geçmiş tutma yeni eklendi. Bu gruptaki bundan sonraki her ekleme ve silme burada görünecek.'))}
          </Text>
          {error && <Button small title={t('Tekrar dene')} onPress={reload} />}
        </View>
      )}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  day: { fontSize: 13, fontWeight: '700', color: '#374151', marginTop: 4 },
  line: { fontSize: 13, color: '#374151' },
  struck: { textDecorationLine: 'line-through', color: colors.muted },
  badge: { position: 'absolute', right: -4, bottom: -4, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  badgeIcon: { fontSize: 8 },
});
