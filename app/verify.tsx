import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { verifyEmail } from '../src/api';
import { Screen } from '../src/Screen';
import { Button, s } from '../src/ui';
import { t } from '../src/i18n';

// E-postadaki bağlantı buraya açılır: /verify?token=... Giriş gerekmez, bağlantı başka cihazda da açılabilir.
export default function VerifyEmail() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [result, setResult] = useState<string | null>(null);
  useEffect(() => {
    verifyEmail(token ?? '')
      .then(() => setResult(t('E-postan doğrulandı. Şifreni unutursan bu adresle yenileyebilirsin.')))
      .catch((e: Error) => setResult(e.message));
  }, [token]);
  return (
    <Screen contentContainerStyle={{ paddingTop: 32 }}>
      <View style={[s.card, { gap: 12, padding: 18 }]}>
        <Text style={s.trTitle} accessibilityLiveRegion="polite">{result ?? t('E-postan doğrulanıyor…')}</Text>
        {result && <Button title={t('Uygulamaya git')} onPress={() => router.replace('/')} />}
      </View>
    </Screen>
  );
}
