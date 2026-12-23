# Performans ölçümü

**Ortam:** geliştirme bilgisayarı (Windows 11), yerel PostgreSQL 19, API ile veritabanı aynı makinede, 23 Aralık 2026. Yayındaki ücretsiz sunucu daha yavaştır; onun ölçümü aşağıda, "Canlı site" bölümündedir.

**Veri:** bir grupta 100 kişi; önce 10.000 harcama ve 50.000 katılımcı kaydı, sonra 100.000 harcama ve 500.000 katılımcı kaydı. **Eşzamanlılık:** 20 istemci. Tek işlemlerde süre, tekrarların ortancasıdır (p50).

## İyileştirme öncesi ve sonrası

| İşlem | 10 bin, önce | 10 bin, sonra | 100 bin, önce | 100 bin, sonra |
|---|---|---|---|---|
| Bütün harcamalar (cihazda ilk açılış) | 703 ms | **91 ms** | 8.566 ms | **655 ms** |
| Bir ayın harcamaları | 122 ms | **38 ms** | 641 ms | **104 ms** |
| Yoklama, değişiklik yok | 5 ms | 4 ms | 14 ms | 10 ms |
| 20 istemci aynı anda yoklama | 3.740 istek/sn | **5.382 istek/sn** | 855 istek/sn, p95 26 ms | **1.930 istek/sn, p95 13 ms** |
| Grup özeti | | | 168 ms | 174 ms |
| CSV | | | 1.126 ms | 1.134 ms |

Özet ve CSV değişmedi: ikisi de grubun bütün kayıtlarını okur.

## Darboğazlar

| Bulgu (`EXPLAIN ANALYZE`, 100 bin kayıt) | Çözüm | Önce | Sonra |
|---|---|---|---|
| Fiş sayımı bütün tabloyu tarıyordu (Seq Scan) | Yalnız fişli kayıtları tutan indeks (Index Only Scan) | 6,2 ms | 0,02 ms |
| Aylık sorgu grubun bütün kayıtlarını okuyup ayıklıyordu | `(GroupId, Date)` indeksi ve tarih aralığı | 24,8 ms | 1,7 ms |
| Harcamaların katılımcıları parça parça, uzun kimlik listeleriyle isteniyordu | Tek sorgu | 8.566 ms (ilk açılışın tamamı) | 655 ms |

## Yazma hızı ve bedeli

| Durum | 20 istemci aynı gruba yazarken |
|---|---|
| Günlük sınır yokken | 678 istek/sn |
| Günlük sınır veritabanında sayılınca | 483 istek/sn, p95 154 ms |
| Grup kilidiyle | 248 istek/sn, p50 57 ms, p95 224 ms |

Grup kilidi hızı yarıya indirdi, ama aynı kimlikle eşzamanlı ekleme ve kişi silme yarışlarında çıkan 500 hatalarını kaldırdı. Kilit yalnız aynı gruba yazanları sıraya koyar; bir kullanıcının dakikada 60 yazma izni vardır.

Bakiye ve istatistik cihazda hesaplanır, veritabanına yük bindirmez.

## Canlı site

23 Aralık 2026, `b3662ef`, ev internetinden Render'daki ücretsiz sunucuya. 5 demo hesabı, her basamak 12 saniye. Süreye ağ da dahildir; demo grubunda 20 kadar harcama vardır.

| İş | Eşzamanlı istemci | İstek | p50 | p95 | En uzun | Hata |
|---|---|---|---|---|---|---|
| Okuma | 1 | 86 | 121 ms | 239 ms | 391 ms | 0 |
| Okuma | 5 | 353 | 179 ms | 274 ms | 524 ms | 0 |
| Okuma | 10 | 488 | 206 ms | 308 ms | 1.105 ms | 0 |
| Okuma | 20 | 510 | 405 ms | 908 ms | 1.575 ms | 0 |
| Yazma | 10 | 200 | 599 ms | 801 ms | 906 ms | 0 |

Sunucu saniyede 40 kadar okumada doyuyor: istemci 10'dan 20'ye çıkınca istek sayısı artmadı, süre iki katına çıktı. Açık her uygulama en sık 15 saniyede bir sorar. Daha fazla yük için ilk adım ücretli sunucudur; daha uzun ve daha ağır yük denenmedi.

## Tekrarlamak

Canlı site: `node api/araclar/canli-yuk.mjs` (yalnız kendi siteniz için; hata %5'i geçerse durur). Yerel ölçüm:

`api/OrtakHesap.Api.Tests/PerformanceTests.cs` iki boyutu da ölçer; `TEST_POSTGRES` ile bir PostgreSQL adresi verilince koşar, `PERF_REPORT` sonucu dosyaya yazar. CI her gönderimde koşar, sonucu iş özetindedir.

## Sınırları

- Test sunucusu testlerle aynı süreçtedir: ağ gecikmesi yoktur, işlemciyi paylaşırlar.
- Uygulamada bir grupta en çok 50 kişi olabilir; 100 kişi yalnız ölçüm için doğrudan veritabanına yazıldı.
- Canlı sitenin son 24 saatlik p50, p95 ve hata sayısı uygulamada: Hesabım, Sistem durumu.
