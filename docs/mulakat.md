# Mülakat soruları

Projeyi anlatırken gelebilecek sorular, kısa cevaplar ve kodda bakılacak yer. Ezberlemek yerine dosyayı açıp cevabı kendi cümlenizle kurun.

**Bakiyeyi neden saklamıyorsunuz?** Saklanan bakiye kayıtlarla çelişebilir. Her seferinde harcamalardan hesaplanınca tek doğru kaynak kalır ve internetsiz kayıtların geliş sırası sonucu değiştirmez. Bedeli: bütün kayıtlar cihazda olmalı; ay ay eşitleme bunun için var. `src/domain/settle.ts`, [ADR 0001](adr/0001-kurus-ve-hesaplanan-bakiye.md)

**100 ₺ üç kişiye nasıl bölünür?** Tutar kuruş olarak tam sayıdır: 33,34 + 33,33 + 33,33. Artan kuruş sırası belli olan listeye göre dağıtılır, bu yüzden her cihazda aynı kişiye düşer. Test, rastgele 500 grupta toplamların tuttuğunu arar.

**İnternetsiz eklenen kayıt iki kez giderse?** Kimliği cihaz üretir. Sunucu aynı kimliği ikinci kez görünce yeni kayıt açmaz, var olanı döner. Cevap yolda kaybolsa da güvenlidir. `ExpenseCommands.cs`, `src/domain/queue.ts`

**Aynı kimlik aynı anda iki istekle gelirse?** İkisi de "yok" görüp eklemeye kalkardı, biri 500 alırdı. Gruptaki yazmalar artık `pg_advisory_xact_lock` ile sıraya giriyor. Bedeli ölçüldü: aynı gruba 20 istemci yazarken hız yarıya indi. [performans.md](performans.md)

**İki kişi aynı kaydı düzenlerse?** İlk kaydeden kazanır. Kayıt sürüm numarası taşır; eski sürümle gelen 409 alır ve kullanıcıya sorulur. Alan alan birleştirme yok: parada yanlış birleştirme, sormaktan kötüdür. [ADR 0002](adr/0002-cevrimdisi-kuyruk.md)

**Veritabanı düşerse?** Sunucu 503 döner, uygulama bunu geçici sayıp kaydı cihazda tutar. Veritabanı dönünce kendiliğinden gider. `kesinti.mjs` bunu her gönderimde dener.

**SignalR neden veri taşımıyor?** Taşısaydı ikinci bir yetki kuralı ve sıra sorunu doğardı. Yalnız "değişti" der. [ADR 0008](adr/0008-anlik-haber.md)

**Başkasının harcamasına kimliğini bilerek erişilir mi?** Hayır. Kayıt hep grup kimliğiyle birlikte aranır, grup yolu üyelik süzgecinden geçer. Test uç nokta listesini uygulamadan okur, yeni eklenen uç da denetlenir. `SecurityTests.cs`

**Token nerede duruyor?** Web'de HttpOnly çerezde, JavaScript okuyamaz. Telefonda `expo-secure-store`'da. Her token bir oturum satırına bağlıdır; satır silinince token hemen geçersizdir. Bedeli: her istekte bir veritabanı sorgusu.

**Neden repository katmanı ve FluentValidation yok?** EF Core zaten depo katmanı; kuralların çoğu veritabanına bakıyor. Testler sahte değil gerçek SQLite ve PostgreSQL ile koşuyor. [ADR 0005](adr/0005-dogrulama-ve-katmanlar.md)

**En büyük performans kazancı neydi?** 100 bin kayıtta ilk açılış 8,6 saniyeden 0,7'ye indi. Neden: katılımcılar uzun kimlik listeleriyle parça parça isteniyordu; tek sorguya çevrildi. Aylık sorguya `(GroupId, Date)` indeksi eklendi.

**Neyi kanıtlayamıyorsunuz?** Canlı sitenin kaç kullanıcı kaldırdığını, bağımsız bir güvenlik incelemesinden geçtiğini ve mağazadan kurulan uygulamanın davranışını. [sinirlamalar.md](sinirlamalar.md)

## Önce okunacak beş dosya

1. `src/domain/settle.ts`: bölüşüm ve hesaplaşma
2. `src/domain/queue.ts`: internetsiz kuyruk
3. `api/OrtakHesap.Api/Expenses/ExpenseCommands.cs`: ekleme, düzenleme, silme kuralları
4. `api/OrtakHesap.Api/Program.cs`: kimlik, yetki süzgeci, uç noktalar
5. `api/OrtakHesap.Api.Tests/SecurityTests.cs`: neye karşı korunuyor
