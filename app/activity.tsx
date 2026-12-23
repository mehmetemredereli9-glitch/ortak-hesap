import { useCallback, useRef, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Redirect, useFocusEffect } from 'expo-router';
import { ACTIVITY_PAGE, activity, myUserId, session, type Activity, type ActivityFilter } from '../src/api';
import { formatCents } from '../src/domain/settle';
import { Avatar, Button, Empty, colors, dayLabel, notify, s, timeOf } from '../src/ui';
import { Icon, type IconName } from '../src/Icon';
import { useData } from '../src/useData';
import { Screen } from '../src/Screen';
import { t, locale } from '../src/i18n';

// Her tür için simge, renk ve cümle; bilinmeyen tür (ileride eklenen) düz metinle görünür.
const KIND: Record<string, { icon: IconName; color: string; verb: string }> = {
  group_created: { icon: 'home', color: colors.accent, verb: t('grubu kurdu') },
  member_joined: { icon: 'user', color: colors.bills, verb: t('gruba katıldı') },
  member_left: { icon: 'logout', color: colors.muted, verb: t('hesabını silip gruptan ayrıldı') },
  member_left_group: { icon: 'logout', color: colors.muted, verb: t('gruptan ayrıldı') },
  member_removed: { icon: 'close', color: colors.minus, verb: t('üyeyi gruptan çıkardı') },
  person_claimed: { icon: 'link', color: colors.bills, verb: t('listedeki kişinin kendisi olduğunu belirtti') },
  person_left: { icon: 'user', color: colors.muted, verb: t('ayrıldı olarak işaretledi') },
  person_returned: { icon: 'user', color: colors.muted, verb: t('geri döndü olarak işaretledi') },
  person_unlinked: { icon: 'undo', color: colors.muted, verb: t('kişiyi hesabından ayırdı') },
  group_renamed: { icon: 'pencil', color: colors.accent, verb: t('grubun adını değiştirdi') },
  person_added: { icon: 'plus', color: colors.rent, verb: t('kişi ekledi') },
  person_renamed: { icon: 'pencil', color: colors.rent, verb: t('kişinin adını değiştirdi') },
  person_deleted: { icon: 'minus', color: colors.muted, verb: t('kişiyi sildi') },
  expense_added: { icon: 'receipt', color: colors.plus, verb: t('harcama ekledi') },
  expense_deleted: { icon: 'trash', color: colors.minus, verb: t('harcamayı sildi') },
  expense_edited: { icon: 'pencil', color: colors.accent, verb: t('harcamayı düzenledi') },
  expense_disputed: { icon: 'alert', color: colors.warn, verb: t('harcamaya itiraz etti') },
  dispute_resolved: { icon: 'check', color: colors.plus, verb: t('itirazı kaldırdı') },
  receipt_changed: { icon: 'receipt', color: colors.accent, verb: t('fişi değiştirdi') },
  settlement_added: { icon: 'swap', color: colors.plus, verb: t('ödeme kaydetti') },
  settlement_deleted: { icon: 'undo', color: colors.minus, verb: t('ödemeyi sildi') },
  budget_set: { icon: 'target', color: colors.accent, verb: t('aylık bütçeyi değiştirdi') },
  person_limit_set: { icon: 'target', color: colors.rent, verb: t('kişinin aylık limitini değiştirdi') },
  invite_renewed: { icon: 'key', color: colors.warn, verb: t('davet kodunu yeniledi') },
};

const TYPES: [ActivityFilter['type'], string][] = [[undefined, t('Tümü')], ['added', t('Ekleme')], ['edited', t('Düzenleme')], ['deleted', t('Silme')], ['other', t('Diğer')]];

const Chip = ({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) => (
  <Pressable onPress={onPress} accessibilityRole="button" aria-pressed={on} style={({ pressed }) => [st.chip, on && st.chipOn, pressed && s.pressed]}>
    <Text style={[st.chipText, on && { color: '#fff' }]}>{label}</Text>
  </Pressable>
);

// Kaydın ayrıntısı satır satırdır; "Alan: önceki → yeni" olan satır iki renkli kutuyla gösterilir.
// Ayrıntı sunucuda Türkçe saklanır. İngilizcede alan adı ve bilinen değerler çevrilir; kullanıcının yazdığı ad çevrilmez.
const value = (field: string, v: string) =>
  field === 'Yöntem' || field === 'Kategori' ? t(v) : field === 'Tarih' ? v.replace(/ (\S+) /, (_, m) => ` ${t(m)} `) : v.replace(/ \(eşit\)$/, t(' (eşit)')).replace(/^yok$/, t('yok'));
const translated = (line: string) => line.replace(/^([^:]+): (.*)$/, (_, f, v) => `${t(f)}: ${value(f, v)}`);

function Detail({ text }: { text: string }) {
  return (
    <View style={{ gap: 6, marginTop: 4 }}>
      {text.split('\n').map((line, i) => {
        const found = /^([^:]+): (.*) → (.*)$/.exec(line);
        if (!found) return <Text key={i} style={s.trSub}>{translated(line)}</Text>;
        const m = [line, t(found[1]), value(found[1], found[2]), value(found[1], found[3])];
        return (
          <View key={i} accessible accessibilityLabel={t('{0}: önceki {1}, yeni {2}', m[1], m[2], m[3])}>
            <Text style={st.field}>{m[1]}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <Text style={[st.value, { color: colors.minus, borderColor: colors.minus, textDecorationLine: 'line-through' }]}>{m[2]}</Text>
              <Icon name="right" size={14} color={colors.muted} />
              <Text style={[st.value, { color: colors.plus, borderColor: colors.plus }]}>{m[3]}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

export default function ActivityScreen() {
  if (!session.token || !session.groupId) return <Redirect href={session.token ? '/groups' : '/login'} />;
  return <ActivityList />;
}

function ActivityList() {
  const [{ people }] = useData();
  const [filter, setFilter] = useState<ActivityFilter>({});
  const [exact, setExact] = useState<string | null>(null); // saniyesiyle gösterilen kayıt
  const asked = useRef(0); // süzgeç hızlı değişirse geç gelen eski cevap yenisinin üstüne yazmasın
  const [list, setList] = useState<Activity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false); // son sayfa doluysa daha eski kayıt olabilir
  const [loadingMore, setLoadingMore] = useState(false);
  // Hata pencere yerine sayfada yazar: telefonda boş sayfa kalmasın, ne olduğu görünsün.
  const reload = useCallback(() => {
    setError(null);
    const no = ++asked.current;
    activity(filter).then((l) => { if (no !== asked.current) return; setList(l); setMore(l.length === ACTIVITY_PAGE); }).catch((e: Error) => { if (no === asked.current) setError(e.message); });
  }, [filter]);
  useFocusEffect(reload);
  const older = async () => {
    setLoadingMore(true);
    const no = asked.current;
    try {
      const l = await activity(filter, list!.at(-1));
      if (no !== asked.current) return;
      setList([...list!, ...l]);
      setMore(l.length === ACTIVITY_PAGE);
    } catch (e) {
      notify(t('Daha eski kayıtlar alınamadı'), (e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  };
  const me = myUserId();
  const members = people.flatMap((p) => (p.userId ? [{ userId: p.userId, name: p.name }] : []));
  const filtered = !!(filter.type || filter.userId);
  // Kullanıcıya göre sabit renk: aynı kişi her satırda aynı renkte.
  const users = [...new Set((list ?? []).map((a) => a.userId))];

  const days: { label: string; items: Activity[] }[] = [];
  for (const a of list ?? []) {
    const label = dayLabel(a.at);
    if (days.at(-1)?.label !== label) days.push({ label, items: [] });
    days.at(-1)!.items.push(a);
  }

  return (
    <Screen refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      <Text style={s.trSub}>{t('Grupta kim neyi ne zaman ekledi veya sildi. Silinen kayıtlar da burada kalır.')}</Text>
      <View style={st.chips} role="group" aria-label={t('İşlem türü')}>
        {TYPES.map(([type, label]) => <Chip key={label} label={label} on={filter.type === type} onPress={() => setFilter(({ userId }) => ({ ...(userId && { userId }), ...(type && { type }) }))} />)}
      </View>
      {members.length > 1 && (
        <View style={st.chips} role="group" aria-label={t('Kişi')}>
          {[{ userId: undefined, name: t('Herkes') }, ...members].map((p) => (
            <Chip key={p.userId ?? ''} label={p.name} on={filter.userId === p.userId} onPress={() => setFilter(({ type }) => ({ ...(type && { type }), ...(p.userId && { userId: p.userId }) }))} />
          ))}
        </View>
      )}
      {days.map((d) => (
        <View key={d.label} style={{ gap: 6 }}>
          <Text style={st.day}>{d.label}</Text>
          <View style={[s.card, s.table]}>
            {d.items.map((a, i) => {
              const k: (typeof KIND)[string] = KIND[a.kind] ?? { icon: 'tag', color: colors.muted, verb: a.kind };
              const deleted = a.kind.endsWith('_deleted');
              return (
                <View key={a.id} style={[s.tr, i > 0 && s.trBorder, { alignItems: 'flex-start' }]}>
                  <View>
                    <Avatar name={a.actor} index={users.indexOf(a.userId)} size={34} />
                    <View style={st.badge}><Icon name={k.icon} size={13} color={k.color} /></View>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={st.line}>{`${a.userId === me ? t('{0} (sen)', a.actor) : a.actor} ${k.verb}`}</Text>
                    {a.title !== null && (
                      <Text style={[s.trTitle, deleted && st.struck]} numberOfLines={1}>
                        {a.amountCents === null ? a.title : `${a.title} · ${formatCents(a.amountCents)}`}
                      </Text>
                    )}
                    {a.title === null && a.amountCents !== null && <Text style={s.trTitle}>{formatCents(a.amountCents)}</Text>}
                    {!!a.detail && <Detail text={a.detail} />}
                    <Pressable onPress={() => setExact(exact === a.id ? null : a.id)} accessibilityRole="button" accessibilityHint={t('Tam zamanı gösterir')} style={st.time}><Text style={s.trSub}>{exact === a.id ? new Date(a.at).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'medium' }) : timeOf(a.at)}</Text></Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ))}
      {more && !error && <Button secondary title={loadingMore ? t('Yükleniyor…') : t('Daha eski kayıtlar')} onPress={older} disabled={loadingMore} />}
      {(error || list === null || list.length === 0) && (
        <Empty icon={error ? 'alert' : 'clock'} title={error ? t('Geçmiş yüklenemedi') : list === null ? t('Yükleniyor…') : filtered ? t('Bu süzgece uyan kayıt yok') : t('Henüz kayıt yok')}
          text={error ?? (list === null || filtered ? '' : t('Geçmiş tutma yeni eklendi. Bu gruptaki bundan sonraki her ekleme ve silme burada görünecek.'))}>
          {error && <Button small title={t('Tekrar dene')} onPress={reload} />}
        </Empty>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, fontWeight: '600', color: colors.text2 },
  field: { fontSize: 12.5, fontWeight: '600', color: colors.text2, marginBottom: 3 },
  value: { fontSize: 13, fontWeight: '600', borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  time: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  day: { fontSize: 13, fontWeight: '700', color: colors.text2, marginTop: 4 },
  line: { fontSize: 13, color: colors.text2 },
  struck: { textDecorationLine: 'line-through', color: colors.muted },
  badge: { position: 'absolute', right: -7, bottom: -7, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
});
