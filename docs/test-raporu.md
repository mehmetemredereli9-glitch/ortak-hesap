# Test raporu

24 Aralık 2026, geliştirme bilgisayarında yayındaki düzenle koşuldu. Aynı testler her gönderimde GitHub Actions'ta da koşar; biri kırılırsa yayın olmaz. Güncel sonuç: [Actions](https://github.com/mehmetemredereli9-glitch/ortak-hesap/actions) sayfasındaki iş özeti.

| Test | Sonuç | Neye karşı |
|---|---|---|
| Hesap mantığı | 49 / 49 | Satır kapsamı %99, dal %96 |
| API, SQLite | 162 / 162, 2 test atlanır (yalnız PostgreSQL) | Satır kapsamı %93, dal %81 (CI sınırı %90 ve %70) |
| API, PostgreSQL | 165 / 165 | Yayındaki veritabanı türü |
| Tarayıcı | 108 / 108 | 54 senaryo; Chromium (Android ölçüsü) ve WebKit (iPhone ölçüsü), ikisi de yayın ayarıyla, WebKit https üzerinden |

## Canlı sitede

24 Aralık 2026, 1.3.2 (`249adaa`), demo hesaplarıyla betikle: 95 denemenin 95'i beklenen sonucu verdi. Döviz (internetsiz ekleme, tutmayan çevrim, CSV), davet yenileme, grup kurma tekrarı ve sıfır karakterinin reddi de içindedir. Hesap silme canlıda değil yerelde denenir. Grup, kişi, harcama, sıfır paylı bölme, ödeme, itiraz, bütçe, CSV, fiş ve grup silme; kimlikleri bilen yabancının 19 isteği (hepsi 403); imzasız, değiştirilmiş ve çıkıştan sonraki anahtar (401); hatalı tutar, bozuk JSON ve sahte fiş (400). E-postayla kayıt, giriş ve şifre sıfırlama canlıda değil yerelde denenir. SQL saldırısına benzeyen metni Render'ın önündeki Cloudflare uygulamaya varmadan keser (403).

## Kritik kurallar hangi testte

| Alan | Kural | Test |
|---|---|---|
| Kimlik doğrulama | Giriş istemeyen adresler sayılıdır, geri kalan her uç oturumsuz 401 verir | `Every_endpoint_needs_login_unless_listed_as_open` |
| | Çıkış, şifre değişimi ve cihaz kapatma oturumu hemen bitirir; değiştirilmiş token reddedilir | `Each_device_has_its_own_session…`, `Password_change_closes_other_sessions`, `Tampered_or_foreign_token_is_rejected` |
| Yetki | Kimlikleri bilen yabancı her grup ucunda 403 alır | `Every_group_endpoint_rejects_a_stranger…` |
| | Başka grubun kaydı ve fişi kendi grubundan da açılmaz | `Another_groups_ids_do_not_work_under_my_own_group` |
| Para | Payların toplamı tutara, bakiyelerin toplamı sıfıra eşittir (rastgele 500 grup) | `settle.test.ts` |
| | Bir kuruş fazla ya da eksik pay reddedilir; iki kişi birleşince kuruş kaybolmaz | `No_cent_is_lost…` |
| | Önerilen ödemeler yapılınca herkesin bakiyesi sıfırlanır | `settle.test.ts` |
| Ödeme | Aynı ödeme aynı anda iki kez gelirse bir kez yazılır | `Same_settlement_twice…` |
| İnternetsiz | Yeniden gönderilen kayıt ikinci kez açılmaz, silinen geri gelmez | `Offline_add_with_client_id_is_idempotent`, `Deleted_expense_does_not_come_back…` |
| | Geç gelen harcama ile o arada değişen ödeme birlikte sayılır | `Offline_expense_and_a_settlement_changed_meanwhile…` |
| | Sunucu hep hata verirse 8 denemede durur, kayıt kaybolmaz | `queue.test.ts`, `app.spec.ts` |
| Çakışma | Eski sürümle düzenleme ve silme 409 alır | `Stale_edit…`, `Stale_delete…` |
| | Aynı anda 20 istemcinin yazdığı her kayıt bir kez saklanır | `Concurrent_writes_are_all_saved_once` |
| Yarış | Silme, düzenleme ve itiraz hangi sırayla araya girerse girsin sonuç sıralı koşulmuş gibidir; kimse 500 almaz | `RaceTests` (13 ikili) |
| Geri alma | Yarıda kalan birleştirme hiçbir şeyi değiştirmez | `A_merge_that_fails_halfway_changes_nothing` |
| | Çakışan düzenlemede iki hâl gösterilir, kullanıcının seçtiği kalır | `app.spec.ts` |
| Pay çubuğu | Sürüklenen payda toplam kuruşu kuruşuna korunur, kimse eksiye düşmez | `settle.test.ts`, `app.spec.ts` |
| | Açılınca eşit payla doludur; sona çekip geri getirmek ötekilerin payını bozmaz | `settle.test.ts`, `app.spec.ts` |
| Vazgeçme | İnternetsiz eklenen kaydın düzenlemesinden vazgeçince ekleme kaybolmaz | `sender.test.ts`, `app.spec.ts` |
| Tarayıcı oturumu | Token cevap gövdesinde tarayıcıya gitmez | `A_browser_never_gets_the_token_in_the_body` |
| Döviz | ₺ karşılığı istemcide ve sunucuda aynı yuvarlanır; tutmayan çevrim reddedilir; eski uygulama döviz bilgisini bozmaz | `currency.test.ts`, `Foreign_currency_is_kept…`, `app.spec.ts` |
| Davet | Katılırken iptal edilen kod geçmez; aynı anda yenilenince tek kod kalır | `A_code_cancelled_while_joining…`, `Simultaneous_renewals…` |
| Hesap silme | Ad, kişinin daha önce ayrıldığı gruplarda da silinir ve diğer cihazlara ulaşır | `A_deleted_name_also_disappears…` |
| Şifre değişimi | O sırada yolda olan istek kullanıcıyı çıkışa atmaz, yeni oturumla yinelenir | `app.spec.ts` |
| Dolu depo | İnternetsiz kayıt için yer açılır, sığmazsa söylenir; bekleyen kayıt bir kez gider | `app.spec.ts` |
| Yöneticilik | Kurucu ayrılınca en eski üyeye geçer, kurucu dönse de onda kalır | `ApiTests` |
| Şifre denemesi | Açık oturumda da 5 yanlıştan sonra bekletilir | `Guessing_the_password_inside_a_session…` |
| Hata kodları | Sunucunun her hata metninin kodu, her kodun İngilizcesi vardır | `errors.test.ts` |
| Denetim kaydı | Süzgeçler hiçbir kaydı dışarıda bırakmaz; bütçe ve limitte önceki değer yazar | `Activity_is_filtered_by_type_and_person…` |
| Gözlem | Ölçümlerde adres ve kişi yoktur, yalnız adres kalıbı | `Metrics_show_routes_and_queries_without_addresses` |
| Fiş | HEIC diye gönderilen video, sahte resim ve 5 MB üstü dosya reddedilir | `RulesTests` |
| İstek sınırı | Reddedilen istek de günlük sayıya girer, grubu silmek sayıyı sıfırlamaz | `Daily_limit_is_counted_from_the_database` |
| Hata cevabı | Beklenmeyen hatada ayrıntı değil yalnız kod döner | `Unexpected_error_is_counted_and_hidden` |
| | Aynı kimlikle eşzamanlı ekleme bir kayıt açar, silme ve düzenleme yarışında 500 dönmez | `RulesTests` |
| Anlık haber | Yalnız o andaki üye ve açık oturum haber alır; bağlantı engellenirse yoklama çalışır | `LiveTests`, `app.spec.ts` |
| Kesinti | Veritabanı düşünce 503 döner, dönünce kayıt bir kez yazılır; sunucu yeniden başlayınca oturum ve kayıt durur | CI, "Kesinti provası" |
| Görünüm | 14 ekran açık ve karanlık temada WCAG 2.1 A/AA taramasından geçer; 320 px'te taşma yok, düğmeler en az 44×44 | `app.spec.ts` |
| Yedek | Alınan yedek boş veritabanına yüklenir, ikisi aynı çıkar | CI, `e2e` işi |

## Bu testlerin göstermediği

- Android uygulamasının gerçek telefonda çalışması: yalnız emülatörde denendi. 1.3.1 APK'sı ile: döviz çevirisi, internetsiz kayıt, kapatıp açma, bağlantı gelince bir kez gönderme, istatistik, karanlık tema. 1.2.0 APK'sı ile: sürüklenen pay çubuğu, eşitleme ekranı, analiz paneli, gözlem panosu. Kamerayla fiş çekme ve kamera izninin reddi 1.0.0 ile denendi, o kod değişmedi.
- Canlı sitenin 20 eşzamanlı istemciden fazlasında ya da uzun süreli yükte davranışı ([performans.md](performans.md)).
- iPhone sütunu WebKit motorudur, gerçek iPhone değildir.
- WCAG taraması otomatiktir; ekran okuyucuyla elle deneme yapılmadı.
- Güvenlik denetimi proje içinde yapıldı ([guvenlik.md](guvenlik.md)); dışarıdan inceleme sıradaki iştir.
