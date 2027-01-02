import type { EmailMessages } from './en-US';

/** Brazilian Portuguese. */
export const ptBR: EmailMessages = {
  'common.greeting': 'Olá, {name},',
  'common.userFallback': 'usuário',
  'common.questions':
    'Se tiver alguma dúvida, responda a este e-mail ou acesse nossa central de ajuda.',
  'common.signature': 'A equipe {app}',
  'common.needHelpContact': 'Precisa de ajuda? Fale conosco em {email}',
  'common.needHelpReply':
    'Precisa de ajuda? Responda a este e-mail ou fale conosco em {email}',
  'common.securityAlertsNote':
    'Você está recebendo este e-mail porque os alertas de segurança estão ativados.',
  'common.manageNotifications': 'Gerenciar preferências de notificação',

  'label.time': 'Hora:',
  'label.location': 'Localização:',
  'label.ipAddress': 'Endereço IP:',
  'label.device': 'Dispositivo:',
  'label.browser': 'Navegador:',
  'label.os': 'Sistema operacional:',

  'value.unknown': 'Desconhecido',
  'value.unknownLocation': 'Localização desconhecida',
  'value.device.desktop': 'Computador',
  'value.device.mobile': 'Celular',
  'value.device.tablet': 'Tablet',

  'billing.perMonth': '{price}/mês',
  'billing.perYear': '{price}/ano',
  'billing.perThreeDays': '{price}/3 dias',
  'billing.perFourMonths': '{price}/4 meses',

  'security.changePassword': 'Altere sua senha imediatamente',
  'security.secureButton': 'Proteger minha conta',

  'freeTier.xauusd': 'XAUUSD (ouro) em M5 e M15',
  'freeTier.marketData':
    'Dados de mercado completos e sobreposições de indicadores',
  'freeTier.noAlerts': 'Sem alertas de preço (recurso PRO)',

  'welcome.title': 'Boas-vindas ao DavinTrade',
  'welcome.heading': 'Boas-vindas ao DavinTrade, {name}!',
  'welcome.body':
    'Sua conta foi criada com sucesso. Agora você já pode configurar seu primeiro alerta de preço!',
  'welcome.getStarted': 'Primeiros passos:',
  'welcome.step1': 'Abra o gráfico de XAUUSD em M5 ou M15',
  'welcome.step2': 'Explore as sobreposições de canais e de estrutura',
  'welcome.step3': 'Personalize suas preferências de notificação',
  'welcome.button': 'Ir para a bancada',
  'welcome.subject': 'Boas-vindas ao DavinTrade!',

  'affiliateWelcome.title': 'Boas-vindas ao programa de afiliados',
  'affiliateWelcome.heading': 'Você agora é um parceiro afiliado, {name}!',
  'affiliateWelcome.body':
    'Sua conta de afiliado está ativa. Geramos seus primeiros {count} códigos de indicação — eles já estão disponíveis no seu painel.',
  'affiliateWelcome.button': 'Ir para o painel de afiliados',
  'affiliateWelcome.footer':
    'Os pagamentos são enviados pela Wise quando seu saldo ultrapassa o mínimo mensal. Se tiver alguma dúvida, responda a este e-mail ou acesse nossa central de ajuda.',
  'affiliateWelcome.subject': 'Você é um parceiro afiliado - DavinTrade',

  'verify.heading': 'Confirme seu endereço de e-mail',
  'verify.body':
    'Olá, {name}, clique no botão abaixo para confirmar seu endereço de e-mail e ativar sua conta.',
  'verify.button': 'Confirmar endereço de e-mail',
  'verify.ignore':
    'Se você não criou uma conta no DavinTrade, pode ignorar este e-mail com segurança.',
  'verify.expiry': 'Este link expira em 24 horas.',
  'verify.subject': 'Confirme seu e-mail - DavinTrade',

  'reset.heading': 'Redefina sua senha',
  'reset.body':
    'Olá, {name}, recebemos uma solicitação para redefinir sua senha. Clique no botão abaixo para criar uma nova senha.',
  'reset.button': 'Redefinir senha',
  'reset.ignore':
    'Se você não solicitou a redefinição de senha, pode ignorar este e-mail. Sua senha permanecerá a mesma.',
  'reset.expiry': 'Este link expira em 1 hora.',
  'reset.subject': 'Redefina sua senha - DavinTrade',

  'newDevice.signedOut':
    'Em decorrência deste login, desconectamos estes dispositivos: {devices}',
  'newDevice.heading': 'Login detectado em um novo dispositivo',
  'newDevice.body':
    'Olá, {name}, detectamos um login na sua conta do DavinTrade a partir de um novo dispositivo:',
  'newDevice.ifYou':
    '**Se foi você:** nenhuma ação é necessária. Você pode ignorar este e-mail.',
  'newDevice.ifNotYou':
    '**Se não foi você:** alguém pode ter acesso à sua conta. Recomendamos:',
  'newDevice.tip2':
    'Revise suas sessões ativas e saia dos dispositivos desconhecidos',
  'newDevice.tip3': 'Ative a autenticação de dois fatores para mais segurança',
  'newDevice.subject':
    'Alerta de segurança: login detectado em um novo dispositivo',

  'passwordChanged.heading': 'Senha alterada com sucesso',
  'passwordChanged.body':
    'Olá, {name}, a senha da sua conta do DavinTrade foi alterada.',
  'passwordChanged.ifYou':
    '**Se você fez essa alteração:** nenhuma ação é necessária. Sua conta está segura.',
  'passwordChanged.ifNotYou':
    '**Se você não fez essa alteração:** sua conta pode estar comprometida. Por favor:',
  'passwordChanged.tip1':
    'Redefina sua senha imediatamente usando a opção "Esqueci minha senha"',
  'passwordChanged.tip2':
    'Verifique se há alterações não autorizadas na sua conta',
  'passwordChanged.tip3':
    'Entre em contato com nosso suporte se precisar de ajuda',
  'passwordChanged.subject': 'Alerta de segurança: senha alterada',

  'twoFactorEnabled.heading': 'Autenticação de dois fatores ativada',
  'twoFactorEnabled.body':
    'Olá, {name}, a autenticação de dois fatores foi ativada com sucesso na sua conta do DavinTrade.',
  'twoFactorEnabled.remindersHeading': 'Lembretes importantes:',
  'twoFactorEnabled.reminder1':
    'Guarde seus códigos de backup em um local seguro',
  'twoFactorEnabled.reminder2':
    'Você precisará do seu aplicativo autenticador para fazer login',
  'twoFactorEnabled.reminder3':
    'Se perder o acesso ao autenticador, use um código de backup',
  'twoFactorEnabled.ifNotYou':
    '**Se você não ativou a autenticação de dois fatores:** sua conta pode estar comprometida. Entre em contato com o suporte imediatamente.',
  'twoFactorEnabled.button': 'Gerenciar configurações de segurança',
  'twoFactorEnabled.subject':
    'Alerta de segurança: autenticação de dois fatores ativada',

  'twoFactorDisabled.heading': 'Autenticação de dois fatores desativada',
  'twoFactorDisabled.body':
    'Olá, {name}, a autenticação de dois fatores foi desativada na sua conta do DavinTrade.',
  'twoFactorDisabled.warning':
    'Sua conta está menos segura sem a autenticação de dois fatores.',
  'twoFactorDisabled.ifYou':
    '**Se foi você que a desativou:** recomendamos ativá-la novamente para máxima segurança.',
  'twoFactorDisabled.ifNotYou':
    '**Se não foi você que a desativou:** sua conta pode estar comprometida. Por favor:',
  'twoFactorDisabled.tip2': 'Ative novamente a autenticação de dois fatores',
  'twoFactorDisabled.tip3':
    'Verifique se há alterações não autorizadas na sua conta',
  'twoFactorDisabled.subject':
    'Alerta de segurança: autenticação de dois fatores desativada',

  'payoutDetails.heading': 'Dados de pagamento alterados',
  'payoutDetails.body':
    'Olá, {name}, os dados de pagamento da sua conta de afiliado do DavinTrade foram adicionados ou alterados.',
  'payoutDetails.resellerBody':
    'Olá, {name}, os dados de pagamento da sua conta de revendedor da DavinTrade foram adicionados ou alterados.',
  'payoutDetails.resellerDashboard': 'Abrir o painel de revendedor',
  'payoutDetails.holdLabel': 'Pagamentos retidos até:',
  'payoutDetails.hold':
    'Para a sua proteção, os pagamentos para esses dados ficam retidos por {hours} horas. Seus ganhos estão seguros e serão pagos quando a retenção terminar.',
  'payoutDetails.ifYou':
    '**Se foi você que fez essa alteração:** nenhuma ação é necessária.',
  'payoutDetails.ifNotYou':
    '**Se não foi você que fez essa alteração:** sua conta pode estar comprometida. Por favor:',
  'payoutDetails.tip2':
    'Entre em contato com nossa equipe de suporte antes de a retenção terminar',
  'payoutDetails.tip3':
    'Verifique se há alterações não autorizadas na sua conta',
  'payoutDetails.subject':
    'Alerta de segurança: seus dados de pagamento foram alterados',

  'accountDeletion.heading': 'Confirme a exclusão da sua conta',
  'accountDeletion.body':
    'Olá, {name}, recebemos uma solicitação para excluir permanentemente sua conta do DavinTrade.',
  'accountDeletion.confirmIntro':
    '**Para continuar,** confirme a exclusão no botão abaixo. Esta ação não pode ser desfeita.',
  'accountDeletion.confirmButton': 'Confirmar exclusão da conta',
  'accountDeletion.cancelIntro':
    '**Se você mudou de ideia ou não foi você,** cancele a solicitação:',
  'accountDeletion.cancelButton': 'Cancelar solicitação de exclusão',
  'accountDeletion.expiry':
    'Estes links expiram em {date}. Qualquer pessoa com estes links pode agir sobre sua solicitação, portanto não encaminhe este e-mail.',
  'accountDeletion.subject': 'Confirme a exclusão da sua conta - DavinTrade',

  'subscription.heading': 'Assinatura confirmada!',
  'subscription.body': 'Olá, {name}, sua assinatura **{plan}** já está ativa.',
  'subscription.planDetails': 'Detalhes do plano',
  'subscription.tier': 'Nível:',
  'subscription.billing': 'Cobrança:',
  'subscription.trial':
    'Teste grátis: seu cartão não será cobrado até o fim do período de teste.',
  'subscription.carried':
    'Você ainda tinha dias do seu plano ou período de teste anterior. Eles foram mantidos: o seu novo pagamento começa depois deles. **Dias transferidos:** {days}. **Seu PRO agora vai até:** {date}.',
  'subscription.proHeading': 'O que você recebe com o Pro:',
  'subscription.pro1': '**100 alertas de preço**',
  'subscription.pro2':
    '**Alertas de linhas do motor de desenho** - Desenhe uma linha no gráfico e seja avisado quando o preço tocá-la',
  'subscription.pro3':
    '**Visualização multi-timeframe** - Sobreponha a estrutura de M5 aos gráficos de M15',
  'subscription.pro4':
    '**Informações exclusivas de XAUUSD** - Dados completos dos indicadores M5/M15 (todas as 79 colunas)',
  'subscription.freeHeading': 'Seu plano gratuito inclui:',
  'subscription.free1': '**XAUUSD (ouro)** - gráficos M5 e M15',
  'subscription.free2':
    '**Dados completos dos indicadores** - Os mesmos dados de mercado do Pro',
  'subscription.upgradeLead':
    '{link} para ter alertas, alertas de linhas e visão multi-timeframe!',
  'subscription.upgradeLink': 'Faça upgrade para o Pro',
  'subscription.subject': 'Assinatura {plan} confirmada',

  'cancellation.heading': 'Assinatura cancelada',
  'cancellation.body': 'Sua assinatura PRO do {app} foi cancelada.',
  'cancellation.freeAccess': 'Agora você tem acesso ao nível FREE:',
  'cancellation.changedMind': 'Mudou de ideia?',
  'cancellation.upgradeAgain':
    'Você pode fazer upgrade novamente a qualquer momento para recuperar o acesso a todos os recursos PRO.',
  'cancellation.button': 'Ver preços',
  'cancellation.thanks': 'Obrigado por experimentar o PRO!',
  'cancellation.subject': 'Sua assinatura PRO foi cancelada',

  'paymentFailed.heading': 'Falha no pagamento',
  'paymentFailed.body':
    'Não foi possível processar seu pagamento do {app} PRO ({amount}).',
  'paymentFailed.reason': '**Motivo:** {reason}',
  'paymentFailed.action':
    '**Atualize sua forma de pagamento em até 3 dias** para manter o acesso PRO.',
  'paymentFailed.monthlyAtRisk':
    'Mantenha seu plano mensal: pague a fatura em aberto ou atualize seu cartão. Se o plano for cancelado, talvez você não consiga voltar à cobrança mensal.',
  'paymentFailed.button': 'Atualizar forma de pagamento',
  'paymentFailed.downgrade':
    'Se não for resolvido, sua conta será rebaixada para o nível FREE.',
  'paymentFailed.subject': 'Falha no pagamento - Ação necessária',

  'receipt.title': 'Recibo de pagamento',
  'receipt.heading': 'Pagamento realizado com sucesso',
  'receipt.body': 'Seu pagamento foi realizado com sucesso!',
  'receipt.description': 'Descrição',
  'receipt.descriptionValue': '{app} PRO - Mensal',
  'receipt.amount': 'Valor',
  'receipt.date': 'Data',
  'receipt.nextBilling': 'Próxima data de cobrança',
  'receipt.button': 'Baixar fatura',
  'receipt.thanks': 'Obrigado por ser um membro PRO!',
  'receipt.subject': 'Recibo de pagamento - {app} PRO',

  'canceled.heading': 'Assinatura cancelada',
  'canceled.body': 'Sua assinatura **{plan}** foi cancelada.',
  'canceled.accessUntil': '**Acesso até:** {date}',
  'canceled.accessNote': 'Você continuará com acesso {plan} até {date}.',
  'canceled.afterwards':
    'Depois disso, sua conta voltará ao plano **Free**, que inclui:',
  'canceled.reactivate': 'Mudou de ideia? {link}',
  'canceled.reactivateLink': 'Reative sua assinatura',
  'canceled.subject': 'Assinatura cancelada - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Assinatura retomada',
  'resumed.body': 'Sua assinatura **{plan}** vai continuar.',
  'resumed.nextBilling': '**Próxima data de cobrança:** {date}',
  'resumed.note':
    'Seu cancelamento foi retirado. Você mantém o acesso completo ao {plan} e sua assinatura será renovada automaticamente em {date}.',
  'resumed.manage':
    'Você pode revisar sua assinatura a qualquer momento. {link}',
  'resumed.manageLink': 'Abrir as configurações de cobrança',
  'resumed.subject': 'Sua assinatura {plan} vai continuar - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Mudança para cobrança anual',
  'upgraded.body': 'Sua assinatura **{plan}** agora é cobrada anualmente.',
  'upgraded.charged': '**Cobrado hoje:** {amount}',
  'upgraded.price': '**Preço anual:** {price}',
  'upgraded.nextBilling': '**Próxima data de cobrança:** {date}',
  'upgraded.firstCharge': '**Primeira cobrança:** {date}',
  'upgraded.note':
    'A cobrança de hoje é o preço anual menos o crédito pela parte não utilizada do seu período mensal atual.',
  'upgraded.trialNote':
    'Seu teste gratuito continua e nada foi cobrado hoje. Sua primeira cobrança, pelo preço anual, será em {date}.',
  'upgraded.subject': 'Você agora tem cobrança anual - DavinTrade',
  'switchScheduled.heading': 'Mudança para cobrança mensal agendada',
  'switchScheduled.body':
    'Sua assinatura **{plan}** passará para a cobrança mensal em {date}.',
  'switchScheduled.date': '**Data da mudança:** {date}',
  'switchScheduled.price': '**Preço mensal a partir de então:** {price}',
  'switchScheduled.note':
    'Você mantém seu acesso anual até {date}. Nada é cobrado nem reembolsado agora, e não há crédito pelo ano em curso.',
  'switchScheduled.keep':
    'Mudou de ideia? Você pode manter a cobrança anual antes dessa data. {link}',
  'switchScheduled.subject':
    'Sua mudança para a cobrança mensal está agendada - DavinTrade',
  'planChange.manage':
    'Você pode revisar sua assinatura a qualquer momento. {link}',
  'planChange.manageLink': 'Abrir as configurações de cobrança',

  'commission.heading': 'Comissão recebida!',
  'commission.body':
    'Ótimas notícias! Seu código de afiliado acabou de ser usado e você ganhou uma comissão.',
  'commission.codeUsed': 'Código usado',
  'commission.earned': 'Comissão recebida',
  'commission.total': 'Ganhos totais',
  'commission.rate':
    '**Taxa de comissão:** {percent}% da receita das assinaturas',
  'commission.button': 'Ver painel',
  'commission.subject': 'Comissão recebida! {amount} - {app}',
  'trialEnding.subject': 'Seu teste grátis termina em {date}',
  'trialEnding.heading': 'Seu teste grátis está terminando',
  'trialEnding.body': 'Seu teste PRO grátis termina em {date}.',
  'trialEnding.pay':
    'Para manter o PRO, pague por transferência bancária ou PromptPay antes disso. A página de pagamento mostra o valor atual.',
  'trialEnding.bonus':
    'Se você transferir antes de o teste terminar, ganha um mês extra grátis.',
  'trialEnding.notice':
    'Seu teste PRO grátis termina em {date}. Pague por transferência bancária ou PromptPay antes disso para manter o PRO.',
  'renewal.subject': 'Seu acesso PRO termina em {date}',
  'renewal.heading': 'Hora de renovar seu acesso PRO',
  'renewal.body':
    'Seu acesso PRO pré-pago termina em {date}. Ele não é renovado automaticamente.',
  'renewal.pay':
    'Para continuar, pague por transferência bancária ou PromptPay. O novo período começa quando o atual termina, então pagar antes não faz você perder dias.',
  'renewal.notice':
    'Seu acesso PRO termina em {date}. Renove por transferência bancária ou PromptPay; pagar antes não faz você perder dias.',
  'reminder.otherwise':
    'Se você não fizer nada, sua conta volta ao plano FREE. Nada é cobrado.',
  'reminder.payLink': 'Abrir a página de pagamento',
  'resellerRedeemed.subject': 'Seu passe PRO está ativo - DavinTrade',
  'resellerRedeemed.heading': 'Passe PRO ativado',
  'resellerRedeemed.body':
    'Seu código foi resgatado e **{days} dias** de PRO foram adicionados à sua conta.',
  'resellerRedeemed.expires': '**Seu passe PRO está ativo até:** {expiresAt}',
  'resellerRedeemed.manageLink': 'Abrir as configurações de cobrança',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'Para continuar com o PRO, resgate um passe PRO do seu revendedor ou escolha um plano.',
  'sample.redeemLink': 'Resgatar um código de passe PRO',
  'sample.plansLink': 'Ver planos',
  'sampleStarted.subject': 'Sua amostra grátis do PRO começou',
  'sampleStarted.heading': 'Boas-vindas ao PRO',
  'sampleStarted.body':
    'Sua amostra grátis do PRO está ativa. **Dias de PRO grátis:** {days}.',
  'sampleStarted.expires': '**Seu acesso PRO grátis termina em:** {date}',
  'sampleEnding.subject': 'Sua amostra grátis do PRO termina em {date}',
  'sampleEnding.heading': 'Sua amostra grátis do PRO está terminando',
  'sampleEnding.body': 'Sua amostra grátis do PRO termina em {date}.',
  'sampleEnding.notice':
    'Sua amostra grátis do PRO termina em {date}. Resgate um passe PRO do seu revendedor ou escolha um plano.',
  'resellerWaiting.subject':
    'Um cliente está aguardando o código {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'Um cliente está aguardando',
  'resellerWaiting.body':
    'Um cliente registrou seu código **{sequenceLabel}** e está aguardando. Ele é ativado quando a DavinTrade confirmar seu pagamento.',
  'claimClosed.subject': 'Seu código não pode mais ser ativado - DavinTrade',
  'claimClosed.heading': 'Código não está mais disponível',
  'claimClosed.body':
    'O código que termina em **{codeLast4}** do revendedor **{partnerHandle}** foi cancelado ou expirou antes de ser ativado. Não pague por ele novamente. Peça ao seu revendedor uma substituição ou um reembolso.',
  'claimClosed.redeem': 'Resgatar outro código',
  'claimClosed.directory':
    'Encontrar este revendedor no diretório de revendedores',
  'codeReported.subject': 'Um comprador denunciou um código - DavinTrade',
  'codeReported.heading': 'Nova denúncia de código',
  'codeReported.body': 'Motivo: **{kind}**. Nome do revendedor: **{handle}**.',
  'codeReported.open': 'Abrir as denúncias de códigos',
  'adminQueue.subject':
    'Há pagamentos de revendedores aguardando você - DavinTrade',
  'adminQueue.heading': 'Aguardando sua verificação',
  'adminQueue.body':
    'Pagamentos a verificar: **{pendingPayments}**. Compradores aguardando ativação: **{waitingBuyers}**.',
  'adminQueue.open': 'Abrir a fila de ativação',
  'codeAppealFiled.subject':
    'Um comprador contestou um código de revendedor - DavinTrade',
  'codeAppealFiled.heading': 'Nova contestação',
  'codeAppealFiled.body':
    'Um comprador aguarda sua decisão. Nome do revendedor: **{handle}**.',
  'codeAppealFiled.open': 'Abrir as contestações',
  'codeAppealGranted.subject': 'Sua contestação foi aceita - DavinTrade',
  'codeAppealGranted.heading': 'Sua contestação foi aceita',
  'codeAppealGranted.body':
    'A DavinTrade emitiu para você um código de **{days}** dias de PRO. Ele está na página de resgate: digite-o lá para ativar.',
  'codeAppealRejected.subject': 'Nossa resposta à sua contestação - DavinTrade',
  'codeAppealRejected.heading': 'Nossa resposta à sua contestação',
  'codeAppealRejected.body':
    'Não pudemos aceitar sua contestação. O motivo aparece na página de resgate.',
  'codeAppeal.redeem': 'Abrir a página de resgate',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'Sua conta está suspensa - DavinTrade',
  'suspension.heading': 'Sua conta está suspensa',
  'suspension.body':
    'Suspendemos esta conta devido a atividades que podem violar nossos termos ou colocar o serviço em risco.',
  'suspension.review': 'Você pode pedir uma revisão: entre na página abaixo.',
  'caseMail.signIn': 'Entrar',
  'caseMail.reference': 'Número de referência: {ref}',
  'appealReceived.subject': 'Recebemos sua contestação - DavinTrade',
  'appealReceived.heading': 'Recebemos sua contestação',
  'appealReceived.body':
    'Uma pessoa vai analisá-la. Nosso objetivo é fazer isso em até 3 dias.',
  'appealKept.subject': 'Analisamos sua contestação - DavinTrade',
  'appealKept.heading': 'Analisamos sua contestação',
  'appealKept.body':
    'A suspensão continua. Se tiver dúvidas, escreva para {email} e informe {ref}.',
  'accessRestored.subject': 'Seu acesso foi restabelecido - DavinTrade',
  'accessRestored.heading': 'Seu acesso foi restabelecido',
  'accessRestored.body':
    'Analisamos sua conta e restabelecemos o acesso. Entre novamente.',
  'accountClosed.subject': 'Sua conta foi encerrada - DavinTrade',
  'accountClosed.heading': 'Sua conta foi encerrada',
  'accountClosed.body':
    'Após análise, encerramos esta conta permanentemente. Se você acredita que é um engano, escreva para {email} e informe {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject':
    'Seu passe PRO de {days} dias está ativo - DavinTrade',
  'remitConfirmed.heading': 'Pagamento confirmado',
  'remitConfirmed.body':
    'Confirmamos seu pagamento do pedido **{reference}**. Seu passe PRO de **{days}** dias está ativo.',
  'remitConfirmed.price': '**Preço do passe:** {price}',
  'remitConfirmed.expires': '**Seu acesso PRO está ativo até:** {date}',
  'remitRenewal.subject': 'Seu passe PRO termina em {date}',
  'remitRenewal.heading': 'Hora de renovar seu passe PRO',
  'remitRenewal.body':
    'Seu passe PRO termina em {date}. Ele não é renovado automaticamente.',
  'remitRenewal.price':
    'Um novo passe de {days} dias custa atualmente {price}. Se você renovar antes do fim, os novos dias são somados aos atuais.',
  'remitRenewal.button': 'Renovar seu passe',
  'remitProvisional.subject':
    'Seu passe PRO está ativo enquanto concluímos a verificação - DavinTrade',
  'remitProvisional.heading': 'Seu passe PRO está ativo por enquanto',
  'remitProvisional.body':
    'Seu passe PRO do pedido **{reference}** está ativo, e ainda estamos concluindo a verificação do seu pagamento.',
  'remitProvisional.limits':
    'Até {date}, alguns recursos pesados ficam limitados, como solicitações de IA, conexão de mais dispositivos e exportações em massa.',
  'remitProvisional.noRepay':
    'Você não precisa pagar novamente. Guarde o comprovante do pagamento.',
  'remitRevoked.subject': 'Seu passe PRO foi retirado - DavinTrade',
  'remitRevoked.heading': 'Passe PRO retirado',
  'remitRevoked.body':
    'Analisamos o pedido **{reference}** e não conseguimos confirmar o recebimento do pagamento. Os dias PRO deste pedido foram removidos.',
  'remitRevoked.contact':
    'Se você acredita que isso é um erro, escreva para {email} e informe {reference}.',
  'remitAgent.open': 'Abrir seu painel de agente',
  'remitNewProof.subject':
    'Novo pagamento para verificar: {reference} - DavinTrade',
  'remitNewProof.heading': 'Novo pagamento para verificar',
  'remitNewProof.body':
    'Um cliente enviou um comprovante de pagamento do pedido **{reference}**.',
  'remitNewProof.action':
    'Confira o app do seu banco e confirme o recebimento até **{deadline}**. Se o banco ainda estiver processando o dinheiro, marque o pedido como Pending Clearing.',
  'remitNewProof.queue':
    'Confirmando no prazo, você continua recebendo novos pedidos de clientes.',
  'remitSlaReminder.subject':
    'Lembrete: o pedido {reference} está esperando por você - DavinTrade',
  'remitSlaReminder.heading': 'Há um pedido esperando por você',
  'remitSlaReminder.body':
    'O pedido **{reference}** ainda está aguardando. Confira o app do seu banco e confirme o recebimento até **{deadline}** para manter sua vez na fila.',
  'remitSlaFinal.subject':
    'Último aviso: confirme o pedido {reference} - DavinTrade',
  'remitSlaFinal.heading': 'Último aviso',
  'remitSlaFinal.body':
    'Se você não confirmar o recebimento do pedido **{reference}** até **{deadline}**, ou não marcá-lo como Pending Clearing em caso de transferência lenta, sua conta será pausada automaticamente.',
  'remitSlaFinal.loss':
    'Depois disso, os próximos pedidos de clientes e a respectiva taxa de remessa irão para outros agentes ativos do seu país.',
  'remitPaused.subject': 'Sua conta de agente está pausada - DavinTrade',
  'remitPaused.heading': 'Sua conta de agente está pausada',
  'remitPaused.body':
    'Os novos pedidos de clientes e as respectivas taxas de remessa agora vão para outros agentes ativos do seu país.',
  'remitPaused.resume':
    'Isso continua até que seus pedidos pendentes sejam resolvidos e sua conta seja reativada. Abra seu painel para respondê-los.',
  'remitAdmin.subject':
    'Urgente: o pedido de remessa {reference} precisa de uma decisão - DavinTrade',
  'remitAdmin.heading': 'Pedido de remessa urgente',
  'remitAdmin.body':
    'O pedido **{reference}** precisa agora da decisão de um administrador.',
  'remitAdmin.open': 'Abrir a administração de remessas',
};
