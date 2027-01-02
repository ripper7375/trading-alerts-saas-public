import type { EmailMessages } from './en-US';

export const tr: EmailMessages = {
  'common.greeting': 'Merhaba {name},',
  'common.userFallback': 'Kullanıcı',
  'common.questions':
    'Herhangi bir sorunuz varsa bu e-postayı yanıtlayın veya yardım merkezimizi ziyaret edin.',
  'common.signature': '{app} Ekibi',
  'common.needHelpContact':
    'Yardıma mı ihtiyacınız var? Bize {email} adresinden ulaşın',
  'common.needHelpReply':
    'Yardıma mı ihtiyacınız var? Bu e-postayı yanıtlayın veya bize {email} adresinden ulaşın',
  'common.securityAlertsNote':
    'Güvenlik uyarıları açık olduğu için bu e-postayı alıyorsunuz.',
  'common.manageNotifications': 'Bildirim tercihlerini yönet',

  'label.time': 'Zaman:',
  'label.location': 'Konum:',
  'label.ipAddress': 'IP Adresi:',
  'label.device': 'Cihaz:',
  'label.browser': 'Tarayıcı:',
  'label.os': 'İşletim Sistemi:',

  'value.unknown': 'Bilinmiyor',
  'value.unknownLocation': 'Bilinmeyen konum',
  'value.device.desktop': 'Masaüstü',
  'value.device.mobile': 'Mobil',
  'value.device.tablet': 'Tablet',

  'billing.perMonth': '{price}/ay',
  'billing.perYear': '{price}/yıl',
  'billing.perThreeDays': '{price}/3 gün',
  'billing.perFourMonths': '{price}/4 ay',

  'security.changePassword': 'Parolanızı hemen değiştirin',
  'security.secureButton': 'Hesabımı Güvene Al',

  'freeTier.xauusd': 'M5 ve M15 üzerinde XAUUSD (altın)',
  'freeTier.marketData': 'Tam piyasa verileri ve gösterge katmanları',
  'freeTier.noAlerts': 'Fiyat uyarısı yok (PRO özelliği)',

  'welcome.title': "DavinTrade'e Hoş Geldiniz",
  'welcome.heading': "DavinTrade'e hoş geldiniz, {name}!",
  'welcome.body':
    'Hesabınız başarıyla oluşturuldu. Artık ilk fiyat uyarınızı oluşturmaya hazırsınız!',
  'welcome.getStarted': 'Başlarken:',
  'welcome.step1': 'M5 veya M15 üzerinde XAUUSD grafiğini açın',
  'welcome.step2': 'Kanal ve yapı katmanlarını keşfedin',
  'welcome.step3': 'Bildirim tercihlerinizi özelleştirin',
  'welcome.button': 'Çalışma Alanına Git',
  'welcome.subject': "DavinTrade'e hoş geldiniz!",

  'affiliateWelcome.title': 'Ortaklık Programına Hoş Geldiniz',
  'affiliateWelcome.heading': 'Artık bir ortaksınız, {name}!',
  'affiliateWelcome.body':
    'Ortaklık hesabınız etkin. İlk {count} yönlendirme kodunuzu oluşturduk; kodlar şu anda kontrol panelinizde hazır.',
  'affiliateWelcome.button': 'Ortaklık Kontrol Paneline Git',
  'affiliateWelcome.footer':
    'Bakiyeniz aylık asgari tutarı aştığında ödemeler Wise ile gönderilir. Herhangi bir sorunuz varsa bu e-postayı yanıtlayın veya yardım merkezimizi ziyaret edin.',
  'affiliateWelcome.subject': 'Artık bir ortaksınız - DavinTrade',

  'verify.heading': 'E-posta Adresinizi Doğrulayın',
  'verify.body':
    'Merhaba {name}, e-posta adresinizi doğrulamak ve hesabınızı etkinleştirmek için aşağıdaki düğmeye tıklayın.',
  'verify.button': 'E-posta Adresini Doğrula',
  'verify.ignore':
    "DavinTrade'de hesap oluşturmadıysanız bu e-postayı güvenle yok sayabilirsiniz.",
  'verify.expiry': 'Bu bağlantının süresi 24 saat içinde dolacak.',
  'verify.subject': 'E-postanızı doğrulayın - DavinTrade',

  'reset.heading': 'Parolanızı Sıfırlayın',
  'reset.body':
    'Merhaba {name}, parolanızı sıfırlama isteği aldık. Yeni bir parola oluşturmak için aşağıdaki düğmeye tıklayın.',
  'reset.button': 'Parolayı Sıfırla',
  'reset.ignore':
    'Parola sıfırlama isteğinde bulunmadıysanız bu e-postayı yok sayabilirsiniz. Parolanız değişmeyecektir.',
  'reset.expiry': 'Bu bağlantının süresi 1 saat içinde dolacak.',
  'reset.subject': 'Parolanızı sıfırlayın - DavinTrade',

  'newDevice.signedOut':
    'Bu girişin sonucunda şu cihazların oturumu kapatıldı: {devices}',
  'newDevice.heading': 'Yeni Cihazdan Giriş Algılandı',
  'newDevice.body':
    'Merhaba {name}, DavinTrade hesabınıza yeni bir cihazdan giriş yapıldığını fark ettik:',
  'newDevice.ifYou':
    '**Siz yaptıysanız:** Herhangi bir işlem gerekmez. Bu e-postayı güvenle yok sayabilirsiniz.',
  'newDevice.ifNotYou':
    '**Siz yapmadıysanız:** Hesabınıza başka biri erişmiş olabilir. Şunları öneririz:',
  'newDevice.tip2':
    'Etkin oturumlarınızı gözden geçirin ve tanımadığınız cihazlardan çıkış yapın',
  'newDevice.tip3': 'Ek güvenlik için iki adımlı doğrulamayı etkinleştirin',
  'newDevice.subject': 'Güvenlik Uyarısı: Yeni Cihazdan Giriş Algılandı',

  'passwordChanged.heading': 'Parola Başarıyla Değiştirildi',
  'passwordChanged.body':
    'Merhaba {name}, DavinTrade hesabınızın parolası değiştirildi.',
  'passwordChanged.ifYou':
    '**Bu değişikliği siz yaptıysanız:** Herhangi bir işlem gerekmez. Hesabınız güvende.',
  'passwordChanged.ifNotYou':
    '**Bu değişikliği siz yapmadıysanız:** Hesabınız ele geçirilmiş olabilir. Lütfen:',
  'passwordChanged.tip1':
    '"Parolanızı mı unuttunuz?" özelliğini kullanarak parolanızı hemen sıfırlayın',
  'passwordChanged.tip2':
    'Hesabınızda yetkisiz değişiklik olup olmadığını kontrol edin',
  'passwordChanged.tip3':
    'Yardıma ihtiyacınız olursa destek ekibimizle iletişime geçin',
  'passwordChanged.subject': 'Güvenlik Uyarısı: Parola Değiştirildi',

  'twoFactorEnabled.heading': 'İki Adımlı Doğrulama Etkinleştirildi',
  'twoFactorEnabled.body':
    'Merhaba {name}, DavinTrade hesabınızda iki adımlı doğrulama başarıyla etkinleştirildi.',
  'twoFactorEnabled.remindersHeading': 'Önemli Hatırlatmalar:',
  'twoFactorEnabled.reminder1': 'Yedek kodlarınızı güvenli bir yerde saklayın',
  'twoFactorEnabled.reminder2':
    'Giriş yapmak için kimlik doğrulayıcı uygulamanıza ihtiyacınız olacak',
  'twoFactorEnabled.reminder3':
    'Kimlik doğrulayıcıya erişimi kaybederseniz yedek kod kullanın',
  'twoFactorEnabled.ifNotYou':
    '**İki adımlı doğrulamayı siz etkinleştirmediyseniz:** Hesabınız ele geçirilmiş olabilir. Lütfen hemen destekle iletişime geçin.',
  'twoFactorEnabled.button': 'Güvenlik Ayarlarını Yönet',
  'twoFactorEnabled.subject':
    'Güvenlik Uyarısı: İki Adımlı Doğrulama Etkinleştirildi',

  'twoFactorDisabled.heading': 'İki Adımlı Doğrulama Devre Dışı Bırakıldı',
  'twoFactorDisabled.body':
    'Merhaba {name}, DavinTrade hesabınızda iki adımlı doğrulama devre dışı bırakıldı.',
  'twoFactorDisabled.warning':
    'İki adımlı doğrulama olmadan hesabınız artık daha az güvenli.',
  'twoFactorDisabled.ifYou':
    '**Bunu siz yaptıysanız:** Azami güvenlik için yeniden etkinleştirmenizi öneririz.',
  'twoFactorDisabled.ifNotYou':
    '**Bunu siz yapmadıysanız:** Hesabınız ele geçirilmiş olabilir. Lütfen:',
  'twoFactorDisabled.tip2': 'İki adımlı doğrulamayı yeniden etkinleştirin',
  'twoFactorDisabled.tip3':
    'Hesabınızda yetkisiz değişiklik olup olmadığını kontrol edin',
  'twoFactorDisabled.subject':
    'Güvenlik Uyarısı: İki Adımlı Doğrulama Devre Dışı Bırakıldı',

  'payoutDetails.heading': 'Ödeme Bilgileri Değiştirildi',
  'payoutDetails.body':
    'Merhaba {name}, DavinTrade ortaklık hesabınıza ödeme bilgileri eklendi veya bu bilgiler değiştirildi.',
  'payoutDetails.resellerBody':
    'Merhaba {name}, DavinTrade bayi hesabınıza ödeme bilgileri eklendi veya bu bilgiler değiştirildi.',
  'payoutDetails.resellerDashboard': 'Bayi panelinizi açın',
  'payoutDetails.holdLabel': 'Ödemeler şu zamana kadar bekletilir:',
  'payoutDetails.hold':
    'Sizi korumak için bu bilgilere yapılacak ödemeler {hours} saat boyunca bekletilir. Kazançlarınız güvendedir ve bekletme sona erdiğinde ödenecektir.',
  'payoutDetails.ifYou':
    '**Bu değişikliği siz yaptıysanız:** herhangi bir işlem yapmanız gerekmez.',
  'payoutDetails.ifNotYou':
    '**Bu değişikliği siz yapmadıysanız:** Hesabınız ele geçirilmiş olabilir. Lütfen:',
  'payoutDetails.tip2':
    'Bekletme sona ermeden önce destek ekibimizle iletişime geçin',
  'payoutDetails.tip3':
    'Hesabınızda yetkisiz değişiklik olup olmadığını kontrol edin',
  'payoutDetails.subject': 'Güvenlik Uyarısı: Ödeme Bilgileriniz Değiştirildi',

  'accountDeletion.heading': 'Hesabınızın Silinmesini Onaylayın',
  'accountDeletion.body':
    'Merhaba {name}, DavinTrade hesabınızı kalıcı olarak silme isteği aldık.',
  'accountDeletion.confirmIntro':
    '**Devam etmek için** aşağıdaki düğmeyle silme işlemini onaylayın. Bu işlem geri alınamaz.',
  'accountDeletion.confirmButton': 'Hesap Silmeyi Onayla',
  'accountDeletion.cancelIntro':
    '**Fikrinizi değiştirdiyseniz veya bu istek size ait değilse,** bunun yerine isteği iptal edin:',
  'accountDeletion.cancelButton': 'Silme İsteğini İptal Et',
  'accountDeletion.expiry':
    'Bu bağlantıların süresi {date} tarihinde dolacak. Bu bağlantılara sahip olan herkes isteğiniz üzerinde işlem yapabilir; bu nedenle lütfen bu e-postayı iletmeyin.',
  'accountDeletion.subject': 'Hesabınızın silinmesini onaylayın - DavinTrade',

  'subscription.heading': 'Abonelik Onaylandı!',
  'subscription.body': 'Merhaba {name}, **{plan}** aboneliğiniz artık etkin.',
  'subscription.planDetails': 'Plan Ayrıntıları',
  'subscription.tier': 'Seviye:',
  'subscription.billing': 'Faturalandırma:',
  'subscription.trial':
    'Ücretsiz Deneme: Deneme süreniz bitene kadar kartınızdan ücret alınmaz.',
  'subscription.carried':
    "Önceki planınızda veya deneme sürenizde hâlâ gün kalmıştı. Bu günler korunur: yeni ödemeniz bunlardan sonra başlar. **Aktarılan gün sayısı:** {days}. **PRO'nuz artık şu tarihe kadar geçerli:** {date}.",
  'subscription.proHeading': 'Pro ile Neler Elde Edersiniz:',
  'subscription.pro1': '**100 Fiyat Uyarısı**',
  'subscription.pro2':
    '**Çizim Motoru Çizgi Uyarıları** - Grafiğe bir çizgi çizin, fiyat çizgiye dokunduğunda uyarı alın',
  'subscription.pro3':
    '**Çoklu Zaman Dilimi Görselleştirmesi** - M5 yapısını M15 grafiklerinin üzerine bindirin',
  'subscription.pro4':
    '**Özel XAUUSD Analizleri** - Tam M5/M15 gösterge verileri (79 sütunun tamamı)',
  'subscription.freeHeading': 'Ücretsiz Planınız Şunları İçerir:',
  'subscription.free1': '**XAUUSD (Altın)** - M5 ve M15 grafikleri',
  'subscription.free2':
    '**Tam Gösterge Verileri** - Pro ile aynı piyasa verileri',
  'subscription.upgradeLead':
    'Uyarılar, çizgi uyarıları ve çoklu zaman dilimi görünümü için {link}!',
  'subscription.upgradeLink': "Pro'ya geçin",
  'subscription.subject': '{plan} Aboneliği Onaylandı',

  'cancellation.heading': 'Abonelik İptal Edildi',
  'cancellation.body': '{app} PRO aboneliğiniz iptal edildi.',
  'cancellation.freeAccess': 'Artık FREE seviyesine erişiminiz var:',
  'cancellation.changedMind': 'Fikrinizi mi değiştirdiniz?',
  'cancellation.upgradeAgain':
    'Tüm PRO özelliklerine yeniden erişmek için istediğiniz zaman tekrar yükseltebilirsiniz.',
  'cancellation.button': 'Fiyatlandırmayı Görüntüle',
  'cancellation.thanks': "PRO'yu denediğiniz için teşekkürler!",
  'cancellation.subject': 'PRO aboneliğiniz iptal edildi',

  'paymentFailed.heading': 'Ödeme Başarısız',
  'paymentFailed.body': '{app} PRO ({amount}) için ödemenizi işleyemedik.',
  'paymentFailed.reason': '**Neden:** {reason}',
  'paymentFailed.action':
    'PRO erişiminizi korumak için **lütfen 3 gün içinde ödeme yönteminizi güncelleyin.**',
  'paymentFailed.monthlyAtRisk':
    'Aylık planınızı koruyun: açık faturayı ödeyin veya kartınızı güncelleyin. Plan iptal edilirse aylık ödemeye geri dönemeyebilirsiniz.',
  'paymentFailed.button': 'Ödeme Yöntemini Güncelle',
  'paymentFailed.downgrade':
    'Sorun çözülmezse hesabınız FREE seviyesine düşürülecektir.',
  'paymentFailed.subject': 'Ödeme Başarısız - İşlem Gerekli',

  'receipt.title': 'Ödeme Makbuzu',
  'receipt.heading': 'Ödeme Başarılı',
  'receipt.body': 'Ödemeniz başarıyla alındı!',
  'receipt.description': 'Açıklama',
  'receipt.descriptionValue': '{app} PRO - Aylık',
  'receipt.amount': 'Tutar',
  'receipt.date': 'Tarih',
  'receipt.nextBilling': 'Sonraki fatura tarihi',
  'receipt.button': 'Faturayı İndir',
  'receipt.thanks': 'PRO üyesi olduğunuz için teşekkürler!',
  'receipt.subject': 'Ödeme Makbuzu - {app} PRO',

  'canceled.heading': 'Abonelik İptal Edildi',
  'canceled.body': '**{plan}** aboneliğiniz iptal edildi.',
  'canceled.accessUntil': '**Erişim Bitiş Tarihi:** {date}',
  'canceled.accessNote':
    '{date} tarihine kadar {plan} erişiminiz devam edecek.',
  'canceled.afterwards':
    'Bundan sonra hesabınız şunları içeren **Free** plana dönecek:',
  'canceled.reactivate': 'Fikrinizi mi değiştirdiniz? {link}',
  'canceled.reactivateLink': 'Aboneliğinizi yeniden etkinleştirin',
  'canceled.subject': 'Abonelik İptal Edildi - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Abonelik Devam Ediyor',
  'resumed.body': '**{plan}** aboneliğiniz devam edecek.',
  'resumed.nextBilling': '**Sonraki Fatura Tarihi:** {date}',
  'resumed.note':
    'İptal talebiniz geri çekildi. {plan} erişiminiz tam olarak devam ediyor ve aboneliğiniz {date} tarihinde otomatik olarak yenilenecek.',
  'resumed.manage':
    'Aboneliğinizi istediğiniz zaman inceleyebilirsiniz. {link}',
  'resumed.manageLink': 'Fatura ayarlarını aç',
  'resumed.subject': '{plan} aboneliğiniz devam edecek - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Yıllık Faturalandırmaya Geçildi',
  'upgraded.body': '**{plan}** aboneliğiniz artık yıllık faturalandırılıyor.',
  'upgraded.charged': '**Bugün tahsil edilen:** {amount}',
  'upgraded.price': '**Yıllık fiyat:** {price}',
  'upgraded.nextBilling': '**Sonraki fatura tarihi:** {date}',
  'upgraded.firstCharge': '**İlk tahsilat:** {date}',
  'upgraded.note':
    'Bugünkü tahsilat, yıllık fiyattan mevcut aylık döneminizin kullanılmayan kısmı için verilen kredinin düşülmesiyle bulunur.',
  'upgraded.trialNote':
    'Ücretsiz deneme süreniz devam ediyor ve bugün hiçbir tutar tahsil edilmedi. Yıllık fiyat üzerinden ilk tahsilatınız {date} tarihinde yapılacak.',
  'upgraded.subject': 'Artık yıllık faturalandırmadasınız - DavinTrade',
  'switchScheduled.heading': 'Aylık Faturalandırmaya Geçiş Planlandı',
  'switchScheduled.body':
    '**{plan}** aboneliğiniz {date} tarihinde aylık faturalandırmaya geçecek.',
  'switchScheduled.date': '**Geçiş tarihi:** {date}',
  'switchScheduled.price': '**O tarihten sonraki aylık fiyat:** {price}',
  'switchScheduled.note':
    'Yıllık erişiminiz {date} tarihine kadar devam eder. Şimdi hiçbir tutar tahsil edilmez veya iade edilmez ve mevcut yıl için kredi yoktur.',
  'switchScheduled.keep':
    'Fikrinizi mi değiştirdiniz? O tarihten önce yıllık faturalandırmayı sürdürebilirsiniz. {link}',
  'switchScheduled.subject':
    'Aylık faturalandırmaya geçişiniz planlandı - DavinTrade',
  'planChange.manage':
    'Aboneliğinizi istediğiniz zaman inceleyebilirsiniz. {link}',
  'planChange.manageLink': 'Fatura ayarlarını aç',

  'commission.heading': 'Komisyon Kazandınız!',
  'commission.body':
    'Harika haber! Ortaklık kodunuz az önce kullanıldı ve komisyon kazandınız.',
  'commission.codeUsed': 'Kullanılan Kod',
  'commission.earned': 'Kazanılan Komisyon',
  'commission.total': 'Toplam Kazanç',
  'commission.rate': "**Komisyon Oranı:** abonelik gelirinin %{percent}'i",
  'commission.button': 'Kontrol Panelini Görüntüle',
  'commission.subject': 'Komisyon Kazandınız! {amount} - {app}',
  'trialEnding.subject': 'Ücretsiz deneme süreniz {date} tarihinde bitiyor',
  'trialEnding.heading': 'Ücretsiz deneme süreniz bitmek üzere',
  'trialEnding.body': 'Ücretsiz PRO deneme süreniz {date} tarihinde bitiyor.',
  'trialEnding.pay':
    "PRO'yu kullanmaya devam etmek için bu tarihten önce banka havalesi veya PromptPay ile ödeme yapın. Ödeme sayfası güncel tutarı gösterir.",
  'trialEnding.bonus':
    'Deneme süreniz bitmeden havale yaparsanız bir ay ücretsiz eklenir.',
  'trialEnding.notice':
    "Ücretsiz PRO deneme süreniz {date} tarihinde bitiyor. PRO'yu korumak için bundan önce banka havalesi veya PromptPay ile ödeyin.",
  'renewal.subject': 'PRO erişiminiz {date} tarihinde sona eriyor',
  'renewal.heading': 'PRO erişiminizi yenileme zamanı',
  'renewal.body':
    'Ön ödemeli PRO erişiminiz {date} tarihinde sona eriyor. Otomatik olarak yenilenmez.',
  'renewal.pay':
    'Devam etmek için banka havalesi veya PromptPay ile ödeme yapın. Yeni dönem mevcut dönem bitince başlar; erken ödemekle gün kaybetmezsiniz.',
  'renewal.notice':
    'PRO erişiminiz {date} tarihinde sona eriyor. Banka havalesi veya PromptPay ile yenileyin; erken ödemekle gün kaybetmezsiniz.',
  'reminder.otherwise':
    'Hiçbir şey yapmazsanız hesabınız FREE plana döner. Herhangi bir ücret alınmaz.',
  'reminder.payLink': 'Ödeme sayfasını aç',
  'resellerRedeemed.subject': 'PRO geçişiniz etkin - DavinTrade',
  'resellerRedeemed.heading': 'PRO geçişi etkinleştirildi',
  'resellerRedeemed.body':
    'Kodunuz kullanıldı ve hesabınıza **{days} günlük** PRO eklendi.',
  'resellerRedeemed.expires': '**PRO geçişinizin bitiş tarihi:** {expiresAt}',
  'resellerRedeemed.manageLink': 'Fatura ayarlarını aç',
  // ── Free sample trial (M3) ──
  'sample.continue':
    "PRO'ya devam etmek için satıcınızdan aldığınız bir PRO geçişini kullanın veya bir plan seçin.",
  'sample.redeemLink': 'PRO geçiş kodu kullan',
  'sample.plansLink': 'Planları gör',
  'sampleStarted.subject': 'Ücretsiz PRO denemeniz başladı',
  'sampleStarted.heading': "PRO'ya hoş geldiniz",
  'sampleStarted.body':
    'Ücretsiz PRO denemeniz etkin. **Ücretsiz PRO gün sayısı:** {days}.',
  'sampleStarted.expires': '**Ücretsiz PRO erişiminizin bitiş tarihi:** {date}',
  'sampleEnding.subject': 'Ücretsiz PRO denemeniz {date} tarihinde bitiyor',
  'sampleEnding.heading': 'Ücretsiz PRO denemeniz bitmek üzere',
  'sampleEnding.body': 'Ücretsiz PRO denemeniz {date} tarihinde bitiyor.',
  'sampleEnding.notice':
    'Ücretsiz PRO denemeniz {date} tarihinde bitiyor. Satıcınızdan aldığınız bir PRO geçişini kullanın veya bir plan seçin.',
  'resellerWaiting.subject':
    'Bir müşteri {sequenceLabel} kodunu bekliyor - DavinTrade',
  'resellerWaiting.heading': 'Bir müşteri bekliyor',
  'resellerWaiting.body':
    'Bir müşteri **{sequenceLabel}** kodunuzu kaydetti ve bekliyor. DavinTrade ödemenizi onayladığında kod etkinleşir.',
  'claimClosed.subject': 'Kodunuz artık etkinleştirilemiyor - DavinTrade',
  'claimClosed.heading': 'Kod artık kullanılamıyor',
  'claimClosed.body':
    '**{partnerHandle}** bayisinin **{codeLast4}** ile biten kodu, etkinleştirilmeden önce iptal edildi veya süresi doldu. Bu kod için tekrar ödeme yapmayın. Yeni kod veya iade için bayinizle iletişime geçin.',
  'claimClosed.redeem': 'Başka bir kod kullan',
  'claimClosed.directory': "Bu bayiyi Bayi Rehberi'nde bulun",
  'codeReported.subject': 'Bir alıcı bir kodu bildirdi - DavinTrade',
  'codeReported.heading': 'Yeni kod bildirimi',
  'codeReported.body': 'Neden: **{kind}**. Bayi adı: **{handle}**.',
  'codeReported.open': 'Kod bildirimlerini aç',
  'adminQueue.subject': 'Bayi ödemeleri sizi bekliyor - DavinTrade',
  'adminQueue.heading': 'Kontrolünüzü bekliyor',
  'adminQueue.body':
    'Doğrulanacak ödemeler: **{pendingPayments}**. Etkinleştirme bekleyen alıcılar: **{waitingBuyers}**.',
  'adminQueue.open': 'Etkinleştirme kuyruğunu aç',
  'codeAppealFiled.subject':
    'Bir alıcı satıcı koduyla ilgili itiraz etti - DavinTrade',
  'codeAppealFiled.heading': 'Yeni itiraz',
  'codeAppealFiled.body':
    'Bir alıcı kararınızı bekliyor. Satıcı adı: **{handle}**.',
  'codeAppealFiled.open': 'İtirazları aç',
  'codeAppealGranted.subject': 'İtirazınız kabul edildi - DavinTrade',
  'codeAppealGranted.heading': 'İtirazınız kabul edildi',
  'codeAppealGranted.body':
    'DavinTrade size **{days}** günlük PRO kodu verdi. Kod kullanma sayfasında: etkinleştirmek için oraya girin.',
  'codeAppealRejected.subject': 'İtirazınıza yanıtımız - DavinTrade',
  'codeAppealRejected.heading': 'İtirazınıza yanıtımız',
  'codeAppealRejected.body':
    'İtirazınızı kabul edemedik. Nedeni kod kullanma sayfasında gösteriliyor.',
  'codeAppeal.redeem': 'Kod kullanma sayfasını aç',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'Hesabınız askıya alındı - DavinTrade',
  'suspension.heading': 'Hesabınız askıya alındı',
  'suspension.body':
    'Bu hesabı, koşullarımızı ihlal edebilecek veya hizmeti riske atabilecek bir etkinlik nedeniyle askıya aldık.',
  'suspension.review':
    'İnceleme talep edebilirsiniz: aşağıdaki sayfada giriş yapın.',
  'caseMail.signIn': 'Giriş yap',
  'caseMail.reference': 'Referans numarası: {ref}',
  'appealReceived.subject': 'İtirazınızı aldık - DavinTrade',
  'appealReceived.heading': 'İtirazınızı aldık',
  'appealReceived.body':
    'Bir kişi inceleyecek. Bunu 3 gün içinde yapmayı hedefliyoruz.',
  'appealKept.subject': 'İtirazınızı inceledik - DavinTrade',
  'appealKept.heading': 'İtirazınızı inceledik',
  'appealKept.body':
    'Askıya alma devam ediyor. Sorularınız için {email} adresine yazın ve {ref} numarasını belirtin.',
  'accessRestored.subject': 'Erişiminiz yeniden açıldı - DavinTrade',
  'accessRestored.heading': 'Erişiminiz yeniden açıldı',
  'accessRestored.body':
    'Hesabınızı inceledik ve erişiminizi yeniden açtık. Lütfen tekrar giriş yapın.',
  'accountClosed.subject': 'Hesabınız kapatıldı - DavinTrade',
  'accountClosed.heading': 'Hesabınız kapatıldı',
  'accountClosed.body':
    'İncelemenin ardından bu hesabı kalıcı olarak kapattık. Bunun bir hata olduğunu düşünüyorsanız {email} adresine yazın ve {ref} numarasını belirtin.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject': '{days} günlük PRO geçişiniz etkin - DavinTrade',
  'remitConfirmed.heading': 'Ödeme onaylandı',
  'remitConfirmed.body':
    '**{reference}** numaralı siparişin ödemesini onayladık. **{days}** günlük PRO geçişiniz etkin.',
  'remitConfirmed.price': '**Geçiş ücreti:** {price}',
  'remitConfirmed.expires': '**PRO erişiminizin bitiş tarihi:** {date}',
  'remitRenewal.subject': 'PRO geçişiniz {date} tarihinde sona eriyor',
  'remitRenewal.heading': 'PRO geçişinizi yenileme zamanı',
  'remitRenewal.body':
    'PRO geçişiniz {date} tarihinde sona eriyor. Otomatik olarak yenilenmez.',
  'remitRenewal.price':
    '{days} günlük yeni bir geçişin güncel ücreti {price}. Süre bitmeden yenilerseniz yeni günler mevcut günlerinizin sonuna eklenir.',
  'remitRenewal.button': 'Geçişinizi yenileyin',
  'remitProvisional.subject':
    'Kontrol sürerken PRO geçişiniz etkin - DavinTrade',
  'remitProvisional.heading': 'PRO geçişiniz şimdilik etkin',
  'remitProvisional.body':
    '**{reference}** numaralı siparişin PRO geçişi etkin; ödemenizin kontrolünü hâlâ tamamlıyoruz.',
  'remitProvisional.limits':
    '{date} tarihine kadar yapay zekâ istekleri, ek cihaz bağlama ve toplu dışa aktarma gibi bazı yoğun özellikler sınırlıdır.',
  'remitProvisional.noRepay':
    'Tekrar ödeme yapmanız gerekmez. Lütfen ödeme makbuzunuzu saklayın.',
  'remitRevoked.subject': 'PRO geçişiniz geri alındı - DavinTrade',
  'remitRevoked.heading': 'PRO geçişi geri alındı',
  'remitRevoked.body':
    '**{reference}** numaralı siparişi inceledik ve ödemenin ulaştığını doğrulayamadık. Bu siparişten gelen PRO günleri kaldırıldı.',
  'remitRevoked.contact':
    'Bunun bir hata olduğunu düşünüyorsanız {email} adresine yazın ve {reference} numarasını belirtin.',
  'remitAgent.open': 'Temsilci panelinizi açın',
  'remitNewProof.subject': 'Doğrulanacak yeni ödeme: {reference} - DavinTrade',
  'remitNewProof.heading': 'Doğrulanacak yeni ödeme',
  'remitNewProof.body':
    'Bir müşteri **{reference}** numaralı sipariş için ödeme kanıtı yükledi.',
  'remitNewProof.action':
    'Banka uygulamanızı kontrol edin ve **{deadline}** tarihine kadar alındığını onaylayın. Bankanız parayı hâlâ işliyorsa siparişi Pending Clearing olarak işaretleyin.',
  'remitNewProof.queue':
    'Zamanında onaylarsanız yeni müşteri siparişleri almaya devam edersiniz.',
  'remitSlaReminder.subject':
    'Hatırlatma: {reference} numaralı sipariş sizi bekliyor - DavinTrade',
  'remitSlaReminder.heading': 'Bir sipariş sizi bekliyor',
  'remitSlaReminder.body':
    '**{reference}** numaralı sipariş hâlâ bekliyor. Sıradaki yeriniz etkin kalsın diye banka uygulamanızı kontrol edin ve **{deadline}** tarihine kadar alındığını onaylayın.',
  'remitSlaFinal.subject':
    'Son uyarı: {reference} numaralı siparişi onaylayın - DavinTrade',
  'remitSlaFinal.heading': 'Son uyarı',
  'remitSlaFinal.body':
    '**{reference}** numaralı siparişin alındığını **{deadline}** tarihine kadar onaylamazsanız veya yavaş banka transferi için Pending Clearing olarak işaretlemezseniz hesabınız otomatik olarak duraklatılır.',
  'remitSlaFinal.loss':
    'Bundan sonraki müşteri siparişleri ve havale ücretleri ülkenizdeki diğer aktif temsilcilere gider.',
  'remitPaused.subject': 'Temsilci hesabınız duraklatıldı - DavinTrade',
  'remitPaused.heading': 'Temsilci hesabınız duraklatıldı',
  'remitPaused.body':
    'Yeni müşteri siparişleri ve havale ücretleri artık ülkenizdeki diğer aktif temsilcilere gidiyor.',
  'remitPaused.resume':
    'Bekleyen siparişleriniz çözülüp hesabınız yeniden açılana kadar bu durum sürer. Yanıtlamak için panelinizi açın.',
  'remitAdmin.subject':
    'Acil: {reference} numaralı havale siparişi karar bekliyor - DavinTrade',
  'remitAdmin.heading': 'Acil havale siparişi',
  'remitAdmin.body':
    '**{reference}** numaralı sipariş şimdi bir yönetici kararı gerektiriyor.',
  'remitAdmin.open': 'Havale yönetimini açın',
};
