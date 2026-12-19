import { ScrollView, Text, View } from 'react-native';
import { s } from '../src/ui';

// Metin kodun gerçekten yaptığını anlatır; saklanan veri ya da hizmet değişirse burayı da değiştirin.
const CONTACT = 'mehmetemredereli9@gmail.com';
const UPDATED = '19 Aralık 2026';

const sections: [string, string[]][] = [
  ['Hangi bilgiler saklanır?', [
    'Hesap: adın, e-posta adresin ve şifrenin geri çevrilemeyen özeti. Şifrenin kendisi saklanmaz.',
    'Gruplar: grup ve kişi adları, harcamalar, ödemeler, itiraz notları, eklediğin fiş fotoğrafları ve değişiklik geçmişi.',
    'Güvenlik: deneme yanılma saldırılarını durdurmak için IP adresin kısa süre bellekte tutulur. Hesap kilitlenirse IP adresi sunucu kayıtlarına yazılır.',
    'Kart ya da banka bilgisi istenmez ve saklanmaz. "Kart" ve "Havale" yalnız bir etikettir.',
  ]],
  ['Ne için kullanılır?', [
    'Yalnız uygulamanın çalışması için: giriş yapman, ortak hesabın tutulması ve şifreni sıfırlaman. Reklam ve ziyaretçi takibi yoktur, bilgilerin satılmaz.',
  ]],
  ['Kim görür?', [
    'Grubundaki üyeler adını ve gruba yazılan her şeyi görür. E-posta adresini görmezler.',
    'Bilgilerinden siteyi bireysel olarak işleten kişi sorumludur (KVKK\'daki adıyla veri sorumlusu); adresi bu sayfanın sonunda. Bakım ve yedek için veritabanına erişebilir.',
    'Yedekler bu kişinin kendi bilgisayarında ve Neon\'da durur. Bilgisayardaki dosyalar ayrıca şifrelenmez; içlerinde adlar, e-postalar, harcamalar ve fişler vardır.',
    'Altyapı hizmetleri: Render (sunucu, Almanya), Neon (veritabanı) ve Brevo (yalnız şifre sıfırlama e-postası). Bu yüzden bilgilerin yurt dışında işlenir.',
  ]],
  ['Telefonunda ne saklanır?', [
    'Oturum için bir çerez (uygulamayı son kullandığın günden sonra 7 gün) ve internet yokken de açılması için grubunun son hali. Çıkış yapınca ikisi de silinir; internet yokken çıkarsan çerez tarayıcıda 7 güne kadar kalabilir.',
    'Sitenin kendi dosyaları da internetsiz açılabilsin diye tarayıcıda durur; bunlarda kişisel bilgi yoktur.',
    'İnternetsiz eklediğin ve henüz gönderilmemiş kayıtlar çıkışta silinmez, aynı hesapla girince gönderilir. Hesabını silersen onlar da silinir.',
  ]],
  ['Ne zaman silinir?', [
    'Hesabını "Gruplar" ekranından silebilirsin. Adın, e-postan ve şifren hesaptan hemen silinir.',
    'Gruptaki kişi adın, harcamalar, fişler ve geçmiş silinmez; diğer üyelerin hesabı bozulmasın diye kalır. Grupta başka üye kalmasa da bu kayıtlar kendiliğinden silinmez, silinmesini aşağıdaki adresten isteyebilirsin.',
    'Silinen bilgiler günlük yedeklerde bir süre daha durur: bilgisayarda en yeni 30, Neon\'da en yeni 3 yedek tutulur.',
    'Demo hesapları 24 saatten sonra, yeni bir demo açıldığında silinir.',
  ]],
  ['Hakların', [
    'KVKK\'nın 11. maddesine göre bilgilerinin bir kopyasını isteyebilir, düzeltilmesini ya da silinmesini talep edebilirsin.',
    `İletişim: ${CONTACT}`,
  ]],
];

export default function Privacy() {
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <Text style={s.muted}>Son güncelleme: {UPDATED}</Text>
      {sections.map(([title, lines]) => (
        <View key={title} style={[s.card, { gap: 8 }]}>
          <Text style={s.trTitle} accessibilityRole="header">{title}</Text>
          {lines.map((line) => <Text key={line} style={{ fontSize: 15, lineHeight: 22, color: '#374151' }}>{line}</Text>)}
        </View>
      ))}
    </ScrollView>
  );
}
