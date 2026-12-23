import { ScrollView, Text, View } from 'react-native';
import { s } from '../src/ui';
import { Backdrop } from '../src/Decor';

// Metin kodun gerçekten yaptığını anlatır; saklanan veri ya da hizmet değişirse burayı da değiştirin.
const CONTACT = 'mehmetemredereli9@gmail.com';
const UPDATED = '23 Aralık 2026';

const sections: [string, string[]][] = [
  ['Hangi bilgiler saklanır?', [
    'Hesap: adın, e-posta adresin ve şifrenin geri çevrilemeyen özeti. Şifrenin kendisi saklanmaz.',
    'Gruplar: grup ve kişi adları, harcamalar, ödemeler, itiraz notları, eklediğin fiş fotoğrafları ve değişiklik geçmişi.',
    'Güvenlik: deneme yanılma saldırılarını durdurmak için IP adresin kısa süre bellekte tutulur. Giriş yaptığın ve hatalı şifre girilen bağlantıların IP adresi değil, geri çevrilemeyen özeti saklanır: hatalı denemelerinki en çok 1 gün sonraki girişine, giriş yaptıklarınınki 90 gün sonraki girişine kadar.',
    'Açık cihazlar: hesabının açık olduğu her cihaz için tarayıcı ve sistem adı (ör. "Chrome · Windows"), giriş ve son kullanım zamanı. Bunları yalnız sen görürsün, istediğin cihazdan çıkış yaptırabilirsin.',
    'Kart ya da banka bilgisi istenmez ve saklanmaz. "Kart" ve "Havale" yalnız bir etikettir.',
  ]],
  ['Ne için kullanılır?', [
    'Yalnız uygulamanın çalışması için: giriş yapman, ortak hesabın tutulması ve şifreni sıfırlaman. Reklam ve ziyaretçi takibi yoktur, bilgilerin satılmaz.',
  ]],
  ['Kim görür?', [
    'Grubundaki üyeler adını ve gruba yazılan her şeyi (bütçe ve kişi limitleri dahil) görür. E-posta adresini görmezler.',
    'Bilgilerinden siteyi bireysel olarak işleten kişi sorumludur (KVKK\'daki adıyla veri sorumlusu); adresi bu sayfanın sonunda. Bakım ve yedek için veritabanına erişebilir.',
    'Yedekler bu kişinin kendi bilgisayarında, Microsoft OneDrive hesabında ve Neon\'da durur. İçlerinde adlar, e-postalar, harcamalar ve fişler vardır. Bilgisayardaki ve OneDrive\'daki dosyalar şifrelidir; anahtar yedeklerle aynı klasörde durmaz, OneDrive\'a konmaz.',
    'Altyapı hizmetleri: Render (sunucu, Almanya), Neon (veritabanı), Microsoft OneDrive (yalnız şifreli yedek) ve Brevo (yalnız doğrulama ve şifre sıfırlama e-postaları). Bu yüzden bilgilerin yurt dışında işlenir.',
  ]],
  ['Telefonunda ne saklanır?', [
    'Oturum için bir çerez (uygulamayı son kullandığın günden sonra 7 gün) ve internet yokken de açılması için grubunun son hali. Çıkış yapınca ikisi de silinir ve oturum sunucuda da kapanır; internet yokken çıkarsan bu, site bağlantı varken yeniden açılınca yapılır. 7 gün kullanılmayan cihazda grup verisi, uygulama bir daha açıldığında silinir.',
    'Bu bilgiler tarayıcıda ayrıca şifrelenmez: cihazı kullanan başka biri görebilir. Başkalarıyla paylaştığın bilgisayarda girişte "Bu ortak bir cihaz"ı seç; bilgiler yalnız o sekmede durur, sekme kapanınca silinir, oturum en geç 12 saatte biter.',
    'Sitenin kendi dosyaları da internetsiz açılabilsin diye tarayıcıda durur; bunlarda kişisel bilgi yoktur.',
    'İnternetsiz eklediğin ve henüz gönderilmemiş kayıtlar çıkışta silinmez, aynı hesapla girince gönderilir; giriş ekranından da silebilirsin. Hesabını silersen onlar da silinir.',
  ]],
  ['Bildirim ve hata kaydı', [
    'Bildirim yalnız sen açarsan gönderilir. Tarayıcının verdiği bildirim adresi saklanır; bildirim Google, Mozilla, Microsoft ya da Apple sunucularından geçer. İçi boş gider: kim, ne, kaç lira yazmaz. Kapatınca ya da çıkış yapınca adres silinir.',
    'Uygulama beklenmedik bir hata verirse hatanın teknik metni ve ekranın yolu sunucuya gönderilir; hesabın, adın ve davet kodun eklenmez. Bunlar sunucunun geçici kayıtlarında ve veritabanında durur; 30 günden eskiler, yeni bir hata kaydedilirken silinir.',
  ]],
  ['Ne zaman silinir?', [
    'Hesabını "Gruplar" ekranından silebilirsin. Adın, e-postan ve şifren hesaptan hemen silinir.',
    'Silerken "Gruplardaki adımı da sil" seçiliyse (baştan seçilidir) gruplarda ve değişiklik geçmişinde adının yerine "Silinen üye" yazılır. Seçimi kaldırırsan adın, kimin kime borçlu olduğu anlaşılsın diye gruplarda kalır.',
    'Harcamalar, fişler ve geçmiş diğer üyelerin hesabı bozulmasın diye kalır. Harcama açıklamasına ya da itiraz notuna elle yazılmış adlar değişmez. Senden başka üyesi olmayan gruplar bütün kayıtları ve fişleriyle hemen silinir; son üyesi ayrılan grup da öyle.',
    'Silinen bilgiler günlük yedeklerde bir süre daha durur: bilgisayarda ve OneDrive\'da en yeni 30, Neon\'da en yeni 3 yedek tutulur. OneDrive\'dan silinen yedek, çöp kutusunda bir süre daha kalabilir.',
    'Demo hesapları 24 saatten sonra, yeni bir demo açıldığında silinir.',
  ]],
  ['Hakların', [
    'KVKK\'nın 11. maddesine göre bilgilerinin bir kopyasını isteyebilir, düzeltilmesini ya da silinmesini talep edebilirsin.',
    `İletişim: ${CONTACT}`,
  ]],
];

export default function Privacy() {
  return (
    <ScrollView tabIndex={0} style={s.screen} contentContainerStyle={s.content}>
      <Backdrop />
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
