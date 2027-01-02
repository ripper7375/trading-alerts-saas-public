import type { EmailMessages } from './en-US';

export const ja: EmailMessages = {
  'common.greeting': '{name}様',
  'common.userFallback': 'お客様',
  'common.questions':
    'ご不明な点がございましたら、このメールにご返信いただくか、ヘルプセンターをご覧ください。',
  'common.signature': '{app}チーム',
  'common.needHelpContact': 'お困りですか？ {email} までお問い合わせください',
  'common.needHelpReply':
    'お困りですか？ このメールにご返信いただくか、{email} までお問い合わせください',
  'common.securityAlertsNote':
    'セキュリティアラートが有効になっているため、このメールをお送りしています。',
  'common.manageNotifications': '通知設定を管理',

  'label.time': '日時：',
  'label.location': '場所：',
  'label.ipAddress': 'IPアドレス：',
  'label.device': 'デバイス：',
  'label.browser': 'ブラウザ：',
  'label.os': 'オペレーティングシステム：',

  'value.unknown': '不明',
  'value.unknownLocation': '場所不明',
  'value.device.desktop': 'パソコン',
  'value.device.mobile': 'スマートフォン',
  'value.device.tablet': 'タブレット',

  'billing.perMonth': '{price}／月',
  'billing.perYear': '{price}／年',
  'billing.perThreeDays': '{price}／3日',
  'billing.perFourMonths': '{price}／4か月',

  'security.changePassword': 'ただちにパスワードを変更する',
  'security.secureButton': 'アカウントを保護する',

  'freeTier.xauusd': 'XAUUSD（ゴールド）のM5・M15',
  'freeTier.marketData': 'すべての市場データとインジケーターのオーバーレイ',
  'freeTier.noAlerts': '価格アラートなし（PRO機能）',

  'welcome.title': 'DavinTradeへようこそ',
  'welcome.heading': 'DavinTradeへようこそ、{name}様！',
  'welcome.body':
    'アカウントが正常に作成されました。最初の価格アラートを設定しましょう。',
  'welcome.getStarted': 'はじめに：',
  'welcome.step1': 'M5またはM15でXAUUSDチャートを開く',
  'welcome.step2': 'チャネルと構造のオーバーレイを確認する',
  'welcome.step3': '通知設定をカスタマイズする',
  'welcome.button': 'ワークベンチへ',
  'welcome.subject': 'DavinTradeへようこそ！',

  'affiliateWelcome.title': 'アフィリエイトプログラムへようこそ',
  'affiliateWelcome.heading':
    '{name}様、アフィリエイトパートナーになりました！',
  'affiliateWelcome.body':
    'アフィリエイトアカウントが有効になりました。最初の紹介コードを{count}件発行しました。ダッシュボードですぐにご利用いただけます。',
  'affiliateWelcome.button': 'アフィリエイトダッシュボードへ',
  'affiliateWelcome.footer':
    '残高が月次の最低額に達すると、Wise経由でお支払いします。ご不明な点がございましたら、このメールにご返信いただくか、ヘルプセンターをご覧ください。',
  'affiliateWelcome.subject':
    'アフィリエイトパートナーになりました - DavinTrade',

  'verify.heading': 'メールアドレスの確認',
  'verify.body':
    '{name}様、下のボタンをクリックしてメールアドレスを確認し、アカウントを有効にしてください。',
  'verify.button': 'メールアドレスを確認する',
  'verify.ignore':
    'DavinTradeのアカウントを作成した覚えがない場合は、このメールを無視していただいて問題ありません。',
  'verify.expiry': 'このリンクの有効期限は24時間です。',
  'verify.subject': 'メールアドレスの確認 - DavinTrade',

  'reset.heading': 'パスワードの再設定',
  'reset.body':
    '{name}様、パスワードの再設定リクエストを受け付けました。下のボタンをクリックして新しいパスワードを設定してください。',
  'reset.button': 'パスワードを再設定',
  'reset.ignore':
    'パスワードの再設定をリクエストしていない場合は、このメールを無視してください。パスワードは変更されません。',
  'reset.expiry': 'このリンクの有効期限は1時間です。',
  'reset.subject': 'パスワードの再設定 - DavinTrade',

  'newDevice.signedOut':
    'このログインに伴い、次のデバイスをログアウトしました: {devices}',
  'newDevice.heading': '新しいデバイスからのログインを検出しました',
  'newDevice.body':
    '{name}様、新しいデバイスからDavinTradeアカウントへのログインを検出しました。',
  'newDevice.ifYou':
    '**ご本人の場合：** 対応は不要です。このメールは無視していただいて問題ありません。',
  'newDevice.ifNotYou':
    '**ご本人でない場合：** 第三者がアカウントにアクセスした可能性があります。次の対応をお勧めします。',
  'newDevice.tip2':
    'アクティブなセッションを確認し、見覚えのないデバイスをログアウトする',
  'newDevice.tip3': 'セキュリティ強化のため二段階認証を有効にする',
  'newDevice.subject':
    'セキュリティアラート：新しいデバイスからのログインを検出',

  'passwordChanged.heading': 'パスワードを変更しました',
  'passwordChanged.body':
    '{name}様、DavinTradeアカウントのパスワードが変更されました。',
  'passwordChanged.ifYou':
    '**ご本人が変更した場合：** 対応は不要です。アカウントは安全です。',
  'passwordChanged.ifNotYou':
    '**ご本人が変更していない場合：** アカウントが不正利用されている可能性があります。次の対応をお願いします。',
  'passwordChanged.tip1':
    '「パスワードをお忘れですか？」からただちにパスワードを再設定する',
  'passwordChanged.tip2': 'アカウントに不正な変更がないか確認する',
  'passwordChanged.tip3': 'ご不明な点はサポートチームまでお問い合わせください',
  'passwordChanged.subject': 'セキュリティアラート：パスワードが変更されました',

  'twoFactorEnabled.heading': '二段階認証を有効にしました',
  'twoFactorEnabled.body':
    '{name}様、DavinTradeアカウントで二段階認証が有効になりました。',
  'twoFactorEnabled.remindersHeading': '重要なお知らせ：',
  'twoFactorEnabled.reminder1':
    'バックアップコードは安全な場所に保管してください',
  'twoFactorEnabled.reminder2': 'ログインには認証アプリが必要になります',
  'twoFactorEnabled.reminder3':
    '認証アプリを利用できなくなった場合は、バックアップコードを使用してください',
  'twoFactorEnabled.ifNotYou':
    '**二段階認証を有効にした覚えがない場合：** アカウントが不正利用されている可能性があります。ただちにサポートまでご連絡ください。',
  'twoFactorEnabled.button': 'セキュリティ設定を管理',
  'twoFactorEnabled.subject':
    'セキュリティアラート：二段階認証が有効になりました',

  'twoFactorDisabled.heading': '二段階認証を無効にしました',
  'twoFactorDisabled.body':
    '{name}様、DavinTradeアカウントの二段階認証が無効になりました。',
  'twoFactorDisabled.warning':
    '二段階認証がないため、アカウントの安全性が低下しています。',
  'twoFactorDisabled.ifYou':
    '**ご本人が無効にした場合：** 最大限の安全性のため、再度有効にすることをお勧めします。',
  'twoFactorDisabled.ifNotYou':
    '**ご本人が無効にしていない場合：** アカウントが不正利用されている可能性があります。次の対応をお願いします。',
  'twoFactorDisabled.tip2': '二段階認証を再度有効にする',
  'twoFactorDisabled.tip3': 'アカウントに不正な変更がないか確認する',
  'twoFactorDisabled.subject':
    'セキュリティアラート：二段階認証が無効になりました',

  'payoutDetails.heading': 'お支払い情報が変更されました',
  'payoutDetails.body':
    '{name}様、DavinTradeのアフィリエイトアカウントにお支払い情報が追加または変更されました。',
  'payoutDetails.resellerBody':
    '{name}様、DavinTradeのリセラーアカウントにお支払い情報が追加または変更されました。',
  'payoutDetails.resellerDashboard': 'リセラーダッシュボードを開く',
  'payoutDetails.holdLabel': '支払い保留期限：',
  'payoutDetails.hold':
    'お客様保護のため、この情報へのお支払いは{hours}時間保留されます。収益は安全に保管されており、保留期間の終了後にお支払いされます。',
  'payoutDetails.ifYou': '**ご本人が変更した場合：** 対応は不要です。',
  'payoutDetails.ifNotYou':
    '**ご本人が変更していない場合：** アカウントが不正利用されている可能性があります。次の対応をお願いします。',
  'payoutDetails.tip2': '保留期間が終わる前にサポートチームへご連絡ください',
  'payoutDetails.tip3': 'アカウントに不正な変更がないか確認する',
  'payoutDetails.subject': 'セキュリティアラート：お支払い情報が変更されました',

  'accountDeletion.heading': 'アカウント削除の確認',
  'accountDeletion.body':
    '{name}様、DavinTradeアカウントを完全に削除するリクエストを受け付けました。',
  'accountDeletion.confirmIntro':
    '**削除を進める場合は、** 下のボタンで削除を確定してください。この操作は取り消せません。',
  'accountDeletion.confirmButton': 'アカウントの削除を確定',
  'accountDeletion.cancelIntro':
    '**気が変わった場合、またはご本人のリクエストでない場合は、** 代わりにリクエストをキャンセルしてください。',
  'accountDeletion.cancelButton': '削除リクエストをキャンセル',
  'accountDeletion.expiry':
    'これらのリンクは{date}に失効します。リンクを知っている人は誰でもリクエストを操作できるため、このメールを転送しないでください。',
  'accountDeletion.subject': 'アカウント削除の確認 - DavinTrade',

  'subscription.heading': 'サブスクリプションを確認しました！',
  'subscription.body':
    '{name}様、**{plan}**サブスクリプションが有効になりました。',
  'subscription.planDetails': 'プランの詳細',
  'subscription.tier': 'プラン：',
  'subscription.billing': 'お支払い：',
  'subscription.trial':
    '無料トライアル：トライアル終了までカードに請求されることはありません。',
  'subscription.carried':
    '以前のプランまたは無料トライアルにまだ日数が残っていました。その日数は維持され、今回のお支払いはその後から始まります。**引き継がれた日数:** {days}。**PRO の有効期限:** {date}。',
  'subscription.proHeading': 'Proで利用できる機能：',
  'subscription.pro1': '**価格アラート100件**',
  'subscription.pro2':
    '**描画エンジンのラインアラート** - チャートにラインを引くと、価格が触れたときに通知します',
  'subscription.pro3':
    '**マルチタイムフレーム表示** - M15チャートにM5の構造を重ねて表示',
  'subscription.pro4':
    '**XAUUSD限定インサイト** - M5/M15のインジケーターデータをすべて提供（全79列）',
  'subscription.freeHeading': '無料プランに含まれる内容：',
  'subscription.free1': '**XAUUSD（ゴールド）** - M5・M15チャート',
  'subscription.free2': '**インジケーターの全データ** - Proと同じ市場データ',
  'subscription.upgradeLead':
    '{link}すると、アラート、ラインアラート、マルチタイムフレーム表示をご利用いただけます。',
  'subscription.upgradeLink': 'Proにアップグレード',
  'subscription.subject': '{plan}サブスクリプションを確認しました',

  'cancellation.heading': 'サブスクリプションを解約しました',
  'cancellation.body': '{app} PROサブスクリプションを解約しました。',
  'cancellation.freeAccess': 'FREEプランをご利用いただけます：',
  'cancellation.changedMind': 'お気持ちが変わりましたか？',
  'cancellation.upgradeAgain':
    'いつでも再びアップグレードして、すべてのPRO機能をご利用いただけます。',
  'cancellation.button': '料金を見る',
  'cancellation.thanks': 'PROをお試しいただきありがとうございました。',
  'cancellation.subject': 'PROサブスクリプションを解約しました',

  'paymentFailed.heading': 'お支払いに失敗しました',
  'paymentFailed.body':
    '{app} PRO（{amount}）のお支払いを処理できませんでした。',
  'paymentFailed.reason': '**理由：** {reason}',
  'paymentFailed.action':
    'PROのご利用を続けるには、**3日以内にお支払い方法を更新してください。**',
  'paymentFailed.monthlyAtRisk':
    '月払いプランを維持するには、未払いの請求書をお支払いいただくか、カードを更新してください。プランが解約されると、月払いに戻れなくなる場合があります。',
  'paymentFailed.button': 'お支払い方法を更新',
  'paymentFailed.downgrade':
    '解決されない場合、アカウントはFREEプランに変更されます。',
  'paymentFailed.subject': 'お支払いに失敗しました - 対応が必要です',

  'receipt.title': 'お支払いの領収書',
  'receipt.heading': 'お支払いが完了しました',
  'receipt.body': 'お支払いが完了しました。',
  'receipt.description': '内容',
  'receipt.descriptionValue': '{app} PRO - 月額',
  'receipt.amount': '金額',
  'receipt.date': '日付',
  'receipt.nextBilling': '次回のお支払い日',
  'receipt.button': '請求書をダウンロード',
  'receipt.thanks': 'PROメンバーになっていただきありがとうございます。',
  'receipt.subject': 'お支払いの領収書 - {app} PRO',

  'canceled.heading': 'サブスクリプションを解約しました',
  'canceled.body': '**{plan}**サブスクリプションを解約しました。',
  'canceled.accessUntil': '**ご利用可能期間：** {date}まで',
  'canceled.accessNote': '{date}まで引き続き{plan}をご利用いただけます。',
  'canceled.afterwards':
    'その後、アカウントは次の内容の**Free**プランに戻ります。',
  'canceled.reactivate': 'お気持ちが変わりましたか？ {link}',
  'canceled.reactivateLink': 'サブスクリプションを再開する',
  'canceled.subject': 'サブスクリプションを解約しました - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'サブスクリプションを再開しました',
  'resumed.body': '**{plan}**サブスクリプションは継続されます。',
  'resumed.nextBilling': '**次回のお支払い日：** {date}',
  'resumed.note':
    '解約のお手続きは取り消されました。引き続き{plan}をすべてご利用いただけ、サブスクリプションは{date}に自動更新されます。',
  'resumed.manage':
    'サブスクリプションの内容はいつでもご確認いただけます。{link}',
  'resumed.manageLink': 'お支払い設定を開く',
  'resumed.subject': '{plan}サブスクリプションは継続されます - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': '年額のお支払いに切り替えました',
  'upgraded.body': '**{plan}**サブスクリプションは年額払いになりました。',
  'upgraded.charged': '**本日のご請求額：** {amount}',
  'upgraded.price': '**年額料金：** {price}',
  'upgraded.nextBilling': '**次回のお支払い日：** {date}',
  'upgraded.firstCharge': '**初回のご請求日：** {date}',
  'upgraded.note':
    '本日のご請求額は、年額料金から、現在の月額期間の未使用分のクレジットを差し引いた金額です。',
  'upgraded.trialNote':
    '無料トライアルは継続しており、本日のご請求はありません。年額料金での初回のご請求は{date}です。',
  'upgraded.subject': '年額払いに切り替わりました - DavinTrade',
  'switchScheduled.heading': '月額払いへの切り替えを予約しました',
  'switchScheduled.body':
    '**{plan}**サブスクリプションは{date}に月額払いへ切り替わります。',
  'switchScheduled.date': '**切り替え日：** {date}',
  'switchScheduled.price': '**その後の月額料金：** {price}',
  'switchScheduled.note':
    '{date}までは年額プランのままご利用いただけます。今回のご請求や返金はなく、今年分のクレジットもありません。',
  'switchScheduled.keep':
    '気が変わりましたか？ それまでは年額払いを継続できます。{link}',
  'switchScheduled.subject':
    '月額払いへの切り替えが予約されました - DavinTrade',
  'planChange.manage':
    'サブスクリプションの内容はいつでもご確認いただけます。{link}',
  'planChange.manageLink': 'お支払い設定を開く',

  'commission.heading': 'コミッションを獲得しました！',
  'commission.body':
    'あなたのアフィリエイトコードが使用され、コミッションを獲得しました。',
  'commission.codeUsed': '使用されたコード',
  'commission.earned': '獲得したコミッション',
  'commission.total': '累計収益',
  'commission.rate': '**コミッション率：** サブスクリプション収益の{percent}%',
  'commission.button': 'ダッシュボードを見る',
  'commission.subject': 'コミッションを獲得しました！{amount} - {app}',
  'trialEnding.subject': '無料トライアルは {date} に終了します',
  'trialEnding.heading': '無料トライアルがまもなく終了します',
  'trialEnding.body': 'PRO 無料トライアルは {date} に終了します。',
  'trialEnding.pay':
    'PRO を継続するには、それまでに銀行振込または PromptPay でお支払いください。お支払いページに現在の金額が表示されます。',
  'trialEnding.bonus':
    'トライアル終了前にお振込みいただくと、1か月分が無料で追加されます。',
  'trialEnding.notice':
    'PRO 無料トライアルは {date} に終了します。継続するには、それまでに銀行振込または PromptPay でお支払いください。',
  'renewal.subject': 'PRO の利用期限は {date} です',
  'renewal.heading': 'PRO 利用の更新時期です',
  'renewal.body':
    '前払いの PRO 利用は {date} に終了します。自動更新はされません。',
  'renewal.pay':
    '継続するには、銀行振込または PromptPay でお支払いください。新しい期間は現在の期間の終了後に始まるため、早めに支払っても日数は失われません。',
  'renewal.notice':
    'PRO の利用期限は {date} です。銀行振込または PromptPay で更新してください。早めの支払いでも日数は失われません。',
  'reminder.otherwise':
    '何も操作しない場合、アカウントは FREE プランに戻ります。料金は請求されません。',
  'reminder.payLink': 'お支払いページを開く',
  'resellerRedeemed.subject': 'PROパスが有効になりました - DavinTrade',
  'resellerRedeemed.heading': 'PROパスを有効にしました',
  'resellerRedeemed.body':
    'コードが利用され、アカウントにPROの**{days}日分**が追加されました。',
  'resellerRedeemed.expires': '**PROパスの有効期限：** {expiresAt}',
  'resellerRedeemed.manageLink': 'お支払い設定を開く',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'PRO を継続するには、販売代理店の PRO パスを利用するか、プランをお選びください。',
  'sample.redeemLink': 'PRO パスコードを利用する',
  'sample.plansLink': 'プランを見る',
  'sampleStarted.subject': 'PRO 無料サンプルが始まりました',
  'sampleStarted.heading': 'PRO へようこそ',
  'sampleStarted.body':
    'PRO 無料サンプルが有効になりました。**PRO の無料日数：** {days}',
  'sampleStarted.expires': '**PRO の無料利用期限：** {date}',
  'sampleEnding.subject': 'PRO 無料サンプルは {date} に終了します',
  'sampleEnding.heading': 'PRO 無料サンプルがまもなく終了します',
  'sampleEnding.body': 'PRO 無料サンプルは {date} に終了します。',
  'sampleEnding.notice':
    'PRO 無料サンプルは {date} に終了します。販売代理店の PRO パスを利用するか、プランをお選びください。',
  'resellerWaiting.subject':
    'コード {sequenceLabel} を待っているお客様がいます - DavinTrade',
  'resellerWaiting.heading': 'お客様がお待ちです',
  'resellerWaiting.body':
    'お客様があなたのコード **{sequenceLabel}** を登録してお待ちです。DavinTrade がお支払いを確認すると有効化されます。',
  'claimClosed.subject':
    'お持ちのコードは有効化できなくなりました - DavinTrade',
  'claimClosed.heading': 'コードは利用できなくなりました',
  'claimClosed.body':
    '販売代理店 **{partnerHandle}** の末尾 **{codeLast4}** のコードは、有効化される前に取り消されたか期限切れになりました。このコードに再度支払わないでください。代理店に交換または返金を依頼してください。',
  'claimClosed.redeem': '別のコードを利用する',
  'claimClosed.directory': '代理店一覧でこの代理店を探す',
  'codeReported.subject': '購入者がコードを報告しました - DavinTrade',
  'codeReported.heading': '新しいコード報告',
  'codeReported.body': '理由: **{kind}**。代理店名: **{handle}**。',
  'codeReported.open': 'コード報告を開く',
  'adminQueue.subject': '確認待ちの代理店からの支払いがあります - DavinTrade',
  'adminQueue.heading': '確認をお待ちしています',
  'adminQueue.body':
    '確認待ちの支払い: **{pendingPayments}**。有効化を待っている購入者: **{waitingBuyers}**。',
  'adminQueue.open': '有効化の待機一覧を開く',
  'codeAppealFiled.subject':
    '購入者が販売代理店コードについて異議を申し立てました - DavinTrade',
  'codeAppealFiled.heading': '新しい異議申し立て',
  'codeAppealFiled.body':
    '購入者があなたの判断を待っています。販売代理店名：**{handle}**。',
  'codeAppealFiled.open': '異議申し立てを開く',
  'codeAppealGranted.subject': '異議申し立てが認められました - DavinTrade',
  'codeAppealGranted.heading': '異議申し立てが認められました',
  'codeAppealGranted.body':
    'DavinTradeがPRO **{days}**日分のコードを発行しました。引き換えページに表示されています。そこで入力して有効化してください。',
  'codeAppealRejected.subject': '異議申し立てへの回答 - DavinTrade',
  'codeAppealRejected.heading': '異議申し立てへの回答',
  'codeAppealRejected.body':
    '異議申し立てを認めることができませんでした。理由は引き換えページに表示されています。',
  'codeAppeal.redeem': '引き換えページを開く',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'アカウントが停止されました - DavinTrade',
  'suspension.heading': 'アカウントが停止されました',
  'suspension.body':
    '利用規約に違反する、またはサービスを危険にさらすおそれのある行為があったため、このアカウントを停止しました。',
  'suspension.review':
    '再審査を依頼できます。下のページからログインしてください。',
  'caseMail.signIn': 'ログイン',
  'caseMail.reference': '受付番号：{ref}',
  'appealReceived.subject': '異議申し立てを受け付けました - DavinTrade',
  'appealReceived.heading': '異議申し立てを受け付けました',
  'appealReceived.body': '担当者が確認します。3日以内の回答を目指しています。',
  'appealKept.subject': '異議申し立てを審査しました - DavinTrade',
  'appealKept.heading': '異議申し立てを審査しました',
  'appealKept.body':
    '停止は継続されます。ご質問は、{ref} を添えて {email} までお問い合わせください。',
  'accessRestored.subject': 'アクセスが復旧しました - DavinTrade',
  'accessRestored.heading': 'アクセスが復旧しました',
  'accessRestored.body':
    'アカウントを確認し、アクセスを復旧しました。もう一度ログインしてください。',
  'accountClosed.subject': 'アカウントが閉鎖されました - DavinTrade',
  'accountClosed.heading': 'アカウントが閉鎖されました',
  'accountClosed.body':
    '審査の結果、このアカウントを完全に閉鎖しました。誤りだと思われる場合は、{ref} を添えて {email} までご連絡ください。',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject':
    '{days}日間の PRO パスが有効になりました - DavinTrade',
  'remitConfirmed.heading': 'お支払いを確認しました',
  'remitConfirmed.body':
    '注文 **{reference}** のお支払いを確認しました。**{days}日間** の PRO パスが有効です。',
  'remitConfirmed.price': '**パスの価格：** {price}',
  'remitConfirmed.expires': '**PRO の利用期限：** {date}',
  'remitRenewal.subject': 'PRO パスは {date} に終了します',
  'remitRenewal.heading': 'PRO パスの更新時期です',
  'remitRenewal.body': 'PRO パスは {date} に終了します。自動更新はされません。',
  'remitRenewal.price':
    '新しい {days}日間パスの現在の価格は {price} です。終了前に更新すると、新しい日数は現在の日数の後に追加されます。',
  'remitRenewal.button': 'パスを更新する',
  'remitProvisional.subject':
    '確認中も PRO パスはご利用いただけます - DavinTrade',
  'remitProvisional.heading': 'PRO パスは現在有効です',
  'remitProvisional.body':
    '注文 **{reference}** の PRO パスは有効です。お支払いの確認はまだ続いています。',
  'remitProvisional.limits':
    '{date} までは、AI リクエスト、端末の追加接続、一括エクスポートなど、一部の負荷の高い機能が制限されます。',
  'remitProvisional.noRepay':
    '再度のお支払いは不要です。お支払いの控えは保管してください。',
  'remitRevoked.subject': 'PRO パスが取り消されました - DavinTrade',
  'remitRevoked.heading': 'PRO パスの取り消し',
  'remitRevoked.body':
    '注文 **{reference}** を確認しましたが、入金を確認できませんでした。この注文で付与された PRO の日数は削除されました。',
  'remitRevoked.contact':
    '誤りだと思われる場合は、{reference} を添えて {email} までご連絡ください。',
  'remitAgent.open': 'エージェントダッシュボードを開く',
  'remitNewProof.subject':
    '確認が必要な新しいお支払い：{reference} - DavinTrade',
  'remitNewProof.heading': '確認が必要な新しいお支払い',
  'remitNewProof.body':
    'お客様が注文 **{reference}** の支払い証明をアップロードしました。',
  'remitNewProof.action':
    '銀行アプリを確認し、**{deadline}** までに入金を確認してください。銀行で処理中の場合は、注文を Pending Clearing にしてください。',
  'remitNewProof.queue':
    '期限内に確認すると、新しいお客様の注文を引き続き受け取れます。',
  'remitSlaReminder.subject':
    'リマインダー：注文 {reference} が対応待ちです - DavinTrade',
  'remitSlaReminder.heading': '対応待ちの注文があります',
  'remitSlaReminder.body':
    '注文 **{reference}** はまだ対応待ちです。順番待ちの枠を有効に保つため、銀行アプリを確認して **{deadline}** までに入金を確認してください。',
  'remitSlaFinal.subject':
    '最終警告：注文 {reference} を確認してください - DavinTrade',
  'remitSlaFinal.heading': '最終警告',
  'remitSlaFinal.body':
    '**{deadline}** までに注文 **{reference}** の入金を確認するか、着金の遅い振込の場合は Pending Clearing にしないと、アカウントは自動的に一時停止されます。',
  'remitSlaFinal.loss':
    'その後のお客様の注文と送金手数料は、同じ国の他の稼働中のエージェントに割り当てられます。',
  'remitPaused.subject':
    'エージェントアカウントが一時停止されました - DavinTrade',
  'remitPaused.heading': 'エージェントアカウントは一時停止中です',
  'remitPaused.body':
    '新しいお客様の注文と送金手数料は、現在、同じ国の他の稼働中のエージェントに割り当てられています。',
  'remitPaused.resume':
    '保留中の注文が解決し、アカウントが再開されるまで続きます。ダッシュボードを開いて対応してください。',
  'remitAdmin.subject':
    '至急：送金注文 {reference} の判断が必要です - DavinTrade',
  'remitAdmin.heading': '至急の送金注文',
  'remitAdmin.body': '注文 **{reference}** は今すぐ管理者の判断が必要です。',
  'remitAdmin.open': '送金管理を開く',
};
