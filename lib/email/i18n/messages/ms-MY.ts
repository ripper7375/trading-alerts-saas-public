import type { EmailMessages } from './en-US';

export const msMY: EmailMessages = {
  // ── Shared ────────────────────────────────────────────────────────────────
  'common.greeting': 'Hai {name},',
  'common.userFallback': 'Pengguna',
  'common.questions':
    'Jika anda mempunyai sebarang soalan, balas e-mel ini atau lawati pusat bantuan kami.',
  'common.signature': 'Pasukan {app}',
  'common.needHelpContact': 'Perlukan bantuan? Hubungi kami di {email}',
  'common.needHelpReply':
    'Perlukan bantuan? Balas e-mel ini atau hubungi kami di {email}',
  'common.securityAlertsNote':
    'Anda menerima e-mel ini kerana makluman keselamatan anda diaktifkan.',
  'common.manageNotifications': 'Urus keutamaan pemberitahuan',

  'label.time': 'Masa:',
  'label.location': 'Lokasi:',
  'label.ipAddress': 'Alamat IP:',
  'label.device': 'Peranti:',
  'label.browser': 'Pelayar:',
  'label.os': 'Sistem Pengendalian:',

  'value.unknown': 'Tidak diketahui',
  'value.unknownLocation': 'Lokasi tidak diketahui',
  'value.device.desktop': 'Komputer meja',
  'value.device.mobile': 'Telefon mudah alih',
  'value.device.tablet': 'Tablet',

  'billing.perMonth': '{price}/bulan',
  'billing.perYear': '{price}/tahun',
  'billing.perThreeDays': '{price}/3 hari',
  'billing.perFourMonths': '{price}/4 bulan',

  'security.changePassword': 'Tukar kata laluan anda dengan segera',
  'security.secureButton': 'Lindungi Akaun Saya',

  'freeTier.xauusd': 'XAUUSD (Emas) pada M5 dan M15',
  'freeTier.marketData': 'Data pasaran penuh dan lapisan penunjuk',
  'freeTier.noAlerts': 'Tiada makluman harga (ciri PRO)',

  // ── Welcome (sent once the address is verified) ───────────────────────────
  'welcome.title': 'Selamat datang ke DavinTrade',
  'welcome.heading': 'Selamat datang ke DavinTrade, {name}!',
  'welcome.body':
    'Akaun anda telah berjaya dibuat. Anda kini bersedia untuk menetapkan makluman harga pertama anda!',
  'welcome.getStarted': 'Mulakan:',
  'welcome.step1': 'Buka carta XAUUSD pada M5 atau M15',
  'welcome.step2': 'Terokai lapisan saluran dan struktur',
  'welcome.step3': 'Sesuaikan keutamaan pemberitahuan anda',
  'welcome.button': 'Pergi ke Ruang Kerja',
  'welcome.subject': 'Selamat datang ke DavinTrade!',

  // ── Affiliate welcome ─────────────────────────────────────────────────────
  'affiliateWelcome.title': 'Selamat datang ke Program Afiliat',
  'affiliateWelcome.heading': 'Anda kini Rakan Afiliat, {name}!',
  'affiliateWelcome.body':
    'Akaun afiliat anda sudah aktif. Kami telah menjana {count} kod rujukan pertama anda — kod tersebut sudah tersedia di papan pemuka anda.',
  'affiliateWelcome.button': 'Pergi ke Papan Pemuka Afiliat',
  'affiliateWelcome.footer':
    'Pembayaran dihantar melalui Wise sebaik sahaja baki anda melepasi jumlah minimum bulanan. Jika anda mempunyai sebarang soalan, balas e-mel ini atau lawati pusat bantuan kami.',
  'affiliateWelcome.subject': 'Anda kini Rakan Afiliat - DavinTrade',

  // ── Verify e-mail address ─────────────────────────────────────────────────
  'verify.heading': 'Sahkan Alamat E-mel Anda',
  'verify.body':
    'Hai {name}, sila klik butang di bawah untuk mengesahkan alamat e-mel anda dan mengaktifkan akaun anda.',
  'verify.button': 'Sahkan Alamat E-mel',
  'verify.ignore':
    'Jika anda tidak membuat akaun di DavinTrade, anda boleh mengabaikan e-mel ini dengan selamat.',
  'verify.expiry': 'Pautan ini akan tamat tempoh dalam 24 jam.',
  'verify.subject': 'Sahkan E-mel Anda - DavinTrade',

  // ── Reset password ────────────────────────────────────────────────────────
  'reset.heading': 'Tetapkan Semula Kata Laluan Anda',
  'reset.body':
    'Hai {name}, kami menerima permintaan untuk menetapkan semula kata laluan anda. Klik butang di bawah untuk membuat kata laluan baharu.',
  'reset.button': 'Tetapkan Semula Kata Laluan',
  'reset.ignore':
    'Jika anda tidak meminta penetapan semula kata laluan, anda boleh mengabaikan e-mel ini dengan selamat. Kata laluan anda tidak akan berubah.',
  'reset.expiry': 'Pautan ini akan tamat tempoh dalam 1 jam.',
  'reset.subject': 'Tetapkan Semula Kata Laluan Anda - DavinTrade',

  // ── New device sign-in ────────────────────────────────────────────────────
  'newDevice.signedOut':
    'Disebabkan log masuk ini, peranti berikut telah dilog keluar: {devices}',
  'newDevice.heading': 'Log Masuk daripada Peranti Baharu Dikesan',
  'newDevice.body':
    'Hai {name}, kami mengesan log masuk ke akaun DavinTrade anda daripada peranti baharu:',
  'newDevice.ifYou':
    '**Jika itu anda:** Tiada tindakan diperlukan. Anda boleh mengabaikan e-mel ini dengan selamat.',
  'newDevice.ifNotYou':
    '**Jika itu bukan anda:** Seseorang mungkin mempunyai akses kepada akaun anda. Kami mengesyorkan:',
  'newDevice.tip2':
    'Semak sesi aktif anda dan log keluar peranti yang tidak dikenali',
  'newDevice.tip3': 'Aktifkan pengesahan dua faktor untuk keselamatan tambahan',
  'newDevice.subject': 'Makluman Keselamatan: Log Masuk Peranti Baharu Dikesan',

  // ── Password changed ──────────────────────────────────────────────────────
  'passwordChanged.heading': 'Kata Laluan Berjaya Ditukar',
  'passwordChanged.body':
    'Hai {name}, kata laluan akaun DavinTrade anda telah ditukar.',
  'passwordChanged.ifYou':
    '**Jika anda membuat perubahan ini:** Tiada tindakan diperlukan. Akaun anda selamat.',
  'passwordChanged.ifNotYou':
    '**Jika anda tidak membuat perubahan ini:** Akaun anda mungkin telah dicerobohi. Sila:',
  'passwordChanged.tip1':
    'Tetapkan semula kata laluan anda dengan segera menggunakan ciri "Lupa Kata Laluan"',
  'passwordChanged.tip2':
    'Semak akaun anda untuk sebarang perubahan tanpa kebenaran',
  'passwordChanged.tip3':
    'Hubungi pasukan sokongan kami jika anda memerlukan bantuan',
  'passwordChanged.subject': 'Makluman Keselamatan: Kata Laluan Ditukar',

  // ── Two-factor authentication enabled ─────────────────────────────────────
  'twoFactorEnabled.heading': 'Pengesahan Dua Faktor Diaktifkan',
  'twoFactorEnabled.body':
    'Hai {name}, pengesahan dua faktor telah berjaya diaktifkan pada akaun DavinTrade anda.',
  'twoFactorEnabled.remindersHeading': 'Peringatan Penting:',
  'twoFactorEnabled.reminder1':
    'Simpan kod sandaran anda di tempat yang selamat',
  'twoFactorEnabled.reminder2':
    'Anda memerlukan aplikasi pengesah anda untuk log masuk',
  'twoFactorEnabled.reminder3':
    'Jika anda kehilangan akses kepada pengesah anda, gunakan kod sandaran',
  'twoFactorEnabled.ifNotYou':
    '**Jika anda tidak mengaktifkan 2FA:** Akaun anda mungkin telah dicerobohi. Sila hubungi sokongan dengan segera.',
  'twoFactorEnabled.button': 'Urus Tetapan Keselamatan',
  'twoFactorEnabled.subject':
    'Makluman Keselamatan: Pengesahan Dua Faktor Diaktifkan',

  // ── Two-factor authentication disabled ────────────────────────────────────
  'twoFactorDisabled.heading': 'Pengesahan Dua Faktor Dinyahaktifkan',
  'twoFactorDisabled.body':
    'Hai {name}, pengesahan dua faktor telah dinyahaktifkan pada akaun DavinTrade anda.',
  'twoFactorDisabled.warning':
    'Akaun anda kini kurang selamat tanpa pengesahan dua faktor.',
  'twoFactorDisabled.ifYou':
    '**Jika anda menyahaktifkan 2FA:** Kami mengesyorkan anda mengaktifkannya semula untuk keselamatan maksimum.',
  'twoFactorDisabled.ifNotYou':
    '**Jika anda tidak menyahaktifkan 2FA:** Akaun anda mungkin telah dicerobohi. Sila:',
  'twoFactorDisabled.tip2': 'Aktifkan semula pengesahan dua faktor',
  'twoFactorDisabled.tip3':
    'Semak akaun anda untuk sebarang perubahan tanpa kebenaran',
  'twoFactorDisabled.subject':
    'Makluman Keselamatan: Pengesahan Dua Faktor Dinyahaktifkan',

  // ── Payout details added or changed (affiliate payouts) ──────────────────
  'payoutDetails.heading': 'Butiran Pembayaran Keluar Diubah',
  'payoutDetails.body':
    'Hai {name}, butiran pembayaran keluar telah ditambah atau diubah pada akaun afiliat DavinTrade anda.',
  'payoutDetails.resellerBody':
    'Hai {name}, butiran pembayaran keluar telah ditambah atau diubah pada akaun penjual semula DavinTrade anda.',
  'payoutDetails.resellerDashboard': 'Buka papan pemuka penjual semula',
  'payoutDetails.holdLabel': 'Pembayaran keluar ditahan sehingga:',
  'payoutDetails.hold':
    'Demi perlindungan anda, pembayaran keluar ke butiran ini ditahan selama {hours} jam. Pendapatan anda selamat dan akan dibayar setelah tempoh tahanan tamat.',
  'payoutDetails.ifYou':
    '**Jika anda membuat perubahan ini:** tiada tindakan diperlukan.',
  'payoutDetails.ifNotYou':
    '**Jika anda tidak membuat perubahan ini:** akaun anda mungkin telah dicerobohi. Sila:',
  'payoutDetails.tip2':
    'Hubungi pasukan sokongan kami sebelum tempoh tahanan tamat',
  'payoutDetails.tip3':
    'Semak akaun anda untuk sebarang perubahan tanpa kebenaran',
  'payoutDetails.subject':
    'Makluman Keselamatan: Butiran Pembayaran Keluar Anda Telah Diubah',

  // ── Account deletion (confirm or cancel) ──────────────────────────────────
  'accountDeletion.heading': 'Sahkan Pemadaman Akaun Anda',
  'accountDeletion.body':
    'Hai {name}, kami menerima permintaan untuk memadamkan akaun DavinTrade anda secara kekal.',
  'accountDeletion.confirmIntro':
    '**Untuk meneruskan,** sahkan pemadaman dengan butang di bawah. Tindakan ini tidak boleh dibatalkan.',
  'accountDeletion.confirmButton': 'Sahkan Pemadaman Akaun',
  'accountDeletion.cancelIntro':
    '**Jika anda berubah fikiran, atau itu bukan anda,** batalkan permintaan tersebut:',
  'accountDeletion.cancelButton': 'Batalkan Permintaan Pemadaman',
  'accountDeletion.expiry':
    'Pautan ini tamat tempoh pada {date}. Sesiapa yang mempunyai pautan ini boleh bertindak ke atas permintaan anda, jadi sila jangan majukan e-mel ini.',
  'accountDeletion.subject': 'Sahkan Pemadaman Akaun Anda - DavinTrade',

  // ── Subscription confirmed ────────────────────────────────────────────────
  'subscription.heading': 'Langganan Disahkan!',
  'subscription.body':
    'Hai {name}, langganan **{plan}** anda kini sudah aktif.',
  'subscription.planDetails': 'Butiran Pelan',
  'subscription.tier': 'Peringkat:',
  'subscription.billing': 'Pengebilan:',
  'subscription.trial':
    'Percubaan Percuma: Kad anda tidak akan dicaj sehingga percubaan anda tamat.',
  'subscription.carried':
    'Anda masih mempunyai baki hari dalam pelan atau tempoh percubaan terdahulu. Hari itu dikekalkan: pembayaran baharu anda bermula selepas itu. **Hari yang dibawa ke hadapan:** {days}. **PRO anda kini sah sehingga:** {date}.',
  'subscription.proHeading': 'Apa yang Anda Dapat dengan Pro:',
  'subscription.pro1': '**100 Makluman Harga**',
  'subscription.pro2':
    '**Makluman Garisan Enjin Lukisan** - Lukis garisan pada carta, dapatkan makluman apabila harga menyentuhnya',
  'subscription.pro3':
    '**Visualisasi Pelbagai Jangka Masa** - Lapiskan struktur M5 pada carta M15',
  'subscription.pro4':
    '**Cerapan XAUUSD Eksklusif** - Data penunjuk M5/M15 penuh (kesemua 79 lajur)',
  'subscription.freeHeading': 'Pelan Percuma Anda Termasuk:',
  'subscription.free1': '**XAUUSD (Emas)** - Carta M5 dan M15',
  'subscription.free2':
    '**Data Penunjuk Penuh** - Data pasaran yang sama seperti Pro',
  'subscription.upgradeLead':
    '{link} untuk makluman, makluman garisan dan paparan pelbagai jangka masa!',
  'subscription.upgradeLink': 'Naik taraf ke Pro',
  'subscription.subject': 'Langganan {plan} Disahkan',

  // ── Subscription cancelled (user-initiated, effective now) ────────────────
  'cancellation.heading': 'Langganan Dibatalkan',
  'cancellation.body': 'Langganan {app} PRO anda telah dibatalkan.',
  'cancellation.freeAccess': 'Anda kini mempunyai akses peringkat FREE:',
  'cancellation.changedMind': 'Berubah fikiran?',
  'cancellation.upgradeAgain':
    'Anda boleh naik taraf semula pada bila-bila masa untuk mendapat semula akses kepada semua ciri PRO.',
  'cancellation.button': 'Lihat Harga',
  'cancellation.thanks': 'Terima kasih kerana mencuba PRO!',
  'cancellation.subject': 'Langganan PRO anda telah dibatalkan',

  // ── Payment failed ────────────────────────────────────────────────────────
  'paymentFailed.heading': 'Pembayaran Gagal',
  'paymentFailed.body':
    'Kami tidak dapat memproses pembayaran anda untuk {app} PRO ({amount}).',
  'paymentFailed.reason': '**Sebab:** {reason}',
  'paymentFailed.action':
    '**Sila kemas kini kaedah pembayaran anda dalam masa 3 hari** untuk mengekalkan akses PRO anda.',
  'paymentFailed.monthlyAtRisk':
    'Kekalkan pelan bulanan anda: bayar invois tertunggak atau kemas kini kad anda. Jika pelan dibatalkan, anda mungkin tidak dapat kembali kepada bil bulanan.',
  'paymentFailed.button': 'Kemas Kini Kaedah Pembayaran',
  'paymentFailed.downgrade':
    'Jika tidak diselesaikan, akaun anda akan diturunkan taraf ke peringkat FREE.',
  'paymentFailed.subject': 'Pembayaran Gagal - Tindakan Diperlukan',

  // ── Payment receipt ───────────────────────────────────────────────────────
  'receipt.title': 'Resit Pembayaran',
  'receipt.heading': 'Pembayaran Berjaya',
  'receipt.body': 'Pembayaran anda telah berjaya!',
  'receipt.description': 'Penerangan',
  'receipt.descriptionValue': '{app} PRO - Bulanan',
  'receipt.amount': 'Jumlah',
  'receipt.date': 'Tarikh',
  'receipt.nextBilling': 'Tarikh pengebilan seterusnya',
  'receipt.button': 'Muat Turun Invois',
  'receipt.thanks': 'Terima kasih kerana menjadi ahli PRO!',
  'receipt.subject': 'Resit Pembayaran - {app} PRO',

  // ── Subscription cancelled (access continues until the period ends) ───────
  'canceled.heading': 'Langganan Dibatalkan',
  'canceled.body': 'Langganan **{plan}** anda telah dibatalkan.',
  'canceled.accessUntil': '**Akses Sehingga:** {date}',
  'canceled.accessNote':
    'Anda akan terus mempunyai akses {plan} sehingga {date}.',
  'canceled.afterwards':
    'Selepas itu, akaun anda akan kembali ke pelan **Free** dengan:',
  'canceled.reactivate': 'Berubah fikiran? {link}',
  'canceled.reactivateLink': 'Aktifkan semula langganan anda',
  'canceled.subject': 'Langganan Dibatalkan - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Langganan Disambung Semula',
  'resumed.body': 'Langganan **{plan}** anda akan diteruskan.',
  'resumed.nextBilling': '**Tarikh Pengebilan Seterusnya:** {date}',
  'resumed.note':
    'Pembatalan anda telah ditarik balik. Anda mengekalkan akses {plan} penuh dan langganan anda diperbaharui secara automatik pada {date}.',
  'resumed.manage':
    'Anda boleh menyemak langganan anda pada bila-bila masa. {link}',
  'resumed.manageLink': 'Buka tetapan pengebilan',
  'resumed.subject': 'Langganan {plan} anda akan diteruskan - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Beralih kepada Pengebilan Tahunan',
  'upgraded.body': 'Langganan **{plan}** anda kini dibil setiap tahun.',
  'upgraded.charged': '**Dicaj hari ini:** {amount}',
  'upgraded.price': '**Harga tahunan:** {price}',
  'upgraded.nextBilling': '**Tarikh pengebilan seterusnya:** {date}',
  'upgraded.firstCharge': '**Caj pertama:** {date}',
  'upgraded.note':
    'Caj hari ini ialah harga tahunan ditolak kredit bagi bahagian tempoh bulanan semasa anda yang belum digunakan.',
  'upgraded.trialNote':
    'Percubaan percuma anda diteruskan dan tiada apa-apa dicaj hari ini. Caj pertama anda, pada harga tahunan, ialah pada {date}.',
  'upgraded.subject': 'Anda kini menggunakan pengebilan tahunan - DavinTrade',
  'switchScheduled.heading': 'Pertukaran ke Pengebilan Bulanan Dijadualkan',
  'switchScheduled.body':
    'Langganan **{plan}** anda akan bertukar kepada pengebilan bulanan pada {date}.',
  'switchScheduled.date': '**Tarikh pertukaran:** {date}',
  'switchScheduled.price': '**Harga bulanan mulai tarikh itu:** {price}',
  'switchScheduled.note':
    'Anda mengekalkan akses tahunan anda sehingga {date}. Tiada apa-apa dicaj atau dibayar balik sekarang, dan tiada kredit untuk tahun semasa.',
  'switchScheduled.keep':
    'Berubah fikiran? Anda boleh mengekalkan pengebilan tahunan sebelum tarikh itu. {link}',
  'switchScheduled.subject':
    'Pertukaran anda ke pengebilan bulanan telah dijadualkan - DavinTrade',
  'planChange.manage':
    'Anda boleh menyemak langganan anda pada bila-bila masa. {link}',
  'planChange.manageLink': 'Buka tetapan pengebilan',

  // ── Affiliate commission ──────────────────────────────────────────────────
  'commission.heading': 'Komisen Diperoleh!',
  'commission.body':
    'Berita baik! Kod afiliat anda baru sahaja digunakan dan anda telah memperoleh komisen.',
  'commission.codeUsed': 'Kod Digunakan',
  'commission.earned': 'Komisen Diperoleh',
  'commission.total': 'Jumlah Pendapatan',
  'commission.rate': '**Kadar Komisen:** {percent}% daripada hasil langganan',
  'commission.button': 'Lihat Papan Pemuka',
  'commission.subject': 'Komisen Diperoleh! {amount} - {app}',
  'trialEnding.subject': 'Percubaan percuma anda tamat pada {date}',
  'trialEnding.heading': 'Percubaan percuma anda hampir tamat',
  'trialEnding.body': 'Percubaan PRO percuma anda tamat pada {date}.',
  'trialEnding.pay':
    'Untuk kekal dengan PRO, bayar melalui pindahan bank atau PromptPay sebelum itu. Halaman pembayaran menunjukkan jumlah semasa.',
  'trialEnding.bonus':
    'Jika anda membuat pindahan sebelum percubaan tamat, anda mendapat satu bulan tambahan secara percuma.',
  'trialEnding.notice':
    'Percubaan PRO percuma anda tamat pada {date}. Bayar melalui pindahan bank atau PromptPay sebelum itu untuk kekal dengan PRO.',
  'renewal.subject': 'Akses PRO anda tamat pada {date}',
  'renewal.heading': 'Masa untuk memperbaharui akses PRO anda',
  'renewal.body':
    'Akses PRO prabayar anda tamat pada {date}. Ia tidak diperbaharui secara automatik.',
  'renewal.pay':
    'Untuk meneruskan, bayar melalui pindahan bank atau PromptPay. Tempoh baharu bermula apabila tempoh ini tamat, jadi anda tidak kehilangan hari dengan membayar awal.',
  'renewal.notice':
    'Akses PRO anda tamat pada {date}. Perbaharui melalui pindahan bank atau PromptPay; anda tidak kehilangan hari dengan membayar awal.',
  'reminder.otherwise':
    'Jika anda tidak berbuat apa-apa, akaun anda akan kembali ke pelan FREE. Tiada caj dikenakan.',
  'reminder.payLink': 'Buka halaman pembayaran',
  'resellerRedeemed.subject': 'Pas PRO anda telah aktif - DavinTrade',
  'resellerRedeemed.heading': 'Pas PRO diaktifkan',
  'resellerRedeemed.body':
    'Kod anda telah ditebus dan **{days} hari** PRO telah ditambah ke akaun anda.',
  'resellerRedeemed.expires': '**Pas PRO anda aktif sehingga:** {expiresAt}',
  'resellerRedeemed.manageLink': 'Buka tetapan pengebilan',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'Untuk terus menggunakan PRO, tebus pas PRO daripada penjual semula anda atau pilih pelan.',
  'sample.redeemLink': 'Tebus kod pas PRO',
  'sample.plansLink': 'Lihat pelan',
  'sampleStarted.subject': 'Sampel PRO percuma anda telah bermula',
  'sampleStarted.heading': 'Selamat datang ke PRO',
  'sampleStarted.body':
    'Sampel PRO percuma anda kini aktif. **Bilangan hari PRO percuma:** {days}.',
  'sampleStarted.expires': '**Akses PRO percuma anda tamat pada:** {date}',
  'sampleEnding.subject': 'Sampel PRO percuma anda tamat pada {date}',
  'sampleEnding.heading': 'Sampel PRO percuma anda hampir tamat',
  'sampleEnding.body': 'Sampel PRO percuma anda tamat pada {date}.',
  'sampleEnding.notice':
    'Sampel PRO percuma anda tamat pada {date}. Tebus pas PRO daripada penjual semula anda atau pilih pelan.',
  'resellerWaiting.subject':
    'Seorang pelanggan menunggu kod {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'Seorang pelanggan sedang menunggu',
  'resellerWaiting.body':
    'Seorang pelanggan telah mendaftarkan kod **{sequenceLabel}** anda dan sedang menunggu. Kod diaktifkan selepas DavinTrade mengesahkan bayaran anda.',
  'claimClosed.subject': 'Kod anda tidak boleh diaktifkan lagi - DavinTrade',
  'claimClosed.heading': 'Kod tidak lagi tersedia',
  'claimClosed.body':
    'Kod yang berakhir dengan **{codeLast4}** daripada penjual semula **{partnerHandle}** telah dibatalkan atau tamat tempoh sebelum diaktifkan. Jangan bayar untuknya lagi. Hubungi penjual semula anda untuk gantian atau bayaran balik.',
  'claimClosed.redeem': 'Tebus kod lain',
  'claimClosed.directory':
    'Cari penjual semula ini dalam Direktori Penjual Semula',
  'codeReported.subject': 'Seorang pembeli telah melaporkan kod - DavinTrade',
  'codeReported.heading': 'Laporan kod baharu',
  'codeReported.body': 'Sebab: **{kind}**. Nama penjual semula: **{handle}**.',
  'codeReported.open': 'Buka laporan kod',
  'adminQueue.subject':
    'Bayaran penjual semula sedang menunggu anda - DavinTrade',
  'adminQueue.heading': 'Menunggu semakan anda',
  'adminQueue.body':
    'Bayaran untuk disahkan: **{pendingPayments}**. Pembeli menunggu pengaktifan: **{waitingBuyers}**.',
  'adminQueue.open': 'Buka giliran pengaktifan',
  'codeAppealFiled.subject':
    'Seorang pembeli merayu tentang kod penjual semula - DavinTrade',
  'codeAppealFiled.heading': 'Rayuan baharu',
  'codeAppealFiled.body':
    'Seorang pembeli sedang menunggu keputusan anda. Nama penjual semula: **{handle}**.',
  'codeAppealFiled.open': 'Buka senarai rayuan',
  'codeAppealGranted.subject': 'Rayuan anda diterima - DavinTrade',
  'codeAppealGranted.heading': 'Rayuan anda diterima',
  'codeAppealGranted.body':
    'DavinTrade telah mengeluarkan kod PRO **{days}** hari untuk anda. Ia ada di halaman tebus: masukkan di sana untuk mengaktifkan.',
  'codeAppealRejected.subject': 'Jawapan kami kepada rayuan anda - DavinTrade',
  'codeAppealRejected.heading': 'Jawapan kami kepada rayuan anda',
  'codeAppealRejected.body':
    'Kami tidak dapat menerima rayuan anda. Sebabnya dipaparkan di halaman tebus.',
  'codeAppeal.redeem': 'Buka halaman tebus',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'Akaun anda digantung - DavinTrade',
  'suspension.heading': 'Akaun anda digantung',
  'suspension.body':
    'Kami menggantung akaun ini kerana aktiviti yang mungkin melanggar terma kami atau membahayakan perkhidmatan.',
  'suspension.review':
    'Anda boleh meminta semakan: log masuk di halaman di bawah.',
  'caseMail.signIn': 'Log masuk',
  'caseMail.reference': 'Nombor rujukan: {ref}',
  'appealReceived.subject': 'Kami telah menerima rayuan anda - DavinTrade',
  'appealReceived.heading': 'Kami telah menerima rayuan anda',
  'appealReceived.body':
    'Seseorang akan menyemaknya. Kami menyasarkan untuk melakukannya dalam masa 3 hari.',
  'appealKept.subject': 'Kami telah menyemak rayuan anda - DavinTrade',
  'appealKept.heading': 'Kami telah menyemak rayuan anda',
  'appealKept.body':
    'Penggantungan dikekalkan. Jika anda ada pertanyaan, tulis kepada {email} dan nyatakan {ref}.',
  'accessRestored.subject': 'Akses anda telah dipulihkan - DavinTrade',
  'accessRestored.heading': 'Akses anda telah dipulihkan',
  'accessRestored.body':
    'Kami telah menyemak akaun anda dan memulihkan akses. Sila log masuk semula.',
  'accountClosed.subject': 'Akaun anda telah ditutup - DavinTrade',
  'accountClosed.heading': 'Akaun anda telah ditutup',
  'accountClosed.body':
    'Selepas semakan, kami telah menutup akaun ini secara kekal. Jika anda percaya ini satu kesilapan, tulis kepada {email} dan nyatakan {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject': 'Pas PRO {days} hari anda sudah aktif - DavinTrade',
  'remitConfirmed.heading': 'Bayaran disahkan',
  'remitConfirmed.body':
    'Kami telah mengesahkan bayaran anda untuk pesanan **{reference}**. Pas PRO **{days}** hari anda sudah aktif.',
  'remitConfirmed.price': '**Harga pas:** {price}',
  'remitConfirmed.expires': '**Akses PRO anda aktif sehingga:** {date}',
  'remitRenewal.subject': 'Pas PRO anda tamat pada {date}',
  'remitRenewal.heading': 'Masa untuk memperbaharui pas PRO anda',
  'remitRenewal.body':
    'Pas PRO anda tamat pada {date}. Ia tidak diperbaharui secara automatik.',
  'remitRenewal.price':
    'Pas baharu {days} hari kini berharga {price}. Jika anda memperbaharui sebelum ia tamat, hari baharu ditambah selepas hari semasa anda.',
  'remitRenewal.button': 'Perbaharui pas anda',
  'remitProvisional.subject':
    'Pas PRO anda aktif sementara kami menyelesaikan semakan - DavinTrade',
  'remitProvisional.heading': 'Pas PRO anda aktif buat masa ini',
  'remitProvisional.body':
    'Pas PRO anda untuk pesanan **{reference}** sudah aktif, dan kami masih menyelesaikan semakan bayaran anda.',
  'remitProvisional.limits':
    'Sehingga {date}, beberapa ciri berat dihadkan, seperti permintaan AI, menyambung lebih banyak peranti dan eksport pukal.',
  'remitProvisional.noRepay':
    'Anda tidak perlu membayar lagi. Sila simpan resit bayaran anda.',
  'remitRevoked.subject': 'Pas PRO anda telah ditarik balik - DavinTrade',
  'remitRevoked.heading': 'Pas PRO ditarik balik',
  'remitRevoked.body':
    'Kami telah menyemak pesanan **{reference}** dan tidak dapat mengesahkan bayaran telah diterima. Hari PRO daripada pesanan ini telah dikeluarkan.',
  'remitRevoked.contact':
    'Jika anda percaya ini satu kesilapan, tulis kepada {email} dan nyatakan {reference}.',
  'remitAgent.open': 'Buka papan pemuka ejen anda',
  'remitNewProof.subject':
    'Bayaran baharu untuk disahkan: {reference} - DavinTrade',
  'remitNewProof.heading': 'Bayaran baharu untuk disahkan',
  'remitNewProof.body':
    'Seorang pelanggan telah memuat naik bukti bayaran untuk pesanan **{reference}**.',
  'remitNewProof.action':
    'Semak aplikasi bank anda, kemudian sahkan penerimaan sebelum **{deadline}**. Jika bank anda masih memproses wang itu, tandakan pesanan sebagai Pending Clearing.',
  'remitNewProof.queue':
    'Pengesahan tepat pada masanya memastikan pesanan pelanggan baharu terus sampai kepada anda.',
  'remitSlaReminder.subject':
    'Peringatan: pesanan {reference} sedang menunggu anda - DavinTrade',
  'remitSlaReminder.heading': 'Ada pesanan menunggu anda',
  'remitSlaReminder.body':
    'Pesanan **{reference}** masih menunggu. Semak aplikasi bank anda dan sahkan penerimaan sebelum **{deadline}** supaya tempat anda dalam giliran kekal aktif.',
  'remitSlaFinal.subject':
    'Amaran terakhir: sahkan pesanan {reference} - DavinTrade',
  'remitSlaFinal.heading': 'Amaran terakhir',
  'remitSlaFinal.body':
    'Jika anda tidak mengesahkan penerimaan pesanan **{reference}** sebelum **{deadline}**, atau menandakannya sebagai Pending Clearing untuk pindahan bank yang lambat, akaun anda akan dijeda secara automatik.',
  'remitSlaFinal.loss':
    'Selepas itu, pesanan pelanggan akan datang beserta Fi Kiriman Wangnya akan diberikan kepada ejen aktif lain di negara anda.',
  'remitPaused.subject': 'Akaun ejen anda dijeda - DavinTrade',
  'remitPaused.heading': 'Akaun ejen anda dijeda',
  'remitPaused.body':
    'Pesanan pelanggan baharu beserta Fi Kiriman Wangnya kini diberikan kepada ejen aktif lain di negara anda.',
  'remitPaused.resume':
    'Ini berterusan sehingga pesanan anda yang tertangguh diselesaikan dan akaun anda disambung semula. Buka papan pemuka anda untuk menjawabnya.',
  'remitAdmin.subject':
    'Segera: pesanan kiriman wang {reference} memerlukan keputusan - DavinTrade',
  'remitAdmin.heading': 'Pesanan kiriman wang segera',
  'remitAdmin.body':
    'Pesanan **{reference}** memerlukan keputusan pentadbir sekarang.',
  'remitAdmin.open': 'Buka pentadbiran kiriman wang',
};
