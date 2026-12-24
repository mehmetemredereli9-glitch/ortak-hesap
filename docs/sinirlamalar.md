# Bilinen sınırlamalar

Uygulamanın bilerek yapmadığı ya da henüz kanıtlanmamış yanları. Tarih: 24 Aralık 2026.

## Çalışma ortamı

- Site ücretsiz planlarda çalışır. Sunucu tektir; sunucu yeniden başlarken site kısa süre cevap vermeyebilir. Çalışma süresi garantisi yoktur.
- Otomatik iPhone testleri WebKit motoruyla koşar; bu gerçek iPhone değildir. Gerçek iPhone'da site yalnız elle, kısaca denendi.
- Performans ölçümleri geliştirme bilgisayarında ve GitHub Actions'ta yapıldı. Canlı sitede yalnız 20 eşzamanlı istemciye kadar, bir dakikalık yük denendi: hata yok, saniyede 40 kadar okumada doyuyor ([performans.md](performans.md)).
- Dakikalık istek sınırları sunucunun belleğindedir: birden çok sunucuya geçilirse sınır sunucu başına işler. Günlük yazma sınırı ve ödeme kilidi veritabanındadır, bundan etkilenmez.
- Fiş fotoğrafları veritabanında durur. Bütün uygulama için 250 MB, grup ve kişi başına 50 MB ayrılmıştır. Birkaç hesap açan biri ortak alanı yine doldurabilir; alan dolunca fiş eklenemez, harcama kaydı sürer.

## Telefon uygulaması

- Android uygulaması emülatörde denendi, gerçek telefona kurulmadı ve mağazada değildir. Site gerçek Android telefonda denendi.
- iOS uygulaması derlenmedi. iPhone'da site tarayıcıdan kullanılır.
- Bildirim yalnız web'dedir.
- Telefon uygulaması açıkken sistem teması değişirse yeni tema uygulama yeniden açılınca görünür. Web'de hemen değişir.

## İnternetsiz çalışma

- Yalnız harcama ve ödeme ekleme, düzenleme, silme internetsiz çalışır. Kişi ekleme, davet, itiraz ve ayarlar bağlantı ister.
- Anlık haber tek sunucuya göredir; ikinci sunucu açılırsa ara katman gerekir ([ADR 0008](adr/0008-anlik-haber.md)). O durumda da yoklama çalışır.
- Bağlantı kayıt sırasında donarsa uygulama cevabı en çok 45 saniye bekler, sonra kaydı cihaza alır. İnternet tümden kapalıysa beklemez.
- Çakışmada alan alan birleştirme yoktur: ilk kaydeden kazanır, ikinciye sorulur ([ADR 0002](adr/0002-cevrimdisi-kuyruk.md)).
- Web'de internetsiz seçilen fiş fotoğrafı sayfa yenilenince kaybolabilir. Harcama gönderilir, fişi yeniden eklemek gerektiği söylenir.
- Ortak cihaz seçeneğiyle girilince internetsiz kayıt tutulmaz.
- Tarayıcının site verisini silmek, gönderilmemiş kayıtları da siler.

## Güvenlik

- Güvenlik denetimi proje içinde yapıldı; bulgular ve düzeltmeleri [guvenlik.md](guvenlik.md) içindedir. Dışarıdan bakacak kişi için kapsam: [guvenlik-incelemesi.md](guvenlik-incelemesi.md).
- Fişin türü ve iskeleti denetlenir; resmin tamamı çözülmez ve virüs taraması yoktur. Tarayıcı dosyayı yalnız bildirilen resim türüyle açar.
- İki adımlı giriş yoktur.
- Yazma sınırı isteği yapan kullanıcıyı sayar; çok sayıda hesap açan birine karşı koruma yalnız IP başına kayıt sınırıdır.

## İşlev

- Bakiye, hesaplaşma ve istatistik yalnız ₺ üzerindendir. Harcama 7 yabancı parayla girilebilir; kur internetten alınmaz, elle yazılır. Ödeme kaydı yalnız ₺'dir.
- Grubu kuran ayrılırsa yöneticilik en eski üyeye geçer; geri dönse de onda kalır. Yöneticilik elle devredilemez.
- Bir grupta en çok 50 kişi olabilir.
- Uygulama para aktarmaz, yalnız kim kime ne ödeyecek gösterir.
