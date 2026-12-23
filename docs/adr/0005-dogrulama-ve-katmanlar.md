# 0005: Doğrulama kütüphanesi ve ek katman yok

**Durum:** kabul edildi

## Sorun

FluentValidation, repository ve her uç noktaya bir servis sınıfı yaygın kalıplardır.

## Karar

Doğrulama kurallarının çoğu veritabanına bakar (kişi bu grupta mı, paylar toplama eşit mi) ve `ExpenseService` ile `GroupService` içindeki ortak işlevlerdedir. EF Core zaten depo katmanıdır. Yalnız birden çok uç noktanın kullandığı kural servise taşınır.

## Bedeli

Kısa uç noktalarda iş kuralı HTTP koduyla yan yanadır. İkinci bir istemci türü (arka plan işi gibi) aynı kuralı isterse servise taşınır.
