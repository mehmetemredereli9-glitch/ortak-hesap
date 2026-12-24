# Sürüm notları

Sürüm numarası [anlamsal sürümlemeye](https://semver.org/lang/tr/) göre verilir. Her sürümün etiketi, 1.1.0 ve sonrasının GitHub yayını vardır.

## 1.3.2 (24 Aralık 2026)

### Düzeltilen

Proje içindeki güvenlik denetiminde bulunanlar ([ayrıntı](docs/guvenlik.md)):

- Grup arkadaşı, silinen hesaba verilecek adresi tahmin edip onunla kayıt olarak başkasının hesap silmesini engelleyebiliyordu; adres artık rastgeledir.
- Metinde sıfır karakteri (`\0`) gönderilince sunucu 500 veriyordu; artık 400.
- Açıklamadaki satır başı karakteri (`\r`) dışa aktarılan dosyada satırı bölebiliyordu.

## 1.3.1 (24 Aralık 2026)

### Düzeltilen

- Şifre değişirken arka planda süren istek kullanıcıyı giriş ekranına atabiliyordu; artık yeni oturumla yinelenir.
- Cihazın deposu doluysa internetsiz kayıt saklanamıyor, sebebi de söylenmiyordu. Önce öteki grupların cihazdaki kopyası silinip yer açılır; yine sığmazsa nedeni yazılır ve form açık kalır.
- Site birkaç dakika boş kaldıktan sonra gelen ilk istek, uyuyan veritabanının kopardığı bağlantı yüzünden 503 alabiliyordu; boş bağlantı artık veritabanı uyumadan bırakılır.
- Gruptan ayrılıp dönen kurucu yöneticiliği kendiliğinden geri alıyordu; artık yöneticilik devralan üyede kalır.

## 1.3.0 (24 Aralık 2026)

### Yeni

- **Döviz:** harcama $, €, £, CHF, SEK, ₾ ya da ₼ ile girilebilir. Kur elle yazılır, ₺ karşılığı hemen görünür ve o harcamada sabit kalır. Gruptaki son kur sonraki harcamada dolu gelir. Dışa aktarılan dosyada döviz tutarı ve kur da vardır.

### Düzeltilen

- Gruptan ayrıldıktan sonra hesabını adıyla silen kişinin eski adı diğer üyelerin cihazında kalabiliyordu.
- Üye tam o anda çıkarılırken iptal edilmiş kodla geri girebiliyordu; grup silinirse katılan 500 alıyordu.
- Aynı anda birkaç kez yenilenen davetten birden çok geçerli kod kalıyordu.
- Şifre, e-posta değiştirme ve hesap silmede yanlış şifre denemeleri artık girişteki gibi bekletilir.
- Bir yıldan eski tarihli kayıt sessizce bugüne yazılıyordu; artık reddedilir ve düzeltilmesi istenir.
- Cevabı kaybolan grup kurma isteği yinelenince ikinci grup açılıyordu.
- Hiçbir şey değişmeden kaydedilen düzenleme geçmişe boş satır düşürüyordu.
- Pay çubuğu çok hızlı sürüklenince bırakıldığı yerin biraz gerisinde kalabiliyordu.

### Değişen

- Dil seçilmediyse uygulama tarayıcının diliyle açılır: Türkçe değilse İngilizce.

## 1.2.0 (23 Aralık 2026)

### Düzeltilen

- İnternetsiz eklenen bir harcamanın düzenlemesinden vazgeçince harcamanın kendisi de kuyruktan siliniyordu.
- Tarayıcıya oturum anahtarı cevap gövdesinde de gidiyordu; artık yalnız HttpOnly çerezde.
- Cevabı kaybolan ekleme, kişi o arada silindiyse yeniden gönderilince reddediliyordu; artık kayıtlı sayılır.
- Tutarla bölme boş alanlarla açılıyordu; eşit payla dolu gelir. Pay çubuğunu sona çekip geri getirmek ötekilerin payını bozmaz.
- Aynı e-postayla aynı anda gelen iki kayıttan biri 500 alıyordu; 409 alır.
- İngilizcede bazı sunucu hataları ve geçmiş ayrıntıları Türkçe kalıyordu.

### Değişen

- Hata cevaplarında değişmez bir `code` vardır.
- Bir bağlantıdan günde en çok 40 demo açılır. Demo açılırken şifre özeti hesaplanmaz.
- Harcama düzenlenirken ya da silinirken fişi veritabanından okunmaz.
- `src/api.ts` oturum, internetsiz kuyruk ve uç noktalar olarak üçe ayrıldı.
- Ön sayfa İngilizce, Türkçesi `README.tr.md`.

## 1.1.0 (23 Aralık 2026)

### Yeni

- **Finansal analiz paneli:** toplam ve önceki döneme göre değişim, grubun toplamı ile senin payını birlikte gösteren eğri, en yüksek kategoriler, kişi başına düşen, son harcamalar.
- **Sürüklenen pay çubukları:** tutarla bölmede birinin payı değişince fark diğerlerine dağılır; toplam kuruşu kuruşuna aynı kalır. Klavye ve ekran okuyucuyla da kullanılır.
- **Eşitleme ekranı:** bekleyen kayıtlar, son eşitleme zamanı, yeniden deneme. Çakışan düzenlemede senin yazdığın ile gruptaki hâl yan yana görünür.
- **Denetim kaydı:** önceki ve yeni değer yan yana, işlem türüne ve kişiye göre süzme. Bütçe, limit ve grup adında da önceki değer yazar.
- **Gözlem panosu:** süre dağılımı, en çok kullanılan uçlar, hata oranı, sorgu süreleri, bellek ve işlemci. Her istek günlüğe tek satır JSON düşer; OpenTelemetry izleri istenirse bir toplayıcıya gönderilir.
- **Tek komutla kurulum:** `docker compose up --build`.
- Demo grubunda üç kişinin hareketi, düzeltilmiş bir tutar ve açık bir itiraz vardır.

### Düzeltilen

- Aynı verinin iki yedeği satır sırası yüzünden farklı görünebiliyordu; yedek artık sabit sırayla yazılır.
- Aynı anda gelen iki itirazdan biri ötekinin notunu siliyordu. Silme ve itiraz da artık grup kilidiyle sıraya girer.

### Test

- PostgreSQL'de sıralı yarış denemeleri, yarıda kalan işlemin geri alınması, gövdeye eklenen fazladan alanların yok sayılması.
- iPhone görünümü testleri yayın ayarıyla, https üzerinden koşar.

## 1.0.0 (23 Aralık 2026)

İlk sürüm: harcama bölüşme, hesaplaşma, internetsiz çalışma, davet koduyla grup, itiraz, bütçe ve limit, istatistik, PDF ve CSV, açık ve karanlık tema, Türkçe ve İngilizce, anlık yenileme.
