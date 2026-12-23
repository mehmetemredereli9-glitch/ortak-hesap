import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Tabs, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useGroupId } from '../../src/api';
import { Icon, type IconName } from '../../src/Icon';
import { t } from '../../src/i18n';
import { colors } from '../../src/ui';

const Brand = () => (
  <View style={st.brand}>
    <View style={st.logo}><Text allowFontScaling={false} style={st.logoText}>₺</Text></View>
    <Text style={st.name} accessibilityRole="header">Ortak Hesap</Text>
  </View>
);

// Değişiklik geçmişi bir grubundur: grup seçili değilken görünmez.
function Bell() {
  if (!useGroupId()) return null;
  return (
    <Pressable onPress={() => router.push('/activity')} accessibilityRole="button" accessibilityLabel={t('Değişiklik geçmişi')} style={st.bell}>
      <Icon name="bell" size={22} color="#fff" />
    </Pressable>
  );
}

const icon = (name: IconName) => function TabIcon({ color }: { color: React.ComponentProps<typeof Icon>['color'] }) { return <Icon name={name} size={23} color={color} />; };

export default function TabLayout() {
  const { bottom } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  return (
    <Tabs screenOptions={{
      headerTintColor: '#fff', headerStyle: { backgroundColor: colors.header }, headerShadowVisible: false, headerTitleAlign: 'left', headerRight: () => <Bell />,
      tabBarActiveTintColor: colors.accent, tabBarInactiveTintColor: colors.muted, tabBarHideOnKeyboard: true, tabBarAllowFontScaling: false,
      tabBarLabelPosition: 'below-icon', tabBarLabelStyle: { fontSize: width < 360 ? 10 : 11, fontWeight: '600' },
      tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.line, height: 64 + bottom, paddingTop: 6 },
    }}>
      <Tabs.Screen name="index" options={{ title: t('Ana Sayfa'), headerTitle: () => <Brand />, tabBarIcon: icon('home') }} />
      <Tabs.Screen name="expenses" options={{ title: t('Harcamalar'), headerTitle: t('Harcama geçmişi'), tabBarIcon: icon('receipt') }} />
      <Tabs.Screen name="stats" options={{ title: t('İstatistik'), tabBarIcon: icon('chart') }} />
      <Tabs.Screen name="groups" options={{ title: t('Gruplar'), tabBarIcon: icon('users') }} />
      <Tabs.Screen name="account" options={{ title: t('Hesabım'), tabBarIcon: icon('user') }} />
    </Tabs>
  );
}

const st = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#14b8a6', alignItems: 'center', justifyContent: 'center' },
  logoText: { color: '#062b2a', fontSize: 19, fontWeight: '800' },
  name: { color: '#fff', fontSize: 20, fontWeight: '700' },
  bell: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
});
