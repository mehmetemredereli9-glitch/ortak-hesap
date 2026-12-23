# Yol haritası durumu

23 Aralık 2026. 🟢 çalıştırılıp doğrulandı · 🔵 hazır, tam doğrulanmadı · 🟡 kısmen · ⬜ yapılmadı

| No | Madde | Durum | Kanıt ya da eksik |
|---|---|---|---|
| 1 | Program.cs modüler | 🟢 | 1269 satırdan yaklaşık 100'e indi |
| 2 | Uç noktaları ayır | 🟢 | Konu başına bir dosya |
| 3 | Servis katmanı | 🟢 | Grup, kişi, harcama ve fiş servisleri `Result` döner, HTTP tipi kullanmaz; bir test bunu denetler. `Auth/` bilerek dışarıda ([ADR 0005](adr/0005-dogrulama-ve-katmanlar.md)) |
| 4 | DTO standardı | 🟢 | `Contracts.cs` |
| 5 | Merkezi hata yakalama | 🟢 | `Observability.cs` |
| 6 | Doğrulama yapısı | 🟢 | Kütüphanesiz, ortak işlevlerle ([0005](adr/0005-dogrulama-ve-katmanlar.md)) |
| 7 | Kod tekrarı | 🟢 | Bölme sırasında gözden geçirildi |
| 8 | Dependency Injection | 🟢 | |
| 9 | API sürüm stratejisi | 🟢 | [0003](adr/0003-api-surumu.md) |
| 10 | OWASP API testleri | 🟢 | [guvenlik.md](guvenlik.md); bağımsız sızma testi değil |
| 11 | IDOR | 🟢 | `SecurityTests` |
| 12 | Her uçta üyelik | 🟢 | Liste uygulamadan okunur, yeni uç kaçamaz |
| 13 | JWT ve oturum | 🟢 | Mevcut testler |
| 14 | Deneme yanılma | 🟢 | Mevcut testler |
| 15 | Dosya yükleme | 🟢 | 23 Aralık incelemesi HEIC diye video kabul edildiğini buldu; düzeltildi, `RulesTests` |
| 16 | SQL enjeksiyonu | 🟢 | `SecurityTests` |
| 17 | CORS | 🟢 | Yayında kapatıldı |
| 18 | Günlükte hassas bilgi | 🟢 | Bütün günlük satırları okundu |
| 19 | Güvenlik başlıkları | 🟢 | `SecurityTests` |
| 20 | Bağımlılık taraması | 🟢 | GitHub'da `5780141` ile koştu, kritik npm ve yüksek NuGet açığı yok |
| 21 | EXPLAIN ANALYZE | 🟢 | [performans.md](performans.md) |
| 22 | Eksik indeks | 🟢 | 100 bin kayıtta iki eksik indeks bulundu ve eklendi ([performans.md](performans.md)) |
| 23 | N+1 | 🟢 | Ana sorgular incelendi |
| 24 | Sayfalama | 🟢 | Geçmiş sayfalı, harcamalar ay ay |
| 25 | Transaction | 🟢 | Mevcut testler |
| 26 | Eşzamanlı düzenleme | 🟢 | Eski sürümle düzenleme 409 alır |
| 27 | Yedeği doğrula | 🟢 | Gerçek yedek alındı, 13 dosyanın özeti eşit |
| 28 | Geri yükleme | 🟢 | CI her gönderimde dener |
| 29 | Büyük veri | 🟢 | 100 kişi, 10.000 ve 100.000 harcama |
| 30-36 | İnternetsiz çalışma ve kuyruk | 🟢 | Tarayıcı testleri. 23 Aralık incelemesi testlerin kaçırdığı üç hata buldu (silme, gönderim sırası, eski düzenleme), aynı günkü ikinci bakış iki hata daha (cevabı kaybolan eklemenin düzenlenmesi, ortak cihazda çift kayıt); düzeltildi, her birinin testi var. Sunucu hatasında sonsuz deneme de kaldırıldı |
| 37 | Eşitleme durumu | 🟢 | "Gönderiliyor", "Gönderilemeyenler" |
| 38 | Tasarım sistemi | 🟢 | `src/theme.ts`, `src/ui.tsx`, `src/Icon.tsx`; açık ve karanlık tema |
| 39 | Yükleniyor durumu | 🟢 | Ortak `Loading` |
| 40 | Hata mesajları | 🟢 | Teknik ayrıntı yerine kod |
| 41 | Boş ekranlar | 🟢 | Ana ekran, geçmiş, istatistik, kişi |
| 42 | Form doğrulama | 🟢 | Ekranda ve sunucuda |
| 43 | Ekran boyutları | 🟢 | 320, 390, 768 px; 320'deki taşma düzeltildi |
| 44 | Erişilebilirlik | 🟢 | WCAG 2.1 A/AA otomatik taraması 13 ekranda, iki temada temiz, her gönderimde koşar |
| 45 | Gereksiz istek | 🟢 | Değişiklik yoksa 0 KB cevap |
| 46 | Uzun liste | 🟢 | 50'şer çizilir, tarayıcı testi var |
| 47 | Açılış süresi | 🟢 | Yerelde ilk 0,7-1,4 sn, sonraki 0,1-0,3 sn |
| 48 | Birim kapsamı | 🟢 | Hesap mantığında satır %100, dal %97. Rastgele 500 grupta kuruş kaybı aranır |
| 49 | Entegrasyon kapsamı | 🟢 | Sayılar [test-raporu.md](test-raporu.md) içinde; CI sınırı %90 ve %70 |
| 50 | Gerçek cihazda E2E | 🟡 | Site, Redmi Note 13 Pro'da (Android 15, Chrome 159) USB üzerinden betikle denendi: demo, harcama, internetsiz kayıt, sekme kapanıp açılınca kaydın durması, bağlantı gelince bir kez gönderim, anlık haber, istatistik, karanlık tema; sunucuya erişim tarayıcıdan engellendi, telefonun interneti kapatılmadı (son deneme: 0a3d0cc). iPhone'da proje sahibi elle denedi. Android uygulaması yalnız Android 14 emülatöründe denendi, gerçek telefona kurulmadı |
| 51 | Otomatik güvenlik testi | 🟢 | `SecurityTests` |
| 52 | Yük testi | 🟢 | 20 eşzamanlı istemciyle okuma ve yazma, PostgreSQL'de. Canlı sitede 20 eşzamanlı istemciye kadar 1.637 istek, hata yok ([performans.md](performans.md)) |
| 53 | CI tamamı yeşil | 🟢 | `5780141` gönderiminde üç iş de yeşil (23 Aralık 2026) |
| 54 | Raporları Actions'ta yayımla | 🟢 | Özet ve rapor dosyası yükleyen adımlar `5780141` koşusunda hatasız bitti |
| 55 | Regresyon testleri | 🟢 | |
| 56 | Merkezi günlük | 🟢 | Sunucu ve uygulama hataları veritabanında 30 gün durur ([isletim.md](isletim.md)), testli; hata dışındaki günlükler Render'da |
| 57 | Hata izleme | 🟢 | Sentry'siz ([0004](adr/0004-hata-izleme.md)) |
| 58 | Performans metrikleri | 🟢 | `/health/metrics` ve uygulamada Sistem durumu panosu: uçlar, süre dağılımı, sorgular; istenirse OpenTelemetry |
| 59 | Sağlık uçları | 🟢 | `/health/ready` eklendi |
| 60 | Docker imajı | 🟢 | İmaj GitHub'da derlenip tarayıcıyla denendi, Render'da yayında |
| 61 | Yayın / geliştirme ayrımı | 🟢 | [isletim.md](isletim.md) |
| 62 | Gizli anahtarlar | 🟢 | Depoda yok |
| 63 | Otomatik yedek | 🟢 | Her gün, üç yerde |
| 64 | Geri dönüş planı | 🟢 | [isletim.md](isletim.md); eski sürüm yeni veritabanıyla yerel PostgreSQL'de denendi. Render'daki Rollback düğmesine basılmadı |
| 65 | Canlı izleme | 🟢 | `nabiz.yml` `f26a63e` gönderiminde koştu; Render yalnız bütün işler yeşilse yayımladığı için geçtiği yayından anlaşıldı |
| 66-69 | README, mimari, ER, API | 🟢 | Eksik uç nokta testi düşürür |
| 70 | Ekran görüntüleri | 🟢 | README |
| 71 | Kurulum | 🟢 | README |
| 72 | Demo hesabı | 🟢 | Giriş ekranında |
| 73 | Test sonuçlarını yayımla | 🟢 | 54 ile aynı |
| 74 | Düzenli commit | 🟢 | |
| 75 | ADR | 🟢 | [8 karar](adr/README.md) |
| 76 | Bildirim | 🟢 | Web: Edge'e Microsoft bildirim servisi üzerinden gerçek bildirim geldi (0,5 sn). Android uygulamasında yok, Firebase gerekir |
| 77 | Kategoriler | 🟢 | Zaten vardı |
| 78 | Aylık rapor | 🟢 | |
| 79 | PDF | 🟢 | Web'de rapor içeriği testli; Android emülatöründe yazdırma önizlemesi açıldı |
| 80 | Bütçe | 🟢 | |
| 81 | Karşılaştırma | 🟢 | Kategori kategori, önceki dönemle |
| 82 | Çoklu dil | 🟢 | Türkçe ve İngilizce; gizlilik metni Türkçe |
| 83 | Kişi limiti | 🟢 | |

23 Aralık 2026'da iki kod incelemesi yapıldı: ilkinde 9 bulgu, ikincisinde silme, kuyruk, pay toplamı ve çift ödeme hataları çıktı; düzeltildi. Dışarıdan bir güvenlik uzmanı incelemedi.
