# Bağımsız güvenlik incelemesi: kapsam

**Durum: yapılmadı.** Bu belge, incelemeyi yapacak ve projede çalışmamış kişi içindir. Sonucu o kişi yazar.

## Ortam

İncelemeyi canlı sitede değil kendi bilgisayarınızda yapın; kurulum [README](../README.md) "Çalıştırma" bölümündedir. Canlı site ücretsiz sunucudadır ve başkalarının verisi vardır: yük, tarama ve deneme yanılma yapmayın.

## Bakılacaklar

| Konu | Soru | Başlangıç |
|---|---|---|
| Yetki | A grubunun üyesi, B grubunun harcama, kişi ya da fiş kimliğiyle bir şey okuyup değiştirebiliyor mu? | `Program.cs`, `Expenses/`, `Groups/` |
| Oturum | Çıkış, şifre değişimi ve hesap silmeden sonra eski token bir yerde işe yarıyor mu? | `Auth/` |
| Giriş | Deneme yanılma beklemesi aşılabiliyor ya da başkasını kilitlemek için kullanılabiliyor mu? | `Auth/LoginGuard.cs` |
| Davet | Kod tahmin edilebiliyor mu? "Bu kişi benim" ile başkasının hesabı alınabiliyor mu? | `Groups/MembershipService.cs` |
| Fiş | Resim olmayan ya da zararlı dosya kabul ettirilebiliyor mu? | `Expenses/ImageFormat.cs` |
| Anlık haber | Üye olmayan ya da çıkarılan biri haber alabiliyor mu? | `Live.cs` |
| Para | Yarışla çift kayıt, kayıp kuruş ya da başkasının düzenlemesini ezme mümkün mü? | `Expenses/ExpenseCommands.cs` |
| Sızıntı | Hata cevabında, günlükte ya da `/api/health/*` adreslerinde kişisel bilgi var mı? | `Startup/Observability.cs` |

Bilinen ve kabul edilenler [guvenlik.md](guvenlik.md) ve [sinirlamalar.md](sinirlamalar.md) içindedir.

## Rapor biçimi

Her bulgu için: önem (kritik, yüksek, orta, düşük), adım adım nasıl yapıldığı, etkisi, önerilen düzeltme. Başa incelenen commit, tarih, harcanan süre ve inceleyenin adı yazılır.

Açık bulursanız herkese açık issue yerine depo sahibine özelden bildirin.
