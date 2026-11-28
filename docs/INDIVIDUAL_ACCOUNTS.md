# Bireysel IELTS hesapları

IELTS iki ayrı kimlik kaynağı kullanır. EduPortal üzerinden giriş yapanlar OIDC ile kendi EduPortal oturumlarına, akademilerine ve sınıflarına bağlıdır. IELTS üzerinden kayıt olan bireysel kullanıcılar IELTS veritabanındaki `users`, `individual_sessions` ve `verifications` tablolarında tutulur. Aynı e-posta adresi iki sistemde bulunabilir.

## Web hesap işlemleri

EduPortal’daki web kayıt alanları ve doğrulama kuralları taşınmıştır. E-posta ve şifre, Google ile giriş ve profil tamamlama, e-posta doğrulama, şifre kurtarma, şifre oluşturma ve değiştirme, giriş yöntemi yönetimi, TOTP ve tek kullanımlık yedek kodlar, profil bilgileri ve fotoğrafı, aktif oturum listesi ve oturum kapatma desteklenir.

Kayıtta en az 13 yaş, ad ve soyad, telefon, cinsiyet, ülke ve isteğe bağlı şehir alanları kullanılır. EduPortal’ın mevcut kullanım koşulları ve gizlilik bildirimi bağlantıları, sürümleri ve belge hash’leriyle onay kaydı tutulur.

Bireysel oturumlar her girişte yeni bir kayıt oluşturur. Cihaz türü bilgilendirme amacıyla saklanır. Erişim token’ı ve döndürülen yenileme token’ı HttpOnly çerezlerde tutulur. EduPortal oturumuna bağlanan OIDC çerezi ayrı tutulur.

## Ortak deneme kataloğu

EduPortal sistem yöneticisi test ayrıntısı ekranındaki yayımlama düğmesiyle bir testi bireysel kataloğa ekler veya katalogdan kaldırır. Testler ilk oluşturulduğunda katalogda görünmez. Öğretmenler kendi akademilerindeki testleri yönetmeye devam eder.

Bireysel kullanıcılar yayımlanmış katalogdan bir deneme başlatır. Denemeleri sınıf ataması oluşturmaz. Yayımdan kaldırma yeni denemeleri durdurur, başlamış denemeler tamamlanabilir. Listening ve Reading otomatik puanlanır. Writing metinleri ve Speaking kayıtları kullanıcının incelemesi için saklanır. Writing ve Speaking puanlanmadan Overall band üretilmez.

## Yapılandırma

Migration’ı IELTS veritabanına uygulayın.

```bash
cd backend
npm run prisma:migrate:deploy
```

E-posta teslimi için Resend ayarlarını IELTS API ortamına ekleyin.

```env
RESEND_API_KEY=
RESEND_FROM_EMAIL=
```

Google web istemcisinin dönüş adresini `https://ielts.eduportal.az/api/auth/google/callback` olarak kaydedin. Yerel geliştirmede aynı adresin `http://localhost:3200` kökünü kullanın.

```env
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

Yenileme token’ı için ayrı bir sır tanımlanabilir. Tanımlanmadığında ana IELTS sırrından ayrı bağlamla türetilir.

```env
IELTS_REFRESH_SECRET=
INDIVIDUAL_ACCESS_TTL=15m
INDIVIDUAL_REFRESH_TTL=30d
```

`IELTS_REFRESH_SECRET` kullanmayacaksanız değişkeni tamamen kaldırın. Sır en az 32 karakter olmalıdır. Google ayarları yoksa Google giriş düğmesi gösterilmez.

## Doğrulama

Birim testleri ve gerçek PostgreSQL üzerinde uçtan uca testler mevcut EduPortal SSO, bireysel kayıt, aynı e-postayla ayrı kimlik, oturum yenileme ve kapatma, sınırsız cihaz oturumu, 2FA ve yedek kodların tek kullanımı, şifre kurtarma ve katalog yetkilerini kapsar. Testlerde e-posta gönderimi taklit edilir. Google hesap kuralları doğrulanır, canlı Google yetkilendirmesi dağıtım ayarlarıyla denenmelidir.
