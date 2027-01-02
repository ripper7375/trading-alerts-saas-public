import type { EmailMessages } from './en-US';

export const vi: EmailMessages = {
  'common.greeting': 'Xin chào {name},',
  'common.userFallback': 'bạn',
  'common.questions':
    'Nếu có bất kỳ câu hỏi nào, hãy trả lời email này hoặc truy cập trung tâm trợ giúp của chúng tôi.',
  'common.signature': 'Đội ngũ {app}',
  'common.needHelpContact': 'Cần trợ giúp? Hãy liên hệ chúng tôi tại {email}',
  'common.needHelpReply':
    'Cần trợ giúp? Hãy trả lời email này hoặc liên hệ chúng tôi tại {email}',
  'common.securityAlertsNote':
    'Bạn nhận được email này vì đã bật cảnh báo bảo mật.',
  'common.manageNotifications': 'Quản lý tùy chọn thông báo',

  'label.time': 'Thời gian:',
  'label.location': 'Vị trí:',
  'label.ipAddress': 'Địa chỉ IP:',
  'label.device': 'Thiết bị:',
  'label.browser': 'Trình duyệt:',
  'label.os': 'Hệ điều hành:',

  'value.unknown': 'Không xác định',
  'value.unknownLocation': 'Vị trí không xác định',
  'value.device.desktop': 'Máy tính',
  'value.device.mobile': 'Điện thoại',
  'value.device.tablet': 'Máy tính bảng',

  'billing.perMonth': '{price}/tháng',
  'billing.perYear': '{price}/năm',
  'billing.perThreeDays': '{price}/3 ngày',
  'billing.perFourMonths': '{price}/4 tháng',

  'security.changePassword': 'Đổi mật khẩu của bạn ngay lập tức',
  'security.secureButton': 'Bảo vệ tài khoản của tôi',

  'freeTier.xauusd': 'XAUUSD (vàng) trên M5 và M15',
  'freeTier.marketData': 'Dữ liệu thị trường đầy đủ và lớp phủ chỉ báo',
  'freeTier.noAlerts': 'Không có cảnh báo giá (tính năng PRO)',

  'welcome.title': 'Chào mừng bạn đến với DavinTrade',
  'welcome.heading': 'Chào mừng bạn đến với DavinTrade, {name}!',
  'welcome.body':
    'Tài khoản của bạn đã được tạo thành công. Giờ bạn có thể thiết lập cảnh báo giá đầu tiên!',
  'welcome.getStarted': 'Bắt đầu:',
  'welcome.step1': 'Mở biểu đồ XAUUSD trên M5 hoặc M15',
  'welcome.step2': 'Khám phá các lớp phủ kênh giá và cấu trúc',
  'welcome.step3': 'Tùy chỉnh tùy chọn thông báo của bạn',
  'welcome.button': 'Đến bàn làm việc',
  'welcome.subject': 'Chào mừng bạn đến với DavinTrade!',

  'affiliateWelcome.title': 'Chào mừng bạn đến với chương trình liên kết',
  'affiliateWelcome.heading': 'Bạn đã là đối tác liên kết, {name}!',
  'affiliateWelcome.body':
    'Tài khoản liên kết của bạn đã được kích hoạt. Chúng tôi đã tạo {count} mã giới thiệu đầu tiên cho bạn — các mã này đã sẵn sàng trong bảng điều khiển.',
  'affiliateWelcome.button': 'Đến bảng điều khiển liên kết',
  'affiliateWelcome.footer':
    'Khoản thanh toán được gửi qua Wise khi số dư của bạn vượt mức tối thiểu hằng tháng. Nếu có bất kỳ câu hỏi nào, hãy trả lời email này hoặc truy cập trung tâm trợ giúp của chúng tôi.',
  'affiliateWelcome.subject': 'Bạn đã là đối tác liên kết - DavinTrade',

  'verify.heading': 'Xác minh địa chỉ email của bạn',
  'verify.body':
    'Xin chào {name}, hãy nhấp vào nút bên dưới để xác minh địa chỉ email và kích hoạt tài khoản của bạn.',
  'verify.button': 'Xác minh địa chỉ email',
  'verify.ignore':
    'Nếu bạn không tạo tài khoản DavinTrade, bạn có thể yên tâm bỏ qua email này.',
  'verify.expiry': 'Liên kết này sẽ hết hạn sau 24 giờ.',
  'verify.subject': 'Xác minh email của bạn - DavinTrade',

  'reset.heading': 'Đặt lại mật khẩu của bạn',
  'reset.body':
    'Xin chào {name}, chúng tôi đã nhận được yêu cầu đặt lại mật khẩu của bạn. Hãy nhấp vào nút bên dưới để tạo mật khẩu mới.',
  'reset.button': 'Đặt lại mật khẩu',
  'reset.ignore':
    'Nếu bạn không yêu cầu đặt lại mật khẩu, bạn có thể bỏ qua email này. Mật khẩu của bạn sẽ không thay đổi.',
  'reset.expiry': 'Liên kết này sẽ hết hạn sau 1 giờ.',
  'reset.subject': 'Đặt lại mật khẩu của bạn - DavinTrade',

  'newDevice.signedOut':
    'Do lần đăng nhập này, các thiết bị sau đã bị đăng xuất: {devices}',
  'newDevice.heading': 'Phát hiện đăng nhập từ thiết bị mới',
  'newDevice.body':
    'Xin chào {name}, chúng tôi phát hiện có đăng nhập vào tài khoản DavinTrade của bạn từ một thiết bị mới:',
  'newDevice.ifYou':
    '**Nếu là bạn:** không cần làm gì. Bạn có thể yên tâm bỏ qua email này.',
  'newDevice.ifNotYou':
    '**Nếu không phải bạn:** có thể ai đó đã truy cập vào tài khoản của bạn. Chúng tôi khuyên bạn nên:',
  'newDevice.tip2':
    'Xem lại các phiên đang hoạt động và đăng xuất khỏi những thiết bị lạ',
  'newDevice.tip3': 'Bật xác thực hai lớp để tăng cường bảo mật',
  'newDevice.subject': 'Cảnh báo bảo mật: phát hiện đăng nhập từ thiết bị mới',

  'passwordChanged.heading': 'Đã đổi mật khẩu thành công',
  'passwordChanged.body':
    'Xin chào {name}, mật khẩu tài khoản DavinTrade của bạn đã được thay đổi.',
  'passwordChanged.ifYou':
    '**Nếu là bạn thực hiện thay đổi này:** không cần làm gì. Tài khoản của bạn an toàn.',
  'passwordChanged.ifNotYou':
    '**Nếu bạn không thực hiện thay đổi này:** tài khoản của bạn có thể đã bị xâm nhập. Vui lòng:',
  'passwordChanged.tip1':
    'Đặt lại mật khẩu ngay bằng tính năng "Quên mật khẩu?"',
  'passwordChanged.tip2':
    'Kiểm tra tài khoản xem có thay đổi trái phép nào không',
  'passwordChanged.tip3': 'Liên hệ đội ngũ hỗ trợ nếu bạn cần trợ giúp',
  'passwordChanged.subject': 'Cảnh báo bảo mật: mật khẩu đã được thay đổi',

  'twoFactorEnabled.heading': 'Đã bật xác thực hai lớp',
  'twoFactorEnabled.body':
    'Xin chào {name}, xác thực hai lớp đã được bật thành công cho tài khoản DavinTrade của bạn.',
  'twoFactorEnabled.remindersHeading': 'Lưu ý quan trọng:',
  'twoFactorEnabled.reminder1': 'Hãy cất giữ mã dự phòng ở nơi an toàn',
  'twoFactorEnabled.reminder2': 'Bạn sẽ cần ứng dụng xác thực để đăng nhập',
  'twoFactorEnabled.reminder3':
    'Nếu mất quyền truy cập vào ứng dụng xác thực, hãy dùng mã dự phòng',
  'twoFactorEnabled.ifNotYou':
    '**Nếu bạn không bật xác thực hai lớp:** tài khoản của bạn có thể đã bị xâm nhập. Vui lòng liên hệ bộ phận hỗ trợ ngay.',
  'twoFactorEnabled.button': 'Quản lý cài đặt bảo mật',
  'twoFactorEnabled.subject': 'Cảnh báo bảo mật: đã bật xác thực hai lớp',

  'twoFactorDisabled.heading': 'Đã tắt xác thực hai lớp',
  'twoFactorDisabled.body':
    'Xin chào {name}, xác thực hai lớp đã được tắt cho tài khoản DavinTrade của bạn.',
  'twoFactorDisabled.warning':
    'Tài khoản của bạn hiện kém an toàn hơn khi không có xác thực hai lớp.',
  'twoFactorDisabled.ifYou':
    '**Nếu là bạn tắt:** chúng tôi khuyên bạn bật lại để có mức bảo mật cao nhất.',
  'twoFactorDisabled.ifNotYou':
    '**Nếu bạn không tắt:** tài khoản của bạn có thể đã bị xâm nhập. Vui lòng:',
  'twoFactorDisabled.tip2': 'Bật lại xác thực hai lớp',
  'twoFactorDisabled.tip3':
    'Kiểm tra tài khoản xem có thay đổi trái phép nào không',
  'twoFactorDisabled.subject': 'Cảnh báo bảo mật: đã tắt xác thực hai lớp',

  'payoutDetails.heading': 'Thông tin thanh toán đã thay đổi',
  'payoutDetails.body':
    'Xin chào {name}, thông tin thanh toán trên tài khoản đối tác DavinTrade của bạn đã được thêm hoặc thay đổi.',
  'payoutDetails.resellerBody':
    'Xin chào {name}, thông tin thanh toán trên tài khoản đại lý DavinTrade của bạn đã được thêm hoặc thay đổi.',
  'payoutDetails.resellerDashboard': 'Mở bảng điều khiển đại lý',
  'payoutDetails.holdLabel': 'Khoản thanh toán bị giữ đến:',
  'payoutDetails.hold':
    'Để bảo vệ bạn, các khoản thanh toán đến thông tin này bị giữ trong {hours} giờ. Thu nhập của bạn vẫn an toàn và sẽ được thanh toán khi hết thời gian giữ.',
  'payoutDetails.ifYou':
    '**Nếu bạn thực hiện thay đổi này:** bạn không cần làm gì thêm.',
  'payoutDetails.ifNotYou':
    '**Nếu bạn không thực hiện thay đổi này:** tài khoản của bạn có thể đã bị xâm nhập. Vui lòng:',
  'payoutDetails.tip2':
    'Liên hệ đội ngũ hỗ trợ của chúng tôi trước khi hết thời gian giữ',
  'payoutDetails.tip3':
    'Kiểm tra tài khoản xem có thay đổi trái phép nào không',
  'payoutDetails.subject':
    'Cảnh báo bảo mật: thông tin thanh toán của bạn đã thay đổi',

  'accountDeletion.heading': 'Xác nhận xóa tài khoản của bạn',
  'accountDeletion.body':
    'Xin chào {name}, chúng tôi đã nhận được yêu cầu xóa vĩnh viễn tài khoản DavinTrade của bạn.',
  'accountDeletion.confirmIntro':
    '**Để tiếp tục,** hãy xác nhận việc xóa bằng nút bên dưới. Thao tác này không thể hoàn tác.',
  'accountDeletion.confirmButton': 'Xác nhận xóa tài khoản',
  'accountDeletion.cancelIntro':
    '**Nếu bạn đã đổi ý, hoặc đây không phải yêu cầu của bạn,** hãy hủy yêu cầu:',
  'accountDeletion.cancelButton': 'Hủy yêu cầu xóa',
  'accountDeletion.expiry':
    'Các liên kết này hết hạn vào {date}. Bất kỳ ai có các liên kết này đều có thể xử lý yêu cầu của bạn, vì vậy vui lòng không chuyển tiếp email này.',
  'accountDeletion.subject': 'Xác nhận xóa tài khoản của bạn - DavinTrade',

  'subscription.heading': 'Đã xác nhận gói đăng ký!',
  'subscription.body':
    'Xin chào {name}, gói đăng ký **{plan}** của bạn đã được kích hoạt.',
  'subscription.planDetails': 'Chi tiết gói',
  'subscription.tier': 'Cấp độ:',
  'subscription.billing': 'Thanh toán:',
  'subscription.trial':
    'Dùng thử miễn phí: thẻ của bạn sẽ không bị tính phí cho đến khi kết thúc thời gian dùng thử.',
  'subscription.carried':
    'Bạn vẫn còn ngày trong gói hoặc thời gian dùng thử trước đó. Số ngày này được giữ lại: khoản thanh toán mới của bạn bắt đầu sau đó. **Số ngày được chuyển sang:** {days}. **PRO của bạn hiện có hiệu lực đến:** {date}.',
  'subscription.proHeading': 'Bạn nhận được gì với Pro:',
  'subscription.pro1': '**100 cảnh báo giá**',
  'subscription.pro2':
    '**Cảnh báo đường vẽ của bộ máy vẽ** - Vẽ một đường trên biểu đồ và nhận cảnh báo khi giá chạm vào',
  'subscription.pro3':
    '**Hiển thị đa khung thời gian** - Phủ cấu trúc M5 lên biểu đồ M15',
  'subscription.pro4':
    '**Thông tin độc quyền về XAUUSD** - Dữ liệu chỉ báo M5/M15 đầy đủ (cả 79 cột)',
  'subscription.freeHeading': 'Gói miễn phí của bạn bao gồm:',
  'subscription.free1': '**XAUUSD (vàng)** - biểu đồ M5 và M15',
  'subscription.free2':
    '**Dữ liệu chỉ báo đầy đủ** - Cùng dữ liệu thị trường như gói Pro',
  'subscription.upgradeLead':
    '{link} để có cảnh báo, cảnh báo đường vẽ và chế độ xem đa khung thời gian!',
  'subscription.upgradeLink': 'Nâng cấp lên Pro',
  'subscription.subject': 'Đã xác nhận gói đăng ký {plan}',

  'cancellation.heading': 'Đã hủy gói đăng ký',
  'cancellation.body': 'Gói đăng ký PRO {app} của bạn đã được hủy.',
  'cancellation.freeAccess': 'Bạn hiện có quyền truy cập cấp độ FREE:',
  'cancellation.changedMind': 'Bạn đã đổi ý?',
  'cancellation.upgradeAgain':
    'Bạn có thể nâng cấp lại bất cứ lúc nào để lấy lại quyền truy cập mọi tính năng PRO.',
  'cancellation.button': 'Xem bảng giá',
  'cancellation.thanks': 'Cảm ơn bạn đã dùng thử PRO!',
  'cancellation.subject': 'Gói đăng ký PRO của bạn đã được hủy',

  'paymentFailed.heading': 'Thanh toán thất bại',
  'paymentFailed.body':
    'Chúng tôi không thể xử lý khoản thanh toán của bạn cho {app} PRO ({amount}).',
  'paymentFailed.reason': '**Lý do:** {reason}',
  'paymentFailed.action':
    '**Vui lòng cập nhật phương thức thanh toán trong vòng 3 ngày** để giữ quyền truy cập PRO.',
  'paymentFailed.monthlyAtRisk':
    'Hãy giữ gói hàng tháng của bạn: thanh toán hóa đơn đang chờ hoặc cập nhật thẻ. Nếu gói bị hủy, bạn có thể không quay lại được thanh toán hàng tháng.',
  'paymentFailed.button': 'Cập nhật phương thức thanh toán',
  'paymentFailed.downgrade':
    'Nếu không được giải quyết, tài khoản của bạn sẽ bị hạ xuống cấp độ FREE.',
  'paymentFailed.subject': 'Thanh toán thất bại - Cần thực hiện thao tác',

  'receipt.title': 'Biên lai thanh toán',
  'receipt.heading': 'Thanh toán thành công',
  'receipt.body': 'Khoản thanh toán của bạn đã thành công!',
  'receipt.description': 'Mô tả',
  'receipt.descriptionValue': '{app} PRO - Hằng tháng',
  'receipt.amount': 'Số tiền',
  'receipt.date': 'Ngày',
  'receipt.nextBilling': 'Ngày thanh toán tiếp theo',
  'receipt.button': 'Tải hóa đơn',
  'receipt.thanks': 'Cảm ơn bạn đã là thành viên PRO!',
  'receipt.subject': 'Biên lai thanh toán - {app} PRO',

  'canceled.heading': 'Đã hủy gói đăng ký',
  'canceled.body': 'Gói đăng ký **{plan}** của bạn đã được hủy.',
  'canceled.accessUntil': '**Quyền truy cập đến hết:** {date}',
  'canceled.accessNote': 'Bạn vẫn có quyền truy cập {plan} cho đến {date}.',
  'canceled.afterwards':
    'Sau đó, tài khoản của bạn sẽ trở về gói **Free** với:',
  'canceled.reactivate': 'Bạn đã đổi ý? {link}',
  'canceled.reactivateLink': 'Kích hoạt lại gói đăng ký',
  'canceled.subject': 'Đã hủy gói đăng ký - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Đã tiếp tục gói đăng ký',
  'resumed.body': 'Gói đăng ký **{plan}** của bạn sẽ tiếp tục.',
  'resumed.nextBilling': '**Ngày thanh toán tiếp theo:** {date}',
  'resumed.note':
    'Yêu cầu hủy của bạn đã được rút lại. Bạn vẫn giữ toàn bộ quyền truy cập {plan} và gói đăng ký sẽ tự động gia hạn vào {date}.',
  'resumed.manage': 'Bạn có thể xem lại gói đăng ký bất cứ lúc nào. {link}',
  'resumed.manageLink': 'Mở cài đặt thanh toán',
  'resumed.subject': 'Gói đăng ký {plan} của bạn sẽ tiếp tục - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Đã chuyển sang thanh toán hằng năm',
  'upgraded.body':
    'Gói đăng ký **{plan}** của bạn giờ được thanh toán hằng năm.',
  'upgraded.charged': '**Đã thu hôm nay:** {amount}',
  'upgraded.price': '**Giá theo năm:** {price}',
  'upgraded.nextBilling': '**Ngày thanh toán tiếp theo:** {date}',
  'upgraded.firstCharge': '**Lần thu đầu tiên:** {date}',
  'upgraded.note':
    'Khoản thu hôm nay là giá theo năm trừ đi tín dụng cho phần chưa sử dụng của kỳ hằng tháng hiện tại.',
  'upgraded.trialNote':
    'Thời gian dùng thử miễn phí của bạn vẫn tiếp tục và hôm nay chưa thu khoản nào. Lần thu đầu tiên, theo giá năm, sẽ diễn ra vào {date}.',
  'upgraded.subject': 'Bạn hiện đang thanh toán hằng năm - DavinTrade',
  'switchScheduled.heading': 'Đã lên lịch chuyển sang thanh toán hằng tháng',
  'switchScheduled.body':
    'Gói đăng ký **{plan}** của bạn sẽ chuyển sang thanh toán hằng tháng vào {date}.',
  'switchScheduled.date': '**Ngày chuyển:** {date}',
  'switchScheduled.price': '**Giá hằng tháng từ lúc đó:** {price}',
  'switchScheduled.note':
    'Bạn vẫn giữ quyền truy cập theo năm cho đến {date}. Hiện không có khoản nào được thu hay hoàn lại, và không có tín dụng cho năm hiện tại.',
  'switchScheduled.keep':
    'Bạn đổi ý? Bạn có thể giữ thanh toán hằng năm trước thời điểm đó. {link}',
  'switchScheduled.subject':
    'Đã lên lịch việc chuyển sang thanh toán hằng tháng của bạn - DavinTrade',
  'planChange.manage': 'Bạn có thể xem lại gói đăng ký bất cứ lúc nào. {link}',
  'planChange.manageLink': 'Mở cài đặt thanh toán',

  'commission.heading': 'Bạn đã nhận được hoa hồng!',
  'commission.body':
    'Tin vui! Mã liên kết của bạn vừa được sử dụng và bạn đã nhận được hoa hồng.',
  'commission.codeUsed': 'Mã đã dùng',
  'commission.earned': 'Hoa hồng nhận được',
  'commission.total': 'Tổng thu nhập',
  'commission.rate': '**Tỷ lệ hoa hồng:** {percent}% doanh thu gói đăng ký',
  'commission.button': 'Xem bảng điều khiển',
  'commission.subject': 'Bạn đã nhận được hoa hồng! {amount} - {app}',
  'trialEnding.subject': 'Bản dùng thử miễn phí của bạn kết thúc vào {date}',
  'trialEnding.heading': 'Bản dùng thử miễn phí của bạn sắp kết thúc',
  'trialEnding.body': 'Bản dùng thử PRO miễn phí của bạn kết thúc vào {date}.',
  'trialEnding.pay':
    'Để tiếp tục dùng PRO, hãy thanh toán bằng chuyển khoản ngân hàng hoặc PromptPay trước thời điểm đó. Trang thanh toán hiển thị số tiền hiện tại.',
  'trialEnding.bonus':
    'Nếu bạn chuyển khoản trước khi bản dùng thử kết thúc, bạn được tặng thêm một tháng miễn phí.',
  'trialEnding.notice':
    'Bản dùng thử PRO miễn phí của bạn kết thúc vào {date}. Hãy thanh toán bằng chuyển khoản hoặc PromptPay trước thời điểm đó để giữ PRO.',
  'renewal.subject': 'Quyền truy cập PRO của bạn kết thúc vào {date}',
  'renewal.heading': 'Đã đến lúc gia hạn quyền truy cập PRO',
  'renewal.body':
    'Quyền truy cập PRO trả trước của bạn kết thúc vào {date}. Gói này không tự động gia hạn.',
  'renewal.pay':
    'Để tiếp tục, hãy thanh toán bằng chuyển khoản ngân hàng hoặc PromptPay. Kỳ mới bắt đầu khi kỳ hiện tại kết thúc, nên thanh toán sớm không làm bạn mất ngày nào.',
  'renewal.notice':
    'Quyền truy cập PRO của bạn kết thúc vào {date}. Gia hạn bằng chuyển khoản hoặc PromptPay; thanh toán sớm không làm mất ngày nào.',
  'reminder.otherwise':
    'Nếu bạn không làm gì, tài khoản sẽ trở về gói FREE. Bạn không bị tính phí.',
  'reminder.payLink': 'Mở trang thanh toán',
  'resellerRedeemed.subject': 'Thẻ PRO của bạn đã được kích hoạt - DavinTrade',
  'resellerRedeemed.heading': 'Đã kích hoạt thẻ PRO',
  'resellerRedeemed.body':
    'Mã của bạn đã được đổi và **{days} ngày** PRO đã được cộng vào tài khoản.',
  'resellerRedeemed.expires': '**Thẻ PRO có hiệu lực đến:** {expiresAt}',
  'resellerRedeemed.manageLink': 'Mở cài đặt thanh toán',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'Để tiếp tục dùng PRO, hãy đổi thẻ PRO từ đại lý của bạn hoặc chọn một gói.',
  'sample.redeemLink': 'Đổi mã thẻ PRO',
  'sample.plansLink': 'Xem các gói',
  'sampleStarted.subject': 'Gói PRO dùng thử tặng kèm của bạn đã bắt đầu',
  'sampleStarted.heading': 'Chào mừng bạn đến với PRO',
  'sampleStarted.body':
    'Gói PRO dùng thử tặng kèm của bạn đang hoạt động. **Số ngày PRO miễn phí:** {days}.',
  'sampleStarted.expires':
    '**Quyền truy cập PRO miễn phí của bạn kết thúc vào:** {date}',
  'sampleEnding.subject':
    'Gói PRO dùng thử tặng kèm của bạn kết thúc vào {date}',
  'sampleEnding.heading': 'Gói PRO dùng thử tặng kèm của bạn sắp kết thúc',
  'sampleEnding.body': 'Gói PRO dùng thử tặng kèm của bạn kết thúc vào {date}.',
  'sampleEnding.notice':
    'Gói PRO dùng thử tặng kèm của bạn kết thúc vào {date}. Hãy đổi thẻ PRO từ đại lý của bạn hoặc chọn một gói.',
  'resellerWaiting.subject':
    'Một khách hàng đang chờ mã {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'Một khách hàng đang chờ',
  'resellerWaiting.body':
    'Một khách hàng đã đăng ký mã **{sequenceLabel}** của bạn và đang chờ. Mã được kích hoạt sau khi DavinTrade xác nhận khoản thanh toán của bạn.',
  'claimClosed.subject': 'Mã của bạn không còn kích hoạt được - DavinTrade',
  'claimClosed.heading': 'Mã không còn khả dụng',
  'claimClosed.body':
    'Mã kết thúc bằng **{codeLast4}** của đại lý **{partnerHandle}** đã bị hủy hoặc hết hạn trước khi được kích hoạt. Đừng trả tiền cho mã này lần nữa. Hãy liên hệ đại lý để đổi mã hoặc hoàn tiền.',
  'claimClosed.redeem': 'Nhập mã khác',
  'claimClosed.directory': 'Tìm đại lý này trong danh bạ đại lý',
  'codeReported.subject': 'Một người mua đã báo cáo một mã - DavinTrade',
  'codeReported.heading': 'Báo cáo mã mới',
  'codeReported.body': 'Lý do: **{kind}**. Tên đại lý: **{handle}**.',
  'codeReported.open': 'Mở các báo cáo mã',
  'adminQueue.subject':
    'Có khoản thanh toán của đại lý đang chờ bạn - DavinTrade',
  'adminQueue.heading': 'Đang chờ bạn kiểm tra',
  'adminQueue.body':
    'Khoản thanh toán cần xác minh: **{pendingPayments}**. Người mua đang chờ kích hoạt: **{waitingBuyers}**.',
  'adminQueue.open': 'Mở hàng đợi kích hoạt',
  'codeAppealFiled.subject':
    'Một người mua đã khiếu nại về mã đại lý - DavinTrade',
  'codeAppealFiled.heading': 'Khiếu nại mới',
  'codeAppealFiled.body':
    'Một người mua đang chờ quyết định của bạn. Tên đại lý: **{handle}**.',
  'codeAppealFiled.open': 'Mở danh sách khiếu nại',
  'codeAppealGranted.subject':
    'Khiếu nại của bạn đã được chấp nhận - DavinTrade',
  'codeAppealGranted.heading': 'Khiếu nại của bạn đã được chấp nhận',
  'codeAppealGranted.body':
    'DavinTrade đã cấp cho bạn mã **{days}** ngày PRO. Mã nằm ở trang đổi mã: nhập tại đó để kích hoạt.',
  'codeAppealRejected.subject': 'Phản hồi về khiếu nại của bạn - DavinTrade',
  'codeAppealRejected.heading': 'Phản hồi về khiếu nại của bạn',
  'codeAppealRejected.body':
    'Chúng tôi không thể chấp nhận khiếu nại của bạn. Lý do hiển thị ở trang đổi mã.',
  'codeAppeal.redeem': 'Mở trang đổi mã',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'Tài khoản của bạn đã bị đình chỉ - DavinTrade',
  'suspension.heading': 'Tài khoản của bạn đã bị đình chỉ',
  'suspension.body':
    'Chúng tôi đã đình chỉ tài khoản này do có hoạt động có thể vi phạm điều khoản của chúng tôi hoặc gây rủi ro cho dịch vụ.',
  'suspension.review':
    'Bạn có thể yêu cầu xem xét lại: hãy đăng nhập trên trang bên dưới.',
  'caseMail.signIn': 'Đăng nhập',
  'caseMail.reference': 'Số tham chiếu: {ref}',
  'appealReceived.subject':
    'Chúng tôi đã nhận được khiếu nại của bạn - DavinTrade',
  'appealReceived.heading': 'Chúng tôi đã nhận được khiếu nại của bạn',
  'appealReceived.body':
    'Sẽ có người xem xét khiếu nại này. Chúng tôi đặt mục tiêu hoàn tất trong vòng 3 ngày.',
  'appealKept.subject': 'Chúng tôi đã xem xét khiếu nại của bạn - DavinTrade',
  'appealKept.heading': 'Chúng tôi đã xem xét khiếu nại của bạn',
  'appealKept.body':
    'Việc đình chỉ vẫn được giữ nguyên. Nếu có thắc mắc, hãy gửi thư đến {email} và ghi kèm {ref}.',
  'accessRestored.subject':
    'Quyền truy cập của bạn đã được khôi phục - DavinTrade',
  'accessRestored.heading': 'Quyền truy cập của bạn đã được khôi phục',
  'accessRestored.body':
    'Chúng tôi đã xem xét tài khoản và khôi phục quyền truy cập của bạn. Vui lòng đăng nhập lại.',
  'accountClosed.subject': 'Tài khoản của bạn đã bị đóng - DavinTrade',
  'accountClosed.heading': 'Tài khoản của bạn đã bị đóng',
  'accountClosed.body':
    'Sau khi xem xét, chúng tôi đã đóng vĩnh viễn tài khoản này. Nếu bạn cho rằng đây là nhầm lẫn, hãy gửi thư đến {email} và ghi kèm {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject':
    'Thẻ PRO {days} ngày của bạn đã có hiệu lực - DavinTrade',
  'remitConfirmed.heading': 'Đã xác nhận thanh toán',
  'remitConfirmed.body':
    'Chúng tôi đã xác nhận khoản thanh toán cho đơn hàng **{reference}**. Thẻ PRO **{days}** ngày của bạn đã có hiệu lực.',
  'remitConfirmed.price': '**Giá thẻ:** {price}',
  'remitConfirmed.expires':
    '**Quyền truy cập PRO của bạn có hiệu lực đến:** {date}',
  'remitRenewal.subject': 'Thẻ PRO của bạn kết thúc vào {date}',
  'remitRenewal.heading': 'Đã đến lúc gia hạn thẻ PRO',
  'remitRenewal.body':
    'Thẻ PRO của bạn kết thúc vào {date}. Thẻ không tự động gia hạn.',
  'remitRenewal.price':
    'Thẻ {days} ngày mới hiện có giá {price}. Nếu bạn gia hạn trước khi hết hạn, số ngày mới được cộng vào sau số ngày hiện tại.',
  'remitRenewal.button': 'Gia hạn thẻ',
  'remitProvisional.subject':
    'Thẻ PRO của bạn đang hoạt động trong khi chúng tôi kiểm tra - DavinTrade',
  'remitProvisional.heading': 'Thẻ PRO của bạn tạm thời có hiệu lực',
  'remitProvisional.body':
    'Thẻ PRO cho đơn hàng **{reference}** đã có hiệu lực, và chúng tôi vẫn đang hoàn tất việc kiểm tra khoản thanh toán của bạn.',
  'remitProvisional.limits':
    'Cho đến {date}, một số tính năng tốn tài nguyên bị giới hạn, như yêu cầu AI, kết nối thêm thiết bị và xuất dữ liệu hàng loạt.',
  'remitProvisional.noRepay':
    'Bạn không cần thanh toán lại. Vui lòng giữ biên lai thanh toán.',
  'remitRevoked.subject': 'Thẻ PRO của bạn đã bị thu hồi - DavinTrade',
  'remitRevoked.heading': 'Thu hồi thẻ PRO',
  'remitRevoked.body':
    'Chúng tôi đã xem xét đơn hàng **{reference}** và không thể xác nhận đã nhận được tiền. Số ngày PRO từ đơn hàng này đã bị xóa.',
  'remitRevoked.contact':
    'Nếu bạn cho rằng đây là nhầm lẫn, hãy viết cho {email} và ghi {reference}.',
  'remitAgent.open': 'Mở bảng điều khiển đại lý',
  'remitNewProof.subject':
    'Khoản thanh toán mới cần xác minh: {reference} - DavinTrade',
  'remitNewProof.heading': 'Khoản thanh toán mới cần xác minh',
  'remitNewProof.body':
    'Một khách hàng đã tải lên chứng từ thanh toán cho đơn hàng **{reference}**.',
  'remitNewProof.action':
    'Hãy kiểm tra ứng dụng ngân hàng, sau đó xác nhận đã nhận tiền trước **{deadline}**. Nếu ngân hàng vẫn đang xử lý tiền, hãy đánh dấu đơn hàng là Pending Clearing.',
  'remitNewProof.queue':
    'Xác nhận đúng hạn giúp bạn tiếp tục nhận được đơn hàng mới từ khách.',
  'remitSlaReminder.subject':
    'Nhắc nhở: đơn hàng {reference} đang chờ bạn - DavinTrade',
  'remitSlaReminder.heading': 'Có đơn hàng đang chờ bạn',
  'remitSlaReminder.body':
    'Đơn hàng **{reference}** vẫn đang chờ. Hãy kiểm tra ứng dụng ngân hàng và xác nhận đã nhận tiền trước **{deadline}** để giữ lượt của bạn trong hàng đợi.',
  'remitSlaFinal.subject':
    'Cảnh báo cuối: hãy xác nhận đơn hàng {reference} - DavinTrade',
  'remitSlaFinal.heading': 'Cảnh báo cuối',
  'remitSlaFinal.body':
    'Nếu bạn không xác nhận đã nhận tiền của đơn hàng **{reference}** trước **{deadline}**, hoặc không đánh dấu Pending Clearing cho chuyển khoản chậm, tài khoản của bạn sẽ tự động bị tạm dừng.',
  'remitSlaFinal.loss':
    'Khi đó, các đơn hàng tiếp theo của khách cùng Phí chuyển tiền sẽ được chuyển cho các đại lý khác đang hoạt động tại quốc gia của bạn.',
  'remitPaused.subject': 'Tài khoản đại lý của bạn đã bị tạm dừng - DavinTrade',
  'remitPaused.heading': 'Tài khoản đại lý của bạn đang tạm dừng',
  'remitPaused.body':
    'Các đơn hàng mới của khách cùng Phí chuyển tiền hiện được chuyển cho các đại lý khác đang hoạt động tại quốc gia của bạn.',
  'remitPaused.resume':
    'Việc này kéo dài cho đến khi các đơn hàng đang chờ được giải quyết và tài khoản của bạn hoạt động lại. Hãy mở bảng điều khiển để phản hồi.',
  'remitAdmin.subject':
    'Khẩn: đơn chuyển tiền {reference} cần quyết định - DavinTrade',
  'remitAdmin.heading': 'Đơn chuyển tiền khẩn',
  'remitAdmin.body':
    'Đơn hàng **{reference}** cần quản trị viên quyết định ngay.',
  'remitAdmin.open': 'Mở trang quản trị chuyển tiền',
};
