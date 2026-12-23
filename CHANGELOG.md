# Sürüm notları

Sürüm numarası [anlamsal sürümlemeye](https://semver.org/lang/tr/) göre verilir. Her sürümün etiketi ve GitHub yayını vardır.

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
