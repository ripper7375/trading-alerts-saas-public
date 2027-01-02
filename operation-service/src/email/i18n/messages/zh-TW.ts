import type { EmailMessages } from './en-US';

/** Traditional Chinese. */
export const zhTW: EmailMessages = {
  'common.greeting': '{name}，您好：',
  'common.userFallback': '用戶',
  'common.questions': '如有任何疑問，請直接回覆此郵件，或前往我們的說明中心。',
  'common.signature': '{app} 團隊',
  'common.needHelpContact': '需要協助嗎？請聯絡 {email}',
  'common.needHelpReply': '需要協助嗎？請回覆此郵件，或聯絡 {email}',
  'common.securityAlertsNote': '您已開啟安全提醒，因此收到這封郵件。',
  'common.manageNotifications': '管理通知偏好設定',

  'label.time': '時間：',
  'label.location': '位置：',
  'label.ipAddress': 'IP 位址：',
  'label.device': '裝置：',
  'label.browser': '瀏覽器：',
  'label.os': '作業系統：',

  'value.unknown': '未知',
  'value.unknownLocation': '未知位置',
  'value.device.desktop': '電腦',
  'value.device.mobile': '手機',
  'value.device.tablet': '平板電腦',

  'billing.perMonth': '{price}/月',
  'billing.perYear': '{price}/年',
  'billing.perThreeDays': '{price}/3天',
  'billing.perFourMonths': '{price}/4個月',

  'security.changePassword': '立即變更您的密碼',
  'security.secureButton': '保護我的帳戶',

  'freeTier.xauusd': 'XAUUSD（黃金）的 M5 和 M15 圖表',
  'freeTier.marketData': '完整的市場資料和指標疊加',
  'freeTier.noAlerts': '無價格提醒（PRO 功能）',

  'welcome.title': '歡迎使用 DavinTrade',
  'welcome.heading': '歡迎使用 DavinTrade，{name}！',
  'welcome.body': '您的帳戶已成功建立。現在可以設定您的第一個價格提醒了！',
  'welcome.getStarted': '開始使用：',
  'welcome.step1': '在 M5 或 M15 週期開啟 XAUUSD 圖表',
  'welcome.step2': '探索通道和結構疊加',
  'welcome.step3': '自訂您的通知偏好設定',
  'welcome.button': '前往工作台',
  'welcome.subject': '歡迎使用 DavinTrade！',

  'affiliateWelcome.title': '歡迎加入聯盟計畫',
  'affiliateWelcome.heading': '{name}，您已成為聯盟夥伴！',
  'affiliateWelcome.body':
    '您的聯盟帳戶已啟用。我們已為您產生第一批 {count} 個推薦碼，現在即可在儀表板中使用。',
  'affiliateWelcome.button': '前往聯盟儀表板',
  'affiliateWelcome.footer':
    '當您的餘額達到每月最低金額後，我們將透過 Wise 付款。如有任何疑問，請直接回覆此郵件，或前往我們的說明中心。',
  'affiliateWelcome.subject': '您已成為聯盟夥伴 - DavinTrade',

  'verify.heading': '驗證您的電子郵件地址',
  'verify.body': '{name}，您好：請點擊下方按鈕驗證您的電子郵件地址並啟用帳戶。',
  'verify.button': '驗證電子郵件地址',
  'verify.ignore': '如果您沒有註冊 DavinTrade 帳戶，請忽略此郵件。',
  'verify.expiry': '此連結將在 24 小時後失效。',
  'verify.subject': '驗證您的電子郵件 - DavinTrade',

  'reset.heading': '重設您的密碼',
  'reset.body':
    '{name}，您好：我們收到了重設您密碼的請求。請點擊下方按鈕設定新密碼。',
  'reset.button': '重設密碼',
  'reset.ignore': '如果您沒有要求重設密碼，請忽略此郵件，您的密碼將維持不變。',
  'reset.expiry': '此連結將在 1 小時後失效。',
  'reset.subject': '重設您的密碼 - DavinTrade',

  'newDevice.signedOut': '由於此次登入，以下裝置已被登出：{devices}',
  'newDevice.heading': '偵測到新裝置登入',
  'newDevice.body':
    '{name}，您好：我們偵測到有新裝置登入了您的 DavinTrade 帳戶：',
  'newDevice.ifYou': '**如果是您本人操作：** 無需任何處理，可以忽略此郵件。',
  'newDevice.ifNotYou':
    '**如果不是您本人操作：** 可能有他人存取了您的帳戶。我們建議您：',
  'newDevice.tip2': '檢查目前的使用中工作階段，並登出不認識的裝置',
  'newDevice.tip3': '啟用雙重認證，提升帳戶安全',
  'newDevice.subject': '安全提醒：偵測到新裝置登入',

  'passwordChanged.heading': '密碼已成功變更',
  'passwordChanged.body': '{name}，您好：您的 DavinTrade 帳戶密碼已被變更。',
  'passwordChanged.ifYou':
    '**如果是您本人變更：** 無需任何處理，您的帳戶是安全的。',
  'passwordChanged.ifNotYou':
    '**如果不是您本人變更：** 您的帳戶可能已遭盜用。請：',
  'passwordChanged.tip1': '立即透過「忘記密碼」功能重設您的密碼',
  'passwordChanged.tip2': '檢查您的帳戶是否有未經授權的變更',
  'passwordChanged.tip3': '如需協助，請聯絡我們的支援團隊',
  'passwordChanged.subject': '安全提醒：密碼已變更',

  'twoFactorEnabled.heading': '雙重認證已啟用',
  'twoFactorEnabled.body':
    '{name}，您好：您的 DavinTrade 帳戶已成功啟用雙重認證。',
  'twoFactorEnabled.remindersHeading': '重要提醒：',
  'twoFactorEnabled.reminder1': '請將備用碼保存在安全的地方',
  'twoFactorEnabled.reminder2': '登入時需要使用您的驗證器應用程式',
  'twoFactorEnabled.reminder3': '如果無法使用驗證器，請使用備用碼',
  'twoFactorEnabled.ifNotYou':
    '**如果不是您本人啟用的雙重認證：** 您的帳戶可能已遭盜用。請立即聯絡支援團隊。',
  'twoFactorEnabled.button': '管理安全設定',
  'twoFactorEnabled.subject': '安全提醒：雙重認證已啟用',

  'twoFactorDisabled.heading': '雙重認證已停用',
  'twoFactorDisabled.body':
    '{name}，您好：您的 DavinTrade 帳戶已停用雙重認證。',
  'twoFactorDisabled.warning': '沒有雙重認證，您的帳戶安全性將會降低。',
  'twoFactorDisabled.ifYou':
    '**如果是您本人停用的：** 為獲得最高安全性，建議您重新啟用。',
  'twoFactorDisabled.ifNotYou':
    '**如果不是您本人停用的：** 您的帳戶可能已遭盜用。請：',
  'twoFactorDisabled.tip2': '重新啟用雙重認證',
  'twoFactorDisabled.tip3': '檢查您的帳戶是否有未經授權的變更',
  'twoFactorDisabled.subject': '安全提醒：雙重認證已停用',

  'payoutDetails.heading': '收款資訊已變更',
  'payoutDetails.body':
    '{name}，您好：您的 DavinTrade 聯盟帳戶已新增或變更收款資訊。',
  'payoutDetails.resellerBody':
    '{name}，您好：您的 DavinTrade 經銷商帳戶已新增或變更收款資訊。',
  'payoutDetails.resellerDashboard': '開啟經銷商儀表板',
  'payoutDetails.holdLabel': '付款暫緩至：',
  'payoutDetails.hold':
    '為了保護您的帳戶，向這些收款資訊付款將暫緩 {hours} 小時。您的收益是安全的，暫緩期結束後將會支付。',
  'payoutDetails.ifYou': '**如果是您本人所做的變更：** 無需任何操作。',
  'payoutDetails.ifNotYou':
    '**如果不是您本人所做的變更：** 您的帳戶可能已遭盜用。請：',
  'payoutDetails.tip2': '在暫緩期結束前聯絡我們的支援團隊',
  'payoutDetails.tip3': '檢查您的帳戶是否有未經授權的變更',
  'payoutDetails.subject': '安全提醒：您的收款資訊已變更',

  'accountDeletion.heading': '確認刪除您的帳戶',
  'accountDeletion.body':
    '{name}，您好：我們收到了永久刪除您的 DavinTrade 帳戶的請求。',
  'accountDeletion.confirmIntro':
    '**如需繼續，** 請點擊下方按鈕確認刪除。此操作無法復原。',
  'accountDeletion.confirmButton': '確認刪除帳戶',
  'accountDeletion.cancelIntro':
    '**如果您改變了主意，或此請求並非由您發出，** 請改為取消該請求：',
  'accountDeletion.cancelButton': '取消刪除請求',
  'accountDeletion.expiry':
    '這些連結將於 {date} 失效。任何持有這些連結的人都可以處理您的請求，請勿轉寄此郵件。',
  'accountDeletion.subject': '確認刪除您的帳戶 - DavinTrade',

  'subscription.heading': '訂閱已確認！',
  'subscription.body': '{name}，您好：您的 **{plan}** 訂閱現已生效。',
  'subscription.planDetails': '方案詳情',
  'subscription.tier': '等級：',
  'subscription.billing': '計費：',
  'subscription.trial': '免費試用：試用期結束前不會從您的信用卡扣款。',
  'subscription.carried':
    '您先前的方案或試用期還有剩餘天數。這些天數已保留，您本次付款的週期從其結束後開始。**順延天數：**{days}。**您的 PRO 目前有效期限至：**{date}。',
  'subscription.proHeading': 'Pro 方案包含：',
  'subscription.pro1': '**100 個價格提醒**',
  'subscription.pro2':
    '**繪圖引擎線提醒** - 在圖表上畫一條線，價格觸及時即收到提醒',
  'subscription.pro3': '**多週期視覺化** - 將 M5 結構疊加到 M15 圖表上',
  'subscription.pro4':
    '**XAUUSD 獨家洞察** - 完整的 M5/M15 指標資料（全部 79 欄）',
  'subscription.freeHeading': '免費方案包含：',
  'subscription.free1': '**XAUUSD（黃金）** - M5 和 M15 圖表',
  'subscription.free2': '**完整指標資料** - 與 Pro 相同的市場資料',
  'subscription.upgradeLead': '{link}，即可使用提醒、線提醒和多週期檢視！',
  'subscription.upgradeLink': '升級到 Pro',
  'subscription.subject': '{plan} 訂閱已確認',

  'cancellation.heading': '訂閱已取消',
  'cancellation.body': '您的 {app} PRO 訂閱已取消。',
  'cancellation.freeAccess': '您現在使用的是 FREE 等級：',
  'cancellation.changedMind': '改變主意了嗎？',
  'cancellation.upgradeAgain': '您可以隨時重新升級，恢復使用所有 PRO 功能。',
  'cancellation.button': '檢視定價',
  'cancellation.thanks': '感謝您試用 PRO！',
  'cancellation.subject': '您的 PRO 訂閱已取消',

  'paymentFailed.heading': '付款失敗',
  'paymentFailed.body': '我們無法處理您的 {app} PRO（{amount}）付款。',
  'paymentFailed.reason': '**原因：** {reason}',
  'paymentFailed.action': '**請在 3 天內更新您的付款方式**，以保留 PRO 權限。',
  'paymentFailed.monthlyAtRisk':
    '請保住您的月付方案：支付未結帳單或更新卡片。方案一旦被取消，您可能無法再恢復按月扣款。',
  'paymentFailed.button': '更新付款方式',
  'paymentFailed.downgrade': '如果問題未能解決，您的帳戶將被降級為 FREE 等級。',
  'paymentFailed.subject': '付款失敗 - 需要您採取行動',

  'receipt.title': '付款收據',
  'receipt.heading': '付款成功',
  'receipt.body': '您的付款已成功！',
  'receipt.description': '說明',
  'receipt.descriptionValue': '{app} PRO - 按月',
  'receipt.amount': '金額',
  'receipt.date': '日期',
  'receipt.nextBilling': '下次扣款日期',
  'receipt.button': '下載發票',
  'receipt.thanks': '感謝您成為 PRO 會員！',
  'receipt.subject': '付款收據 - {app} PRO',

  'canceled.heading': '訂閱已取消',
  'canceled.body': '您的 **{plan}** 訂閱已取消。',
  'canceled.accessUntil': '**可使用至：** {date}',
  'canceled.accessNote': '在 {date} 之前，您仍可繼續使用 {plan}。',
  'canceled.afterwards': '此後，您的帳戶將恢復為 **Free** 方案，包含：',
  'canceled.reactivate': '改變主意了嗎？{link}',
  'canceled.reactivateLink': '重新啟用訂閱',
  'canceled.subject': '訂閱已取消 - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': '訂閱已恢復',
  'resumed.body': '您的 **{plan}** 訂閱將繼續。',
  'resumed.nextBilling': '**下次扣款日期：** {date}',
  'resumed.note':
    '您的取消請求已撤回。您仍可完整使用 {plan}，訂閱將於 {date} 自動續訂。',
  'resumed.manage': '您可以隨時查看您的訂閱。{link}',
  'resumed.manageLink': '開啟帳單設定',
  'resumed.subject': '您的 {plan} 訂閱將繼續 - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': '已切換為年繳',
  'upgraded.body': '您的 **{plan}** 訂閱現在按年計費。',
  'upgraded.charged': '**今日扣款：** {amount}',
  'upgraded.price': '**年費：** {price}',
  'upgraded.nextBilling': '**下次扣款日期：** {date}',
  'upgraded.firstCharge': '**首次扣款：** {date}',
  'upgraded.note': '今日扣款金額為年費減去目前月繳期間未使用部分的抵扣額。',
  'upgraded.trialNote':
    '您的免費試用仍在進行，今天未產生任何扣款。您的首次扣款（按年費計算）將於 {date} 進行。',
  'upgraded.subject': '您已切換為年繳 - DavinTrade',
  'switchScheduled.heading': '已預約切換為月繳',
  'switchScheduled.body': '您的 **{plan}** 訂閱將於 {date} 切換為按月計費。',
  'switchScheduled.date': '**切換日期：** {date}',
  'switchScheduled.price': '**屆時的月費：** {price}',
  'switchScheduled.note':
    '在 {date} 之前您仍可使用年繳權益。目前不會產生扣款或退款，目前年度也沒有抵扣額。',
  'switchScheduled.keep': '改變主意了嗎？在此之前您可以繼續維持年繳。{link}',
  'switchScheduled.subject': '已為您預約切換為月繳 - DavinTrade',
  'planChange.manage': '您可以隨時查看您的訂閱。{link}',
  'planChange.manageLink': '開啟帳單設定',

  'commission.heading': '您獲得了佣金！',
  'commission.body': '好消息！您的聯盟碼剛剛被使用，您獲得了一筆佣金。',
  'commission.codeUsed': '被使用的代碼',
  'commission.earned': '獲得的佣金',
  'commission.total': '累計收益',
  'commission.rate': '**佣金比例：** 訂閱收入的 {percent}%',
  'commission.button': '檢視儀表板',
  'commission.subject': '您獲得了佣金！{amount} - {app}',
  'trialEnding.subject': '您的免費試用將於 {date} 結束',
  'trialEnding.heading': '您的免費試用即將結束',
  'trialEnding.body': '您的 PRO 免費試用將於 {date} 結束。',
  'trialEnding.pay':
    '如要繼續使用 PRO，請在此之前透過銀行轉帳或 PromptPay 付款。付款頁面會顯示目前金額。',
  'trialEnding.bonus': '如果您在試用結束前轉帳，將額外免費獲得一個月。',
  'trialEnding.notice':
    '您的 PRO 免費試用將於 {date} 結束。請在此之前透過銀行轉帳或 PromptPay 付款以繼續使用 PRO。',
  'renewal.subject': '您的 PRO 使用權限將於 {date} 到期',
  'renewal.heading': '該續訂您的 PRO 權限了',
  'renewal.body': '您預付的 PRO 使用權限將於 {date} 到期，不會自動續訂。',
  'renewal.pay':
    '如要繼續使用，請透過銀行轉帳或 PromptPay 付款。新週期從目前週期結束時開始，提前付款不會損失任何天數。',
  'renewal.notice':
    '您的 PRO 使用權限將於 {date} 到期。請透過銀行轉帳或 PromptPay 續訂；提前付款不會損失天數。',
  'reminder.otherwise':
    '如果您不進行任何操作，帳戶將恢復為 FREE 方案，不會扣款。',
  'reminder.payLink': '開啟付款頁面',
  'resellerRedeemed.subject': '你的 PRO 通行證已啟用 - DavinTrade',
  'resellerRedeemed.heading': 'PRO 通行證已啟用',
  'resellerRedeemed.body': '你的代碼已兌換，你的帳戶已新增 **{days} 天** PRO。',
  'resellerRedeemed.expires': '**PRO 通行證有效至：** {expiresAt}',
  'resellerRedeemed.manageLink': '開啟帳單設定',
  // ── Free sample trial (M3) ──
  'sample.continue':
    '如需繼續使用 PRO，請兌換經銷商提供的 PRO 通行證，或選擇一個方案。',
  'sample.redeemLink': '兌換 PRO 通行證代碼',
  'sample.plansLink': '查看方案',
  'sampleStarted.subject': '您的 PRO 免費體驗已開始',
  'sampleStarted.heading': '歡迎使用 PRO',
  'sampleStarted.body': '您的 PRO 免費體驗已生效。**PRO 免費天數：** {days}',
  'sampleStarted.expires': '**您的 PRO 免費使用權限結束時間：** {date}',
  'sampleEnding.subject': '您的 PRO 免費體驗將於 {date} 結束',
  'sampleEnding.heading': '您的 PRO 免費體驗即將結束',
  'sampleEnding.body': '您的 PRO 免費體驗將於 {date} 結束。',
  'sampleEnding.notice':
    '您的 PRO 免費體驗將於 {date} 結束。請兌換經銷商提供的 PRO 通行證，或選擇一個方案。',
  'resellerWaiting.subject': '有客戶正在等待代碼 {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': '有客戶正在等待',
  'resellerWaiting.body':
    '有客戶登記了您的代碼 **{sequenceLabel}** 並正在等待。DavinTrade 確認您的付款後，該代碼將會啟用。',
  'claimClosed.subject': '您的代碼已無法啟用 - DavinTrade',
  'claimClosed.heading': '代碼已無法使用',
  'claimClosed.body':
    '經銷商 **{partnerHandle}** 末碼為 **{codeLast4}** 的代碼在啟用前已被取消或過期。請勿再次為其付款。請聯絡經銷商更換或退款。',
  'claimClosed.redeem': '兌換其他代碼',
  'claimClosed.directory': '在經銷商目錄中尋找此經銷商',
  'codeReported.subject': '有買家檢舉了一組代碼 - DavinTrade',
  'codeReported.heading': '新的代碼檢舉',
  'codeReported.body': '原因：**{kind}**。經銷商名稱：**{handle}**。',
  'codeReported.open': '開啟代碼檢舉',
  'adminQueue.subject': '有經銷商付款等待您處理 - DavinTrade',
  'adminQueue.heading': '等待您核對',
  'adminQueue.body':
    '待核對的付款：**{pendingPayments}**。等待啟用的買家：**{waitingBuyers}**。',
  'adminQueue.open': '開啟啟用佇列',
  'codeAppealFiled.subject': '買家就經銷商兌換碼提出申訴 - DavinTrade',
  'codeAppealFiled.heading': '新的申訴',
  'codeAppealFiled.body': '有買家在等待您的決定。經銷商名稱：**{handle}**。',
  'codeAppealFiled.open': '開啟申訴列表',
  'codeAppealGranted.subject': '您的申訴已通過 - DavinTrade',
  'codeAppealGranted.heading': '您的申訴已通過',
  'codeAppealGranted.body':
    'DavinTrade 已發給您 **{days}** 天 PRO 兌換碼。請在兌換頁面查看並輸入以開通。',
  'codeAppealRejected.subject': '關於您申訴的答覆 - DavinTrade',
  'codeAppealRejected.heading': '關於您申訴的答覆',
  'codeAppealRejected.body': '我們無法通過您的申訴。原因顯示在兌換頁面。',
  'codeAppeal.redeem': '開啟兌換頁面',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': '您的帳戶已遭停權 - DavinTrade',
  'suspension.heading': '您的帳戶已遭停權',
  'suspension.body':
    '由於發現可能違反我們的條款或危及服務安全的活動，我們已停權此帳戶。',
  'suspension.review': '您可以申請複查：請在下方頁面登入。',
  'caseMail.signIn': '登入',
  'caseMail.reference': '案件編號：{ref}',
  'appealReceived.subject': '我們已收到您的申訴 - DavinTrade',
  'appealReceived.heading': '我們已收到您的申訴',
  'appealReceived.body': '將由專人審查。我們力求在 3 天內完成。',
  'appealKept.subject': '我們已審查您的申訴 - DavinTrade',
  'appealKept.heading': '我們已審查您的申訴',
  'appealKept.body': '帳戶仍維持停權。如有疑問，請聯絡 {email} 並註明 {ref}。',
  'accessRestored.subject': '您的存取權限已恢復 - DavinTrade',
  'accessRestored.heading': '您的存取權限已恢復',
  'accessRestored.body': '我們複查了您的帳戶，並已恢復存取權限。請重新登入。',
  'accountClosed.subject': '您的帳戶已關閉 - DavinTrade',
  'accountClosed.heading': '您的帳戶已關閉',
  'accountClosed.body':
    '經審查後，我們已永久關閉此帳戶。如果您認為有誤，請來信 {email} 並註明 {ref}。',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject': '您的 {days} 天 PRO 通行證已啟用 - DavinTrade',
  'remitConfirmed.heading': '付款已確認',
  'remitConfirmed.body':
    '我們已確認訂單 **{reference}** 的付款。您的 **{days} 天** PRO 通行證已啟用。',
  'remitConfirmed.price': '**通行證價格：** {price}',
  'remitConfirmed.expires': '**您的 PRO 使用權限有效至：** {date}',
  'remitRenewal.subject': '您的 PRO 通行證將於 {date} 到期',
  'remitRenewal.heading': '該續訂您的 PRO 通行證了',
  'remitRenewal.body': '您的 PRO 通行證將於 {date} 到期，不會自動續訂。',
  'remitRenewal.price':
    '新的 {days} 天通行證目前價格為 {price}。若在到期前續訂，新的天數會接在目前天數之後。',
  'remitRenewal.button': '續訂通行證',
  'remitProvisional.subject':
    '我們完成核對期間，您的 PRO 通行證可正常使用 - DavinTrade',
  'remitProvisional.heading': '您的 PRO 通行證目前已啟用',
  'remitProvisional.body':
    '訂單 **{reference}** 的 PRO 通行證已啟用，我們仍在完成付款核對。',
  'remitProvisional.limits':
    '在 {date} 之前，部分高耗用功能會受限，例如 AI 請求、連接更多裝置和大量匯出。',
  'remitProvisional.noRepay': '您無需再次付款。請保留付款收據。',
  'remitRevoked.subject': '您的 PRO 通行證已被撤銷 - DavinTrade',
  'remitRevoked.heading': 'PRO 通行證已撤銷',
  'remitRevoked.body':
    '我們已審核訂單 **{reference}**，無法確認款項已到帳。此訂單的 PRO 天數已移除。',
  'remitRevoked.contact':
    '如果您認為有誤，請寫信至 {email} 並註明 {reference}。',
  'remitAgent.open': '開啟代理人控制台',
  'remitNewProof.subject': '有新的付款待核對：{reference} - DavinTrade',
  'remitNewProof.heading': '有新的付款待核對',
  'remitNewProof.body': '客戶已上傳訂單 **{reference}** 的付款憑證。',
  'remitNewProof.action':
    '請查看您的銀行應用程式，並在 **{deadline}** 前確認收款。若銀行仍在清算中，請將訂單標記為 Pending Clearing。',
  'remitNewProof.queue': '按時確認可讓您持續接到新的客戶訂單。',
  'remitSlaReminder.subject':
    '提醒：訂單 {reference} 正在等您處理 - DavinTrade',
  'remitSlaReminder.heading': '有訂單正在等您處理',
  'remitSlaReminder.body':
    '訂單 **{reference}** 仍在等待中。請查看銀行應用程式，並在 **{deadline}** 前確認收款，以保留您在佇列中的位置。',
  'remitSlaFinal.subject': '最後警告：請確認訂單 {reference} - DavinTrade',
  'remitSlaFinal.heading': '最後警告',
  'remitSlaFinal.body':
    '若您未在 **{deadline}** 前確認訂單 **{reference}** 的收款，或未就到帳較慢的轉帳標記 Pending Clearing，您的帳戶將自動暫停。',
  'remitSlaFinal.loss':
    '之後的客戶訂單及其匯款手續費將分配給您所在國家的其他活躍代理人。',
  'remitPaused.subject': '您的代理人帳戶已暫停 - DavinTrade',
  'remitPaused.heading': '您的代理人帳戶已暫停',
  'remitPaused.body':
    '新的客戶訂單及其匯款手續費目前分配給您所在國家的其他活躍代理人。',
  'remitPaused.resume':
    '直到您待處理的訂單解決並恢復帳戶為止。請開啟控制台回覆這些訂單。',
  'remitAdmin.subject': '緊急：匯款訂單 {reference} 需要裁定 - DavinTrade',
  'remitAdmin.heading': '緊急匯款訂單',
  'remitAdmin.body': '訂單 **{reference}** 需要管理員立即裁定。',
  'remitAdmin.open': '開啟匯款管理',
};
