import type { EmailMessages } from './en-US';

export const es: EmailMessages = {
  'common.greeting': 'Hola {name},',
  'common.userFallback': 'usuario',
  'common.questions':
    'Si tienes alguna pregunta, responde a este correo o visita nuestro centro de ayuda.',
  'common.signature': 'El equipo de {app}',
  'common.needHelpContact': '¿Necesitas ayuda? Escríbenos a {email}',
  'common.needHelpReply':
    '¿Necesitas ayuda? Responde a este correo o escríbenos a {email}',
  'common.securityAlertsNote':
    'Recibes este correo porque tienes activadas las alertas de seguridad.',
  'common.manageNotifications': 'Gestionar las preferencias de notificaciones',

  'label.time': 'Hora:',
  'label.location': 'Ubicación:',
  'label.ipAddress': 'Dirección IP:',
  'label.device': 'Dispositivo:',
  'label.browser': 'Navegador:',
  'label.os': 'Sistema operativo:',

  'value.unknown': 'Desconocido',
  'value.unknownLocation': 'Ubicación desconocida',
  'value.device.desktop': 'Ordenador',
  'value.device.mobile': 'Móvil',
  'value.device.tablet': 'Tableta',

  'billing.perMonth': '{price}/mes',
  'billing.perYear': '{price}/año',
  'billing.perThreeDays': '{price}/3 días',
  'billing.perFourMonths': '{price}/4 meses',

  'security.changePassword': 'Cambia tu contraseña de inmediato',
  'security.secureButton': 'Proteger mi cuenta',

  'freeTier.xauusd': 'XAUUSD (oro) en M5 y M15',
  'freeTier.marketData':
    'Datos de mercado completos y superposiciones de indicadores',
  'freeTier.noAlerts': 'Sin alertas de precio (función PRO)',

  'welcome.title': 'Te damos la bienvenida a DavinTrade',
  'welcome.heading': '¡Te damos la bienvenida a DavinTrade, {name}!',
  'welcome.body':
    'Tu cuenta se ha creado correctamente. ¡Ya puedes configurar tu primera alerta de precio!',
  'welcome.getStarted': 'Primeros pasos:',
  'welcome.step1': 'Abre el gráfico de XAUUSD en M5 o M15',
  'welcome.step2': 'Explora las superposiciones de canales y estructura',
  'welcome.step3': 'Personaliza tus preferencias de notificaciones',
  'welcome.button': 'Ir a la mesa de trabajo',
  'welcome.subject': '¡Te damos la bienvenida a DavinTrade!',

  'affiliateWelcome.title': 'Te damos la bienvenida al programa de afiliados',
  'affiliateWelcome.heading': '¡Ya eres socio afiliado, {name}!',
  'affiliateWelcome.body':
    'Tu cuenta de afiliado está activa. Hemos generado tus primeros {count} códigos de referido; ya están disponibles en tu panel.',
  'affiliateWelcome.button': 'Ir al panel de afiliados',
  'affiliateWelcome.footer':
    'Los pagos se envían a través de Wise cuando tu saldo supera el mínimo mensual. Si tienes alguna pregunta, responde a este correo o visita nuestro centro de ayuda.',
  'affiliateWelcome.subject': 'Ya eres socio afiliado - DavinTrade',

  'verify.heading': 'Verifica tu dirección de correo electrónico',
  'verify.body':
    'Hola {name}, haz clic en el botón de abajo para verificar tu dirección de correo electrónico y activar tu cuenta.',
  'verify.button': 'Verificar dirección de correo',
  'verify.ignore':
    'Si no has creado una cuenta en DavinTrade, puedes ignorar este correo sin problema.',
  'verify.expiry': 'Este enlace caducará en 24 horas.',
  'verify.subject': 'Verifica tu correo electrónico - DavinTrade',

  'reset.heading': 'Restablece tu contraseña',
  'reset.body':
    'Hola {name}, hemos recibido una solicitud para restablecer tu contraseña. Haz clic en el botón de abajo para crear una nueva.',
  'reset.button': 'Restablecer contraseña',
  'reset.ignore':
    'Si no has solicitado restablecer tu contraseña, puedes ignorar este correo. Tu contraseña no cambiará.',
  'reset.expiry': 'Este enlace caducará en 1 hora.',
  'reset.subject': 'Restablece tu contraseña - DavinTrade',

  'newDevice.signedOut':
    'Como consecuencia de este inicio de sesión, se cerró la sesión en estos dispositivos: {devices}',
  'newDevice.heading': 'Inicio de sesión detectado desde un dispositivo nuevo',
  'newDevice.body':
    'Hola {name}, hemos detectado un inicio de sesión en tu cuenta de DavinTrade desde un dispositivo nuevo:',
  'newDevice.ifYou':
    '**Si fuiste tú:** no tienes que hacer nada. Puedes ignorar este correo.',
  'newDevice.ifNotYou':
    '**Si no fuiste tú:** alguien podría tener acceso a tu cuenta. Te recomendamos:',
  'newDevice.tip2':
    'Revisar tus sesiones activas y cerrar la sesión en los dispositivos que no reconozcas',
  'newDevice.tip3':
    'Activar la autenticación de dos factores para mayor seguridad',
  'newDevice.subject':
    'Alerta de seguridad: inicio de sesión desde un dispositivo nuevo',

  'passwordChanged.heading': 'Contraseña cambiada correctamente',
  'passwordChanged.body':
    'Hola {name}, la contraseña de tu cuenta de DavinTrade se ha cambiado.',
  'passwordChanged.ifYou':
    '**Si hiciste este cambio:** no tienes que hacer nada. Tu cuenta está segura.',
  'passwordChanged.ifNotYou':
    '**Si no hiciste este cambio:** tu cuenta podría estar comprometida. Por favor:',
  'passwordChanged.tip1':
    'Restablece tu contraseña de inmediato con la opción «¿Olvidaste tu contraseña?»',
  'passwordChanged.tip2': 'Revisa tu cuenta por si hay cambios no autorizados',
  'passwordChanged.tip3':
    'Ponte en contacto con nuestro equipo de soporte si necesitas ayuda',
  'passwordChanged.subject': 'Alerta de seguridad: contraseña cambiada',

  'twoFactorEnabled.heading': 'Autenticación de dos factores activada',
  'twoFactorEnabled.body':
    'Hola {name}, la autenticación de dos factores se ha activado correctamente en tu cuenta de DavinTrade.',
  'twoFactorEnabled.remindersHeading': 'Recordatorios importantes:',
  'twoFactorEnabled.reminder1':
    'Guarda tus códigos de respaldo en un lugar seguro',
  'twoFactorEnabled.reminder2':
    'Necesitarás tu aplicación de autenticación para iniciar sesión',
  'twoFactorEnabled.reminder3':
    'Si pierdes el acceso a tu aplicación de autenticación, usa un código de respaldo',
  'twoFactorEnabled.ifNotYou':
    '**Si no activaste la autenticación de dos factores:** tu cuenta podría estar comprometida. Ponte en contacto con soporte de inmediato.',
  'twoFactorEnabled.button': 'Gestionar la configuración de seguridad',
  'twoFactorEnabled.subject':
    'Alerta de seguridad: autenticación de dos factores activada',

  'twoFactorDisabled.heading': 'Autenticación de dos factores desactivada',
  'twoFactorDisabled.body':
    'Hola {name}, la autenticación de dos factores se ha desactivado en tu cuenta de DavinTrade.',
  'twoFactorDisabled.warning':
    'Tu cuenta es ahora menos segura sin la autenticación de dos factores.',
  'twoFactorDisabled.ifYou':
    '**Si la desactivaste tú:** te recomendamos volver a activarla para una seguridad máxima.',
  'twoFactorDisabled.ifNotYou':
    '**Si no la desactivaste tú:** tu cuenta podría estar comprometida. Por favor:',
  'twoFactorDisabled.tip2': 'Vuelve a activar la autenticación de dos factores',
  'twoFactorDisabled.tip3':
    'Revisa tu cuenta por si hay cambios no autorizados',
  'twoFactorDisabled.subject':
    'Alerta de seguridad: autenticación de dos factores desactivada',

  'payoutDetails.heading': 'Datos de pago modificados',
  'payoutDetails.body':
    'Hola {name}, se añadieron o modificaron los datos de pago de tu cuenta de afiliado de DavinTrade.',
  'payoutDetails.resellerBody':
    'Hola {name}, se añadieron o modificaron los datos de pago de tu cuenta de revendedor de DavinTrade.',
  'payoutDetails.resellerDashboard': 'Abrir tu panel de revendedor',
  'payoutDetails.holdLabel': 'Pagos retenidos hasta:',
  'payoutDetails.hold':
    'Para tu protección, los pagos a estos datos quedan retenidos durante {hours} horas. Tus ganancias están a salvo y se pagarán cuando termine la retención.',
  'payoutDetails.ifYou':
    '**Si hiciste este cambio:** no tienes que hacer nada.',
  'payoutDetails.ifNotYou':
    '**Si no hiciste este cambio:** tu cuenta podría estar comprometida. Por favor:',
  'payoutDetails.tip2':
    'Ponte en contacto con nuestro equipo de soporte antes de que termine la retención',
  'payoutDetails.tip3': 'Revisa tu cuenta por si hay cambios no autorizados',
  'payoutDetails.subject':
    'Alerta de seguridad: tus datos de pago han cambiado',

  'accountDeletion.heading': 'Confirma la eliminación de tu cuenta',
  'accountDeletion.body':
    'Hola {name}, hemos recibido una solicitud para eliminar de forma permanente tu cuenta de DavinTrade.',
  'accountDeletion.confirmIntro':
    '**Para continuar,** confirma la eliminación con el botón de abajo. Esta acción no se puede deshacer.',
  'accountDeletion.confirmButton': 'Confirmar eliminación de la cuenta',
  'accountDeletion.cancelIntro':
    '**Si has cambiado de opinión o no fuiste tú,** cancela la solicitud:',
  'accountDeletion.cancelButton': 'Cancelar la solicitud de eliminación',
  'accountDeletion.expiry':
    'Estos enlaces caducan el {date}. Cualquier persona con estos enlaces puede actuar sobre tu solicitud, así que no reenvíes este correo.',
  'accountDeletion.subject':
    'Confirma la eliminación de tu cuenta - DavinTrade',

  'subscription.heading': '¡Suscripción confirmada!',
  'subscription.body': 'Hola {name}, tu suscripción **{plan}** ya está activa.',
  'subscription.planDetails': 'Detalles del plan',
  'subscription.tier': 'Nivel:',
  'subscription.billing': 'Facturación:',
  'subscription.trial':
    'Prueba gratuita: no se cobrará nada a tu tarjeta hasta que termine la prueba.',
  'subscription.carried':
    'Todavía te quedaban días de tu plan o prueba anterior. Se conservan: tu nuevo pago empieza después de ellos. **Días trasladados:** {days}. **Tu PRO ahora dura hasta:** {date}.',
  'subscription.proHeading': 'Lo que incluye Pro:',
  'subscription.pro1': '**100 alertas de precio**',
  'subscription.pro2':
    '**Alertas de líneas del motor de dibujo** - Dibuja una línea en el gráfico y recibe un aviso cuando el precio la toque',
  'subscription.pro3':
    '**Visualización multitimeframe** - Superpón la estructura de M5 en los gráficos de M15',
  'subscription.pro4':
    '**Información exclusiva de XAUUSD** - Datos completos de indicadores en M5/M15 (las 79 columnas)',
  'subscription.freeHeading': 'Tu plan gratuito incluye:',
  'subscription.free1': '**XAUUSD (oro)** - gráficos en M5 y M15',
  'subscription.free2':
    '**Datos completos de indicadores** - Los mismos datos de mercado que Pro',
  'subscription.upgradeLead':
    '{link} para tener alertas, alertas de líneas y vista multitimeframe.',
  'subscription.upgradeLink': 'Mejora a Pro',
  'subscription.subject': 'Suscripción {plan} confirmada',

  'cancellation.heading': 'Suscripción cancelada',
  'cancellation.body': 'Tu suscripción PRO de {app} se ha cancelado.',
  'cancellation.freeAccess': 'Ahora tienes acceso al nivel FREE:',
  'cancellation.changedMind': '¿Has cambiado de opinión?',
  'cancellation.upgradeAgain':
    'Puedes volver a mejorar tu plan en cualquier momento para recuperar el acceso a todas las funciones PRO.',
  'cancellation.button': 'Ver precios',
  'cancellation.thanks': '¡Gracias por probar PRO!',
  'cancellation.subject': 'Tu suscripción PRO se ha cancelado',

  'paymentFailed.heading': 'Pago fallido',
  'paymentFailed.body':
    'No hemos podido procesar tu pago de {app} PRO ({amount}).',
  'paymentFailed.reason': '**Motivo:** {reason}',
  'paymentFailed.action':
    '**Actualiza tu método de pago en un plazo de 3 días** para conservar tu acceso PRO.',
  'paymentFailed.monthlyAtRisk':
    'Conserva tu plan mensual: paga la factura pendiente o actualiza tu tarjeta. Si el plan se cancela, es posible que no puedas volver al pago mensual.',
  'paymentFailed.button': 'Actualizar método de pago',
  'paymentFailed.downgrade':
    'Si no se resuelve, tu cuenta pasará al nivel FREE.',
  'paymentFailed.subject': 'Pago fallido - Se requiere una acción',

  'receipt.title': 'Recibo de pago',
  'receipt.heading': 'Pago realizado correctamente',
  'receipt.body': '¡Tu pago se ha realizado correctamente!',
  'receipt.description': 'Descripción',
  'receipt.descriptionValue': '{app} PRO - Mensual',
  'receipt.amount': 'Importe',
  'receipt.date': 'Fecha',
  'receipt.nextBilling': 'Próxima fecha de facturación',
  'receipt.button': 'Descargar factura',
  'receipt.thanks': '¡Gracias por ser miembro PRO!',
  'receipt.subject': 'Recibo de pago - {app} PRO',

  'canceled.heading': 'Suscripción cancelada',
  'canceled.body': 'Tu suscripción **{plan}** se ha cancelado.',
  'canceled.accessUntil': '**Acceso hasta:** {date}',
  'canceled.accessNote': 'Seguirás teniendo acceso {plan} hasta el {date}.',
  'canceled.afterwards':
    'Después, tu cuenta volverá al plan **Free**, que incluye:',
  'canceled.reactivate': '¿Has cambiado de opinión? {link}',
  'canceled.reactivateLink': 'Reactiva tu suscripción',
  'canceled.subject': 'Suscripción cancelada - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Suscripción reanudada',
  'resumed.body': 'Tu suscripción **{plan}** continuará.',
  'resumed.nextBilling': '**Próxima fecha de facturación:** {date}',
  'resumed.note':
    'Se ha retirado tu cancelación. Mantienes el acceso completo a {plan} y tu suscripción se renovará automáticamente el {date}.',
  'resumed.manage':
    'Puedes revisar tu suscripción en cualquier momento. {link}',
  'resumed.manageLink': 'Abrir los ajustes de facturación',
  'resumed.subject': 'Tu suscripción {plan} continuará - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Cambio a facturación anual',
  'upgraded.body': 'Tu suscripción **{plan}** ahora se factura cada año.',
  'upgraded.charged': '**Cobrado hoy:** {amount}',
  'upgraded.price': '**Precio anual:** {price}',
  'upgraded.nextBilling': '**Próxima fecha de facturación:** {date}',
  'upgraded.firstCharge': '**Primer cobro:** {date}',
  'upgraded.note':
    'El cobro de hoy es el precio anual menos el crédito por la parte no utilizada de tu periodo mensual actual.',
  'upgraded.trialNote':
    'Tu prueba gratuita continúa y hoy no se ha cobrado nada. Tu primer cobro, al precio anual, será el {date}.',
  'upgraded.subject': 'Ahora tienes facturación anual - DavinTrade',
  'switchScheduled.heading': 'Cambio a facturación mensual programado',
  'switchScheduled.body':
    'Tu suscripción **{plan}** pasará a facturación mensual el {date}.',
  'switchScheduled.date': '**Fecha del cambio:** {date}',
  'switchScheduled.price': '**Precio mensual a partir de entonces:** {price}',
  'switchScheduled.note':
    'Conservas tu acceso anual hasta el {date}. Ahora no se cobra ni se reembolsa nada, y no hay crédito por el año en curso.',
  'switchScheduled.keep':
    '¿Has cambiado de opinión? Puedes mantener la facturación anual antes de esa fecha. {link}',
  'switchScheduled.subject':
    'Tu cambio a facturación mensual está programado - DavinTrade',
  'planChange.manage':
    'Puedes revisar tu suscripción en cualquier momento. {link}',
  'planChange.manageLink': 'Abrir los ajustes de facturación',

  'commission.heading': '¡Comisión ganada!',
  'commission.body':
    '¡Buenas noticias! Se acaba de usar tu código de afiliado y has ganado una comisión.',
  'commission.codeUsed': 'Código utilizado',
  'commission.earned': 'Comisión ganada',
  'commission.total': 'Ganancias totales',
  'commission.rate':
    '**Tasa de comisión:** {percent} % de los ingresos por suscripción',
  'commission.button': 'Ver panel',
  'commission.subject': '¡Comisión ganada! {amount} - {app}',
  'trialEnding.subject': 'Tu prueba gratuita termina el {date}',
  'trialEnding.heading': 'Tu prueba gratuita está por terminar',
  'trialEnding.body': 'Tu prueba gratuita de PRO termina el {date}.',
  'trialEnding.pay':
    'Para conservar PRO, paga por transferencia bancaria o PromptPay antes de esa fecha. La página de pago muestra el importe actual.',
  'trialEnding.bonus':
    'Si haces la transferencia antes de que termine la prueba, recibes un mes adicional gratis.',
  'trialEnding.notice':
    'Tu prueba gratuita de PRO termina el {date}. Paga por transferencia bancaria o PromptPay antes para conservar PRO.',
  'renewal.subject': 'Tu acceso PRO termina el {date}',
  'renewal.heading': 'Es hora de renovar tu acceso PRO',
  'renewal.body':
    'Tu acceso PRO prepagado termina el {date}. No se renueva automáticamente.',
  'renewal.pay':
    'Para continuar, paga por transferencia bancaria o PromptPay. El nuevo periodo empieza cuando termina el actual, así que pagar antes no te hace perder días.',
  'renewal.notice':
    'Tu acceso PRO termina el {date}. Renueva por transferencia bancaria o PromptPay; pagar antes no te hace perder días.',
  'reminder.otherwise':
    'Si no haces nada, tu cuenta vuelve al plan FREE. No se cobra nada.',
  'reminder.payLink': 'Abrir la página de pago',
  'resellerRedeemed.subject': 'Tu pase PRO está activo - DavinTrade',
  'resellerRedeemed.heading': 'Pase PRO activado',
  'resellerRedeemed.body':
    'Tu código se canjeó y se añadieron **{days} días** de PRO a tu cuenta.',
  'resellerRedeemed.expires': '**Tu pase PRO está activo hasta:** {expiresAt}',
  'resellerRedeemed.manageLink': 'Abrir los ajustes de facturación',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'Para seguir con PRO, canjea un pase PRO de tu revendedor o elige un plan.',
  'sample.redeemLink': 'Canjear un código de pase PRO',
  'sample.plansLink': 'Ver planes',
  'sampleStarted.subject': 'Tu muestra gratuita de PRO ha comenzado',
  'sampleStarted.heading': 'Te damos la bienvenida a PRO',
  'sampleStarted.body':
    'Tu muestra gratuita de PRO está activa. **Días de PRO gratis:** {days}.',
  'sampleStarted.expires': '**Tu acceso PRO gratuito termina el:** {date}',
  'sampleEnding.subject': 'Tu muestra gratuita de PRO termina el {date}',
  'sampleEnding.heading': 'Tu muestra gratuita de PRO está por terminar',
  'sampleEnding.body': 'Tu muestra gratuita de PRO termina el {date}.',
  'sampleEnding.notice':
    'Tu muestra gratuita de PRO termina el {date}. Canjea un pase PRO de tu revendedor o elige un plan.',
  'resellerWaiting.subject':
    'Un cliente está esperando el código {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'Un cliente está esperando',
  'resellerWaiting.body':
    'Un cliente registró su código **{sequenceLabel}** y está esperando. Se activa cuando DavinTrade confirme su pago.',
  'claimClosed.subject': 'Su código ya no se puede activar - DavinTrade',
  'claimClosed.heading': 'Código ya no disponible',
  'claimClosed.body':
    'El código que termina en **{codeLast4}** del revendedor **{partnerHandle}** se canceló o caducó antes de activarse. No vuelva a pagar por él. Pida a su revendedor un reemplazo o un reembolso.',
  'claimClosed.redeem': 'Canjear otro código',
  'claimClosed.directory':
    'Buscar a este revendedor en el directorio de revendedores',
  'codeReported.subject': 'Un comprador denunció un código - DavinTrade',
  'codeReported.heading': 'Nueva denuncia de código',
  'codeReported.body':
    'Motivo: **{kind}**. Nombre del revendedor: **{handle}**.',
  'codeReported.open': 'Abrir las denuncias de códigos',
  'adminQueue.subject': 'Hay pagos de revendedores esperándole - DavinTrade',
  'adminQueue.heading': 'Pendiente de su revisión',
  'adminQueue.body':
    'Pagos por verificar: **{pendingPayments}**. Compradores esperando la activación: **{waitingBuyers}**.',
  'adminQueue.open': 'Abrir la cola de activación',
  'codeAppealFiled.subject':
    'Un comprador ha reclamado por un código de revendedor - DavinTrade',
  'codeAppealFiled.heading': 'Nueva reclamación',
  'codeAppealFiled.body':
    'Un comprador espera tu decisión. Nombre del revendedor: **{handle}**.',
  'codeAppealFiled.open': 'Abrir las reclamaciones',
  'codeAppealGranted.subject': 'Tu reclamación fue aceptada - DavinTrade',
  'codeAppealGranted.heading': 'Tu reclamación fue aceptada',
  'codeAppealGranted.body':
    'DavinTrade te ha emitido un código de **{days}** días de PRO. Está en la página de canje: introdúcelo allí para activarlo.',
  'codeAppealRejected.subject':
    'Nuestra respuesta a tu reclamación - DavinTrade',
  'codeAppealRejected.heading': 'Nuestra respuesta a tu reclamación',
  'codeAppealRejected.body':
    'No hemos podido aceptar tu reclamación. El motivo aparece en la página de canje.',
  'codeAppeal.redeem': 'Abrir la página de canje',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'Tu cuenta está suspendida - DavinTrade',
  'suspension.heading': 'Tu cuenta está suspendida',
  'suspension.body':
    'Suspendimos esta cuenta por una actividad que puede incumplir nuestras condiciones o poner en riesgo el servicio.',
  'suspension.review':
    'Puedes pedir una revisión: inicia sesión en la página de abajo.',
  'caseMail.signIn': 'Iniciar sesión',
  'caseMail.reference': 'Número de referencia: {ref}',
  'appealReceived.subject': 'Hemos recibido tu apelación - DavinTrade',
  'appealReceived.heading': 'Hemos recibido tu apelación',
  'appealReceived.body':
    'Una persona la revisará. Nuestro objetivo es hacerlo en un plazo de 3 días.',
  'appealKept.subject': 'Hemos revisado tu apelación - DavinTrade',
  'appealKept.heading': 'Hemos revisado tu apelación',
  'appealKept.body':
    'La suspensión se mantiene. Si tienes preguntas, escribe a {email} e indica {ref}.',
  'accessRestored.subject': 'Tu acceso se ha restablecido - DavinTrade',
  'accessRestored.heading': 'Tu acceso se ha restablecido',
  'accessRestored.body':
    'Hemos revisado tu cuenta y restablecido el acceso. Vuelve a iniciar sesión.',
  'accountClosed.subject': 'Tu cuenta se ha cerrado - DavinTrade',
  'accountClosed.heading': 'Tu cuenta se ha cerrado',
  'accountClosed.body':
    'Tras revisarla, hemos cerrado esta cuenta de forma permanente. Si crees que es un error, escribe a {email} e indica {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject':
    'Tu pase PRO de {days} días está activo - DavinTrade',
  'remitConfirmed.heading': 'Pago confirmado',
  'remitConfirmed.body':
    'Hemos confirmado tu pago del pedido **{reference}**. Tu pase PRO de **{days}** días está activo.',
  'remitConfirmed.price': '**Precio del pase:** {price}',
  'remitConfirmed.expires': '**Tu acceso PRO está activo hasta:** {date}',
  'remitRenewal.subject': 'Tu pase PRO termina el {date}',
  'remitRenewal.heading': 'Es hora de renovar tu pase PRO',
  'remitRenewal.body':
    'Tu pase PRO termina el {date}. No se renueva automáticamente.',
  'remitRenewal.price':
    'Un nuevo pase de {days} días cuesta actualmente {price}. Si renuevas antes de que termine, los nuevos días se suman a los actuales.',
  'remitRenewal.button': 'Renovar tu pase',
  'remitProvisional.subject':
    'Tu pase PRO está activo mientras terminamos la comprobación - DavinTrade',
  'remitProvisional.heading': 'Tu pase PRO está activo provisionalmente',
  'remitProvisional.body':
    'Tu pase PRO del pedido **{reference}** está activo y todavía estamos terminando de comprobar tu pago.',
  'remitProvisional.limits':
    'Hasta el {date}, algunas funciones de alto consumo están limitadas, como las consultas de IA, la conexión de más dispositivos y las exportaciones masivas.',
  'remitProvisional.noRepay':
    'No necesitas volver a pagar. Conserva el comprobante de tu pago.',
  'remitRevoked.subject': 'Tu pase PRO ha sido retirado - DavinTrade',
  'remitRevoked.heading': 'Pase PRO retirado',
  'remitRevoked.body':
    'Hemos revisado el pedido **{reference}** y no hemos podido confirmar que el pago haya llegado. Se han eliminado los días PRO de este pedido.',
  'remitRevoked.contact':
    'Si crees que es un error, escribe a {email} e indica {reference}.',
  'remitAgent.open': 'Abrir tu panel de agente',
  'remitNewProof.subject': 'Nuevo pago por verificar: {reference} - DavinTrade',
  'remitNewProof.heading': 'Nuevo pago por verificar',
  'remitNewProof.body':
    'Un cliente ha subido un comprobante de pago del pedido **{reference}**.',
  'remitNewProof.action':
    'Revisa la app de tu banco y confirma la recepción antes de **{deadline}**. Si tu banco aún está procesando el dinero, marca el pedido como Pending Clearing.',
  'remitNewProof.queue':
    'Si confirmas a tiempo, seguirás recibiendo nuevos pedidos de clientes.',
  'remitSlaReminder.subject':
    'Recordatorio: el pedido {reference} te está esperando - DavinTrade',
  'remitSlaReminder.heading': 'Un pedido te está esperando',
  'remitSlaReminder.body':
    'El pedido **{reference}** sigue pendiente. Revisa la app de tu banco y confirma la recepción antes de **{deadline}** para que tu turno en la cola siga activo.',
  'remitSlaFinal.subject':
    'Último aviso: confirma el pedido {reference} - DavinTrade',
  'remitSlaFinal.heading': 'Último aviso',
  'remitSlaFinal.body':
    'Si no confirmas la recepción del pedido **{reference}** antes de **{deadline}**, o no lo marcas como Pending Clearing por una transferencia lenta, tu cuenta se pausará automáticamente.',
  'remitSlaFinal.loss':
    'A partir de entonces, los próximos pedidos de clientes y su comisión de remesa irán a otros agentes activos de tu país.',
  'remitPaused.subject': 'Tu cuenta de agente está en pausa - DavinTrade',
  'remitPaused.heading': 'Tu cuenta de agente está en pausa',
  'remitPaused.body':
    'Los nuevos pedidos de clientes y sus comisiones de remesa van ahora a otros agentes activos de tu país.',
  'remitPaused.resume':
    'Seguirá así hasta que se resuelvan tus pedidos pendientes y se reactive tu cuenta. Abre tu panel para responderlos.',
  'remitAdmin.subject':
    'Urgente: el pedido de remesa {reference} necesita una decisión - DavinTrade',
  'remitAdmin.heading': 'Pedido de remesa urgente',
  'remitAdmin.body':
    'El pedido **{reference}** necesita ahora una decisión de un administrador.',
  'remitAdmin.open': 'Abrir la administración de remesas',
};
