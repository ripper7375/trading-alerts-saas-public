import type { EmailMessages } from './en-US';

export const id: EmailMessages = {
  'common.greeting': 'Halo {name},',
  'common.userFallback': 'Pengguna',
  'common.questions':
    'Jika ada pertanyaan, balas email ini atau kunjungi pusat bantuan kami.',
  'common.signature': 'Tim {app}',
  'common.needHelpContact': 'Butuh bantuan? Hubungi kami di {email}',
  'common.needHelpReply':
    'Butuh bantuan? Balas email ini atau hubungi kami di {email}',
  'common.securityAlertsNote':
    'Anda menerima email ini karena peringatan keamanan diaktifkan.',
  'common.manageNotifications': 'Kelola preferensi notifikasi',

  'label.time': 'Waktu:',
  'label.location': 'Lokasi:',
  'label.ipAddress': 'Alamat IP:',
  'label.device': 'Perangkat:',
  'label.browser': 'Browser:',
  'label.os': 'Sistem operasi:',

  'value.unknown': 'Tidak diketahui',
  'value.unknownLocation': 'Lokasi tidak diketahui',
  'value.device.desktop': 'Desktop',
  'value.device.mobile': 'Ponsel',
  'value.device.tablet': 'Tablet',

  'billing.perMonth': '{price}/bulan',
  'billing.perYear': '{price}/tahun',
  'billing.perThreeDays': '{price}/3 hari',
  'billing.perFourMonths': '{price}/4 bulan',

  'security.changePassword': 'Segera ubah kata sandi Anda',
  'security.secureButton': 'Amankan akun saya',

  'freeTier.xauusd': 'XAUUSD (emas) di M5 dan M15',
  'freeTier.marketData': 'Data pasar lengkap dan overlay indikator',
  'freeTier.noAlerts': 'Tanpa peringatan harga (fitur PRO)',

  'welcome.title': 'Selamat datang di DavinTrade',
  'welcome.heading': 'Selamat datang di DavinTrade, {name}!',
  'welcome.body':
    'Akun Anda berhasil dibuat. Sekarang Anda siap membuat peringatan harga pertama!',
  'welcome.getStarted': 'Mulai:',
  'welcome.step1': 'Buka grafik XAUUSD di M5 atau M15',
  'welcome.step2': 'Jelajahi overlay kanal dan struktur',
  'welcome.step3': 'Sesuaikan preferensi notifikasi Anda',
  'welcome.button': 'Ke Workbench',
  'welcome.subject': 'Selamat datang di DavinTrade!',

  'affiliateWelcome.title': 'Selamat datang di Program Afiliasi',
  'affiliateWelcome.heading': 'Anda kini mitra afiliasi, {name}!',
  'affiliateWelcome.body':
    'Akun afiliasi Anda aktif. Kami telah membuat {count} kode referral pertama Anda — kode tersebut sudah tersedia di dasbor Anda.',
  'affiliateWelcome.button': 'Buka Dasbor Afiliasi',
  'affiliateWelcome.footer':
    'Pembayaran dikirim melalui Wise setelah saldo Anda melewati batas minimum bulanan. Jika ada pertanyaan, balas email ini atau kunjungi pusat bantuan kami.',
  'affiliateWelcome.subject': 'Anda kini mitra afiliasi - DavinTrade',

  'verify.heading': 'Verifikasi alamat email Anda',
  'verify.body':
    'Halo {name}, klik tombol di bawah untuk memverifikasi alamat email dan mengaktifkan akun Anda.',
  'verify.button': 'Verifikasi alamat email',
  'verify.ignore':
    'Jika Anda tidak membuat akun DavinTrade, abaikan saja email ini.',
  'verify.expiry': 'Tautan ini akan kedaluwarsa dalam 24 jam.',
  'verify.subject': 'Verifikasi email Anda - DavinTrade',

  'reset.heading': 'Atur ulang kata sandi Anda',
  'reset.body':
    'Halo {name}, kami menerima permintaan untuk mengatur ulang kata sandi Anda. Klik tombol di bawah untuk membuat kata sandi baru.',
  'reset.button': 'Atur ulang kata sandi',
  'reset.ignore':
    'Jika Anda tidak meminta pengaturan ulang kata sandi, abaikan saja email ini. Kata sandi Anda tidak akan berubah.',
  'reset.expiry': 'Tautan ini akan kedaluwarsa dalam 1 jam.',
  'reset.subject': 'Atur ulang kata sandi Anda - DavinTrade',

  'newDevice.signedOut':
    'Akibat login ini, perangkat berikut telah dikeluarkan dari akun: {devices}',
  'newDevice.heading': 'Login dari perangkat baru terdeteksi',
  'newDevice.body':
    'Halo {name}, kami mendeteksi login ke akun DavinTrade Anda dari perangkat baru:',
  'newDevice.ifYou':
    '**Jika itu Anda:** tidak perlu melakukan apa pun. Abaikan saja email ini.',
  'newDevice.ifNotYou':
    '**Jika itu bukan Anda:** seseorang mungkin memiliki akses ke akun Anda. Kami menyarankan Anda untuk:',
  'newDevice.tip2':
    'Periksa sesi aktif Anda dan keluar dari perangkat yang tidak dikenal',
  'newDevice.tip3': 'Aktifkan autentikasi dua faktor untuk keamanan tambahan',
  'newDevice.subject':
    'Peringatan keamanan: login dari perangkat baru terdeteksi',

  'passwordChanged.heading': 'Kata sandi berhasil diubah',
  'passwordChanged.body':
    'Halo {name}, kata sandi akun DavinTrade Anda telah diubah.',
  'passwordChanged.ifYou':
    '**Jika Anda yang melakukan perubahan ini:** tidak perlu melakukan apa pun. Akun Anda aman.',
  'passwordChanged.ifNotYou':
    '**Jika bukan Anda yang melakukan perubahan ini:** akun Anda mungkin telah diretas. Mohon:',
  'passwordChanged.tip1':
    'Segera atur ulang kata sandi Anda dengan fitur "Lupa kata sandi?"',
  'passwordChanged.tip2': 'Periksa akun Anda dari perubahan yang tidak sah',
  'passwordChanged.tip3': 'Hubungi tim dukungan kami jika Anda butuh bantuan',
  'passwordChanged.subject': 'Peringatan keamanan: kata sandi diubah',

  'twoFactorEnabled.heading': 'Autentikasi dua faktor diaktifkan',
  'twoFactorEnabled.body':
    'Halo {name}, autentikasi dua faktor berhasil diaktifkan di akun DavinTrade Anda.',
  'twoFactorEnabled.remindersHeading': 'Pengingat penting:',
  'twoFactorEnabled.reminder1': 'Simpan kode cadangan Anda di tempat yang aman',
  'twoFactorEnabled.reminder2':
    'Anda akan memerlukan aplikasi autentikator untuk masuk',
  'twoFactorEnabled.reminder3':
    'Jika Anda kehilangan akses ke autentikator, gunakan kode cadangan',
  'twoFactorEnabled.ifNotYou':
    '**Jika Anda tidak mengaktifkan autentikasi dua faktor:** akun Anda mungkin telah diretas. Segera hubungi dukungan.',
  'twoFactorEnabled.button': 'Kelola pengaturan keamanan',
  'twoFactorEnabled.subject':
    'Peringatan keamanan: autentikasi dua faktor diaktifkan',

  'twoFactorDisabled.heading': 'Autentikasi dua faktor dinonaktifkan',
  'twoFactorDisabled.body':
    'Halo {name}, autentikasi dua faktor telah dinonaktifkan di akun DavinTrade Anda.',
  'twoFactorDisabled.warning':
    'Akun Anda kini kurang aman tanpa autentikasi dua faktor.',
  'twoFactorDisabled.ifYou':
    '**Jika Anda yang menonaktifkannya:** kami menyarankan mengaktifkannya kembali demi keamanan maksimal.',
  'twoFactorDisabled.ifNotYou':
    '**Jika bukan Anda yang menonaktifkannya:** akun Anda mungkin telah diretas. Mohon:',
  'twoFactorDisabled.tip2': 'Aktifkan kembali autentikasi dua faktor',
  'twoFactorDisabled.tip3': 'Periksa akun Anda dari perubahan yang tidak sah',
  'twoFactorDisabled.subject':
    'Peringatan keamanan: autentikasi dua faktor dinonaktifkan',

  'payoutDetails.heading': 'Detail Pembayaran Diubah',
  'payoutDetails.body':
    'Halo {name}, detail pembayaran di akun afiliasi DavinTrade Anda telah ditambahkan atau diubah.',
  'payoutDetails.resellerBody':
    'Halo {name}, detail pembayaran di akun reseller DavinTrade Anda telah ditambahkan atau diubah.',
  'payoutDetails.resellerDashboard': 'Buka dasbor reseller',
  'payoutDetails.holdLabel': 'Pembayaran ditahan hingga:',
  'payoutDetails.hold':
    'Demi perlindungan Anda, pembayaran ke detail ini ditahan selama {hours} jam. Pendapatan Anda aman dan akan dibayarkan setelah masa penahanan berakhir.',
  'payoutDetails.ifYou':
    '**Jika Anda yang melakukan perubahan ini:** tidak ada tindakan yang diperlukan.',
  'payoutDetails.ifNotYou':
    '**Jika bukan Anda yang melakukan perubahan ini:** akun Anda mungkin telah diretas. Mohon:',
  'payoutDetails.tip2':
    'Hubungi tim dukungan kami sebelum masa penahanan berakhir',
  'payoutDetails.tip3': 'Periksa akun Anda dari perubahan yang tidak sah',
  'payoutDetails.subject': 'Peringatan keamanan: detail pembayaran Anda diubah',

  'accountDeletion.heading': 'Konfirmasi penghapusan akun Anda',
  'accountDeletion.body':
    'Halo {name}, kami menerima permintaan untuk menghapus akun DavinTrade Anda secara permanen.',
  'accountDeletion.confirmIntro':
    '**Untuk melanjutkan,** konfirmasikan penghapusan dengan tombol di bawah. Tindakan ini tidak dapat dibatalkan.',
  'accountDeletion.confirmButton': 'Konfirmasi penghapusan akun',
  'accountDeletion.cancelIntro':
    '**Jika Anda berubah pikiran, atau ini bukan Anda,** batalkan permintaan ini:',
  'accountDeletion.cancelButton': 'Batalkan permintaan penghapusan',
  'accountDeletion.expiry':
    'Tautan ini kedaluwarsa pada {date}. Siapa pun yang memiliki tautan ini dapat bertindak atas permintaan Anda, jadi jangan teruskan email ini.',
  'accountDeletion.subject': 'Konfirmasi penghapusan akun Anda - DavinTrade',

  'subscription.heading': 'Langganan dikonfirmasi!',
  'subscription.body': 'Halo {name}, langganan **{plan}** Anda kini aktif.',
  'subscription.planDetails': 'Detail paket',
  'subscription.tier': 'Tingkat:',
  'subscription.billing': 'Penagihan:',
  'subscription.trial':
    'Uji coba gratis: kartu Anda tidak akan ditagih sampai uji coba berakhir.',
  'subscription.carried':
    'Anda masih memiliki sisa hari pada paket atau masa uji coba sebelumnya. Sisa hari itu dipertahankan: pembayaran baru Anda dimulai setelahnya. **Hari yang dibawa:** {days}. **PRO Anda kini berlaku hingga:** {date}.',
  'subscription.proHeading': 'Yang Anda dapatkan dengan Pro:',
  'subscription.pro1': '**100 peringatan harga**',
  'subscription.pro2':
    '**Peringatan garis mesin gambar** - Gambar garis di grafik, lalu dapatkan peringatan saat harga menyentuhnya',
  'subscription.pro3':
    '**Visualisasi multi-timeframe** - Tumpuk struktur M5 pada grafik M15',
  'subscription.pro4':
    '**Wawasan eksklusif XAUUSD** - Data indikator M5/M15 lengkap (semua 79 kolom)',
  'subscription.freeHeading': 'Paket gratis Anda mencakup:',
  'subscription.free1': '**XAUUSD (emas)** - grafik M5 dan M15',
  'subscription.free2':
    '**Data indikator lengkap** - Data pasar yang sama dengan Pro',
  'subscription.upgradeLead':
    '{link} untuk mendapatkan peringatan, peringatan garis, dan tampilan multi-timeframe!',
  'subscription.upgradeLink': 'Upgrade ke Pro',
  'subscription.subject': 'Langganan {plan} dikonfirmasi',

  'cancellation.heading': 'Langganan dibatalkan',
  'cancellation.body': 'Langganan {app} PRO Anda telah dibatalkan.',
  'cancellation.freeAccess': 'Kini Anda memiliki akses tingkat FREE:',
  'cancellation.changedMind': 'Berubah pikiran?',
  'cancellation.upgradeAgain':
    'Anda dapat upgrade lagi kapan saja untuk mendapatkan kembali akses ke semua fitur PRO.',
  'cancellation.button': 'Lihat Harga',
  'cancellation.thanks': 'Terima kasih telah mencoba PRO!',
  'cancellation.subject': 'Langganan PRO Anda telah dibatalkan',

  'paymentFailed.heading': 'Pembayaran gagal',
  'paymentFailed.body':
    'Kami tidak dapat memproses pembayaran Anda untuk {app} PRO ({amount}).',
  'paymentFailed.reason': '**Alasan:** {reason}',
  'paymentFailed.action':
    '**Mohon perbarui metode pembayaran Anda dalam 3 hari** agar akses PRO Anda tetap aktif.',
  'paymentFailed.monthlyAtRisk':
    'Pertahankan paket bulanan Anda: bayar faktur yang tertunda atau perbarui kartu Anda. Jika paket dibatalkan, Anda mungkin tidak dapat kembali ke tagihan bulanan.',
  'paymentFailed.button': 'Perbarui metode pembayaran',
  'paymentFailed.downgrade':
    'Jika tidak diselesaikan, akun Anda akan diturunkan ke tingkat FREE.',
  'paymentFailed.subject': 'Pembayaran gagal - Tindakan diperlukan',

  'receipt.title': 'Tanda terima pembayaran',
  'receipt.heading': 'Pembayaran berhasil',
  'receipt.body': 'Pembayaran Anda berhasil!',
  'receipt.description': 'Deskripsi',
  'receipt.descriptionValue': '{app} PRO - Bulanan',
  'receipt.amount': 'Jumlah',
  'receipt.date': 'Tanggal',
  'receipt.nextBilling': 'Tanggal penagihan berikutnya',
  'receipt.button': 'Unduh faktur',
  'receipt.thanks': 'Terima kasih telah menjadi anggota PRO!',
  'receipt.subject': 'Tanda terima pembayaran - {app} PRO',

  'canceled.heading': 'Langganan dibatalkan',
  'canceled.body': 'Langganan **{plan}** Anda telah dibatalkan.',
  'canceled.accessUntil': '**Akses hingga:** {date}',
  'canceled.accessNote': 'Anda tetap memiliki akses {plan} hingga {date}.',
  'canceled.afterwards':
    'Setelah itu, akun Anda akan kembali ke paket **Free** yang mencakup:',
  'canceled.reactivate': 'Berubah pikiran? {link}',
  'canceled.reactivateLink': 'Aktifkan kembali langganan Anda',
  'canceled.subject': 'Langganan dibatalkan - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Langganan dilanjutkan',
  'resumed.body': 'Langganan **{plan}** Anda akan tetap berlanjut.',
  'resumed.nextBilling': '**Tanggal penagihan berikutnya:** {date}',
  'resumed.note':
    'Pembatalan Anda telah ditarik. Anda tetap memiliki akses {plan} penuh dan langganan Anda diperpanjang otomatis pada {date}.',
  'resumed.manage': 'Anda dapat meninjau langganan Anda kapan saja. {link}',
  'resumed.manageLink': 'Buka pengaturan penagihan',
  'resumed.subject': 'Langganan {plan} Anda akan tetap berlanjut - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Beralih ke penagihan tahunan',
  'upgraded.body': 'Langganan **{plan}** Anda sekarang ditagih setiap tahun.',
  'upgraded.charged': '**Ditagih hari ini:** {amount}',
  'upgraded.price': '**Harga tahunan:** {price}',
  'upgraded.nextBilling': '**Tanggal penagihan berikutnya:** {date}',
  'upgraded.firstCharge': '**Penagihan pertama:** {date}',
  'upgraded.note':
    'Tagihan hari ini adalah harga tahunan dikurangi kredit untuk bagian periode bulanan Anda saat ini yang belum terpakai.',
  'upgraded.trialNote':
    'Uji coba gratis Anda masih berjalan dan tidak ada yang ditagih hari ini. Penagihan pertama Anda, dengan harga tahunan, adalah pada {date}.',
  'upgraded.subject':
    'Anda sekarang menggunakan penagihan tahunan - DavinTrade',
  'switchScheduled.heading': 'Peralihan ke penagihan bulanan dijadwalkan',
  'switchScheduled.body':
    'Langganan **{plan}** Anda akan beralih ke penagihan bulanan pada {date}.',
  'switchScheduled.date': '**Tanggal peralihan:** {date}',
  'switchScheduled.price': '**Harga bulanan setelah itu:** {price}',
  'switchScheduled.note':
    'Anda tetap memiliki akses tahunan hingga {date}. Tidak ada yang ditagih atau dikembalikan sekarang, dan tidak ada kredit untuk tahun berjalan.',
  'switchScheduled.keep':
    'Berubah pikiran? Anda dapat tetap menggunakan penagihan tahunan sebelum tanggal itu. {link}',
  'switchScheduled.subject':
    'Peralihan Anda ke penagihan bulanan telah dijadwalkan - DavinTrade',
  'planChange.manage': 'Anda dapat meninjau langganan Anda kapan saja. {link}',
  'planChange.manageLink': 'Buka pengaturan penagihan',

  'commission.heading': 'Komisi diterima!',
  'commission.body':
    'Kabar baik! Kode afiliasi Anda baru saja digunakan dan Anda mendapatkan komisi.',
  'commission.codeUsed': 'Kode yang digunakan',
  'commission.earned': 'Komisi diterima',
  'commission.total': 'Total pendapatan',
  'commission.rate': '**Tarif komisi:** {percent}% dari pendapatan langganan',
  'commission.button': 'Lihat Dasbor',
  'commission.subject': 'Komisi diterima! {amount} - {app}',
  'trialEnding.subject': 'Uji coba gratis Anda berakhir pada {date}',
  'trialEnding.heading': 'Uji coba gratis Anda akan berakhir',
  'trialEnding.body': 'Uji coba PRO gratis Anda berakhir pada {date}.',
  'trialEnding.pay':
    'Untuk tetap memakai PRO, bayar lewat transfer bank atau PromptPay sebelum waktu itu. Halaman pembayaran menampilkan jumlah saat ini.',
  'trialEnding.bonus':
    'Jika Anda mentransfer sebelum uji coba berakhir, Anda mendapat tambahan satu bulan gratis.',
  'trialEnding.notice':
    'Uji coba PRO gratis Anda berakhir pada {date}. Bayar lewat transfer bank atau PromptPay sebelum itu untuk tetap memakai PRO.',
  'renewal.subject': 'Akses PRO Anda berakhir pada {date}',
  'renewal.heading': 'Saatnya memperpanjang akses PRO Anda',
  'renewal.body':
    'Akses PRO prabayar Anda berakhir pada {date}. Akses ini tidak diperpanjang otomatis.',
  'renewal.pay':
    'Untuk melanjutkan, bayar lewat transfer bank atau PromptPay. Periode baru dimulai saat periode ini berakhir, jadi membayar lebih awal tidak mengurangi hari Anda.',
  'renewal.notice':
    'Akses PRO Anda berakhir pada {date}. Perpanjang lewat transfer bank atau PromptPay; membayar lebih awal tidak mengurangi hari Anda.',
  'reminder.otherwise':
    'Jika Anda tidak melakukan apa pun, akun Anda kembali ke paket FREE. Tidak ada tagihan.',
  'reminder.payLink': 'Buka halaman pembayaran',
  'resellerRedeemed.subject': 'Pass PRO Anda sudah aktif - DavinTrade',
  'resellerRedeemed.heading': 'Pass PRO diaktifkan',
  'resellerRedeemed.body':
    'Kode Anda telah ditukarkan dan **{days} hari** PRO ditambahkan ke akun Anda.',
  'resellerRedeemed.expires': '**Pass PRO Anda aktif hingga:** {expiresAt}',
  'resellerRedeemed.manageLink': 'Buka pengaturan penagihan',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'Untuk tetap memakai PRO, tukarkan pass PRO dari reseller Anda atau pilih paket.',
  'sample.redeemLink': 'Tukarkan kode pass PRO',
  'sample.plansLink': 'Lihat paket',
  'sampleStarted.subject': 'Sampel PRO gratis Anda sudah dimulai',
  'sampleStarted.heading': 'Selamat datang di PRO',
  'sampleStarted.body':
    'Sampel PRO gratis Anda sudah aktif. **Jumlah hari PRO gratis:** {days}.',
  'sampleStarted.expires': '**Akses PRO gratis Anda berakhir pada:** {date}',
  'sampleEnding.subject': 'Sampel PRO gratis Anda berakhir pada {date}',
  'sampleEnding.heading': 'Sampel PRO gratis Anda akan segera berakhir',
  'sampleEnding.body': 'Sampel PRO gratis Anda berakhir pada {date}.',
  'sampleEnding.notice':
    'Sampel PRO gratis Anda berakhir pada {date}. Tukarkan pass PRO dari reseller Anda atau pilih paket.',
  'resellerWaiting.subject':
    'Seorang pelanggan menunggu kode {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'Seorang pelanggan menunggu',
  'resellerWaiting.body':
    'Seorang pelanggan telah mendaftarkan kode **{sequenceLabel}** Anda dan sedang menunggu. Kode diaktifkan setelah DavinTrade mengonfirmasi pembayaran Anda.',
  'claimClosed.subject': 'Kode Anda tidak dapat diaktifkan lagi - DavinTrade',
  'claimClosed.heading': 'Kode tidak tersedia lagi',
  'claimClosed.body':
    'Kode berakhiran **{codeLast4}** dari reseller **{partnerHandle}** dibatalkan atau kedaluwarsa sebelum diaktifkan. Jangan membayarnya lagi. Hubungi reseller Anda untuk penggantian atau pengembalian dana.',
  'claimClosed.redeem': 'Tukarkan kode lain',
  'claimClosed.directory': 'Cari reseller ini di Direktori Reseller',
  'codeReported.subject': 'Seorang pembeli melaporkan kode - DavinTrade',
  'codeReported.heading': 'Laporan kode baru',
  'codeReported.body': 'Alasan: **{kind}**. Nama reseller: **{handle}**.',
  'codeReported.open': 'Buka laporan kode',
  'adminQueue.subject':
    'Ada pembayaran reseller yang menunggu Anda - DavinTrade',
  'adminQueue.heading': 'Menunggu pemeriksaan Anda',
  'adminQueue.body':
    'Pembayaran yang perlu diverifikasi: **{pendingPayments}**. Pembeli yang menunggu aktivasi: **{waitingBuyers}**.',
  'adminQueue.open': 'Buka antrean aktivasi',
  'codeAppealFiled.subject':
    'Seorang pembeli mengajukan banding soal kode reseller - DavinTrade',
  'codeAppealFiled.heading': 'Banding baru',
  'codeAppealFiled.body':
    'Seorang pembeli menunggu keputusan Anda. Nama reseller: **{handle}**.',
  'codeAppealFiled.open': 'Buka daftar banding',
  'codeAppealGranted.subject': 'Banding Anda diterima - DavinTrade',
  'codeAppealGranted.heading': 'Banding Anda diterima',
  'codeAppealGranted.body':
    'DavinTrade telah menerbitkan kode PRO **{days}** hari untuk Anda. Kodenya ada di halaman penukaran: masukkan di sana untuk mengaktifkan.',
  'codeAppealRejected.subject': 'Jawaban kami atas banding Anda - DavinTrade',
  'codeAppealRejected.heading': 'Jawaban kami atas banding Anda',
  'codeAppealRejected.body':
    'Kami tidak dapat menerima banding Anda. Alasannya tercantum di halaman penukaran.',
  'codeAppeal.redeem': 'Buka halaman penukaran',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'Akun Anda ditangguhkan - DavinTrade',
  'suspension.heading': 'Akun Anda ditangguhkan',
  'suspension.body':
    'Kami menangguhkan akun ini karena aktivitas yang mungkin melanggar ketentuan kami atau membahayakan layanan.',
  'suspension.review':
    'Anda dapat meminta peninjauan: masuk di halaman di bawah ini.',
  'caseMail.signIn': 'Masuk',
  'caseMail.reference': 'Nomor referensi: {ref}',
  'appealReceived.subject': 'Kami telah menerima banding Anda - DavinTrade',
  'appealReceived.heading': 'Kami telah menerima banding Anda',
  'appealReceived.body':
    'Seseorang akan meninjaunya. Kami menargetkan selesai dalam 3 hari.',
  'appealKept.subject': 'Kami telah meninjau banding Anda - DavinTrade',
  'appealKept.heading': 'Kami telah meninjau banding Anda',
  'appealKept.body':
    'Penangguhan tetap berlaku. Jika ada pertanyaan, tulis ke {email} dan cantumkan {ref}.',
  'accessRestored.subject': 'Akses Anda telah dipulihkan - DavinTrade',
  'accessRestored.heading': 'Akses Anda telah dipulihkan',
  'accessRestored.body':
    'Kami telah meninjau akun Anda dan memulihkan akses. Silakan masuk kembali.',
  'accountClosed.subject': 'Akun Anda telah ditutup - DavinTrade',
  'accountClosed.heading': 'Akun Anda telah ditutup',
  'accountClosed.body':
    'Setelah ditinjau, kami menutup akun ini secara permanen. Jika menurut Anda ini keliru, tulis ke {email} dan cantumkan {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject':
    'Pass PRO {days} hari Anda sudah aktif - DavinTrade',
  'remitConfirmed.heading': 'Pembayaran dikonfirmasi',
  'remitConfirmed.body':
    'Kami telah mengonfirmasi pembayaran Anda untuk pesanan **{reference}**. Pass PRO **{days}** hari Anda sudah aktif.',
  'remitConfirmed.price': '**Harga pass:** {price}',
  'remitConfirmed.expires': '**Akses PRO Anda aktif hingga:** {date}',
  'remitRenewal.subject': 'Pass PRO Anda berakhir pada {date}',
  'remitRenewal.heading': 'Saatnya memperpanjang pass PRO Anda',
  'remitRenewal.body':
    'Pass PRO Anda berakhir pada {date}. Pass ini tidak diperpanjang otomatis.',
  'remitRenewal.price':
    'Pass baru {days} hari saat ini seharga {price}. Jika Anda memperpanjang sebelum berakhir, hari baru ditambahkan setelah hari yang sedang berjalan.',
  'remitRenewal.button': 'Perpanjang pass Anda',
  'remitProvisional.subject':
    'Pass PRO Anda aktif selagi kami menyelesaikan pemeriksaan - DavinTrade',
  'remitProvisional.heading': 'Pass PRO Anda aktif untuk sementara',
  'remitProvisional.body':
    'Pass PRO Anda untuk pesanan **{reference}** sudah aktif, dan kami masih menyelesaikan pemeriksaan pembayaran Anda.',
  'remitProvisional.limits':
    'Hingga {date}, beberapa fitur berat dibatasi, seperti permintaan AI, menghubungkan perangkat tambahan, dan ekspor massal.',
  'remitProvisional.noRepay':
    'Anda tidak perlu membayar lagi. Harap simpan bukti pembayaran Anda.',
  'remitRevoked.subject': 'Pass PRO Anda telah ditarik - DavinTrade',
  'remitRevoked.heading': 'Pass PRO ditarik',
  'remitRevoked.body':
    'Kami telah meninjau pesanan **{reference}** dan tidak dapat memastikan pembayarannya telah masuk. Hari PRO dari pesanan ini telah dihapus.',
  'remitRevoked.contact':
    'Jika menurut Anda ini kesalahan, tulis ke {email} dan sebutkan {reference}.',
  'remitAgent.open': 'Buka dasbor agen Anda',
  'remitNewProof.subject':
    'Pembayaran baru untuk diverifikasi: {reference} - DavinTrade',
  'remitNewProof.heading': 'Pembayaran baru untuk diverifikasi',
  'remitNewProof.body':
    'Seorang pelanggan telah mengunggah bukti pembayaran untuk pesanan **{reference}**.',
  'remitNewProof.action':
    'Periksa aplikasi bank Anda, lalu konfirmasi penerimaan sebelum **{deadline}**. Jika bank Anda masih memproses dananya, tandai pesanan sebagai Pending Clearing.',
  'remitNewProof.queue':
    'Konfirmasi tepat waktu membuat pesanan pelanggan baru terus masuk kepada Anda.',
  'remitSlaReminder.subject':
    'Pengingat: pesanan {reference} menunggu Anda - DavinTrade',
  'remitSlaReminder.heading': 'Ada pesanan yang menunggu Anda',
  'remitSlaReminder.body':
    'Pesanan **{reference}** masih menunggu. Periksa aplikasi bank Anda dan konfirmasi penerimaan sebelum **{deadline}** agar posisi Anda di antrean tetap aktif.',
  'remitSlaFinal.subject':
    'Peringatan terakhir: konfirmasi pesanan {reference} - DavinTrade',
  'remitSlaFinal.heading': 'Peringatan terakhir',
  'remitSlaFinal.body':
    'Jika Anda tidak mengonfirmasi penerimaan pesanan **{reference}** sebelum **{deadline}**, atau menandainya sebagai Pending Clearing untuk transfer bank yang lambat, akun Anda akan dijeda otomatis.',
  'remitSlaFinal.loss':
    'Setelah itu, pesanan pelanggan berikutnya beserta Biaya Remitansinya akan diberikan kepada agen aktif lain di negara Anda.',
  'remitPaused.subject': 'Akun agen Anda dijeda - DavinTrade',
  'remitPaused.heading': 'Akun agen Anda dijeda',
  'remitPaused.body':
    'Pesanan pelanggan baru beserta Biaya Remitansinya sekarang diberikan kepada agen aktif lain di negara Anda.',
  'remitPaused.resume':
    'Ini berlangsung sampai pesanan Anda yang tertunda diselesaikan dan akun Anda diaktifkan kembali. Buka dasbor Anda untuk menjawabnya.',
  'remitAdmin.subject':
    'Mendesak: pesanan remitansi {reference} butuh keputusan - DavinTrade',
  'remitAdmin.heading': 'Pesanan remitansi mendesak',
  'remitAdmin.body': 'Pesanan **{reference}** butuh keputusan admin sekarang.',
  'remitAdmin.open': 'Buka admin remitansi',
};
