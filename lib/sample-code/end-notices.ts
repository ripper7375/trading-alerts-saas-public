/**
 * The in-app notices for a free sample that was ended or restored, in the account's language.
 * They are stored as text, so they are written in that language when they are made.
 * `operation-service/src/trial-abuse/end-notices.ts` is a copy for the review job, which ends
 * samples too; a test fails when the two differ.
 *
 * @module lib/sample-code/end-notices
 */

import { formatEmailDate } from '@/lib/email/i18n/format';
import type { EmailLanguage, EmailLocale } from '@/lib/email/i18n/languages';

export interface SampleNotice {
  title: string;
  body: string;
}

interface Texts {
  ended: SampleNotice;
  /** `{date}` in the body is the day the sample ends. */
  restored: SampleNotice;
}

const EN: Texts = {
  ended: {
    title: 'Free PRO sample ended',
    body: 'One free PRO period is available per person, so this additional sample has ended and your account is on the Free plan. If you think this is a mistake, contact support.',
  },
  restored: {
    title: 'Free PRO sample restored',
    body: 'Your free PRO sample is active again until {date}.',
  },
};

const TEXTS: Record<EmailLanguage, Texts> = {
  'en-US': EN,
  'en-GB': EN,
  es: {
    ended: {
      title: 'Tu muestra gratuita de PRO ha finalizado',
      body: 'Solo hay un periodo gratuito de PRO por persona, así que esta muestra adicional ha finalizado y tu cuenta está en el plan FREE. Si crees que es un error, contacta con soporte.',
    },
    restored: {
      title: 'Tu muestra gratuita de PRO se ha restablecido',
      body: 'Tu muestra gratuita de PRO vuelve a estar activa hasta el {date}.',
    },
  },
  de: {
    ended: {
      title: 'Ihr kostenloses PRO-Probeangebot wurde beendet',
      body: 'Pro Person gibt es nur einen kostenlosen PRO-Zeitraum. Deshalb wurde dieses zusätzliche Probeangebot beendet und Ihr Konto ist im FREE-Tarif. Wenn Sie glauben, dass dies ein Fehler ist, wenden Sie sich an den Support.',
    },
    restored: {
      title: 'Ihr kostenloses PRO-Probeangebot wurde wiederhergestellt',
      body: 'Ihr kostenloses PRO-Probeangebot ist wieder bis zum {date} aktiv.',
    },
  },
  pt: {
    ended: {
      title: 'A sua amostra gratuita PRO terminou',
      body: 'Só há um período PRO gratuito por pessoa, por isso esta amostra adicional terminou e a sua conta está no plano FREE. Se considerar que se trata de um erro, contacte o apoio.',
    },
    restored: {
      title: 'A sua amostra gratuita PRO foi reposta',
      body: 'A sua amostra gratuita PRO está novamente ativa até {date}.',
    },
  },
  'pt-BR': {
    ended: {
      title: 'Sua amostra grátis do PRO terminou',
      body: 'Há apenas um período PRO grátis por pessoa. Por isso, esta amostra adicional terminou e sua conta está no plano FREE. Se você acha que isso é um engano, fale com o suporte.',
    },
    restored: {
      title: 'Sua amostra grátis do PRO foi restaurada',
      body: 'Sua amostra grátis do PRO está ativa novamente até {date}.',
    },
  },
  it: {
    ended: {
      title: 'La tua prova omaggio PRO è terminata',
      body: 'È disponibile un solo periodo PRO gratuito per persona, quindi questa prova aggiuntiva è terminata e il tuo account è sul piano FREE. Se pensi che si tratti di un errore, contatta l’assistenza.',
    },
    restored: {
      title: 'La tua prova omaggio PRO è stata ripristinata',
      body: 'La tua prova omaggio PRO è di nuovo attiva fino al {date}.',
    },
  },
  ja: {
    ended: {
      title: 'PRO 無料サンプルは終了しました',
      body: 'PRO の無料期間はお一人につき1回のみです。そのため、この追加のサンプルは終了し、アカウントは FREE プランになりました。誤りだと思われる場合は、サポートにお問い合わせください。',
    },
    restored: {
      title: 'PRO 無料サンプルが復元されました',
      body: 'PRO 無料サンプルは {date} まで再び有効です。',
    },
  },
  ar: {
    ended: {
      title: 'انتهت عينة PRO المجانية',
      body: 'تتوفر فترة PRO مجانية واحدة لكل شخص، لذلك انتهت هذه العينة الإضافية وأصبح حسابك على خطة FREE. إذا كنت تعتقد أن هذا خطأ، فتواصل مع الدعم.',
    },
    restored: {
      title: 'تمت استعادة عينة PRO المجانية',
      body: 'عينة PRO المجانية مفعّلة من جديد حتى {date}.',
    },
  },
  fr: {
    ended: {
      title: 'Votre échantillon PRO gratuit a pris fin',
      body: 'Une seule période PRO gratuite est proposée par personne. Cet échantillon supplémentaire a donc pris fin et votre compte est sur l’offre FREE. Si vous pensez qu’il s’agit d’une erreur, contactez le support.',
    },
    restored: {
      title: 'Votre échantillon PRO gratuit a été rétabli',
      body: 'Votre échantillon PRO gratuit est de nouveau actif jusqu’au {date}.',
    },
  },
  ko: {
    ended: {
      title: 'PRO 무료 샘플이 종료되었습니다',
      body: 'PRO 무료 이용 기간은 1인당 한 번만 제공되므로, 이 추가 샘플은 종료되었고 계정은 FREE 요금제입니다. 착오라고 생각하시면 고객 지원팀에 문의하세요.',
    },
    restored: {
      title: 'PRO 무료 샘플이 복원되었습니다',
      body: 'PRO 무료 샘플이 {date}까지 다시 활성화됩니다.',
    },
  },
  zh: {
    ended: {
      title: '您的 PRO 免费体验已结束',
      body: '每人只能享有一次 PRO 免费期，因此这次额外的体验已结束，您的账户现为 FREE 方案。如果您认为这是误判，请联系客服。',
    },
    restored: {
      title: '您的 PRO 免费体验已恢复',
      body: '您的 PRO 免费体验已重新生效，有效期至 {date}。',
    },
  },
  'zh-TW': {
    ended: {
      title: '您的 PRO 免費體驗已結束',
      body: '每人只能享有一次 PRO 免費期，因此這次額外的體驗已結束，您的帳戶目前為 FREE 方案。如果您認為這是誤判，請聯絡客服。',
    },
    restored: {
      title: '您的 PRO 免費體驗已恢復',
      body: '您的 PRO 免費體驗已重新生效，有效期限至 {date}。',
    },
  },
  ur: {
    ended: {
      title: 'آپ کا مفت PRO سیمپل ختم کر دیا گیا ہے',
      body: 'ہر شخص کے لیے مفت PRO کی صرف ایک مدت دستیاب ہے، اس لیے یہ اضافی سیمپل ختم کر دیا گیا ہے اور آپ کا اکاؤنٹ FREE پلان پر ہے۔ اگر آپ کے خیال میں یہ غلطی ہے تو سپورٹ سے رابطہ کریں۔',
    },
    restored: {
      title: 'آپ کا مفت PRO سیمپل بحال کر دیا گیا ہے',
      body: 'آپ کا مفت PRO سیمپل {date} تک دوبارہ فعال ہے۔',
    },
  },
  hi: {
    ended: {
      title: 'आपका मुफ़्त PRO सैंपल समाप्त कर दिया गया है',
      body: 'हर व्यक्ति के लिए मुफ़्त PRO की केवल एक अवधि उपलब्ध है, इसलिए यह अतिरिक्त सैंपल समाप्त कर दिया गया है और आपका खाता FREE प्लान पर है। यदि आपको लगता है कि यह गलती है, तो सहायता टीम से संपर्क करें।',
    },
    restored: {
      title: 'आपका मुफ़्त PRO सैंपल बहाल कर दिया गया है',
      body: 'आपका मुफ़्त PRO सैंपल {date} तक फिर से सक्रिय है।',
    },
  },
  vi: {
    ended: {
      title: 'Gói PRO dùng thử tặng kèm của bạn đã kết thúc',
      body: 'Mỗi người chỉ được một kỳ PRO miễn phí, vì vậy gói dùng thử bổ sung này đã kết thúc và tài khoản của bạn đang ở gói FREE. Nếu bạn cho rằng đây là nhầm lẫn, hãy liên hệ bộ phận hỗ trợ.',
    },
    restored: {
      title: 'Gói PRO dùng thử tặng kèm của bạn đã được khôi phục',
      body: 'Gói PRO dùng thử tặng kèm của bạn hoạt động trở lại đến {date}.',
    },
  },
  id: {
    ended: {
      title: 'Sampel PRO gratis Anda telah diakhiri',
      body: 'Hanya tersedia satu periode PRO gratis per orang, sehingga sampel tambahan ini telah diakhiri dan akun Anda berada di paket FREE. Jika menurut Anda ini keliru, hubungi dukungan.',
    },
    restored: {
      title: 'Sampel PRO gratis Anda telah dipulihkan',
      body: 'Sampel PRO gratis Anda aktif kembali hingga {date}.',
    },
  },
  th: {
    ended: {
      title: 'สิทธิ์ทดลอง PRO ฟรีสิ้นสุดแล้ว',
      body: 'แต่ละคนใช้ช่วง PRO ฟรีได้หนึ่งครั้งเท่านั้น สิทธิ์ทดลองที่เพิ่มมานี้จึงสิ้นสุดแล้ว และบัญชีของคุณอยู่ที่แพ็กเกจ FREE หากคุณคิดว่าเป็นความผิดพลาด โปรดติดต่อฝ่ายสนับสนุน',
    },
    restored: {
      title: 'คืนสิทธิ์ทดลอง PRO ฟรีแล้ว',
      body: 'สิทธิ์ทดลอง PRO ฟรีของคุณกลับมาใช้งานได้จนถึงวันที่ {date}',
    },
  },
  tr: {
    ended: {
      title: 'Ücretsiz PRO denemeniz sona erdirildi',
      body: 'Kişi başına yalnızca bir ücretsiz PRO dönemi sunulur; bu nedenle bu ek deneme sona erdirildi ve hesabınız FREE planda. Bunun bir hata olduğunu düşünüyorsanız destek ekibiyle iletişime geçin.',
    },
    restored: {
      title: 'Ücretsiz PRO denemeniz geri yüklendi',
      body: 'Ücretsiz PRO denemeniz {date} tarihine kadar yeniden etkin.',
    },
  },
  'ms-MY': {
    ended: {
      title: 'Sampel PRO percuma anda telah ditamatkan',
      body: 'Hanya satu tempoh PRO percuma disediakan bagi setiap orang, jadi sampel tambahan ini telah ditamatkan dan akaun anda berada pada pelan FREE. Jika anda rasa ini satu kesilapan, hubungi sokongan.',
    },
    restored: {
      title: 'Sampel PRO percuma anda telah dipulihkan',
      body: 'Sampel PRO percuma anda aktif semula sehingga {date}.',
    },
  },
};

export function sampleEndedNotice(locale: EmailLocale): SampleNotice {
  return TEXTS[locale.language].ended;
}

export function sampleRestoredNotice(
  locale: EmailLocale,
  endsAt: Date
): SampleNotice {
  const { title, body } = TEXTS[locale.language].restored;
  return {
    title,
    body: body.replace('{date}', formatEmailDate(endsAt, locale)),
  };
}
