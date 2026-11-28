# EduPortal ile IELTS girişi

IELTS, EduPortal’ı OpenID Connect sağlayıcısı olarak kullanır. Giriş akışı Authorization Code ve S256 PKCE kullanır. Tarayıcı IELTS’e tek kullanımlık bir kodla döner. IELTS backend’i kodu EduPortal’ın token ucunda istemci sırrı ve PKCE doğrulayıcısıyla değiştirir. IELTS, ID token’ın imzasını EduPortal’ın JWKS anahtarlarıyla ve `issuer`, `audience`, `expiry` ve `nonce` alanlarıyla doğrular.

## Cihazlar ve oturum sonlandırma

EduPortal girişini tamamlamış bir tarayıcıda IELTS aynı EduPortal oturumunu kullanır. Oturum yoksa kullanıcı EduPortal’ın normal giriş ekranına gider. Cihazı EduPortal’ın mevcut oturum kuralları sınıflandırır. Her kullanıcı için bir masaüstü ve bir mobil oturum tutulur.

ID token’daki `sid`, girişin yapıldığı EduPortal oturumunun kimliğidir. IELTS bu kimliği kendi oturumuna kaydeder ve her korumalı istekte EduPortal veritabanından kontrol eder. EduPortal çıkışı, oturumun süresinin dolması ya da aynı türde yeni bir cihazdan giriş yapılması ilgili IELTS oturumunu sona erdirir. Diğer cihaz türündeki oturum geçerliliğini korur. IELTS’ten çıkış yalnızca IELTS oturumunu kapatır.

## EduPortal ayarları

EduPortal backend’inde Prisma migration’larını uygulayın ve API ortamına şu değerleri ekleyin.

```env
OIDC_ISSUER=https://eduportal.az/api/oidc
IELTS_OIDC_REDIRECT_URI=https://ielts.eduportal.az/api/auth/sso/callback
IELTS_OIDC_CLIENT_SECRET=<rastgele-istemci-sirri>
OIDC_COOKIE_KEY=<ayri-rastgele-cerez-anahtari>
OIDC_JWKS='<ozel-imzalama-anahtarini-iceren-JWKS-JSON>'
```

İstemci sırrı ve çerez anahtarı için ayrı ayrı `openssl rand -hex 32` çalıştırın. RSA imzalama anahtarı için aşağıdaki komut tek satırlık bir JWKS üretir. Çıktıyı EduPortal’ın gizli ortam değişkeni olarak saklayın.

```bash
node -e 'const c=require("node:crypto");const {privateKey}=c.generateKeyPairSync("rsa",{modulusLength:2048});console.log(JSON.stringify({keys:[{...privateKey.export({format:"jwk"}),kid:c.randomUUID(),alg:"RS256",use:"sig"}]}));'
```

EduPortal’ın mevcut nginx kuralı `/api/oidc/*` isteklerini backend’e yönlendirir. API ve girişe dönüş sayfasını birlikte yayınlayın. Yayından sonra `https://eduportal.az/api/oidc/.well-known/openid-configuration` belgesindeki issuer ve uç adreslerini doğrulayın.

## IELTS ayarları

IELTS’teki `.env` dosyasına EduPortal ile eşleşen değerleri ekleyin. Docker Compose bu ayarları API’ye aktarır.

```env
PUBLIC_URL=https://ielts.eduportal.az
EDUPORTAL_OIDC_ISSUER=https://eduportal.az/api/oidc
EDUPORTAL_OIDC_CLIENT_ID=eduielts
EDUPORTAL_OIDC_CLIENT_SECRET=<EduPortal-ile-ayni-istemci-sirri>
```

`EDUPORTAL_DATABASE_URL` için [salt okuma rolünü](sql/eduportal-readonly-role.sql) kullanın. EduPortal hazır olduktan sonra IELTS API’yi yayınlayın ve `https://ielts.eduportal.az/login` üzerinden giriş yapın.

## Yerel demo

Yerel EduPortal veritabanını ve demo verilerini [README’deki adımlarla](../README.md#yerelde-çalıştırma) hazırlayın. `backend/scripts/dev-sso-provider.js` dosyasını `EDUPORTAL_ADMIN_URL` ile çalıştırın. Yazdırılan issuer ve istemci sırrını IELTS’in `backend/.env` dosyasına ekleyin. Sağlayıcı yeniden başlatıldığında istemci sırrı yenilenir.
