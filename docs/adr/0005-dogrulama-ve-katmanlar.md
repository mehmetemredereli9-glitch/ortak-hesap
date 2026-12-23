# 0005: Doğrulama kütüphanesi ve ek katman yok

**Durum:** kabul edildi

## Sorun

FluentValidation, repository ve her uç noktaya bir servis sınıfı yaygın kalıplardır.

## Karar

Doğrulama kurallarının çoğu veritabanına bakar (kişi bu grupta mı, paylar toplama eşit mi) ve `ExpenseService` ile `GroupService` içindeki ortak işlevlerdedir. EF Core zaten depo katmanıdır. Grup, kişi ve harcama işlemleri servis sınıflarındadır; uç nokta dosyaları yalnız adresleri eşler.

Servisler HTTP bilmez: kullanıcı kimliğini `Guid` olarak alır, `Result` döner. Durum koduna tek yer çevirir (`Common.Http`). İlk sürümde servisler `IResult` dönüyordu; 23 Aralık 2026'da ayrıldı.

## Bedeli

Giriş ve hesap işlemleri (`Auth/`) bu ayrımın dışındadır: çerez yazmak ve oturum açmak zaten HTTP işidir. Yalnız okuyan sorgular da uç noktanın içindedir; ortak kural taşımazlar.

Servisler `DbContext`'i doğrudan kullanır. Sahte veritabanıyla değil, gerçek SQLite ve PostgreSQL ile test edilirler.
