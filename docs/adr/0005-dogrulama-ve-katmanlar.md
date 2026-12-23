# 0005: Doğrulama kütüphanesi ve ek katman yok

**Durum:** kabul edildi

## Sorun

FluentValidation, repository ve her uç noktaya bir servis sınıfı yaygın kalıplardır.

## Karar

Doğrulama kurallarının çoğu veritabanına bakar (kişi bu grupta mı, paylar toplama eşit mi) ve `ExpenseService` ile `GroupService` içindeki ortak işlevlerdedir. EF Core zaten depo katmanıdır. Grup, kişi ve harcama işlemleri servis sınıflarındadır; uç nokta dosyaları yalnız adresleri eşler.

## Bedeli

Servisler `IResult` döner, yani HTTP'den bütünüyle bağımsız değildir. Aynı kuralı arka plan işi gibi başka bir istemci isterse dönüş tipi ayrılır.
