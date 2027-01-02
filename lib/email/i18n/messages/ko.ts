import type { EmailMessages } from './en-US';

export const ko: EmailMessages = {
  'common.greeting': '{name}님, 안녕하세요.',
  'common.userFallback': '회원',
  'common.questions':
    '궁금한 점이 있으시면 이 이메일에 회신하거나 도움말 센터를 방문해 주세요.',
  'common.signature': '{app} 팀',
  'common.needHelpContact': '도움이 필요하신가요? {email}로 문의해 주세요',
  'common.needHelpReply':
    '도움이 필요하신가요? 이 이메일에 회신하거나 {email}로 문의해 주세요',
  'common.securityAlertsNote':
    '보안 알림을 켜 두셨기 때문에 이 이메일을 보내 드립니다.',
  'common.manageNotifications': '알림 설정 관리',

  'label.time': '시간:',
  'label.location': '위치:',
  'label.ipAddress': 'IP 주소:',
  'label.device': '기기:',
  'label.browser': '브라우저:',
  'label.os': '운영 체제:',

  'value.unknown': '알 수 없음',
  'value.unknownLocation': '알 수 없는 위치',
  'value.device.desktop': '데스크톱',
  'value.device.mobile': '모바일',
  'value.device.tablet': '태블릿',

  'billing.perMonth': '월 {price}',
  'billing.perYear': '연 {price}',
  'billing.perThreeDays': '3일 {price}',
  'billing.perFourMonths': '4개월 {price}',

  'security.changePassword': '즉시 비밀번호를 변경하세요',
  'security.secureButton': '내 계정 보호하기',

  'freeTier.xauusd': 'XAUUSD(금) M5, M15',
  'freeTier.marketData': '전체 시장 데이터 및 지표 오버레이',
  'freeTier.noAlerts': '가격 알림 없음(PRO 기능)',

  'welcome.title': 'DavinTrade에 오신 것을 환영합니다',
  'welcome.heading': 'DavinTrade에 오신 것을 환영합니다, {name}님!',
  'welcome.body':
    '계정이 성공적으로 만들어졌습니다. 이제 첫 번째 가격 알림을 설정해 보세요!',
  'welcome.getStarted': '시작하기:',
  'welcome.step1': 'M5 또는 M15에서 XAUUSD 차트 열기',
  'welcome.step2': '채널 및 구조 오버레이 살펴보기',
  'welcome.step3': '알림 설정 맞춤 구성하기',
  'welcome.button': '워크벤치로 이동',
  'welcome.subject': 'DavinTrade에 오신 것을 환영합니다!',

  'affiliateWelcome.title': '제휴 프로그램에 오신 것을 환영합니다',
  'affiliateWelcome.heading': '{name}님, 이제 제휴 파트너가 되셨습니다!',
  'affiliateWelcome.body':
    '제휴 계정이 활성화되었습니다. 첫 추천 코드 {count}개를 발급해 드렸으며, 지금 대시보드에서 바로 사용하실 수 있습니다.',
  'affiliateWelcome.button': '제휴 대시보드로 이동',
  'affiliateWelcome.footer':
    '잔액이 월 최소 금액을 넘으면 Wise를 통해 지급됩니다. 궁금한 점이 있으시면 이 이메일에 회신하거나 도움말 센터를 방문해 주세요.',
  'affiliateWelcome.subject': '제휴 파트너가 되셨습니다 - DavinTrade',

  'verify.heading': '이메일 주소를 인증해 주세요',
  'verify.body':
    '{name}님, 아래 버튼을 눌러 이메일 주소를 인증하고 계정을 활성화해 주세요.',
  'verify.button': '이메일 주소 인증',
  'verify.ignore':
    'DavinTrade 계정을 만든 적이 없다면 이 이메일을 무시하셔도 됩니다.',
  'verify.expiry': '이 링크는 24시간 후에 만료됩니다.',
  'verify.subject': '이메일 주소를 인증해 주세요 - DavinTrade',

  'reset.heading': '비밀번호 재설정',
  'reset.body':
    '{name}님, 비밀번호 재설정 요청을 받았습니다. 아래 버튼을 눌러 새 비밀번호를 만들어 주세요.',
  'reset.button': '비밀번호 재설정',
  'reset.ignore':
    '비밀번호 재설정을 요청하지 않았다면 이 이메일을 무시하셔도 됩니다. 비밀번호는 변경되지 않습니다.',
  'reset.expiry': '이 링크는 1시간 후에 만료됩니다.',
  'reset.subject': '비밀번호 재설정 - DavinTrade',

  'newDevice.signedOut':
    '이 로그인으로 인해 다음 기기에서 로그아웃되었습니다: {devices}',
  'newDevice.heading': '새로운 기기에서 로그인이 감지되었습니다',
  'newDevice.body':
    '{name}님, 새로운 기기에서 DavinTrade 계정에 로그인한 것이 감지되었습니다:',
  'newDevice.ifYou':
    '**본인이 로그인한 경우:** 별도의 조치가 필요하지 않습니다. 이 이메일은 무시하셔도 됩니다.',
  'newDevice.ifNotYou':
    '**본인이 아닌 경우:** 다른 사람이 계정에 접근했을 수 있습니다. 다음을 권장합니다:',
  'newDevice.tip2': '활성 세션을 확인하고 모르는 기기는 로그아웃하세요',
  'newDevice.tip3': '보안 강화를 위해 이중 인증을 켜세요',
  'newDevice.subject': '보안 알림: 새로운 기기에서 로그인이 감지되었습니다',

  'passwordChanged.heading': '비밀번호가 변경되었습니다',
  'passwordChanged.body':
    '{name}님, DavinTrade 계정의 비밀번호가 변경되었습니다.',
  'passwordChanged.ifYou':
    '**본인이 변경한 경우:** 별도의 조치가 필요하지 않습니다. 계정은 안전합니다.',
  'passwordChanged.ifNotYou':
    '**본인이 변경하지 않은 경우:** 계정이 도용되었을 수 있습니다. 다음을 진행해 주세요:',
  'passwordChanged.tip1':
    '"비밀번호를 잊으셨나요?" 기능으로 즉시 비밀번호를 재설정하세요',
  'passwordChanged.tip2': '계정에 허가되지 않은 변경이 없는지 확인하세요',
  'passwordChanged.tip3': '도움이 필요하면 지원팀에 문의하세요',
  'passwordChanged.subject': '보안 알림: 비밀번호가 변경되었습니다',

  'twoFactorEnabled.heading': '이중 인증이 켜졌습니다',
  'twoFactorEnabled.body':
    '{name}님, DavinTrade 계정에서 이중 인증이 성공적으로 켜졌습니다.',
  'twoFactorEnabled.remindersHeading': '중요 안내:',
  'twoFactorEnabled.reminder1': '백업 코드는 안전한 곳에 보관하세요',
  'twoFactorEnabled.reminder2': '로그인할 때 인증 앱이 필요합니다',
  'twoFactorEnabled.reminder3':
    '인증 앱을 사용할 수 없게 되면 백업 코드를 사용하세요',
  'twoFactorEnabled.ifNotYou':
    '**이중 인증을 직접 켜지 않았다면:** 계정이 도용되었을 수 있습니다. 즉시 지원팀에 문의해 주세요.',
  'twoFactorEnabled.button': '보안 설정 관리',
  'twoFactorEnabled.subject': '보안 알림: 이중 인증이 켜졌습니다',

  'twoFactorDisabled.heading': '이중 인증이 꺼졌습니다',
  'twoFactorDisabled.body':
    '{name}님, DavinTrade 계정의 이중 인증이 꺼졌습니다.',
  'twoFactorDisabled.warning': '이중 인증이 없으면 계정이 더 취약해집니다.',
  'twoFactorDisabled.ifYou':
    '**본인이 끈 경우:** 최대한의 보안을 위해 다시 켜시길 권장합니다.',
  'twoFactorDisabled.ifNotYou':
    '**본인이 끄지 않은 경우:** 계정이 도용되었을 수 있습니다. 다음을 진행해 주세요:',
  'twoFactorDisabled.tip2': '이중 인증을 다시 켜세요',
  'twoFactorDisabled.tip3': '계정에 허가되지 않은 변경이 없는지 확인하세요',
  'twoFactorDisabled.subject': '보안 알림: 이중 인증이 꺼졌습니다',

  'payoutDetails.heading': '지급 정보가 변경되었습니다',
  'payoutDetails.body':
    '{name}님, DavinTrade 제휴 계정에 지급 정보가 추가되거나 변경되었습니다.',
  'payoutDetails.resellerBody':
    '{name}님, DavinTrade 리셀러 계정에 지급 정보가 추가되거나 변경되었습니다.',
  'payoutDetails.resellerDashboard': '리셀러 대시보드 열기',
  'payoutDetails.holdLabel': '지급 보류 기한:',
  'payoutDetails.hold':
    '고객님을 보호하기 위해 이 정보로의 지급은 {hours}시간 동안 보류됩니다. 수익은 안전하게 보관되며 보류가 끝나면 지급됩니다.',
  'payoutDetails.ifYou': '**본인이 변경한 경우:** 별도로 하실 일은 없습니다.',
  'payoutDetails.ifNotYou':
    '**본인이 변경하지 않은 경우:** 계정이 도용되었을 수 있습니다. 다음을 진행해 주세요:',
  'payoutDetails.tip2': '보류가 끝나기 전에 고객 지원팀에 문의하세요',
  'payoutDetails.tip3': '계정에 허가되지 않은 변경이 없는지 확인하세요',
  'payoutDetails.subject': '보안 알림: 지급 정보가 변경되었습니다',

  'accountDeletion.heading': '계정 삭제를 확인해 주세요',
  'accountDeletion.body':
    '{name}님, DavinTrade 계정을 영구적으로 삭제해 달라는 요청을 받았습니다.',
  'accountDeletion.confirmIntro':
    '**삭제를 진행하려면** 아래 버튼으로 삭제를 확인해 주세요. 이 작업은 되돌릴 수 없습니다.',
  'accountDeletion.confirmButton': '계정 삭제 확인',
  'accountDeletion.cancelIntro':
    '**마음이 바뀌었거나 본인이 요청하지 않았다면** 대신 요청을 취소해 주세요:',
  'accountDeletion.cancelButton': '삭제 요청 취소',
  'accountDeletion.expiry':
    '이 링크는 {date}에 만료됩니다. 이 링크를 가진 사람은 누구나 요청을 처리할 수 있으므로 이 이메일을 전달하지 마세요.',
  'accountDeletion.subject': '계정 삭제를 확인해 주세요 - DavinTrade',

  'subscription.heading': '구독이 확인되었습니다!',
  'subscription.body': '{name}님, **{plan}** 구독이 활성화되었습니다.',
  'subscription.planDetails': '요금제 정보',
  'subscription.tier': '등급:',
  'subscription.billing': '결제:',
  'subscription.trial':
    '무료 체험: 체험이 끝날 때까지 카드에 요금이 청구되지 않습니다.',
  'subscription.carried':
    '이전 요금제 또는 체험 기간에 남은 일수가 있었습니다. 남은 일수는 그대로 유지되며, 이번 결제는 그 이후부터 시작됩니다. **이월된 일수:** {days}. **PRO 이용 기간:** {date}까지.',
  'subscription.proHeading': 'Pro에서 제공되는 기능:',
  'subscription.pro1': '**가격 알림 100개**',
  'subscription.pro2':
    '**드로잉 엔진 라인 알림** - 차트에 선을 그리면 가격이 닿을 때 알려 드립니다',
  'subscription.pro3':
    '**멀티 타임프레임 시각화** - M15 차트에 M5 구조를 겹쳐서 표시',
  'subscription.pro4':
    '**XAUUSD 전용 인사이트** - M5/M15 지표 데이터 전체(79개 열 모두)',
  'subscription.freeHeading': '무료 요금제에 포함된 기능:',
  'subscription.free1': '**XAUUSD(금)** - M5 및 M15 차트',
  'subscription.free2': '**전체 지표 데이터** - Pro와 동일한 시장 데이터',
  'subscription.upgradeLead':
    '알림, 라인 알림, 멀티 타임프레임 보기를 이용하려면 {link}하세요!',
  'subscription.upgradeLink': 'Pro로 업그레이드',
  'subscription.subject': '{plan} 구독이 확인되었습니다',

  'cancellation.heading': '구독이 취소되었습니다',
  'cancellation.body': '{app} PRO 구독이 취소되었습니다.',
  'cancellation.freeAccess': '이제 FREE 등급을 이용하실 수 있습니다:',
  'cancellation.changedMind': '마음이 바뀌셨나요?',
  'cancellation.upgradeAgain':
    '언제든지 다시 업그레이드하여 모든 PRO 기능을 이용하실 수 있습니다.',
  'cancellation.button': '요금제 보기',
  'cancellation.thanks': 'PRO를 이용해 주셔서 감사합니다!',
  'cancellation.subject': 'PRO 구독이 취소되었습니다',

  'paymentFailed.heading': '결제에 실패했습니다',
  'paymentFailed.body': '{app} PRO({amount}) 결제를 처리하지 못했습니다.',
  'paymentFailed.reason': '**사유:** {reason}',
  'paymentFailed.action':
    'PRO 이용을 유지하려면 **3일 이내에 결제 수단을 업데이트해 주세요.**',
  'paymentFailed.monthlyAtRisk':
    '월간 요금제를 유지하려면 미납 청구서를 결제하거나 카드를 업데이트하세요. 요금제가 해지되면 월간 결제로 돌아오지 못할 수 있습니다.',
  'paymentFailed.button': '결제 수단 업데이트',
  'paymentFailed.downgrade': '해결되지 않으면 계정이 FREE 등급으로 변경됩니다.',
  'paymentFailed.subject': '결제 실패 - 조치가 필요합니다',

  'receipt.title': '결제 영수증',
  'receipt.heading': '결제가 완료되었습니다',
  'receipt.body': '결제가 완료되었습니다!',
  'receipt.description': '내역',
  'receipt.descriptionValue': '{app} PRO - 월간',
  'receipt.amount': '금액',
  'receipt.date': '날짜',
  'receipt.nextBilling': '다음 결제일',
  'receipt.button': '청구서 다운로드',
  'receipt.thanks': 'PRO 회원이 되어 주셔서 감사합니다!',
  'receipt.subject': '결제 영수증 - {app} PRO',

  'canceled.heading': '구독이 취소되었습니다',
  'canceled.body': '**{plan}** 구독이 취소되었습니다.',
  'canceled.accessUntil': '**이용 가능 기간:** {date}까지',
  'canceled.accessNote': '{date}까지 계속 {plan}을(를) 이용하실 수 있습니다.',
  'canceled.afterwards':
    '이후에는 계정이 다음 기능이 포함된 **Free** 요금제로 전환됩니다:',
  'canceled.reactivate': '마음이 바뀌셨나요? {link}',
  'canceled.reactivateLink': '구독 다시 시작하기',
  'canceled.subject': '구독이 취소되었습니다 - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': '구독이 재개되었습니다',
  'resumed.body': '**{plan}** 구독이 계속 유지됩니다.',
  'resumed.nextBilling': '**다음 결제일:** {date}',
  'resumed.note':
    '취소 요청이 철회되었습니다. {plan}을(를) 계속 모두 이용하실 수 있으며, 구독은 {date}에 자동으로 갱신됩니다.',
  'resumed.manage': '구독 내용은 언제든지 확인하실 수 있습니다. {link}',
  'resumed.manageLink': '결제 설정 열기',
  'resumed.subject': '{plan} 구독이 계속 유지됩니다 - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': '연간 결제로 전환되었습니다',
  'upgraded.body': '**{plan}** 구독이 이제 연간으로 결제됩니다.',
  'upgraded.charged': '**오늘 결제 금액:** {amount}',
  'upgraded.price': '**연간 요금:** {price}',
  'upgraded.nextBilling': '**다음 결제일:** {date}',
  'upgraded.firstCharge': '**첫 결제일:** {date}',
  'upgraded.note':
    '오늘 결제 금액은 연간 요금에서 현재 월간 기간의 미사용 부분에 대한 크레딧을 뺀 금액입니다.',
  'upgraded.trialNote':
    '무료 체험은 계속되며 오늘은 아무것도 결제되지 않았습니다. 연간 요금으로 첫 결제는 {date}에 이루어집니다.',
  'upgraded.subject': '이제 연간 결제를 이용 중입니다 - DavinTrade',
  'switchScheduled.heading': '월간 결제 전환이 예약되었습니다',
  'switchScheduled.body': '**{plan}** 구독이 {date}에 월간 결제로 전환됩니다.',
  'switchScheduled.date': '**전환일:** {date}',
  'switchScheduled.price': '**이후 월간 요금:** {price}',
  'switchScheduled.note':
    '{date}까지 연간 이용 권한이 유지됩니다. 지금은 결제나 환불이 이루어지지 않으며, 올해 분에 대한 크레딧도 없습니다.',
  'switchScheduled.keep':
    '마음이 바뀌셨나요? 그 전에는 연간 결제를 유지할 수 있습니다. {link}',
  'switchScheduled.subject': '월간 결제로의 전환이 예약되었습니다 - DavinTrade',
  'planChange.manage': '구독 내용은 언제든지 확인하실 수 있습니다. {link}',
  'planChange.manageLink': '결제 설정 열기',

  'commission.heading': '수수료를 받았습니다!',
  'commission.body':
    '좋은 소식입니다! 회원님의 제휴 코드가 방금 사용되어 수수료를 받게 되었습니다.',
  'commission.codeUsed': '사용된 코드',
  'commission.earned': '받은 수수료',
  'commission.total': '총 수익',
  'commission.rate': '**수수료율:** 구독 수익의 {percent}%',
  'commission.button': '대시보드 보기',
  'commission.subject': '수수료를 받았습니다! {amount} - {app}',
  'trialEnding.subject': '무료 체험이 {date}에 종료됩니다',
  'trialEnding.heading': '무료 체험이 곧 종료됩니다',
  'trialEnding.body': 'PRO 무료 체험이 {date}에 종료됩니다.',
  'trialEnding.pay':
    'PRO를 계속 이용하려면 그 전에 계좌 이체 또는 PromptPay로 결제하세요. 결제 페이지에서 현재 금액을 확인할 수 있습니다.',
  'trialEnding.bonus':
    '체험이 끝나기 전에 이체하면 한 달을 무료로 더 드립니다.',
  'trialEnding.notice':
    'PRO 무료 체험이 {date}에 종료됩니다. PRO를 유지하려면 그 전에 계좌 이체 또는 PromptPay로 결제하세요.',
  'renewal.subject': 'PRO 이용 기간이 {date}에 종료됩니다',
  'renewal.heading': 'PRO 이용을 갱신할 때입니다',
  'renewal.body':
    '선불 PRO 이용 기간이 {date}에 종료됩니다. 자동으로 갱신되지 않습니다.',
  'renewal.pay':
    '계속 이용하려면 계좌 이체 또는 PromptPay로 결제하세요. 새 기간은 현재 기간이 끝난 뒤 시작되므로 미리 결제해도 손해 보는 날이 없습니다.',
  'renewal.notice':
    'PRO 이용 기간이 {date}에 종료됩니다. 계좌 이체 또는 PromptPay로 갱신하세요. 미리 결제해도 날짜 손해가 없습니다.',
  'reminder.otherwise':
    '아무것도 하지 않으면 계정은 FREE 요금제로 돌아갑니다. 요금은 청구되지 않습니다.',
  'reminder.payLink': '결제 페이지 열기',
  'resellerRedeemed.subject': 'PRO 패스가 활성화되었습니다 - DavinTrade',
  'resellerRedeemed.heading': 'PRO 패스 활성화됨',
  'resellerRedeemed.body':
    '코드가 사용되어 계정에 PRO **{days}일**이 추가되었습니다.',
  'resellerRedeemed.expires': '**PRO 패스 만료일:** {expiresAt}',
  'resellerRedeemed.manageLink': '결제 설정 열기',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'PRO를 계속 이용하려면 리셀러의 PRO 패스를 사용하거나 요금제를 선택하세요.',
  'sample.redeemLink': 'PRO 패스 코드 사용하기',
  'sample.plansLink': '요금제 보기',
  'sampleStarted.subject': 'PRO 무료 샘플이 시작되었습니다',
  'sampleStarted.heading': 'PRO에 오신 것을 환영합니다',
  'sampleStarted.body':
    'PRO 무료 샘플이 활성화되었습니다. **PRO 무료 이용 일수:** {days}',
  'sampleStarted.expires': '**PRO 무료 이용 종료일:** {date}',
  'sampleEnding.subject': 'PRO 무료 샘플이 {date}에 종료됩니다',
  'sampleEnding.heading': 'PRO 무료 샘플이 곧 종료됩니다',
  'sampleEnding.body': 'PRO 무료 샘플이 {date}에 종료됩니다.',
  'sampleEnding.notice':
    'PRO 무료 샘플이 {date}에 종료됩니다. 리셀러의 PRO 패스를 사용하거나 요금제를 선택하세요.',
  'resellerWaiting.subject':
    '코드 {sequenceLabel}을(를) 기다리는 고객이 있습니다 - DavinTrade',
  'resellerWaiting.heading': '고객이 기다리고 있습니다',
  'resellerWaiting.body':
    '고객이 회원님의 코드 **{sequenceLabel}**을(를) 등록하고 기다리고 있습니다. DavinTrade가 결제를 확인하면 활성화됩니다.',
  'claimClosed.subject': '코드를 더 이상 활성화할 수 없습니다 - DavinTrade',
  'claimClosed.heading': '더 이상 사용할 수 없는 코드',
  'claimClosed.body':
    '판매점 **{partnerHandle}**의 **{codeLast4}**(으)로 끝나는 코드가 활성화되기 전에 취소되었거나 만료되었습니다. 이 코드에 다시 결제하지 마세요. 판매점에 교체 또는 환불을 요청하세요.',
  'claimClosed.redeem': '다른 코드 사용하기',
  'claimClosed.directory': '판매점 디렉터리에서 이 판매점 찾기',
  'codeReported.subject': '구매자가 코드를 신고했습니다 - DavinTrade',
  'codeReported.heading': '새 코드 신고',
  'codeReported.body': '사유: **{kind}**. 판매점 이름: **{handle}**.',
  'codeReported.open': '코드 신고 열기',
  'adminQueue.subject': '확인을 기다리는 판매점 결제가 있습니다 - DavinTrade',
  'adminQueue.heading': '확인을 기다리는 중',
  'adminQueue.body':
    '확인할 결제: **{pendingPayments}**. 활성화를 기다리는 구매자: **{waitingBuyers}**.',
  'adminQueue.open': '활성화 대기열 열기',
  'codeAppealFiled.subject':
    '구매자가 리셀러 코드에 대해 이의를 제기했습니다 - DavinTrade',
  'codeAppealFiled.heading': '새 이의 제기',
  'codeAppealFiled.body':
    '구매자가 결정을 기다리고 있습니다. 리셀러 이름: **{handle}**.',
  'codeAppealFiled.open': '이의 제기 열기',
  'codeAppealGranted.subject': '이의 제기가 받아들여졌습니다 - DavinTrade',
  'codeAppealGranted.heading': '이의 제기가 받아들여졌습니다',
  'codeAppealGranted.body':
    'DavinTrade가 PRO **{days}**일 코드를 발급했습니다. 코드 등록 페이지에 있으니 그곳에 입력해 활성화하세요.',
  'codeAppealRejected.subject': '이의 제기에 대한 답변 - DavinTrade',
  'codeAppealRejected.heading': '이의 제기에 대한 답변',
  'codeAppealRejected.body':
    '이의 제기를 받아들일 수 없었습니다. 사유는 코드 등록 페이지에 표시됩니다.',
  'codeAppeal.redeem': '코드 등록 페이지 열기',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': '계정이 정지되었습니다 - DavinTrade',
  'suspension.heading': '계정이 정지되었습니다',
  'suspension.body':
    '이용 약관을 위반하거나 서비스를 위험에 빠뜨릴 수 있는 활동이 확인되어 이 계정을 정지했습니다.',
  'suspension.review':
    '재검토를 요청할 수 있습니다. 아래 페이지에서 로그인해 주세요.',
  'caseMail.signIn': '로그인',
  'caseMail.reference': '참조 코드: {ref}',
  'appealReceived.subject': '이의 제기를 접수했습니다 - DavinTrade',
  'appealReceived.heading': '이의 제기를 접수했습니다',
  'appealReceived.body':
    '담당자가 검토합니다. 3일 이내에 처리하는 것을 목표로 합니다.',
  'appealKept.subject': '이의 제기를 검토했습니다 - DavinTrade',
  'appealKept.heading': '이의 제기를 검토했습니다',
  'appealKept.body':
    '정지는 유지됩니다. 궁금한 점이 있으면 {ref}를 함께 적어 {email}(으)로 문의해 주세요.',
  'accessRestored.subject': '이용 권한이 복구되었습니다 - DavinTrade',
  'accessRestored.heading': '이용 권한이 복구되었습니다',
  'accessRestored.body':
    '계정을 검토하여 이용 권한을 복구했습니다. 다시 로그인해 주세요.',
  'accountClosed.subject': '계정이 폐쇄되었습니다 - DavinTrade',
  'accountClosed.heading': '계정이 폐쇄되었습니다',
  'accountClosed.body':
    '검토 후 이 계정을 영구적으로 폐쇄했습니다. 착오라고 생각하시면 {ref}를 함께 적어 {email}(으)로 문의해 주세요.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject': '{days}일 PRO 패스가 활성화되었습니다 - DavinTrade',
  'remitConfirmed.heading': '결제 확인 완료',
  'remitConfirmed.body':
    '주문 **{reference}**의 결제가 확인되었습니다. **{days}일** PRO 패스가 활성화되었습니다.',
  'remitConfirmed.price': '**패스 가격:** {price}',
  'remitConfirmed.expires': '**PRO 이용 만료일:** {date}',
  'remitRenewal.subject': 'PRO 패스가 {date}에 종료됩니다',
  'remitRenewal.heading': 'PRO 패스를 갱신할 때입니다',
  'remitRenewal.body':
    'PRO 패스가 {date}에 종료됩니다. 자동으로 갱신되지 않습니다.',
  'remitRenewal.price':
    '새 {days}일 패스의 현재 가격은 {price}입니다. 만료 전에 갱신하면 새 기간이 현재 기간 뒤에 추가됩니다.',
  'remitRenewal.button': '패스 갱신하기',
  'remitProvisional.subject':
    '확인을 마치는 동안 PRO 패스를 이용할 수 있습니다 - DavinTrade',
  'remitProvisional.heading': 'PRO 패스가 임시로 활성화되었습니다',
  'remitProvisional.body':
    '주문 **{reference}**의 PRO 패스는 활성화되었으며, 결제 확인은 아직 진행 중입니다.',
  'remitProvisional.limits':
    '{date}까지 AI 요청, 추가 기기 연결, 대량 내보내기 등 일부 고부하 기능이 제한됩니다.',
  'remitProvisional.noRepay':
    '다시 결제할 필요가 없습니다. 결제 영수증을 보관해 주세요.',
  'remitRevoked.subject': 'PRO 패스가 회수되었습니다 - DavinTrade',
  'remitRevoked.heading': 'PRO 패스 회수',
  'remitRevoked.body':
    '주문 **{reference}**을(를) 검토했으나 입금을 확인할 수 없었습니다. 이 주문으로 제공된 PRO 일수는 삭제되었습니다.',
  'remitRevoked.contact':
    '착오라고 생각되면 {reference}을(를) 적어 {email}(으)로 문의해 주세요.',
  'remitAgent.open': '에이전트 대시보드 열기',
  'remitNewProof.subject': '확인이 필요한 새 결제: {reference} - DavinTrade',
  'remitNewProof.heading': '확인이 필요한 새 결제',
  'remitNewProof.body':
    '고객이 주문 **{reference}**의 결제 증빙을 업로드했습니다.',
  'remitNewProof.action':
    '은행 앱을 확인한 뒤 **{deadline}**까지 입금을 확인해 주세요. 은행에서 아직 처리 중이면 주문을 Pending Clearing으로 표시해 주세요.',
  'remitNewProof.queue':
    '기한 내에 확인하면 새 고객 주문을 계속 받을 수 있습니다.',
  'remitSlaReminder.subject':
    '알림: 주문 {reference}이(가) 대기 중입니다 - DavinTrade',
  'remitSlaReminder.heading': '대기 중인 주문이 있습니다',
  'remitSlaReminder.body':
    '주문 **{reference}**이(가) 아직 대기 중입니다. 대기열 순번이 유지되도록 은행 앱을 확인하고 **{deadline}**까지 입금을 확인해 주세요.',
  'remitSlaFinal.subject':
    '최종 경고: 주문 {reference}을(를) 확인하세요 - DavinTrade',
  'remitSlaFinal.heading': '최종 경고',
  'remitSlaFinal.body':
    '**{deadline}**까지 주문 **{reference}**의 입금을 확인하지 않거나, 지연되는 계좌 이체를 Pending Clearing으로 표시하지 않으면 계정이 자동으로 일시 정지됩니다.',
  'remitSlaFinal.loss':
    '그 후의 고객 주문과 송금 수수료는 같은 국가의 다른 활동 에이전트에게 배정됩니다.',
  'remitPaused.subject': '에이전트 계정이 일시 정지되었습니다 - DavinTrade',
  'remitPaused.heading': '에이전트 계정 일시 정지',
  'remitPaused.body':
    '새 고객 주문과 송금 수수료는 현재 같은 국가의 다른 활동 에이전트에게 배정됩니다.',
  'remitPaused.resume':
    '대기 중인 주문이 해결되고 계정이 재개될 때까지 계속됩니다. 대시보드를 열어 응답해 주세요.',
  'remitAdmin.subject':
    '긴급: 송금 주문 {reference}에 결정이 필요합니다 - DavinTrade',
  'remitAdmin.heading': '긴급 송금 주문',
  'remitAdmin.body': '주문 **{reference}**에 지금 관리자의 결정이 필요합니다.',
  'remitAdmin.open': '송금 관리 열기',
};
