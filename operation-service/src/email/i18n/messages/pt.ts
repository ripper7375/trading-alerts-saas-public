import type { EmailMessages } from './en-US';

/** European Portuguese. */
export const pt: EmailMessages = {
  'common.greeting': 'Olá {name},',
  'common.userFallback': 'utilizador',
  'common.questions':
    'Se tiver alguma dúvida, responda a este e-mail ou visite o nosso centro de ajuda.',
  'common.signature': 'A equipa {app}',
  'common.needHelpContact': 'Precisa de ajuda? Contacte-nos em {email}',
  'common.needHelpReply':
    'Precisa de ajuda? Responda a este e-mail ou contacte-nos em {email}',
  'common.securityAlertsNote':
    'Recebe este e-mail porque tem os alertas de segurança ativados.',
  'common.manageNotifications': 'Gerir as preferências de notificação',

  'label.time': 'Hora:',
  'label.location': 'Localização:',
  'label.ipAddress': 'Endereço IP:',
  'label.device': 'Dispositivo:',
  'label.browser': 'Navegador:',
  'label.os': 'Sistema operativo:',

  'value.unknown': 'Desconhecido',
  'value.unknownLocation': 'Localização desconhecida',
  'value.device.desktop': 'Computador',
  'value.device.mobile': 'Telemóvel',
  'value.device.tablet': 'Tablet',

  'billing.perMonth': '{price}/mês',
  'billing.perYear': '{price}/ano',
  'billing.perThreeDays': '{price}/3 dias',
  'billing.perFourMonths': '{price}/4 meses',

  'security.changePassword': 'Altere a sua palavra-passe imediatamente',
  'security.secureButton': 'Proteger a minha conta',

  'freeTier.xauusd': 'XAUUSD (ouro) em M5 e M15',
  'freeTier.marketData':
    'Dados de mercado completos e sobreposições de indicadores',
  'freeTier.noAlerts': 'Sem alertas de preço (funcionalidade PRO)',

  'welcome.title': 'Bem-vindo ao DavinTrade',
  'welcome.heading': 'Bem-vindo ao DavinTrade, {name}!',
  'welcome.body':
    'A sua conta foi criada com sucesso. Já pode configurar o seu primeiro alerta de preço!',
  'welcome.getStarted': 'Como começar:',
  'welcome.step1': 'Abra o gráfico XAUUSD em M5 ou M15',
  'welcome.step2': 'Explore as sobreposições de canais e de estrutura',
  'welcome.step3': 'Personalize as suas preferências de notificação',
  'welcome.button': 'Ir para a bancada',
  'welcome.subject': 'Bem-vindo ao DavinTrade!',

  'affiliateWelcome.title': 'Bem-vindo ao programa de afiliados',
  'affiliateWelcome.heading': 'Já é um parceiro afiliado, {name}!',
  'affiliateWelcome.body':
    'A sua conta de afiliado está ativa. Gerámos os seus primeiros {count} códigos de referência — já estão disponíveis no seu painel.',
  'affiliateWelcome.button': 'Ir para o painel de afiliados',
  'affiliateWelcome.footer':
    'Os pagamentos são enviados através da Wise quando o seu saldo ultrapassar o mínimo mensal. Se tiver alguma dúvida, responda a este e-mail ou visite o nosso centro de ajuda.',
  'affiliateWelcome.subject': 'Já é um parceiro afiliado - DavinTrade',

  'verify.heading': 'Confirme o seu endereço de e-mail',
  'verify.body':
    'Olá {name}, clique no botão abaixo para confirmar o seu endereço de e-mail e ativar a sua conta.',
  'verify.button': 'Confirmar endereço de e-mail',
  'verify.ignore':
    'Se não criou uma conta no DavinTrade, pode ignorar este e-mail com segurança.',
  'verify.expiry': 'Esta ligação expira dentro de 24 horas.',
  'verify.subject': 'Confirme o seu e-mail - DavinTrade',

  'reset.heading': 'Repor a palavra-passe',
  'reset.body':
    'Olá {name}, recebemos um pedido para repor a sua palavra-passe. Clique no botão abaixo para criar uma nova.',
  'reset.button': 'Repor a palavra-passe',
  'reset.ignore':
    'Se não pediu para repor a palavra-passe, pode ignorar este e-mail. A sua palavra-passe permanecerá inalterada.',
  'reset.expiry': 'Esta ligação expira dentro de 1 hora.',
  'reset.subject': 'Repor a palavra-passe - DavinTrade',

  'newDevice.signedOut':
    'Em resultado deste início de sessão, terminámos a sessão nestes dispositivos: {devices}',
  'newDevice.heading': 'Início de sessão detetado num dispositivo novo',
  'newDevice.body':
    'Olá {name}, detetámos um início de sessão na sua conta DavinTrade a partir de um dispositivo novo:',
  'newDevice.ifYou':
    '**Se foi você:** não precisa de fazer nada. Pode ignorar este e-mail.',
  'newDevice.ifNotYou':
    '**Se não foi você:** alguém pode ter acesso à sua conta. Recomendamos que:',
  'newDevice.tip2':
    'Reveja as suas sessões ativas e termine a sessão nos dispositivos desconhecidos',
  'newDevice.tip3': 'Ative a autenticação de dois fatores para maior segurança',
  'newDevice.subject':
    'Alerta de segurança: início de sessão detetado num dispositivo novo',

  'passwordChanged.heading': 'Palavra-passe alterada com sucesso',
  'passwordChanged.body':
    'Olá {name}, a palavra-passe da sua conta DavinTrade foi alterada.',
  'passwordChanged.ifYou':
    '**Se fez esta alteração:** não precisa de fazer nada. A sua conta está segura.',
  'passwordChanged.ifNotYou':
    '**Se não fez esta alteração:** a sua conta pode estar comprometida. Por favor:',
  'passwordChanged.tip1':
    'Reponha imediatamente a sua palavra-passe através da opção «Esqueceu-se da palavra-passe?»',
  'passwordChanged.tip2':
    'Verifique se a sua conta tem alterações não autorizadas',
  'passwordChanged.tip3':
    'Contacte a nossa equipa de suporte se precisar de ajuda',
  'passwordChanged.subject': 'Alerta de segurança: palavra-passe alterada',

  'twoFactorEnabled.heading': 'Autenticação de dois fatores ativada',
  'twoFactorEnabled.body':
    'Olá {name}, a autenticação de dois fatores foi ativada com sucesso na sua conta DavinTrade.',
  'twoFactorEnabled.remindersHeading': 'Lembretes importantes:',
  'twoFactorEnabled.reminder1':
    'Guarde os seus códigos de recuperação num local seguro',
  'twoFactorEnabled.reminder2':
    'Vai precisar da sua aplicação de autenticação para iniciar sessão',
  'twoFactorEnabled.reminder3':
    'Se perder o acesso à aplicação de autenticação, utilize um código de recuperação',
  'twoFactorEnabled.ifNotYou':
    '**Se não ativou a autenticação de dois fatores:** a sua conta pode estar comprometida. Contacte o suporte imediatamente.',
  'twoFactorEnabled.button': 'Gerir as definições de segurança',
  'twoFactorEnabled.subject':
    'Alerta de segurança: autenticação de dois fatores ativada',

  'twoFactorDisabled.heading': 'Autenticação de dois fatores desativada',
  'twoFactorDisabled.body':
    'Olá {name}, a autenticação de dois fatores foi desativada na sua conta DavinTrade.',
  'twoFactorDisabled.warning':
    'A sua conta está agora menos segura sem a autenticação de dois fatores.',
  'twoFactorDisabled.ifYou':
    '**Se foi você que a desativou:** recomendamos que a volte a ativar para máxima segurança.',
  'twoFactorDisabled.ifNotYou':
    '**Se não foi você que a desativou:** a sua conta pode estar comprometida. Por favor:',
  'twoFactorDisabled.tip2': 'Volte a ativar a autenticação de dois fatores',
  'twoFactorDisabled.tip3':
    'Verifique se a sua conta tem alterações não autorizadas',
  'twoFactorDisabled.subject':
    'Alerta de segurança: autenticação de dois fatores desativada',

  'payoutDetails.heading': 'Dados de pagamento alterados',
  'payoutDetails.body':
    'Olá {name}, foram adicionados ou alterados os dados de pagamento da sua conta de afiliado DavinTrade.',
  'payoutDetails.resellerBody':
    'Olá {name}, foram adicionados ou alterados os dados de pagamento da sua conta de revendedor DavinTrade.',
  'payoutDetails.resellerDashboard': 'Abrir o painel de revendedor',
  'payoutDetails.holdLabel': 'Pagamentos retidos até:',
  'payoutDetails.hold':
    'Para sua proteção, os pagamentos para estes dados ficam retidos durante {hours} horas. Os seus ganhos estão seguros e serão pagos quando a retenção terminar.',
  'payoutDetails.ifYou':
    '**Se fez esta alteração:** não precisa de fazer nada.',
  'payoutDetails.ifNotYou':
    '**Se não fez esta alteração:** a sua conta pode estar comprometida. Por favor:',
  'payoutDetails.tip2':
    'Contacte a nossa equipa de suporte antes de a retenção terminar',
  'payoutDetails.tip3':
    'Verifique se a sua conta tem alterações não autorizadas',
  'payoutDetails.subject':
    'Alerta de segurança: os seus dados de pagamento foram alterados',

  'accountDeletion.heading': 'Confirme a eliminação da sua conta',
  'accountDeletion.body':
    'Olá {name}, recebemos um pedido para eliminar permanentemente a sua conta DavinTrade.',
  'accountDeletion.confirmIntro':
    '**Para prosseguir,** confirme a eliminação com o botão abaixo. Esta ação não pode ser anulada.',
  'accountDeletion.confirmButton': 'Confirmar eliminação da conta',
  'accountDeletion.cancelIntro':
    '**Se mudou de ideias ou não foi você,** cancele antes o pedido:',
  'accountDeletion.cancelButton': 'Cancelar o pedido de eliminação',
  'accountDeletion.expiry':
    'Estas ligações expiram em {date}. Quem tiver estas ligações pode agir sobre o seu pedido, por isso não reencaminhe este e-mail.',
  'accountDeletion.subject': 'Confirme a eliminação da sua conta - DavinTrade',

  'subscription.heading': 'Subscrição confirmada!',
  'subscription.body':
    'Olá {name}, a sua subscrição **{plan}** está agora ativa.',
  'subscription.planDetails': 'Detalhes do plano',
  'subscription.tier': 'Nível:',
  'subscription.billing': 'Faturação:',
  'subscription.trial':
    'Teste gratuito: o seu cartão não será cobrado até ao fim do período de teste.',
  'subscription.carried':
    'Ainda tinha dias do seu plano ou período de teste anterior. Foram mantidos: o seu novo pagamento começa depois deles. **Dias transferidos:** {days}. **O seu PRO decorre agora até:** {date}.',
  'subscription.proHeading': 'O que inclui o Pro:',
  'subscription.pro1': '**100 alertas de preço**',
  'subscription.pro2':
    '**Alertas de linhas do motor de desenho** - Desenhe uma linha no gráfico e seja avisado quando o preço lhe tocar',
  'subscription.pro3':
    '**Visualização multi-timeframe** - Sobreponha a estrutura de M5 nos gráficos de M15',
  'subscription.pro4':
    '**Informação exclusiva de XAUUSD** - Dados completos dos indicadores M5/M15 (todas as 79 colunas)',
  'subscription.freeHeading': 'O seu plano gratuito inclui:',
  'subscription.free1': '**XAUUSD (ouro)** - gráficos M5 e M15',
  'subscription.free2':
    '**Dados completos dos indicadores** - Os mesmos dados de mercado do Pro',
  'subscription.upgradeLead':
    '{link} para ter alertas, alertas de linhas e vista multi-timeframe!',
  'subscription.upgradeLink': 'Passe para o Pro',
  'subscription.subject': 'Subscrição {plan} confirmada',

  'cancellation.heading': 'Subscrição cancelada',
  'cancellation.body': 'A sua subscrição PRO do {app} foi cancelada.',
  'cancellation.freeAccess': 'Agora tem acesso ao nível FREE:',
  'cancellation.changedMind': 'Mudou de ideias?',
  'cancellation.upgradeAgain':
    'Pode voltar a subscrever a qualquer momento para recuperar o acesso a todas as funcionalidades PRO.',
  'cancellation.button': 'Ver preços',
  'cancellation.thanks': 'Obrigado por experimentar o PRO!',
  'cancellation.subject': 'A sua subscrição PRO foi cancelada',

  'paymentFailed.heading': 'Falha no pagamento',
  'paymentFailed.body':
    'Não conseguimos processar o seu pagamento do {app} PRO ({amount}).',
  'paymentFailed.reason': '**Motivo:** {reason}',
  'paymentFailed.action':
    '**Atualize o seu método de pagamento nos próximos 3 dias** para manter o acesso PRO.',
  'paymentFailed.monthlyAtRisk':
    'Mantenha o seu plano mensal: pague a fatura em aberto ou atualize o seu cartão. Se o plano for cancelado, poderá não conseguir voltar à faturação mensal.',
  'paymentFailed.button': 'Atualizar método de pagamento',
  'paymentFailed.downgrade':
    'Se o problema não for resolvido, a sua conta passará para o nível FREE.',
  'paymentFailed.subject': 'Falha no pagamento - Ação necessária',

  'receipt.title': 'Recibo de pagamento',
  'receipt.heading': 'Pagamento efetuado com sucesso',
  'receipt.body': 'O seu pagamento foi efetuado com sucesso!',
  'receipt.description': 'Descrição',
  'receipt.descriptionValue': '{app} PRO - Mensal',
  'receipt.amount': 'Montante',
  'receipt.date': 'Data',
  'receipt.nextBilling': 'Próxima data de faturação',
  'receipt.button': 'Transferir fatura',
  'receipt.thanks': 'Obrigado por ser membro PRO!',
  'receipt.subject': 'Recibo de pagamento - {app} PRO',

  'canceled.heading': 'Subscrição cancelada',
  'canceled.body': 'A sua subscrição **{plan}** foi cancelada.',
  'canceled.accessUntil': '**Acesso até:** {date}',
  'canceled.accessNote': 'Continuará a ter acesso {plan} até {date}.',
  'canceled.afterwards':
    'Depois disso, a sua conta voltará ao plano **Free**, que inclui:',
  'canceled.reactivate': 'Mudou de ideias? {link}',
  'canceled.reactivateLink': 'Reative a sua subscrição',
  'canceled.subject': 'Subscrição cancelada - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Subscrição retomada',
  'resumed.body': 'A sua subscrição **{plan}** vai continuar.',
  'resumed.nextBilling': '**Próxima data de faturação:** {date}',
  'resumed.note':
    'O seu cancelamento foi retirado. Mantém o acesso completo ao {plan} e a sua subscrição será renovada automaticamente em {date}.',
  'resumed.manage': 'Pode rever a sua subscrição em qualquer altura. {link}',
  'resumed.manageLink': 'Abrir as definições de faturação',
  'resumed.subject': 'A sua subscrição {plan} vai continuar - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Mudança para faturação anual',
  'upgraded.body':
    'A sua subscrição **{plan}** passa a ser faturada anualmente.',
  'upgraded.charged': '**Cobrado hoje:** {amount}',
  'upgraded.price': '**Preço anual:** {price}',
  'upgraded.nextBilling': '**Próxima data de faturação:** {date}',
  'upgraded.firstCharge': '**Primeira cobrança:** {date}',
  'upgraded.note':
    'A cobrança de hoje é o preço anual menos o crédito pela parte não utilizada do seu período mensal atual.',
  'upgraded.trialNote':
    'O seu período de teste gratuito continua e hoje não foi cobrado nada. A sua primeira cobrança, ao preço anual, será em {date}.',
  'upgraded.subject': 'Passou a ter faturação anual - DavinTrade',
  'switchScheduled.heading': 'Mudança para faturação mensal agendada',
  'switchScheduled.body':
    'A sua subscrição **{plan}** passará para a faturação mensal em {date}.',
  'switchScheduled.date': '**Data da mudança:** {date}',
  'switchScheduled.price': '**Preço mensal a partir dessa data:** {price}',
  'switchScheduled.note':
    'Mantém o seu acesso anual até {date}. Neste momento não é cobrado nem reembolsado nada e não há crédito pelo ano em curso.',
  'switchScheduled.keep':
    'Mudou de ideias? Pode manter a faturação anual antes dessa data. {link}',
  'switchScheduled.subject':
    'A sua mudança para faturação mensal está agendada - DavinTrade',
  'planChange.manage': 'Pode rever a sua subscrição em qualquer altura. {link}',
  'planChange.manageLink': 'Abrir as definições de faturação',

  'commission.heading': 'Comissão ganha!',
  'commission.body':
    'Boas notícias! O seu código de afiliado acabou de ser utilizado e ganhou uma comissão.',
  'commission.codeUsed': 'Código utilizado',
  'commission.earned': 'Comissão ganha',
  'commission.total': 'Ganhos totais',
  'commission.rate':
    '**Taxa de comissão:** {percent} % das receitas da subscrição',
  'commission.button': 'Ver painel',
  'commission.subject': 'Comissão ganha! {amount} - {app}',
  'trialEnding.subject':
    'O seu período experimental gratuito termina em {date}',
  'trialEnding.heading': 'O seu período experimental gratuito está a terminar',
  'trialEnding.body':
    'O seu período experimental PRO gratuito termina em {date}.',
  'trialEnding.pay':
    'Para manter o PRO, pague por transferência bancária ou PromptPay antes dessa data. A página de pagamento mostra o montante atual.',
  'trialEnding.bonus':
    'Se transferir antes de o período experimental terminar, recebe um mês extra grátis.',
  'trialEnding.notice':
    'O seu período experimental PRO gratuito termina em {date}. Pague por transferência bancária ou PromptPay antes disso para manter o PRO.',
  'renewal.subject': 'O seu acesso PRO termina em {date}',
  'renewal.heading': 'Está na altura de renovar o seu acesso PRO',
  'renewal.body':
    'O seu acesso PRO pré-pago termina em {date}. Não é renovado automaticamente.',
  'renewal.pay':
    'Para continuar, pague por transferência bancária ou PromptPay. O novo período começa quando o atual terminar, por isso pagar antecipadamente não lhe faz perder dias.',
  'renewal.notice':
    'O seu acesso PRO termina em {date}. Renove por transferência bancária ou PromptPay; pagar antecipadamente não faz perder dias.',
  'reminder.otherwise':
    'Se não fizer nada, a sua conta regressa ao plano FREE. Nada é cobrado.',
  'reminder.payLink': 'Abrir a página de pagamento',
  'resellerRedeemed.subject': 'O seu passe PRO está ativo - DavinTrade',
  'resellerRedeemed.heading': 'Passe PRO ativado',
  'resellerRedeemed.body':
    'O seu código foi resgatado e foram adicionados **{days} dias** de PRO à sua conta.',
  'resellerRedeemed.expires': '**O seu passe PRO está ativo até:** {expiresAt}',
  'resellerRedeemed.manageLink': 'Abrir as definições de faturação',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'Para continuar com o PRO, resgate um passe PRO do seu revendedor ou escolha um plano.',
  'sample.redeemLink': 'Resgatar um código de passe PRO',
  'sample.plansLink': 'Ver planos',
  'sampleStarted.subject': 'A sua amostra gratuita PRO começou',
  'sampleStarted.heading': 'Bem-vindo ao PRO',
  'sampleStarted.body':
    'A sua amostra gratuita PRO está ativa. **Dias de PRO gratuito:** {days}.',
  'sampleStarted.expires': '**O seu acesso PRO gratuito termina em:** {date}',
  'sampleEnding.subject': 'A sua amostra gratuita PRO termina em {date}',
  'sampleEnding.heading': 'A sua amostra gratuita PRO está a terminar',
  'sampleEnding.body': 'A sua amostra gratuita PRO termina em {date}.',
  'sampleEnding.notice':
    'A sua amostra gratuita PRO termina em {date}. Resgate um passe PRO do seu revendedor ou escolha um plano.',
  'resellerWaiting.subject':
    'Um cliente está à espera do código {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'Um cliente está à espera',
  'resellerWaiting.body':
    'Um cliente registou o seu código **{sequenceLabel}** e está à espera. É ativado quando a DavinTrade confirmar o seu pagamento.',
  'claimClosed.subject': 'O seu código já não pode ser ativado - DavinTrade',
  'claimClosed.heading': 'Código já não disponível',
  'claimClosed.body':
    'O código terminado em **{codeLast4}** do revendedor **{partnerHandle}** foi cancelado ou expirou antes de ser ativado. Não volte a pagar por ele. Peça ao seu revendedor uma substituição ou um reembolso.',
  'claimClosed.redeem': 'Resgatar outro código',
  'claimClosed.directory':
    'Procurar este revendedor no diretório de revendedores',
  'codeReported.subject': 'Um comprador denunciou um código - DavinTrade',
  'codeReported.heading': 'Nova denúncia de código',
  'codeReported.body': 'Motivo: **{kind}**. Nome do revendedor: **{handle}**.',
  'codeReported.open': 'Abrir as denúncias de códigos',
  'adminQueue.subject':
    'Há pagamentos de revendedores à sua espera - DavinTrade',
  'adminQueue.heading': 'À espera da sua verificação',
  'adminQueue.body':
    'Pagamentos por verificar: **{pendingPayments}**. Compradores à espera de ativação: **{waitingBuyers}**.',
  'adminQueue.open': 'Abrir a fila de ativação',
  'codeAppealFiled.subject':
    'Um comprador reclamou sobre um código de revendedor - DavinTrade',
  'codeAppealFiled.heading': 'Nova reclamação',
  'codeAppealFiled.body':
    'Um comprador aguarda a sua decisão. Nome do revendedor: **{handle}**.',
  'codeAppealFiled.open': 'Abrir as reclamações',
  'codeAppealGranted.subject': 'A sua reclamação foi aceite - DavinTrade',
  'codeAppealGranted.heading': 'A sua reclamação foi aceite',
  'codeAppealGranted.body':
    'A DavinTrade emitiu-lhe um código de **{days}** dias de PRO. Está na página de resgate: introduza-o lá para ativar.',
  'codeAppealRejected.subject':
    'A nossa resposta à sua reclamação - DavinTrade',
  'codeAppealRejected.heading': 'A nossa resposta à sua reclamação',
  'codeAppealRejected.body':
    'Não pudemos aceitar a sua reclamação. O motivo aparece na página de resgate.',
  'codeAppeal.redeem': 'Abrir a página de resgate',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'A sua conta está suspensa - DavinTrade',
  'suspension.heading': 'A sua conta está suspensa',
  'suspension.body':
    'Suspendemos esta conta devido a atividade que pode violar os nossos termos ou colocar o serviço em risco.',
  'suspension.review':
    'Pode pedir uma revisão: inicie sessão na página abaixo.',
  'caseMail.signIn': 'Iniciar sessão',
  'caseMail.reference': 'Número de referência: {ref}',
  'appealReceived.subject': 'Recebemos a sua contestação - DavinTrade',
  'appealReceived.heading': 'Recebemos a sua contestação',
  'appealReceived.body':
    'Uma pessoa vai analisá-la. O nosso objetivo é fazê-lo no prazo de 3 dias.',
  'appealKept.subject': 'Analisámos a sua contestação - DavinTrade',
  'appealKept.heading': 'Analisámos a sua contestação',
  'appealKept.body':
    'A suspensão mantém-se. Se tiver questões, escreva para {email} e indique {ref}.',
  'accessRestored.subject': 'O seu acesso foi restabelecido - DavinTrade',
  'accessRestored.heading': 'O seu acesso foi restabelecido',
  'accessRestored.body':
    'Analisámos a sua conta e restabelecemos o acesso. Inicie sessão novamente.',
  'accountClosed.subject': 'A sua conta foi encerrada - DavinTrade',
  'accountClosed.heading': 'A sua conta foi encerrada',
  'accountClosed.body':
    'Após análise, encerrámos esta conta de forma permanente. Se considera que se trata de um erro, escreva para {email} e indique {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject':
    'O seu passe PRO de {days} dias está ativo - DavinTrade',
  'remitConfirmed.heading': 'Pagamento confirmado',
  'remitConfirmed.body':
    'Confirmámos o seu pagamento da encomenda **{reference}**. O seu passe PRO de **{days}** dias está ativo.',
  'remitConfirmed.price': '**Preço do passe:** {price}',
  'remitConfirmed.expires': '**O seu acesso PRO está ativo até:** {date}',
  'remitRenewal.subject': 'O seu passe PRO termina em {date}',
  'remitRenewal.heading': 'Está na hora de renovar o seu passe PRO',
  'remitRenewal.body':
    'O seu passe PRO termina em {date}. Não é renovado automaticamente.',
  'remitRenewal.price':
    'Um novo passe de {days} dias custa atualmente {price}. Se renovar antes do fim, os novos dias são somados aos atuais.',
  'remitRenewal.button': 'Renovar o seu passe',
  'remitProvisional.subject':
    'O seu passe PRO está ativo enquanto concluímos a verificação - DavinTrade',
  'remitProvisional.heading': 'O seu passe PRO está ativo para já',
  'remitProvisional.body':
    'O seu passe PRO da encomenda **{reference}** está ativo e ainda estamos a concluir a verificação do seu pagamento.',
  'remitProvisional.limits':
    'Até {date}, algumas funcionalidades pesadas ficam limitadas, como pedidos de IA, a ligação de mais dispositivos e exportações em massa.',
  'remitProvisional.noRepay':
    'Não precisa de pagar novamente. Guarde o comprovativo do pagamento.',
  'remitRevoked.subject': 'O seu passe PRO foi retirado - DavinTrade',
  'remitRevoked.heading': 'Passe PRO retirado',
  'remitRevoked.body':
    'Analisámos a encomenda **{reference}** e não conseguimos confirmar a receção do pagamento. Os dias PRO desta encomenda foram removidos.',
  'remitRevoked.contact':
    'Se considera que se trata de um erro, escreva para {email} e indique {reference}.',
  'remitAgent.open': 'Abrir o seu painel de agente',
  'remitNewProof.subject':
    'Novo pagamento para verificar: {reference} - DavinTrade',
  'remitNewProof.heading': 'Novo pagamento para verificar',
  'remitNewProof.body':
    'Um cliente carregou um comprovativo de pagamento da encomenda **{reference}**.',
  'remitNewProof.action':
    'Consulte a aplicação do seu banco e confirme a receção até **{deadline}**. Se o banco ainda estiver a processar o dinheiro, marque a encomenda como Pending Clearing.',
  'remitNewProof.queue':
    'Ao confirmar a tempo, continua a receber novas encomendas de clientes.',
  'remitSlaReminder.subject':
    'Lembrete: a encomenda {reference} está à sua espera - DavinTrade',
  'remitSlaReminder.heading': 'Há uma encomenda à sua espera',
  'remitSlaReminder.body':
    'A encomenda **{reference}** continua a aguardar. Consulte a aplicação do seu banco e confirme a receção até **{deadline}** para manter o seu lugar na fila.',
  'remitSlaFinal.subject':
    'Último aviso: confirme a encomenda {reference} - DavinTrade',
  'remitSlaFinal.heading': 'Último aviso',
  'remitSlaFinal.body':
    'Se não confirmar a receção da encomenda **{reference}** até **{deadline}**, ou não a marcar como Pending Clearing no caso de uma transferência lenta, a sua conta será suspensa automaticamente.',
  'remitSlaFinal.loss':
    'A partir daí, as próximas encomendas de clientes e a respetiva taxa de remessa vão para outros agentes ativos no seu país.',
  'remitPaused.subject': 'A sua conta de agente está em pausa - DavinTrade',
  'remitPaused.heading': 'A sua conta de agente está em pausa',
  'remitPaused.body':
    'As novas encomendas de clientes e as respetivas taxas de remessa vão agora para outros agentes ativos no seu país.',
  'remitPaused.resume':
    'Mantém-se assim até as suas encomendas pendentes serem resolvidas e a sua conta ser reativada. Abra o painel para lhes responder.',
  'remitAdmin.subject':
    'Urgente: a encomenda de remessa {reference} precisa de uma decisão - DavinTrade',
  'remitAdmin.heading': 'Encomenda de remessa urgente',
  'remitAdmin.body':
    'A encomenda **{reference}** precisa agora da decisão de um administrador.',
  'remitAdmin.open': 'Abrir a administração de remessas',
};
