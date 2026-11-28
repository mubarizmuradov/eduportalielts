# Soru dosyaları ve EduPortal kotası

Yeni testlerin ses ve görselleri EduPortal'ın mevcut **özel R2 bucket**'ında
`ielts/tests/<testId>/<assetKey>` altında tutulur. IELTS sunucusuna R2 anahtarları
verilmez. EduPortal, IELTS backend'inin imzaladığı isteği, kullanıcının canlı
EduPortal oturumunu ve akademideki rolünü doğrular.

- Akademi çalışanının yüklediği dosyalar akademinin abonelik depolama kotasına
  gerçek dosya boyutlarıyla eklenir. Kampüs/sınıf atamaları aynı dosyayı tekrar saymaz.
- Sistem admininin yüklemeleri platforma aittir; akademi kotasından düşülmez.
- Admin normal bir akademi testini ortak kataloğa yayımlarsa dosyaların sahipliği
  platforma geçer ve önceki akademi kullanımı tek işlemde, yalnızca bir kez azalır.
- Yayından kaldırma bu sahipliği değiştirmez, akademiye yeniden kota yüklemez.
- Arşivleme dosyaları fiziksel olarak saklar, dolayısıyla kullanılan alan devam eder.
- Başarısız/yarım yüklemelerin rezervasyonları kalıcı kuyruktadır. İptal edilen
  yükleme için PUT URL'leri ve devam eden istekler sonlanınca dosyalar temizlenir;
  silme başarısızsa kota serbest bırakılmadan tekrar denenir. Tamamlanmamış
  yüklemeler bir saat sonra zaman aşımına uğrar.
- Akademi silme veya onaylanmış abonelik depolama temizliği, akademiye ait IELTS
  dosyalarını da temizliğe alır. Platformun katalog dosyaları korunur.

Speaking cevap kayıtları ve bireysel profil fotoğrafları bu kapsama girmez;
mevcut IELTS yerel depolamasında kalır.

## Kurulum

1. İki veritabanına kendi migration'larını uygulayın:
   EduPortal backend'inde `npx prisma migrate deploy`, IELTS backend'inde
   `npm run prisma:migrate:deploy`. İki backend'in Prisma client'larını yeniden üretin.
2. En az 32 karakterlik rastgele bir **ayrı** `IELTS_STORAGE_SECRET` üretip iki
   backend ortamına aynı değeri ekleyin. OIDC secret veya tarayıcı anahtarı kullanmayın.
3. IELTS'te:

   ```dotenv
   IELTS_STORAGE_MODE=eduportal
   EDUPORTAL_STORAGE_API_URL=https://eduportal.az/api/integrations/ielts/storage
   IELTS_STORAGE_SECRET=<iki backend için aynı ayrı anahtar>
   ```

   URL, EduPortal reverse proxy'sinin dış adresi olabilir. `/api` imzaya dahil
   edilmez; backend'in kanonik `/integrations/ielts/storage/...` yolu imzalanır.
   Production'da HTTPS zorunludur. Aynı Docker ağında HTTPS proxy adresini kullanın.
4. EduPortal'ın mevcut R2 ayarları geçerli olmalıdır. Yeni bucket veya public
   erişim gerekmez. `worker-upload-session-cleanup` servisini yeni imajla çalıştırın;
   mevcut dakika görevi IELTS temizliğini de yürütür. Sunucuların saatleri eşit olmalı.

Yerel, bağımsız geliştirme/test için açıkça `IELTS_STORAGE_MODE=local` seçilebilir;
production bu seçimi reddeder. Integration ayarları eksikse yeni yüklemeler
yerel diske sessizce düşmez.

## Önceden yüklenmiş yerel testler

Migration mevcut testleri `LOCAL/READY` bırakır; mevcut sınavlar çalışmaya devam
eder. Yetkili akademi çalışanı, IELTS oturumuyla
test ayrıntısındaki **Mevcut dosyaları akademi depolamasına taşı** düğmesiyle
(`POST /tests/<testId>/storage/migrate`) bir testi R2'ye taşıyabilir.
Dosyaların boyutu ve SHA-256 değeri yerelde doğrulanır; uzaktaki yükleme
tamamlanıp veritabanı güncellendikten sonra eski yerel kopya silinir. Akademi
kotası taşıma sırasında rezerve edilir. Sistem admininin taşıdığı testler
platforma aittir. Önceden yayımlanmış katalog testlerini sistem admini taşımalıdır.
Bu endpoint eski testler için otomatik toplu migration değildir; dağıtımda
mevcut testleri listeleyip uygun hesapla birer kez çağırın. Yarım taşıma bir saat
içinde aynı endpoint'ten tekrar denenebilir; süresi dolmuş bir rezervasyonun
dosyaları temizlendiyse paket yeniden içe aktarılmalıdır.

Yeni içe aktarmada iki veritabanı arasında commit cevabı kaybolursa test
`PENDING` kalır. Testin ayrıntı sayfasını açmak, aynı uzak commit'i tekrar
deneyerek durumu düzeltir. Bu sırada test atanamaz, katalogda görünmez ve
dosyaları öğrencilere sunulmaz.

## Erişim ve sınırlar

IELTS mevcut akademi/atama/deneme/bölüm kontrollerini yaptıktan sonra dosya için
60 saniyelik özel R2 GET URL'sine yönlendirir. Ses dosyaları Range ile çalınabilir.
PUT izinleri yalnızca backend'e döner, beş dakika geçerli olur ve mevcut nesnenin
üzerine yazamaz. Dosya başına 50 MiB, test başına 200 dosya/500 MiB sınırı vardır;
IELTS paket doğrulayıcısının daha düşük medya/paket sınırları ayrıca geçerlidir.

Canlı R2'ye bağlanmadan unit testler kota reddini, rol/oturum doğrulamasını,
tekrar denemeleri, yayımlama muafiyetini, cleanup ve imza kontrolünü sınar.
