import type { EmailMessages } from './en-US';

export const th: EmailMessages = {
  'common.greeting': 'สวัสดี {name}',
  'common.userFallback': 'ผู้ใช้',
  'common.questions':
    'หากมีคำถาม โปรดตอบกลับอีเมลนี้หรือไปที่ศูนย์ช่วยเหลือของเรา',
  'common.signature': 'ทีมงาน {app}',
  'common.needHelpContact': 'ต้องการความช่วยเหลือ? ติดต่อเราได้ที่ {email}',
  'common.needHelpReply':
    'ต้องการความช่วยเหลือ? ตอบกลับอีเมลนี้หรือติดต่อเราได้ที่ {email}',
  'common.securityAlertsNote':
    'คุณได้รับอีเมลนี้เนื่องจากเปิดใช้งานการแจ้งเตือนความปลอดภัยไว้',
  'common.manageNotifications': 'จัดการการตั้งค่าการแจ้งเตือน',

  'label.time': 'เวลา:',
  'label.location': 'ตำแหน่ง:',
  'label.ipAddress': 'ที่อยู่ IP:',
  'label.device': 'อุปกรณ์:',
  'label.browser': 'เบราว์เซอร์:',
  'label.os': 'ระบบปฏิบัติการ:',

  'value.unknown': 'ไม่ทราบ',
  'value.unknownLocation': 'ไม่ทราบตำแหน่ง',
  'value.device.desktop': 'คอมพิวเตอร์ตั้งโต๊ะ',
  'value.device.mobile': 'มือถือ',
  'value.device.tablet': 'แท็บเล็ต',

  'billing.perMonth': '{price}/เดือน',
  'billing.perYear': '{price}/ปี',
  'billing.perThreeDays': '{price}/3 วัน',
  'billing.perFourMonths': '{price}/4 เดือน',

  'security.changePassword': 'เปลี่ยนรหัสผ่านของคุณทันที',
  'security.secureButton': 'รักษาความปลอดภัยบัญชีของฉัน',

  'freeTier.xauusd': 'XAUUSD (ทองคำ) บน M5 และ M15',
  'freeTier.marketData': 'ข้อมูลตลาดครบถ้วนและโอเวอร์เลย์อินดิเคเตอร์',
  'freeTier.noAlerts': 'ไม่มีการแจ้งเตือนราคา (ฟีเจอร์ PRO)',

  'welcome.title': 'ยินดีต้อนรับสู่ DavinTrade',
  'welcome.heading': 'ยินดีต้อนรับสู่ DavinTrade, {name}!',
  'welcome.body':
    'สร้างบัญชีของคุณเรียบร้อยแล้ว ตอนนี้คุณพร้อมตั้งค่าการแจ้งเตือนราคาแรกของคุณแล้ว!',
  'welcome.getStarted': 'เริ่มต้นใช้งาน:',
  'welcome.step1': 'เปิดกราฟ XAUUSD บน M5 หรือ M15',
  'welcome.step2': 'สำรวจโอเวอร์เลย์ของแชนเนลและโครงสร้างราคา',
  'welcome.step3': 'ปรับแต่งการตั้งค่าการแจ้งเตือนของคุณ',
  'welcome.button': 'ไปยังเวิร์กเบนช์',
  'welcome.subject': 'ยินดีต้อนรับสู่ DavinTrade!',

  'affiliateWelcome.title': 'ยินดีต้อนรับสู่โปรแกรมพันธมิตร',
  'affiliateWelcome.heading': 'คุณเป็นพาร์ตเนอร์พันธมิตรแล้ว, {name}!',
  'affiliateWelcome.body':
    'บัญชีพันธมิตรของคุณเปิดใช้งานแล้ว เราสร้างรหัสแนะนำชุดแรกของคุณจำนวน {count} รหัส ซึ่งพร้อมใช้งานในแดชบอร์ดของคุณแล้ว',
  'affiliateWelcome.button': 'ไปที่แดชบอร์ดพันธมิตร',
  'affiliateWelcome.footer':
    'เราจะโอนเงินผ่าน Wise เมื่อยอดคงเหลือของคุณเกินขั้นต่ำรายเดือน หากมีคำถาม โปรดตอบกลับอีเมลนี้หรือไปที่ศูนย์ช่วยเหลือของเรา',
  'affiliateWelcome.subject': 'คุณเป็นพาร์ตเนอร์พันธมิตรแล้ว - DavinTrade',

  'verify.heading': 'ยืนยันที่อยู่อีเมลของคุณ',
  'verify.body':
    'สวัสดี {name} โปรดคลิกปุ่มด้านล่างเพื่อยืนยันที่อยู่อีเมลและเปิดใช้งานบัญชีของคุณ',
  'verify.button': 'ยืนยันที่อยู่อีเมล',
  'verify.ignore':
    'หากคุณไม่ได้สร้างบัญชี DavinTrade คุณสามารถละเว้นอีเมลนี้ได้',
  'verify.expiry': 'ลิงก์นี้จะหมดอายุใน 24 ชั่วโมง',
  'verify.subject': 'ยืนยันอีเมลของคุณ - DavinTrade',

  'reset.heading': 'รีเซ็ตรหัสผ่านของคุณ',
  'reset.body':
    'สวัสดี {name} เราได้รับคำขอรีเซ็ตรหัสผ่านของคุณ คลิกปุ่มด้านล่างเพื่อสร้างรหัสผ่านใหม่',
  'reset.button': 'รีเซ็ตรหัสผ่าน',
  'reset.ignore':
    'หากคุณไม่ได้ขอรีเซ็ตรหัสผ่าน คุณสามารถละเว้นอีเมลนี้ได้ รหัสผ่านของคุณจะไม่เปลี่ยนแปลง',
  'reset.expiry': 'ลิงก์นี้จะหมดอายุใน 1 ชั่วโมง',
  'reset.subject': 'รีเซ็ตรหัสผ่านของคุณ - DavinTrade',

  'newDevice.signedOut':
    'จากการเข้าสู่ระบบครั้งนี้ เราได้ออกจากระบบอุปกรณ์เหล่านี้: {devices}',
  'newDevice.heading': 'ตรวจพบการเข้าสู่ระบบจากอุปกรณ์ใหม่',
  'newDevice.body':
    'สวัสดี {name} เราตรวจพบการเข้าสู่ระบบบัญชี DavinTrade ของคุณจากอุปกรณ์ใหม่:',
  'newDevice.ifYou':
    '**หากเป็นคุณ:** ไม่ต้องดำเนินการใด ๆ คุณสามารถละเว้นอีเมลนี้ได้',
  'newDevice.ifNotYou':
    '**หากไม่ใช่คุณ:** อาจมีผู้อื่นเข้าถึงบัญชีของคุณได้ เราขอแนะนำให้:',
  'newDevice.tip2':
    'ตรวจสอบเซสชันที่ใช้งานอยู่ และออกจากระบบอุปกรณ์ที่ไม่รู้จัก',
  'newDevice.tip3': 'เปิดใช้งานการยืนยันตัวตนสองขั้นตอนเพื่อเพิ่มความปลอดภัย',
  'newDevice.subject':
    'การแจ้งเตือนความปลอดภัย: ตรวจพบการเข้าสู่ระบบจากอุปกรณ์ใหม่',

  'passwordChanged.heading': 'เปลี่ยนรหัสผ่านสำเร็จ',
  'passwordChanged.body':
    'สวัสดี {name} รหัสผ่านบัญชี DavinTrade ของคุณถูกเปลี่ยนแล้ว',
  'passwordChanged.ifYou':
    '**หากคุณเป็นผู้เปลี่ยนเอง:** ไม่ต้องดำเนินการใด ๆ บัญชีของคุณปลอดภัย',
  'passwordChanged.ifNotYou':
    '**หากคุณไม่ได้เป็นผู้เปลี่ยน:** บัญชีของคุณอาจถูกบุกรุก โปรด:',
  'passwordChanged.tip1': 'รีเซ็ตรหัสผ่านทันทีด้วยฟีเจอร์ "ลืมรหัสผ่าน?"',
  'passwordChanged.tip2':
    'ตรวจสอบบัญชีของคุณว่ามีการเปลี่ยนแปลงที่ไม่ได้รับอนุญาตหรือไม่',
  'passwordChanged.tip3': 'ติดต่อทีมสนับสนุนของเราหากต้องการความช่วยเหลือ',
  'passwordChanged.subject': 'การแจ้งเตือนความปลอดภัย: เปลี่ยนรหัสผ่านแล้ว',

  'twoFactorEnabled.heading': 'เปิดใช้งานการยืนยันตัวตนสองขั้นตอนแล้ว',
  'twoFactorEnabled.body':
    'สวัสดี {name} เปิดใช้งานการยืนยันตัวตนสองขั้นตอนในบัญชี DavinTrade ของคุณเรียบร้อยแล้ว',
  'twoFactorEnabled.remindersHeading': 'ข้อควรจำที่สำคัญ:',
  'twoFactorEnabled.reminder1': 'เก็บรหัสสำรองของคุณไว้ในที่ปลอดภัย',
  'twoFactorEnabled.reminder2': 'คุณจะต้องใช้แอปยืนยันตัวตนเพื่อเข้าสู่ระบบ',
  'twoFactorEnabled.reminder3':
    'หากคุณเข้าถึงแอปยืนยันตัวตนไม่ได้ ให้ใช้รหัสสำรอง',
  'twoFactorEnabled.ifNotYou':
    '**หากคุณไม่ได้เปิดใช้งานการยืนยันตัวตนสองขั้นตอน:** บัญชีของคุณอาจถูกบุกรุก โปรดติดต่อฝ่ายสนับสนุนทันที',
  'twoFactorEnabled.button': 'จัดการการตั้งค่าความปลอดภัย',
  'twoFactorEnabled.subject':
    'การแจ้งเตือนความปลอดภัย: เปิดใช้งานการยืนยันตัวตนสองขั้นตอนแล้ว',

  'twoFactorDisabled.heading': 'ปิดการยืนยันตัวตนสองขั้นตอนแล้ว',
  'twoFactorDisabled.body':
    'สวัสดี {name} การยืนยันตัวตนสองขั้นตอนในบัญชี DavinTrade ของคุณถูกปิดแล้ว',
  'twoFactorDisabled.warning':
    'บัญชีของคุณมีความปลอดภัยลดลงเมื่อไม่มีการยืนยันตัวตนสองขั้นตอน',
  'twoFactorDisabled.ifYou':
    '**หากคุณเป็นผู้ปิดเอง:** เราขอแนะนำให้เปิดใช้งานอีกครั้งเพื่อความปลอดภัยสูงสุด',
  'twoFactorDisabled.ifNotYou':
    '**หากคุณไม่ได้เป็นผู้ปิด:** บัญชีของคุณอาจถูกบุกรุก โปรด:',
  'twoFactorDisabled.tip2': 'เปิดใช้งานการยืนยันตัวตนสองขั้นตอนอีกครั้ง',
  'twoFactorDisabled.tip3':
    'ตรวจสอบบัญชีของคุณว่ามีการเปลี่ยนแปลงที่ไม่ได้รับอนุญาตหรือไม่',
  'twoFactorDisabled.subject':
    'การแจ้งเตือนความปลอดภัย: ปิดการยืนยันตัวตนสองขั้นตอนแล้ว',

  'payoutDetails.heading': 'มีการเปลี่ยนแปลงรายละเอียดการรับเงิน',
  'payoutDetails.body':
    'สวัสดี {name} มีการเพิ่มหรือเปลี่ยนแปลงรายละเอียดการรับเงินในบัญชีพาร์ตเนอร์ DavinTrade ของคุณ',
  'payoutDetails.resellerBody':
    'สวัสดี {name} มีการเพิ่มหรือเปลี่ยนแปลงรายละเอียดการรับเงินในบัญชีตัวแทนจำหน่าย DavinTrade ของคุณ',
  'payoutDetails.resellerDashboard': 'เปิดแดชบอร์ดตัวแทนจำหน่าย',
  'payoutDetails.holdLabel': 'ระงับการจ่ายเงินจนถึง:',
  'payoutDetails.hold':
    'เพื่อความปลอดภัยของคุณ การจ่ายเงินไปยังรายละเอียดเหล่านี้จะถูกระงับเป็นเวลา {hours} ชั่วโมง รายได้ของคุณปลอดภัยและจะได้รับการจ่ายเมื่อสิ้นสุดการระงับ',
  'payoutDetails.ifYou': '**หากคุณเป็นผู้เปลี่ยนแปลง:** ไม่ต้องดำเนินการใดๆ',
  'payoutDetails.ifNotYou':
    '**หากคุณไม่ได้เป็นผู้เปลี่ยนแปลง:** บัญชีของคุณอาจถูกบุกรุก โปรด:',
  'payoutDetails.tip2': 'ติดต่อทีมสนับสนุนของเราก่อนที่การระงับจะสิ้นสุด',
  'payoutDetails.tip3':
    'ตรวจสอบบัญชีของคุณว่ามีการเปลี่ยนแปลงที่ไม่ได้รับอนุญาตหรือไม่',
  'payoutDetails.subject':
    'การแจ้งเตือนความปลอดภัย: รายละเอียดการรับเงินของคุณถูกเปลี่ยนแปลง',

  'accountDeletion.heading': 'ยืนยันการลบบัญชีของคุณ',
  'accountDeletion.body':
    'สวัสดี {name} เราได้รับคำขอลบบัญชี DavinTrade ของคุณอย่างถาวร',
  'accountDeletion.confirmIntro':
    '**หากต้องการดำเนินการต่อ** โปรดยืนยันการลบด้วยปุ่มด้านล่าง การดำเนินการนี้ไม่สามารถย้อนกลับได้',
  'accountDeletion.confirmButton': 'ยืนยันการลบบัญชี',
  'accountDeletion.cancelIntro':
    '**หากคุณเปลี่ยนใจ หรือไม่ใช่คุณที่ส่งคำขอนี้** ให้ยกเลิกคำขอแทน:',
  'accountDeletion.cancelButton': 'ยกเลิกคำขอลบบัญชี',
  'accountDeletion.expiry':
    'ลิงก์เหล่านี้จะหมดอายุเมื่อ {date} ผู้ที่มีลิงก์เหล่านี้สามารถดำเนินการกับคำขอของคุณได้ โปรดอย่าส่งต่ออีเมลนี้',
  'accountDeletion.subject': 'ยืนยันการลบบัญชีของคุณ - DavinTrade',

  'subscription.heading': 'ยืนยันการสมัครสมาชิกแล้ว!',
  'subscription.body':
    'สวัสดี {name} การสมัครสมาชิก **{plan}** ของคุณเปิดใช้งานแล้ว',
  'subscription.planDetails': 'รายละเอียดแพ็กเกจ',
  'subscription.tier': 'ระดับ:',
  'subscription.billing': 'การเรียกเก็บเงิน:',
  'subscription.trial':
    'ทดลองใช้ฟรี: จะไม่มีการเรียกเก็บเงินจากบัตรของคุณจนกว่าช่วงทดลองใช้จะสิ้นสุด',
  'subscription.carried':
    'คุณยังมีวันเหลืออยู่ในแพ็กเกจหรือช่วงทดลองก่อนหน้า วันเหล่านั้นยังอยู่ครบ: การชำระเงินครั้งใหม่ของคุณจะเริ่มนับต่อจากนั้น **จำนวนวันที่ยกยอดมา:** {days} **PRO ของคุณใช้งานได้ถึง:** {date}',
  'subscription.proHeading': 'สิ่งที่คุณจะได้รับกับ Pro:',
  'subscription.pro1': '**การแจ้งเตือนราคา 100 รายการ**',
  'subscription.pro2':
    '**การแจ้งเตือนเส้นจากเครื่องมือวาด** - ลากเส้นบนกราฟ แล้วรับการแจ้งเตือนเมื่อราคาแตะเส้น',
  'subscription.pro3':
    '**การแสดงผลหลายไทม์เฟรม** - ซ้อนโครงสร้าง M5 บนกราฟ M15',
  'subscription.pro4':
    '**ข้อมูลเชิงลึก XAUUSD เฉพาะสมาชิก** - ข้อมูลอินดิเคเตอร์ M5/M15 ครบถ้วน (ทั้ง 79 คอลัมน์)',
  'subscription.freeHeading': 'แพ็กเกจฟรีของคุณประกอบด้วย:',
  'subscription.free1': '**XAUUSD (ทองคำ)** - กราฟ M5 และ M15',
  'subscription.free2':
    '**ข้อมูลอินดิเคเตอร์ครบถ้วน** - ข้อมูลตลาดเดียวกับ Pro',
  'subscription.upgradeLead':
    '{link} เพื่อรับการแจ้งเตือน การแจ้งเตือนเส้น และมุมมองหลายไทม์เฟรม!',
  'subscription.upgradeLink': 'อัปเกรดเป็น Pro',
  'subscription.subject': 'ยืนยันการสมัครสมาชิก {plan} แล้ว',

  'cancellation.heading': 'ยกเลิกการสมัครสมาชิกแล้ว',
  'cancellation.body': 'การสมัครสมาชิก PRO ของ {app} ของคุณถูกยกเลิกแล้ว',
  'cancellation.freeAccess': 'ตอนนี้คุณใช้งานระดับ FREE ได้:',
  'cancellation.changedMind': 'เปลี่ยนใจหรือไม่?',
  'cancellation.upgradeAgain':
    'คุณสามารถอัปเกรดอีกครั้งได้ทุกเมื่อเพื่อกลับมาใช้ฟีเจอร์ PRO ทั้งหมด',
  'cancellation.button': 'ดูราคา',
  'cancellation.thanks': 'ขอบคุณที่ลองใช้ PRO!',
  'cancellation.subject': 'การสมัครสมาชิก PRO ของคุณถูกยกเลิกแล้ว',

  'paymentFailed.heading': 'การชำระเงินไม่สำเร็จ',
  'paymentFailed.body':
    'เราไม่สามารถดำเนินการชำระเงินของคุณสำหรับ {app} PRO ({amount}) ได้',
  'paymentFailed.reason': '**สาเหตุ:** {reason}',
  'paymentFailed.action':
    '**โปรดอัปเดตวิธีการชำระเงินภายใน 3 วัน** เพื่อรักษาสิทธิ์ PRO ของคุณ',
  'paymentFailed.monthlyAtRisk':
    'รักษาแผนรายเดือนของคุณไว้: กรุณาชำระใบแจ้งหนี้ที่ค้างอยู่ หรืออัปเดตบัตร หากแผนถูกยกเลิก คุณอาจจะกลับมาใช้แผนตัดเงินรายเดือนไม่ได้อีก',
  'paymentFailed.button': 'อัปเดตวิธีการชำระเงิน',
  'paymentFailed.downgrade':
    'หากไม่ได้รับการแก้ไข บัญชีของคุณจะถูกปรับเป็นระดับ FREE',
  'paymentFailed.subject': 'การชำระเงินไม่สำเร็จ - ต้องดำเนินการ',

  'receipt.title': 'ใบเสร็จการชำระเงิน',
  'receipt.heading': 'ชำระเงินสำเร็จ',
  'receipt.body': 'การชำระเงินของคุณสำเร็จแล้ว!',
  'receipt.description': 'รายละเอียด',
  'receipt.descriptionValue': '{app} PRO - รายเดือน',
  'receipt.amount': 'จำนวนเงิน',
  'receipt.date': 'วันที่',
  'receipt.nextBilling': 'วันเรียกเก็บเงินครั้งถัดไป',
  'receipt.button': 'ดาวน์โหลดใบแจ้งหนี้',
  'receipt.thanks': 'ขอบคุณที่เป็นสมาชิก PRO!',
  'receipt.subject': 'ใบเสร็จการชำระเงิน - {app} PRO',

  'canceled.heading': 'ยกเลิกการสมัครสมาชิกแล้ว',
  'canceled.body': 'การสมัครสมาชิก **{plan}** ของคุณถูกยกเลิกแล้ว',
  'canceled.accessUntil': '**ใช้งานได้ถึง:** {date}',
  'canceled.accessNote': 'คุณจะยังใช้งาน {plan} ได้จนถึง {date}',
  'canceled.afterwards':
    'หลังจากนั้น บัญชีของคุณจะกลับไปเป็นแพ็กเกจ **Free** ซึ่งประกอบด้วย:',
  'canceled.reactivate': 'เปลี่ยนใจหรือไม่? {link}',
  'canceled.reactivateLink': 'เปิดใช้งานการสมัครสมาชิกอีกครั้ง',
  'canceled.subject': 'ยกเลิกการสมัครสมาชิกแล้ว - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'เปิดใช้งานการสมัครสมาชิกต่อแล้ว',
  'resumed.body': 'การสมัครสมาชิก **{plan}** ของคุณจะดำเนินต่อไป',
  'resumed.nextBilling': '**วันเรียกเก็บเงินครั้งถัดไป:** {date}',
  'resumed.note':
    'คำขอยกเลิกของคุณถูกเพิกถอนแล้ว คุณยังใช้งาน {plan} ได้เต็มรูปแบบ และการสมัครสมาชิกจะต่ออายุอัตโนมัติในวันที่ {date}',
  'resumed.manage': 'คุณสามารถตรวจสอบการสมัครสมาชิกของคุณได้ทุกเมื่อ {link}',
  'resumed.manageLink': 'เปิดการตั้งค่าการเรียกเก็บเงิน',
  'resumed.subject': 'การสมัครสมาชิก {plan} ของคุณจะดำเนินต่อไป - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'เปลี่ยนเป็นการเรียกเก็บเงินรายปีแล้ว',
  'upgraded.body':
    'การสมัครสมาชิก **{plan}** ของคุณจะเรียกเก็บเงินเป็นรายปีตั้งแต่ตอนนี้',
  'upgraded.charged': '**ยอดที่เรียกเก็บวันนี้:** {amount}',
  'upgraded.price': '**ราคารายปี:** {price}',
  'upgraded.nextBilling': '**วันเรียกเก็บเงินครั้งถัดไป:** {date}',
  'upgraded.firstCharge': '**การเรียกเก็บเงินครั้งแรก:** {date}',
  'upgraded.note':
    'ยอดที่เรียกเก็บวันนี้คือราคารายปีหักด้วยเครดิตสำหรับส่วนที่ยังไม่ได้ใช้ของรอบรายเดือนปัจจุบัน',
  'upgraded.trialNote':
    'การทดลองใช้ฟรีของคุณยังคงดำเนินต่อไป และวันนี้ไม่มีการเรียกเก็บเงิน การเรียกเก็บเงินครั้งแรกของคุณในราคารายปีจะเกิดขึ้นในวันที่ {date}',
  'upgraded.subject': 'ตอนนี้คุณใช้การเรียกเก็บเงินรายปีแล้ว - DavinTrade',
  'switchScheduled.heading': 'กำหนดการเปลี่ยนเป็นการเรียกเก็บเงินรายเดือนแล้ว',
  'switchScheduled.body':
    'การสมัครสมาชิก **{plan}** ของคุณจะเปลี่ยนเป็นการเรียกเก็บเงินรายเดือนในวันที่ {date}',
  'switchScheduled.date': '**วันที่เปลี่ยน:** {date}',
  'switchScheduled.price': '**ราคารายเดือนหลังจากนั้น:** {price}',
  'switchScheduled.note':
    'คุณยังคงใช้สิทธิ์รายปีได้จนถึงวันที่ {date} ตอนนี้จะไม่มีการเรียกเก็บเงินหรือคืนเงิน และไม่มีเครดิตสำหรับปีปัจจุบัน',
  'switchScheduled.keep':
    'เปลี่ยนใจหรือไม่? คุณสามารถใช้การเรียกเก็บเงินรายปีต่อไปได้ก่อนวันดังกล่าว {link}',
  'switchScheduled.subject':
    'กำหนดการเปลี่ยนเป็นการเรียกเก็บเงินรายเดือนของคุณเรียบร้อยแล้ว - DavinTrade',
  'planChange.manage': 'คุณสามารถตรวจสอบการสมัครสมาชิกของคุณได้ทุกเมื่อ {link}',
  'planChange.manageLink': 'เปิดการตั้งค่าการเรียกเก็บเงิน',

  'commission.heading': 'คุณได้รับค่าคอมมิชชันแล้ว!',
  'commission.body':
    'ข่าวดี! รหัสพันธมิตรของคุณเพิ่งถูกใช้งาน และคุณได้รับค่าคอมมิชชัน',
  'commission.codeUsed': 'รหัสที่ถูกใช้',
  'commission.earned': 'ค่าคอมมิชชันที่ได้รับ',
  'commission.total': 'รายได้รวม',
  'commission.rate':
    '**อัตราค่าคอมมิชชัน:** {percent}% ของรายได้จากการสมัครสมาชิก',
  'commission.button': 'ดูแดชบอร์ด',
  'commission.subject': 'คุณได้รับค่าคอมมิชชันแล้ว! {amount} - {app}',
  'trialEnding.subject': 'ช่วงทดลองใช้ฟรีของคุณจะสิ้นสุดวันที่ {date}',
  'trialEnding.heading': 'ช่วงทดลองใช้ฟรีของคุณใกล้สิ้นสุดแล้ว',
  'trialEnding.body': 'ช่วงทดลองใช้ PRO ฟรีของคุณจะสิ้นสุดวันที่ {date}',
  'trialEnding.pay':
    'หากต้องการใช้ PRO ต่อ โปรดชำระด้วยการโอนเงินผ่านธนาคารหรือพร้อมเพย์ก่อนเวลาดังกล่าว หน้าชำระเงินจะแสดงยอดที่ต้องชำระในปัจจุบัน',
  'trialEnding.bonus':
    'หากคุณโอนเงินก่อนช่วงทดลองใช้สิ้นสุด คุณจะได้รับเพิ่มฟรีอีกหนึ่งเดือน',
  'trialEnding.notice':
    'ช่วงทดลองใช้ PRO ฟรีของคุณจะสิ้นสุดวันที่ {date} ชำระด้วยการโอนเงินหรือพร้อมเพย์ก่อนเวลาดังกล่าวเพื่อใช้ PRO ต่อ',
  'renewal.subject': 'สิทธิ์ PRO ของคุณจะสิ้นสุดวันที่ {date}',
  'renewal.heading': 'ถึงเวลาต่ออายุสิทธิ์ PRO ของคุณ',
  'renewal.body':
    'สิทธิ์ PRO แบบชำระล่วงหน้าของคุณจะสิ้นสุดวันที่ {date} และจะไม่ต่ออายุอัตโนมัติ',
  'renewal.pay':
    'หากต้องการใช้ต่อ โปรดชำระด้วยการโอนเงินผ่านธนาคารหรือพร้อมเพย์ รอบใหม่จะเริ่มเมื่อรอบนี้สิ้นสุด การชำระล่วงหน้าจึงไม่ทำให้เสียวันใช้งาน',
  'renewal.notice':
    'สิทธิ์ PRO ของคุณจะสิ้นสุดวันที่ {date} ต่ออายุด้วยการโอนเงินหรือพร้อมเพย์ การชำระล่วงหน้าไม่ทำให้เสียวันใช้งาน',
  'reminder.otherwise':
    'หากคุณไม่ดำเนินการใดๆ บัญชีของคุณจะกลับไปเป็นแพ็กเกจ FREE และจะไม่มีการเรียกเก็บเงิน',
  'reminder.payLink': 'เปิดหน้าชำระเงิน',
  'resellerRedeemed.subject': 'พาส PRO ของคุณเปิดใช้งานแล้ว - DavinTrade',
  'resellerRedeemed.heading': 'เปิดใช้งานพาส PRO แล้ว',
  'resellerRedeemed.body':
    'โค้ดของคุณถูกใช้แล้ว และเพิ่ม PRO **{days} วัน** ให้บัญชีของคุณ',
  'resellerRedeemed.expires': '**พาส PRO ใช้งานได้ถึง:** {expiresAt}',
  'resellerRedeemed.manageLink': 'เปิดการตั้งค่าการเรียกเก็บเงิน',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'หากต้องการใช้ PRO ต่อ ให้แลกพาส PRO จากตัวแทนจำหน่ายของคุณ หรือเลือกแพ็กเกจ',
  'sample.redeemLink': 'แลกโค้ดพาส PRO',
  'sample.plansLink': 'ดูแพ็กเกจ',
  'sampleStarted.subject': 'สิทธิ์ทดลอง PRO ฟรีของคุณเริ่มแล้ว',
  'sampleStarted.heading': 'ยินดีต้อนรับสู่ PRO',
  'sampleStarted.body':
    'สิทธิ์ทดลอง PRO ฟรีของคุณเปิดใช้งานแล้ว **จำนวนวันใช้ PRO ฟรี:** {days} วัน',
  'sampleStarted.expires': '**สิทธิ์ใช้ PRO ฟรีของคุณจะสิ้นสุดวันที่:** {date}',
  'sampleEnding.subject': 'สิทธิ์ทดลอง PRO ฟรีของคุณจะสิ้นสุดวันที่ {date}',
  'sampleEnding.heading': 'สิทธิ์ทดลอง PRO ฟรีของคุณใกล้สิ้นสุดแล้ว',
  'sampleEnding.body': 'สิทธิ์ทดลอง PRO ฟรีของคุณจะสิ้นสุดวันที่ {date}',
  'sampleEnding.notice':
    'สิทธิ์ทดลอง PRO ฟรีของคุณจะสิ้นสุดวันที่ {date} แลกพาส PRO จากตัวแทนจำหน่ายของคุณ หรือเลือกแพ็กเกจ',
  'resellerWaiting.subject': 'มีลูกค้ารอโค้ด {sequenceLabel} อยู่ - DavinTrade',
  'resellerWaiting.heading': 'มีลูกค้ากำลังรอ',
  'resellerWaiting.body':
    'ลูกค้าได้ลงทะเบียนโค้ด **{sequenceLabel}** ของคุณและกำลังรออยู่ โค้ดจะเปิดใช้งานเมื่อ DavinTrade ยืนยันการชำระเงินของคุณ',
  'claimClosed.subject': 'โค้ดของคุณไม่สามารถเปิดใช้งานได้อีก - DavinTrade',
  'claimClosed.heading': 'โค้ดไม่พร้อมใช้งานแล้ว',
  'claimClosed.body':
    'โค้ดที่ลงท้ายด้วย **{codeLast4}** จากตัวแทนจำหน่าย **{partnerHandle}** ถูกยกเลิกหรือหมดอายุก่อนเปิดใช้งาน อย่าชำระเงินสำหรับโค้ดนี้อีก โปรดติดต่อตัวแทนจำหน่ายเพื่อขอโค้ดใหม่หรือคืนเงิน',
  'claimClosed.redeem': 'แลกโค้ดอื่น',
  'claimClosed.directory': 'ค้นหาตัวแทนรายนี้ในรายชื่อตัวแทนจำหน่าย',
  'codeReported.subject': 'ผู้ซื้อรายงานโค้ด - DavinTrade',
  'codeReported.heading': 'มีรายงานโค้ดใหม่',
  'codeReported.body': 'สาเหตุ: **{kind}** ชื่อตัวแทนจำหน่าย: **{handle}**',
  'codeReported.open': 'เปิดรายงานโค้ด',
  'adminQueue.subject': 'มีการชำระเงินของตัวแทนจำหน่ายรอคุณอยู่ - DavinTrade',
  'adminQueue.heading': 'รอการตรวจสอบจากคุณ',
  'adminQueue.body':
    'การชำระเงินที่ต้องตรวจ: **{pendingPayments}** ผู้ซื้อที่รอเปิดใช้งาน: **{waitingBuyers}**',
  'adminQueue.open': 'เปิดคิวการเปิดใช้งาน',
  'codeAppealFiled.subject':
    'ลูกค้ายื่นอุทธรณ์เรื่องโค้ดของตัวแทนจำหน่าย - DavinTrade',
  'codeAppealFiled.heading': 'คำอุทธรณ์ใหม่',
  'codeAppealFiled.body':
    'มีลูกค้ารอคำตัดสินของคุณ ชื่อตัวแทนจำหน่าย: **{handle}**',
  'codeAppealFiled.open': 'เปิดรายการอุทธรณ์',
  'codeAppealGranted.subject': 'คำอุทธรณ์ของคุณได้รับอนุมัติ - DavinTrade',
  'codeAppealGranted.heading': 'คำอุทธรณ์ของคุณได้รับอนุมัติ',
  'codeAppealGranted.body':
    'DavinTrade ออกโค้ด PRO **{days}** วันให้คุณแล้ว ดูได้ที่หน้าแลกโค้ด กรอกที่หน้านั้นเพื่อเปิดใช้งาน',
  'codeAppealRejected.subject': 'คำตอบเรื่องคำอุทธรณ์ของคุณ - DavinTrade',
  'codeAppealRejected.heading': 'คำตอบเรื่องคำอุทธรณ์ของคุณ',
  'codeAppealRejected.body':
    'เราไม่สามารถอนุมัติคำอุทธรณ์ของคุณได้ ดูเหตุผลได้ที่หน้าแลกโค้ด',
  'codeAppeal.redeem': 'เปิดหน้าแลกโค้ด',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'บัญชีของคุณถูกระงับ - DavinTrade',
  'suspension.heading': 'บัญชีของคุณถูกระงับ',
  'suspension.body':
    'เราระงับบัญชีนี้เนื่องจากพบกิจกรรมที่อาจละเมิดข้อกำหนดของเราหรือทำให้บริการมีความเสี่ยง',
  'suspension.review': 'คุณขอให้พิจารณาใหม่ได้ โดยเข้าสู่ระบบที่หน้าด้านล่าง',
  'caseMail.signIn': 'เข้าสู่ระบบ',
  'caseMail.reference': 'หมายเลขอ้างอิง: {ref}',
  'appealReceived.subject': 'เราได้รับคำอุทธรณ์ของคุณแล้ว - DavinTrade',
  'appealReceived.heading': 'เราได้รับคำอุทธรณ์ของคุณแล้ว',
  'appealReceived.body':
    'เจ้าหน้าที่จะตรวจสอบคำอุทธรณ์ของคุณ เราตั้งเป้าดำเนินการภายใน 3 วัน',
  'appealKept.subject': 'เราพิจารณาคำอุทธรณ์ของคุณแล้ว - DavinTrade',
  'appealKept.heading': 'เราพิจารณาคำอุทธรณ์ของคุณแล้ว',
  'appealKept.body':
    'การระงับยังคงมีผล หากมีคำถาม โปรดเขียนถึง {email} และระบุ {ref}',
  'accessRestored.subject': 'คืนสิทธิ์การใช้งานของคุณแล้ว - DavinTrade',
  'accessRestored.heading': 'คืนสิทธิ์การใช้งานของคุณแล้ว',
  'accessRestored.body':
    'เราตรวจสอบบัญชีของคุณแล้วและคืนสิทธิ์การใช้งาน โปรดเข้าสู่ระบบอีกครั้ง',
  'accountClosed.subject': 'บัญชีของคุณถูกปิดแล้ว - DavinTrade',
  'accountClosed.heading': 'บัญชีของคุณถูกปิดแล้ว',
  'accountClosed.body':
    'หลังการตรวจสอบ เราได้ปิดบัญชีนี้ถาวร หากคุณคิดว่าเป็นความผิดพลาด โปรดเขียนถึง {email} และระบุ {ref}',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject':
    'พาส PRO {days} วันของคุณใช้งานได้แล้ว - DavinTrade',
  'remitConfirmed.heading': 'ยืนยันการชำระเงินแล้ว',
  'remitConfirmed.body':
    'เรายืนยันการชำระเงินสำหรับคำสั่งซื้อ **{reference}** แล้ว พาส PRO **{days}** วันของคุณใช้งานได้แล้ว',
  'remitConfirmed.price': '**ราคาพาส:** {price}',
  'remitConfirmed.expires': '**สิทธิ์ PRO ของคุณใช้งานได้ถึง:** {date}',
  'remitRenewal.subject': 'พาส PRO ของคุณจะสิ้นสุดวันที่ {date}',
  'remitRenewal.heading': 'ถึงเวลาต่ออายุพาส PRO ของคุณ',
  'remitRenewal.body':
    'พาส PRO ของคุณจะสิ้นสุดวันที่ {date} และจะไม่ต่ออายุอัตโนมัติ',
  'remitRenewal.price':
    'พาสใหม่ {days} วัน ราคาปัจจุบันคือ {price} หากต่ออายุก่อนหมดอายุ จำนวนวันใหม่จะต่อจากวันที่เหลืออยู่',
  'remitRenewal.button': 'ต่ออายุพาส',
  'remitProvisional.subject':
    'พาส PRO ของคุณใช้งานได้ระหว่างที่เราตรวจสอบ - DavinTrade',
  'remitProvisional.heading': 'พาส PRO ของคุณใช้งานได้ชั่วคราว',
  'remitProvisional.body':
    'พาส PRO ของคำสั่งซื้อ **{reference}** ใช้งานได้แล้ว และเรากำลังตรวจสอบการชำระเงินของคุณให้เสร็จ',
  'remitProvisional.limits':
    'จนถึง {date} ฟีเจอร์ที่ใช้ทรัพยากรสูงบางอย่างจะถูกจำกัด เช่น คำขอ AI การเชื่อมต่ออุปกรณ์เพิ่ม และการส่งออกข้อมูลจำนวนมาก',
  'remitProvisional.noRepay':
    'คุณไม่ต้องชำระเงินซ้ำ โปรดเก็บหลักฐานการชำระเงินไว้',
  'remitRevoked.subject': 'พาส PRO ของคุณถูกเพิกถอน - DavinTrade',
  'remitRevoked.heading': 'เพิกถอนพาส PRO',
  'remitRevoked.body':
    'เราตรวจสอบคำสั่งซื้อ **{reference}** แล้วและไม่สามารถยืนยันได้ว่าได้รับเงิน จำนวนวัน PRO จากคำสั่งซื้อนี้ถูกนำออกแล้ว',
  'remitRevoked.contact':
    'หากคุณคิดว่าเป็นความผิดพลาด โปรดเขียนถึง {email} และระบุ {reference}',
  'remitAgent.open': 'เปิดแดชบอร์ดตัวแทน',
  'remitNewProof.subject':
    'มีการชำระเงินใหม่รอตรวจสอบ: {reference} - DavinTrade',
  'remitNewProof.heading': 'มีการชำระเงินใหม่รอตรวจสอบ',
  'remitNewProof.body':
    'ลูกค้าอัปโหลดหลักฐานการชำระเงินสำหรับคำสั่งซื้อ **{reference}** แล้ว',
  'remitNewProof.action':
    'ตรวจสอบแอปธนาคารของคุณ แล้วยืนยันการรับเงินภายใน **{deadline}** หากธนาคารยังดำเนินการโอนอยู่ ให้ทำเครื่องหมายคำสั่งซื้อเป็น Pending Clearing',
  'remitNewProof.queue':
    'การยืนยันตรงเวลาช่วยให้คุณได้รับคำสั่งซื้อจากลูกค้าใหม่ต่อไป',
  'remitSlaReminder.subject':
    'เตือนความจำ: คำสั่งซื้อ {reference} รอคุณอยู่ - DavinTrade',
  'remitSlaReminder.heading': 'มีคำสั่งซื้อรอคุณอยู่',
  'remitSlaReminder.body':
    'คำสั่งซื้อ **{reference}** ยังรออยู่ โปรดตรวจสอบแอปธนาคารและยืนยันการรับเงินภายใน **{deadline}** เพื่อรักษาคิวของคุณไว้',
  'remitSlaFinal.subject':
    'คำเตือนครั้งสุดท้าย: โปรดยืนยันคำสั่งซื้อ {reference} - DavinTrade',
  'remitSlaFinal.heading': 'คำเตือนครั้งสุดท้าย',
  'remitSlaFinal.body':
    'หากคุณไม่ยืนยันการรับเงินของคำสั่งซื้อ **{reference}** ภายใน **{deadline}** หรือไม่ทำเครื่องหมายเป็น Pending Clearing สำหรับการโอนที่ล่าช้า บัญชีของคุณจะถูกพักโดยอัตโนมัติ',
  'remitSlaFinal.loss':
    'หลังจากนั้น คำสั่งซื้อของลูกค้าถัดไปพร้อมค่าธรรมเนียมการโอนเงินจะถูกส่งให้ตัวแทนรายอื่นที่พร้อมให้บริการในประเทศของคุณ',
  'remitPaused.subject': 'บัญชีตัวแทนของคุณถูกพัก - DavinTrade',
  'remitPaused.heading': 'บัญชีตัวแทนของคุณถูกพัก',
  'remitPaused.body':
    'ขณะนี้คำสั่งซื้อใหม่ของลูกค้าพร้อมค่าธรรมเนียมการโอนเงินถูกส่งให้ตัวแทนรายอื่นที่พร้อมให้บริการในประเทศของคุณ',
  'remitPaused.resume':
    'จะเป็นเช่นนี้จนกว่าคำสั่งซื้อที่ค้างอยู่จะได้รับการแก้ไขและบัญชีของคุณกลับมาใช้งาน โปรดเปิดแดชบอร์ดเพื่อตอบคำสั่งซื้อเหล่านั้น',
  'remitAdmin.subject':
    'ด่วน: คำสั่งโอนเงิน {reference} รอการตัดสินใจ - DavinTrade',
  'remitAdmin.heading': 'คำสั่งโอนเงินเร่งด่วน',
  'remitAdmin.body':
    'คำสั่งซื้อ **{reference}** ต้องการการตัดสินใจจากผู้ดูแลระบบตอนนี้',
  'remitAdmin.open': 'เปิดหน้าจัดการการโอนเงิน',
};
