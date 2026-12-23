# Performans ölçümü

**Grup:** 100 kişi, 10.000 harcama, 50.000 katılımcı kaydı. **Ortam:** geliştirme bilgisayarı, yerel PostgreSQL, 22 Aralık 2026. Yayındaki ücretsiz sunucu daha yavaştır; buradaki sayılar canlı site ölçümü değildir. Aynı test CI'da her gönderimde koşar, sonucu iş özetindedir.

| İşlem | Süre | Boyut |
|---|---|---|
| Grup özeti | 36 ms | 9 KB |
| Yoklama, değişiklik yok (15 saniyede bir) | 3 ms | 0 KB |
| Bir ayın harcamaları | 155 ms | 422 KB |
| Bütün harcamalar (cihazda ilk açılış) | 906 ms | 4,9 MB |
| Geçmiş, ilk ve eski sayfa | 2 ms | 21 KB |
| CSV | 133 ms | 1,1 MB |
| Aynı anda 20 yoklama | 982 istek/sn, p95 115 ms | |
| Aynı anda 20 yazma (23 Aralık) | 483 istek/sn, p95 154 ms | |

Yazma hızı 678'den 483 istek/sn'ye indi: günlük sınır artık her yazma isteğini veritabanında sayıyor. Bir kullanıcıya dakikada 60 yazma izni olduğu için bu bedel kabul edildi.

`EXPLAIN ANALYZE`: ana sorgular 0,05 ile 2,3 ms arasında. Yeni indeks eklenmedi: aylık sorgu grubun 10.000 satırını okuyup süzüyor, 2,3 ms sürüyor. Bir grup 100.000 kaydı geçerse `(GroupId, Date)` indeksi ve tarih aralığıyla sorgu gerekir.

Bakiye ve istatistik cihazda hesaplanır, veritabanına yük bindirmez.

**Bu testin sınırı:** uygulamada bir grupta en çok 50 kişi olabilir; 100 kişi yalnız ölçüm için doğrudan veritabanına yazıldı.
