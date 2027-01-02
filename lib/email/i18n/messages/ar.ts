import type { EmailMessages } from './en-US';

/** Arabic (right-to-left). */
export const ar: EmailMessages = {
  'common.greeting': 'مرحبًا {name}،',
  'common.userFallback': 'المستخدم',
  'common.questions':
    'إذا كانت لديك أي أسئلة، فرُدّ على هذا البريد الإلكتروني أو تفضّل بزيارة مركز المساعدة.',
  'common.signature': 'فريق {app}',
  'common.needHelpContact': 'هل تحتاج إلى مساعدة؟ تواصل معنا على {email}',
  'common.needHelpReply':
    'هل تحتاج إلى مساعدة؟ رُدّ على هذا البريد الإلكتروني أو تواصل معنا على {email}',
  'common.securityAlertsNote':
    'وصلتك هذه الرسالة لأن تنبيهات الأمان مفعّلة في حسابك.',
  'common.manageNotifications': 'إدارة تفضيلات الإشعارات',

  'label.time': 'الوقت:',
  'label.location': 'الموقع:',
  'label.ipAddress': 'عنوان IP:',
  'label.device': 'الجهاز:',
  'label.browser': 'المتصفح:',
  'label.os': 'نظام التشغيل:',

  'value.unknown': 'غير معروف',
  'value.unknownLocation': 'موقع غير معروف',
  'value.device.desktop': 'حاسوب مكتبي',
  'value.device.mobile': 'هاتف محمول',
  'value.device.tablet': 'جهاز لوحي',

  'billing.perMonth': '{price}/شهريًا',
  'billing.perYear': '{price}/سنويًا',
  'billing.perThreeDays': '{price}/3 أيام',
  'billing.perFourMonths': '{price}/4 أشهر',

  'security.changePassword': 'غيّر كلمة المرور فورًا',
  'security.secureButton': 'تأمين حسابي',

  'freeTier.xauusd': 'XAUUSD (الذهب) على الإطارين M5 وM15',
  'freeTier.marketData': 'بيانات السوق الكاملة وطبقات المؤشرات',
  'freeTier.noAlerts': 'لا توجد تنبيهات أسعار (ميزة PRO)',

  'welcome.title': 'مرحبًا بك في DavinTrade',
  'welcome.heading': 'مرحبًا بك في DavinTrade يا {name}!',
  'welcome.body':
    'تم إنشاء حسابك بنجاح. أصبح بإمكانك الآن إعداد أول تنبيه سعري لك!',
  'welcome.getStarted': 'ابدأ من هنا:',
  'welcome.step1': 'افتح مخطط XAUUSD على الإطار M5 أو M15',
  'welcome.step2': 'استكشف طبقات القنوات والهيكل',
  'welcome.step3': 'خصّص تفضيلات الإشعارات الخاصة بك',
  'welcome.button': 'الانتقال إلى منصة العمل',
  'welcome.subject': 'مرحبًا بك في DavinTrade!',

  'affiliateWelcome.title': 'مرحبًا بك في برنامج الشراكة',
  'affiliateWelcome.heading': 'أصبحت شريكًا في برنامج الشراكة يا {name}!',
  'affiliateWelcome.body':
    'حساب الشراكة الخاص بك نشط. أنشأنا لك أول {count} من رموز الإحالة، وهي جاهزة الآن في لوحة التحكم.',
  'affiliateWelcome.button': 'الانتقال إلى لوحة تحكم الشراكة',
  'affiliateWelcome.footer':
    'تُرسل الأرباح عبر Wise بمجرد أن يتجاوز رصيدك الحد الأدنى الشهري. إذا كانت لديك أي أسئلة، فرُدّ على هذا البريد الإلكتروني أو تفضّل بزيارة مركز المساعدة.',
  'affiliateWelcome.subject': 'أصبحت شريكًا في برنامج الشراكة - DavinTrade',

  'verify.heading': 'تأكيد عنوان بريدك الإلكتروني',
  'verify.body':
    'مرحبًا {name}، انقر على الزر أدناه لتأكيد عنوان بريدك الإلكتروني وتفعيل حسابك.',
  'verify.button': 'تأكيد عنوان البريد الإلكتروني',
  'verify.ignore':
    'إذا لم تُنشئ حسابًا في DavinTrade، فيمكنك تجاهل هذه الرسالة بأمان.',
  'verify.expiry': 'ستنتهي صلاحية هذا الرابط خلال 24 ساعة.',
  'verify.subject': 'تأكيد بريدك الإلكتروني - DavinTrade',

  'reset.heading': 'إعادة تعيين كلمة المرور',
  'reset.body':
    'مرحبًا {name}، تلقّينا طلبًا لإعادة تعيين كلمة المرور الخاصة بك. انقر على الزر أدناه لإنشاء كلمة مرور جديدة.',
  'reset.button': 'إعادة تعيين كلمة المرور',
  'reset.ignore':
    'إذا لم تطلب إعادة تعيين كلمة المرور، فيمكنك تجاهل هذه الرسالة. ستبقى كلمة المرور كما هي.',
  'reset.expiry': 'ستنتهي صلاحية هذا الرابط خلال ساعة واحدة.',
  'reset.subject': 'إعادة تعيين كلمة المرور - DavinTrade',

  'newDevice.signedOut':
    'نتيجةً لتسجيل الدخول هذا، تم تسجيل الخروج من هذه الأجهزة: {devices}',
  'newDevice.heading': 'تم رصد تسجيل دخول من جهاز جديد',
  'newDevice.body':
    'مرحبًا {name}، رصدنا تسجيل دخول إلى حسابك في DavinTrade من جهاز جديد:',
  'newDevice.ifYou':
    '**إذا كنت أنت:** لا يلزم اتخاذ أي إجراء. يمكنك تجاهل هذه الرسالة بأمان.',
  'newDevice.ifNotYou':
    '**إذا لم تكن أنت:** فقد يكون شخص ما قد وصل إلى حسابك. نوصي بما يلي:',
  'newDevice.tip2': 'راجع جلساتك النشطة وسجّل الخروج من الأجهزة غير المعروفة',
  'newDevice.tip3': 'فعّل التحقق بخطوتين لمزيد من الأمان',
  'newDevice.subject': 'تنبيه أمني: تم رصد تسجيل دخول من جهاز جديد',

  'passwordChanged.heading': 'تم تغيير كلمة المرور بنجاح',
  'passwordChanged.body':
    'مرحبًا {name}، تم تغيير كلمة مرور حسابك في DavinTrade.',
  'passwordChanged.ifYou':
    '**إذا كنت أنت من أجرى هذا التغيير:** لا يلزم اتخاذ أي إجراء. حسابك آمن.',
  'passwordChanged.ifNotYou':
    '**إذا لم تكن أنت من أجرى هذا التغيير:** فقد يكون حسابك مُخترقًا. يُرجى:',
  'passwordChanged.tip1':
    'إعادة تعيين كلمة المرور فورًا باستخدام خيار «نسيت كلمة المرور؟»',
  'passwordChanged.tip2': 'مراجعة حسابك بحثًا عن أي تغييرات غير مصرّح بها',
  'passwordChanged.tip3':
    'التواصل مع فريق الدعم لدينا إذا كنت بحاجة إلى مساعدة',
  'passwordChanged.subject': 'تنبيه أمني: تم تغيير كلمة المرور',

  'twoFactorEnabled.heading': 'تم تفعيل التحقق بخطوتين',
  'twoFactorEnabled.body':
    'مرحبًا {name}، تم تفعيل التحقق بخطوتين بنجاح على حسابك في DavinTrade.',
  'twoFactorEnabled.remindersHeading': 'تذكيرات مهمة:',
  'twoFactorEnabled.reminder1': 'احتفظ برموز النسخ الاحتياطي في مكان آمن',
  'twoFactorEnabled.reminder2': 'ستحتاج إلى تطبيق المصادقة لتسجيل الدخول',
  'twoFactorEnabled.reminder3':
    'إذا فقدت الوصول إلى تطبيق المصادقة، فاستخدم أحد رموز النسخ الاحتياطي',
  'twoFactorEnabled.ifNotYou':
    '**إذا لم تكن أنت من فعّل التحقق بخطوتين:** فقد يكون حسابك مُخترقًا. يُرجى التواصل مع الدعم فورًا.',
  'twoFactorEnabled.button': 'إدارة إعدادات الأمان',
  'twoFactorEnabled.subject': 'تنبيه أمني: تم تفعيل التحقق بخطوتين',

  'twoFactorDisabled.heading': 'تم تعطيل التحقق بخطوتين',
  'twoFactorDisabled.body':
    'مرحبًا {name}، تم تعطيل التحقق بخطوتين على حسابك في DavinTrade.',
  'twoFactorDisabled.warning': 'أصبح حسابك أقل أمانًا من دون التحقق بخطوتين.',
  'twoFactorDisabled.ifYou':
    '**إذا كنت أنت من عطّله:** نوصي بإعادة تفعيله للحصول على أقصى درجات الأمان.',
  'twoFactorDisabled.ifNotYou':
    '**إذا لم تكن أنت من عطّله:** فقد يكون حسابك مُخترقًا. يُرجى:',
  'twoFactorDisabled.tip2': 'إعادة تفعيل التحقق بخطوتين',
  'twoFactorDisabled.tip3': 'مراجعة حسابك بحثًا عن أي تغييرات غير مصرّح بها',
  'twoFactorDisabled.subject': 'تنبيه أمني: تم تعطيل التحقق بخطوتين',

  'payoutDetails.heading': 'تم تغيير بيانات الدفع',
  'payoutDetails.body':
    'مرحبًا {name}، تمت إضافة بيانات دفع أو تغييرها في حساب الشريك الخاص بك في DavinTrade.',
  'payoutDetails.resellerBody':
    'مرحبًا {name}، تمت إضافة بيانات دفع أو تغييرها في حساب الموزّع الخاص بك في DavinTrade.',
  'payoutDetails.resellerDashboard': 'افتح لوحة تحكم الموزّع',
  'payoutDetails.holdLabel': 'المدفوعات معلّقة حتى:',
  'payoutDetails.hold':
    'لحمايتك، ستُعلَّق المدفوعات إلى هذه البيانات لمدة {hours} ساعة. أرباحك في أمان وستُدفع عند انتهاء التعليق.',
  'payoutDetails.ifYou':
    '**إذا كنت أنت من أجرى هذا التغيير:** فلا يلزمك أي إجراء.',
  'payoutDetails.ifNotYou':
    '**إذا لم تكن أنت من أجرى هذا التغيير:** فقد يكون حسابك مُخترقًا. يُرجى:',
  'payoutDetails.tip2': 'التواصل مع فريق الدعم لدينا قبل انتهاء التعليق',
  'payoutDetails.tip3': 'مراجعة حسابك بحثًا عن أي تغييرات غير مصرّح بها',
  'payoutDetails.subject': 'تنبيه أمني: تم تغيير بيانات الدفع الخاصة بك',

  'accountDeletion.heading': 'تأكيد حذف حسابك',
  'accountDeletion.body':
    'مرحبًا {name}، تلقّينا طلبًا لحذف حسابك في DavinTrade نهائيًا.',
  'accountDeletion.confirmIntro':
    '**للمتابعة،** أكّد الحذف باستخدام الزر أدناه. لا يمكن التراجع عن هذا الإجراء.',
  'accountDeletion.confirmButton': 'تأكيد حذف الحساب',
  'accountDeletion.cancelIntro':
    '**إذا غيّرت رأيك، أو لم تكن أنت من قدّم الطلب،** فألغِ الطلب بدلًا من ذلك:',
  'accountDeletion.cancelButton': 'إلغاء طلب الحذف',
  'accountDeletion.expiry':
    'تنتهي صلاحية هذه الروابط في {date}. يمكن لأي شخص يملك هذه الروابط اتخاذ إجراء بشأن طلبك، لذا يُرجى عدم إعادة توجيه هذه الرسالة.',
  'accountDeletion.subject': 'تأكيد حذف حسابك - DavinTrade',

  'subscription.heading': 'تم تأكيد الاشتراك!',
  'subscription.body': 'مرحبًا {name}، اشتراكك **{plan}** نشط الآن.',
  'subscription.planDetails': 'تفاصيل الخطة',
  'subscription.tier': 'المستوى:',
  'subscription.billing': 'الفوترة:',
  'subscription.trial':
    'تجربة مجانية: لن يتم خصم أي مبلغ من بطاقتك حتى تنتهي فترة التجربة.',
  'subscription.carried':
    'كان لديك أيام متبقية في خطتك السابقة أو فترتك التجريبية. تم الاحتفاظ بها، وتبدأ دفعتك الجديدة بعدها. **الأيام المُرحَّلة:** {days}. **تستمر باقتك PRO الآن حتى:** {date}.',
  'subscription.proHeading': 'ما تحصل عليه مع Pro:',
  'subscription.pro1': '**100 تنبيه سعري**',
  'subscription.pro2':
    '**تنبيهات خطوط محرك الرسم** - ارسم خطًا على المخطط ليصلك تنبيه عندما يلامسه السعر',
  'subscription.pro3':
    '**عرض متعدد الأطر الزمنية** - ضع هيكل M5 فوق مخططات M15',
  'subscription.pro4':
    '**رؤى حصرية لـ XAUUSD** - بيانات مؤشرات M5/M15 الكاملة (جميع الأعمدة الـ 79)',
  'subscription.freeHeading': 'تتضمن خطتك المجانية:',
  'subscription.free1': '**XAUUSD (الذهب)** - مخططات M5 وM15',
  'subscription.free2':
    '**بيانات المؤشرات الكاملة** - بيانات السوق نفسها المتاحة في Pro',
  'subscription.upgradeLead':
    '{link} للحصول على التنبيهات وتنبيهات الخطوط والعرض متعدد الأطر الزمنية!',
  'subscription.upgradeLink': 'الترقية إلى Pro',
  'subscription.subject': 'تم تأكيد اشتراك {plan}',

  'cancellation.heading': 'تم إلغاء الاشتراك',
  'cancellation.body': 'تم إلغاء اشتراكك في {app} PRO.',
  'cancellation.freeAccess': 'لديك الآن إمكانية الوصول إلى مستوى FREE:',
  'cancellation.changedMind': 'هل غيّرت رأيك؟',
  'cancellation.upgradeAgain':
    'يمكنك الترقية مجددًا في أي وقت لاستعادة الوصول إلى جميع ميزات PRO.',
  'cancellation.button': 'عرض التسعير',
  'cancellation.thanks': 'شكرًا لتجربتك PRO!',
  'cancellation.subject': 'تم إلغاء اشتراكك في PRO',

  'paymentFailed.heading': 'فشلت عملية الدفع',
  'paymentFailed.body': 'تعذّرت معالجة دفعتك لاشتراك {app} PRO ({amount}).',
  'paymentFailed.reason': '**السبب:** {reason}',
  'paymentFailed.action':
    '**يُرجى تحديث وسيلة الدفع خلال 3 أيام** للحفاظ على وصولك إلى PRO.',
  'paymentFailed.monthlyAtRisk':
    'حافظ على خطتك الشهرية: ادفع الفاتورة المستحقة أو حدّث بطاقتك. إذا أُلغيت الخطة، فقد لا تتمكن من العودة إلى الفوترة الشهرية.',
  'paymentFailed.button': 'تحديث وسيلة الدفع',
  'paymentFailed.downgrade':
    'إذا لم تُحَل المشكلة، فسيتم تحويل حسابك إلى مستوى FREE.',
  'paymentFailed.subject': 'فشلت عملية الدفع - مطلوب إجراء منك',

  'receipt.title': 'إيصال الدفع',
  'receipt.heading': 'تمت عملية الدفع بنجاح',
  'receipt.body': 'تمت عملية الدفع بنجاح!',
  'receipt.description': 'الوصف',
  'receipt.descriptionValue': '{app} PRO - شهريًا',
  'receipt.amount': 'المبلغ',
  'receipt.date': 'التاريخ',
  'receipt.nextBilling': 'تاريخ الفوترة التالي',
  'receipt.button': 'تنزيل الفاتورة',
  'receipt.thanks': 'شكرًا لكونك عضوًا في PRO!',
  'receipt.subject': 'إيصال الدفع - {app} PRO',

  'canceled.heading': 'تم إلغاء الاشتراك',
  'canceled.body': 'تم إلغاء اشتراكك **{plan}**.',
  'canceled.accessUntil': '**الوصول حتى:** {date}',
  'canceled.accessNote': 'ستحتفظ بإمكانية الوصول إلى {plan} حتى {date}.',
  'canceled.afterwards': 'بعد ذلك، سيعود حسابك إلى خطة **Free** التي تتضمن:',
  'canceled.reactivate': 'هل غيّرت رأيك؟ {link}',
  'canceled.reactivateLink': 'أعد تفعيل اشتراكك',
  'canceled.subject': 'تم إلغاء الاشتراك - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'تم استئناف الاشتراك',
  'resumed.body': 'سيستمر اشتراكك **{plan}**.',
  'resumed.nextBilling': '**تاريخ الفوترة التالي:** {date}',
  'resumed.note':
    'تم سحب طلب الإلغاء. ستحتفظ بإمكانية الوصول الكاملة إلى {plan} وسيتجدد اشتراكك تلقائيًا في {date}.',
  'resumed.manage': 'يمكنك مراجعة اشتراكك في أي وقت. {link}',
  'resumed.manageLink': 'افتح إعدادات الفوترة',
  'resumed.subject': 'سيستمر اشتراكك {plan} - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'تم التحويل إلى الفوترة السنوية',
  'upgraded.body': 'أصبح اشتراكك **{plan}** يُفوتر سنويًا.',
  'upgraded.charged': '**المبلغ المحصَّل اليوم:** {amount}',
  'upgraded.price': '**السعر السنوي:** {price}',
  'upgraded.nextBilling': '**تاريخ الفوترة التالي:** {date}',
  'upgraded.firstCharge': '**أول عملية دفع:** {date}',
  'upgraded.note':
    'مبلغ اليوم هو السعر السنوي مطروحًا منه رصيد الجزء غير المستخدم من فترتك الشهرية الحالية.',
  'upgraded.trialNote':
    'تجربتك المجانية مستمرة ولم يُحصَّل أي مبلغ اليوم. ستكون أول عملية دفع، بالسعر السنوي، في {date}.',
  'upgraded.subject': 'أصبحت الآن على الفوترة السنوية - DavinTrade',
  'switchScheduled.heading': 'تمت جدولة التحويل إلى الفوترة الشهرية',
  'switchScheduled.body':
    'سيتحول اشتراكك **{plan}** إلى الفوترة الشهرية في {date}.',
  'switchScheduled.date': '**تاريخ التحويل:** {date}',
  'switchScheduled.price': '**السعر الشهري بعد ذلك:** {price}',
  'switchScheduled.note':
    'تحتفظ بوصولك السنوي حتى {date}. لن يُحصَّل أو يُردّ أي مبلغ الآن، ولا يوجد رصيد عن السنة الحالية.',
  'switchScheduled.keep':
    'غيّرت رأيك؟ يمكنك الإبقاء على الفوترة السنوية قبل ذلك. {link}',
  'switchScheduled.subject':
    'تمت جدولة تحويلك إلى الفوترة الشهرية - DavinTrade',
  'planChange.manage': 'يمكنك مراجعة اشتراكك في أي وقت. {link}',
  'planChange.manageLink': 'افتح إعدادات الفوترة',

  'commission.heading': 'لقد ربحت عمولة!',
  'commission.body':
    'أخبار سارة! تم استخدام رمز الشراكة الخاص بك للتو وربحت عمولة.',
  'commission.codeUsed': 'الرمز المستخدم',
  'commission.earned': 'العمولة المكتسبة',
  'commission.total': 'إجمالي الأرباح',
  'commission.rate': '**نسبة العمولة:** {percent}٪ من إيرادات الاشتراك',
  'commission.button': 'عرض لوحة التحكم',
  'commission.subject': 'لقد ربحت عمولة! {amount} - {app}',
  'trialEnding.subject': 'تنتهي فترتك التجريبية المجانية في {date}',
  'trialEnding.heading': 'فترتك التجريبية المجانية على وشك الانتهاء',
  'trialEnding.body': 'تنتهي فترة تجربة PRO المجانية في {date}.',
  'trialEnding.pay':
    'للاحتفاظ بخطة PRO، ادفع بتحويل مصرفي أو عبر PromptPay قبل ذلك الوقت. تعرض صفحة الدفع المبلغ الحالي.',
  'trialEnding.bonus':
    'إذا حوّلت المبلغ قبل انتهاء الفترة التجريبية، تحصل على شهر إضافي مجانًا.',
  'trialEnding.notice':
    'تنتهي فترة تجربة PRO المجانية في {date}. ادفع بتحويل مصرفي أو عبر PromptPay قبل ذلك للاحتفاظ بخطة PRO.',
  'renewal.subject': 'ينتهي وصولك إلى PRO في {date}',
  'renewal.heading': 'حان وقت تجديد وصولك إلى PRO',
  'renewal.body':
    'ينتهي وصولك المدفوع مقدمًا إلى PRO في {date}. ولا يتجدد تلقائيًا.',
  'renewal.pay':
    'للمتابعة، ادفع بتحويل مصرفي أو عبر PromptPay. تبدأ الفترة الجديدة عند انتهاء الحالية، لذا لن تخسر أي يوم بالدفع المبكر.',
  'renewal.notice':
    'ينتهي وصولك إلى PRO في {date}. جدّد بتحويل مصرفي أو عبر PromptPay؛ لن تخسر أي يوم بالدفع المبكر.',
  'reminder.otherwise':
    'إذا لم تفعل شيئًا، يعود حسابك إلى خطة FREE. ولن يُخصم منك أي مبلغ.',
  'reminder.payLink': 'افتح صفحة الدفع',
  'resellerRedeemed.subject': 'باقة PRO الخاصة بك مفعّلة - DavinTrade',
  'resellerRedeemed.heading': 'تم تفعيل باقة PRO',
  'resellerRedeemed.body':
    'تم استرداد الرمز الخاص بك وإضافة **{days} يومًا** من PRO إلى حسابك.',
  'resellerRedeemed.expires': '**باقة PRO مفعّلة حتى:** {expiresAt}',
  'resellerRedeemed.manageLink': 'افتح إعدادات الفوترة',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'للاستمرار مع PRO، استرد باقة PRO من الموزّع الخاص بك أو اختر خطة.',
  'sample.redeemLink': 'استرداد رمز باقة PRO',
  'sample.plansLink': 'عرض الخطط',
  'sampleStarted.subject': 'بدأت عينة PRO المجانية',
  'sampleStarted.heading': 'مرحبًا بك في PRO',
  'sampleStarted.body':
    'عينة PRO المجانية مفعّلة الآن. **أيام PRO المجانية:** {days}.',
  'sampleStarted.expires': '**ينتهي وصولك المجاني إلى PRO في:** {date}',
  'sampleEnding.subject': 'تنتهي عينة PRO المجانية في {date}',
  'sampleEnding.heading': 'عينة PRO المجانية على وشك الانتهاء',
  'sampleEnding.body': 'تنتهي عينة PRO المجانية في {date}.',
  'sampleEnding.notice':
    'تنتهي عينة PRO المجانية في {date}. استرد باقة PRO من الموزّع الخاص بك أو اختر خطة.',
  'resellerWaiting.subject':
    'هناك عميل ينتظر الرمز {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'هناك عميل ينتظر',
  'resellerWaiting.body':
    'سجّل أحد العملاء رمزك **{sequenceLabel}** وهو ينتظر. يتم تفعيله بعد أن تؤكّد DavinTrade دفعتك.',
  'claimClosed.subject': 'لم يعد من الممكن تفعيل رمزك - DavinTrade',
  'claimClosed.heading': 'الرمز لم يعد متاحًا',
  'claimClosed.body':
    'أُلغي الرمز المنتهي بـ **{codeLast4}** من الموزّع **{partnerHandle}** أو انتهت صلاحيته قبل تفعيله. لا تدفع ثمنه مرة أخرى. اطلب من الموزّع رمزًا بديلًا أو استرداد المبلغ.',
  'claimClosed.redeem': 'استخدم رمزًا آخر',
  'claimClosed.directory': 'ابحث عن هذا الموزّع في دليل الموزّعين',
  'codeReported.subject': 'أبلغ أحد المشترين عن رمز - DavinTrade',
  'codeReported.heading': 'بلاغ جديد عن رمز',
  'codeReported.body': 'السبب: **{kind}**. اسم الموزّع: **{handle}**.',
  'codeReported.open': 'فتح البلاغات عن الرموز',
  'adminQueue.subject': 'هناك دفعات من الموزّعين بانتظارك - DavinTrade',
  'adminQueue.heading': 'بانتظار مراجعتك',
  'adminQueue.body':
    'دفعات بحاجة إلى التحقق: **{pendingPayments}**. مشترون بانتظار التفعيل: **{waitingBuyers}**.',
  'adminQueue.open': 'فتح قائمة التفعيل',
  'codeAppealFiled.subject': 'اعترض مشترٍ بشأن رمز موزع - DavinTrade',
  'codeAppealFiled.heading': 'اعتراض جديد',
  'codeAppealFiled.body':
    'يوجد مشترٍ في انتظار قرارك. اسم الموزع: **{handle}**.',
  'codeAppealFiled.open': 'فتح الاعتراضات',
  'codeAppealGranted.subject': 'قُبل اعتراضك - DavinTrade',
  'codeAppealGranted.heading': 'قُبل اعتراضك',
  'codeAppealGranted.body':
    'أصدرت لك DavinTrade رمزًا لمدة **{days}** يومًا من PRO. تجده في صفحة الاستبدال: أدخله هناك لتفعيله.',
  'codeAppealRejected.subject': 'ردّنا على اعتراضك - DavinTrade',
  'codeAppealRejected.heading': 'ردّنا على اعتراضك',
  'codeAppealRejected.body':
    'تعذّر علينا قبول اعتراضك. السبب موضّح في صفحة الاستبدال.',
  'codeAppeal.redeem': 'فتح صفحة الاستبدال',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'تم إيقاف حسابك - DavinTrade',
  'suspension.heading': 'تم إيقاف حسابك',
  'suspension.body':
    'أوقفنا هذا الحساب بسبب نشاط قد يخالف شروطنا أو يعرّض الخدمة للخطر.',
  'suspension.review': 'يمكنك طلب إعادة النظر: سجّل الدخول من الصفحة أدناه.',
  'caseMail.signIn': 'تسجيل الدخول',
  'caseMail.reference': 'الرقم المرجعي: {ref}',
  'appealReceived.subject': 'تلقّينا اعتراضك - DavinTrade',
  'appealReceived.heading': 'تلقّينا اعتراضك',
  'appealReceived.body':
    'سيراجعه أحد أعضاء فريقنا. نسعى إلى إنجاز ذلك خلال 3 أيام.',
  'appealKept.subject': 'راجعنا اعتراضك - DavinTrade',
  'appealKept.heading': 'راجعنا اعتراضك',
  'appealKept.body':
    'يظل الإيقاف ساريًا. إذا كانت لديك أسئلة، فراسلنا على {email} واذكر {ref}.',
  'accessRestored.subject': 'تمت استعادة وصولك - DavinTrade',
  'accessRestored.heading': 'تمت استعادة وصولك',
  'accessRestored.body':
    'راجعنا حسابك واستعدنا الوصول إليه. يرجى تسجيل الدخول مرة أخرى.',
  'accountClosed.subject': 'تم إغلاق حسابك - DavinTrade',
  'accountClosed.heading': 'تم إغلاق حسابك',
  'accountClosed.body':
    'بعد المراجعة، أغلقنا هذا الحساب نهائيًا. إذا كنت تعتقد أن هناك خطأ، فراسلنا على {email} واذكر {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject': 'باقة PRO لمدة {days} يومًا مفعّلة - DavinTrade',
  'remitConfirmed.heading': 'تم تأكيد الدفع',
  'remitConfirmed.body':
    'أكّدنا دفعتك للطلب **{reference}**. باقة PRO لمدة **{days}** يومًا مفعّلة الآن.',
  'remitConfirmed.price': '**سعر الباقة:** {price}',
  'remitConfirmed.expires': '**وصولك إلى PRO مفعّل حتى:** {date}',
  'remitRenewal.subject': 'تنتهي باقة PRO الخاصة بك في {date}',
  'remitRenewal.heading': 'حان وقت تجديد باقة PRO',
  'remitRenewal.body':
    'تنتهي باقة PRO الخاصة بك في {date}. ولا تتجدد تلقائيًا.',
  'remitRenewal.price':
    'سعر باقة جديدة لمدة {days} يومًا حاليًا هو {price}. إذا جدّدت قبل انتهائها، تُضاف الأيام الجديدة بعد أيامك الحالية.',
  'remitRenewal.button': 'جدّد باقتك',
  'remitProvisional.subject': 'باقة PRO مفعّلة ريثما نُكمل التحقق - DavinTrade',
  'remitProvisional.heading': 'باقة PRO مفعّلة مؤقتًا',
  'remitProvisional.body':
    'باقة PRO الخاصة بالطلب **{reference}** مفعّلة، وما زلنا نُكمل التحقق من دفعتك.',
  'remitProvisional.limits':
    'حتى {date}، تكون بعض الميزات الكثيفة محدودة، مثل طلبات الذكاء الاصطناعي وربط أجهزة إضافية والتصدير المجمّع.',
  'remitProvisional.noRepay':
    'لا داعي للدفع مرة أخرى. يُرجى الاحتفاظ بإيصال الدفع.',
  'remitRevoked.subject': 'تم سحب باقة PRO الخاصة بك - DavinTrade',
  'remitRevoked.heading': 'تم سحب باقة PRO',
  'remitRevoked.body':
    'راجعنا الطلب **{reference}** ولم نتمكن من تأكيد وصول الدفعة. أُزيلت أيام PRO الخاصة بهذا الطلب.',
  'remitRevoked.contact':
    'إذا كنت تعتقد أن هناك خطأ، فراسلنا على {email} واذكر {reference}.',
  'remitAgent.open': 'افتح لوحة تحكم الوكيل',
  'remitNewProof.subject': 'دفعة جديدة للتحقق: {reference} - DavinTrade',
  'remitNewProof.heading': 'دفعة جديدة للتحقق',
  'remitNewProof.body': 'رفع أحد العملاء إثبات دفع للطلب **{reference}**.',
  'remitNewProof.action':
    'تحقق من تطبيق البنك، ثم أكّد الاستلام قبل **{deadline}**. إذا كان البنك لا يزال يعالج المبلغ، فعلّم الطلب على أنه قيد التسوية (Pending Clearing).',
  'remitNewProof.queue':
    'التأكيد في الوقت المحدد يُبقي طلبات العملاء الجديدة تصلك.',
  'remitSlaReminder.subject': 'تذكير: الطلب {reference} بانتظارك - DavinTrade',
  'remitSlaReminder.heading': 'هناك طلب بانتظارك',
  'remitSlaReminder.body':
    'الطلب **{reference}** لا يزال بانتظارك. تحقق من تطبيق البنك وأكّد الاستلام قبل **{deadline}** ليبقى دورك في قائمة الانتظار فعّالًا.',
  'remitSlaFinal.subject': 'تحذير أخير: أكّد الطلب {reference} - DavinTrade',
  'remitSlaFinal.heading': 'تحذير أخير',
  'remitSlaFinal.body':
    'إذا لم تؤكّد استلام الطلب **{reference}** قبل **{deadline}**، أو لم تعلّمه قيد التسوية (Pending Clearing) للتحويلات البنكية البطيئة، فسيتم إيقاف حسابك تلقائيًا.',
  'remitSlaFinal.loss':
    'وعندها ستذهب طلبات العملاء القادمة ورسوم التحويل الخاصة بها إلى وكلاء نشطين آخرين في بلدك.',
  'remitPaused.subject': 'تم إيقاف حساب الوكيل مؤقتًا - DavinTrade',
  'remitPaused.heading': 'حساب الوكيل متوقف مؤقتًا',
  'remitPaused.body':
    'طلبات العملاء الجديدة ورسوم التحويل الخاصة بها تذهب الآن إلى وكلاء نشطين آخرين في بلدك.',
  'remitPaused.resume':
    'يستمر ذلك حتى تُحلّ طلباتك المعلّقة ويُستأنف حسابك. افتح لوحة التحكم للرد عليها.',
  'remitAdmin.subject':
    'عاجل: طلب التحويل {reference} يحتاج إلى قرار - DavinTrade',
  'remitAdmin.heading': 'طلب تحويل عاجل',
  'remitAdmin.body': 'الطلب **{reference}** يحتاج الآن إلى قرار من المشرف.',
  'remitAdmin.open': 'افتح إدارة التحويلات',
};
