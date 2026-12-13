# Üretim dağıtım notları

Bu doküman uygulama tarafındaki gereksinimleri listeler; bir hosting sağlayıcısı, alan adı veya işletme bilgisi varsaymaz.

## Dağıtım öncesi gereksinimler

- Node.js 24.x ve mevcut `package-lock.json` ile `npm ci` kullanın. Üretim için `npm run build` ve `npm run start` komutlarını çalıştırabilen bir Node.js sunucusu gerekir; statik export bu Prisma/API uygulaması için uygun değildir.
- PostgreSQL erişimini uygulama sunucusuyla sınırlandırın. Üretim `DATABASE_URL` değerini secret/env yönetiminde saklayın; depoya veya loglara koymayın. Uygulamayı başlatmadan önce mevcut migration'ları gözden geçirip onaylı üretim DB URL'siyle `npx prisma migrate deploy --config prisma7.config.ts` çalıştırın. `migrate reset`, `db push` veya seed üretim dağıtım adımı değildir.
- `BOOKING_SECURITY_SECRET` için en az 32 baytlık, kriptografik olarak rastgele ve kalıcı bir secret sağlayın. Rotasyon HMAC ile saklanan rate-limit kimliklerinin eşleşmesini etkiler; rotasyonu planlayın.
- `BOOKING_TRUSTED_CLIENT_IP_HEADER` değerini yalnızca gerçek reverse proxy'nin istemciden gelen aynı başlığı silip kendi güvenilir istemci IP değeriyle yeniden yazdığı doğrulandıktan sonra ayarlayın. Header adı veya proxy davranışı tahmin edilmemelidir. Proxy yapılandırması bilinmiyorsa IP bazlı koruma production'da kapalı kalır (istekler fail-closed davranır).
- Uygulamaya yalnızca HTTPS üzerinden erişim sağlayın. HSTS yanıtı production'da eklenir; TLS sertifikası, HTTP→HTTPS yönlendirmesi, güvenlik duvarı ve doğrudan uygulama portuna dış erişimin kapatılması reverse proxy/hosting katmanında yapılandırılmalıdır. `includeSubDomains` veya `preload` bilinmeyen alan adı için etkinleştirilmemiştir.
- CSP, Next.js istemci hydration'ı için `script-src 'unsafe-inline'` ve stil üretimi için `style-src 'unsafe-inline'` içerir. Nonce tabanlı daha sıkı CSP için Next.js 16 `proxy.ts` üzerinden nonce üretimi ve deployment proxy davranışının ayrıca uygulanıp test edilmesi gerekir.
- Güvenlik güncellemeleri için düzenli `npm audit`/bağımlılık güncelleme süreci, uygulama ve PostgreSQL loglarının erişim/saklama politikası, alarm/izleme ve geri yükleme tatbikatı tanımlayın. Ham müşteri adı/telefonu, parola, hash veya bağlantı sırlarını loglamayın.
- PostgreSQL yedekleme sıklığını, şifreleme/erişim sınırlarını ve geri yükleme sorumlusunu hosting/DB işletim katmanında belirleyin. Bu depo otomatik backup servisi yapılandırmaz.
- KVKK aydınlatma metnindeki veri sorumlusu, hukuki dayanak, saklama süresi ve başvuru bilgisi placeholders'larını işletme sahibinin doğru bilgileriyle tamamlayın ve hukuk uzmanına inceletin. Bu doküman hukuki uygunluk garantisi vermez.

## Ücretsiz çalışma biçimi

Yeni ücretli servis veya bağımlılık gerekmez. 0 TL koşulu için Node.js uygulaması ve PostgreSQL'i zaten işletilen ücretsiz/yerel altyapınızda barındırın; ücretsiz sağlayıcıların güncel kota ve üretim uygunluğu ayrıca doğrulanmalıdır. Hosting, yedekleme ve alan adı seçimi henüz belirlenmiş değildir.

## Tekrarlanabilir testler

- Birim/route güvenlik testleri: `npm run test:postgres` (yalnızca `.env.test` içindeki `TEST_DATABASE_URL`, gerçek sunucu/veritabanı kimliği doğrulanır).
- Gerçek HTTP E2E akışı: `npm run test:e2e` (aynı test DB guard'ı, port 5432/loopback kimlik doğrulaması, geçici sentetik fixture'lar ve scoped cleanup kullanır; online booking ayarını değiştirmez).
- Test DB URL'si `barberbook_test` dışında bir veritabanına hedeflenirse iki komut da test başlamadan durur.
