import type { EmailMessages } from './en-US';

export const fr: EmailMessages = {
  'common.greeting': 'Bonjour {name},',
  'common.userFallback': 'utilisateur',
  'common.questions':
    "Pour toute question, répondez à cet e-mail ou consultez notre centre d'aide.",
  'common.signature': "L'équipe {app}",
  'common.needHelpContact': "Besoin d'aide ? Écrivez-nous à {email}",
  'common.needHelpReply':
    "Besoin d'aide ? Répondez à cet e-mail ou écrivez-nous à {email}",
  'common.securityAlertsNote':
    'Vous recevez cet e-mail parce que les alertes de sécurité sont activées sur votre compte.',
  'common.manageNotifications': 'Gérer les préférences de notification',

  'label.time': 'Heure :',
  'label.location': 'Lieu :',
  'label.ipAddress': 'Adresse IP :',
  'label.device': 'Appareil :',
  'label.browser': 'Navigateur :',
  'label.os': "Système d'exploitation :",

  'value.unknown': 'Inconnu',
  'value.unknownLocation': 'Lieu inconnu',
  'value.device.desktop': 'Ordinateur',
  'value.device.mobile': 'Mobile',
  'value.device.tablet': 'Tablette',

  'billing.perMonth': '{price}/mois',
  'billing.perYear': '{price}/an',
  'billing.perThreeDays': '{price}/3 jours',
  'billing.perFourMonths': '{price}/4 mois',

  'security.changePassword': 'Modifiez immédiatement votre mot de passe',
  'security.secureButton': 'Sécuriser mon compte',

  'freeTier.xauusd': 'XAUUSD (or) en M5 et M15',
  'freeTier.marketData':
    "Données de marché complètes et superpositions d'indicateurs",
  'freeTier.noAlerts': "Pas d'alertes de prix (fonctionnalité PRO)",

  'welcome.title': 'Bienvenue sur DavinTrade',
  'welcome.heading': 'Bienvenue sur DavinTrade, {name} !',
  'welcome.body':
    'Votre compte a bien été créé. Vous pouvez maintenant configurer votre première alerte de prix !',
  'welcome.getStarted': 'Pour commencer :',
  'welcome.step1': 'Ouvrez le graphique XAUUSD en M5 ou M15',
  'welcome.step2': 'Explorez les superpositions de canaux et de structure',
  'welcome.step3': 'Personnalisez vos préférences de notification',
  'welcome.button': "Aller à l'espace de travail",
  'welcome.subject': 'Bienvenue sur DavinTrade !',

  'affiliateWelcome.title': "Bienvenue dans le programme d'affiliation",
  'affiliateWelcome.heading':
    'Vous êtes désormais partenaire affilié, {name} !',
  'affiliateWelcome.body':
    'Votre compte affilié est actif. Nous avons généré vos {count} premiers codes de parrainage : ils sont déjà disponibles dans votre tableau de bord.',
  'affiliateWelcome.button': 'Accéder au tableau de bord affilié',
  'affiliateWelcome.footer':
    "Les paiements sont envoyés via Wise dès que votre solde dépasse le minimum mensuel. Pour toute question, répondez à cet e-mail ou consultez notre centre d'aide.",
  'affiliateWelcome.subject': 'Vous êtes partenaire affilié - DavinTrade',

  'verify.heading': 'Vérifiez votre adresse e-mail',
  'verify.body':
    'Bonjour {name}, cliquez sur le bouton ci-dessous pour vérifier votre adresse e-mail et activer votre compte.',
  'verify.button': "Vérifier l'adresse e-mail",
  'verify.ignore':
    "Si vous n'avez pas créé de compte sur DavinTrade, vous pouvez ignorer cet e-mail.",
  'verify.expiry': 'Ce lien expirera dans 24 heures.',
  'verify.subject': 'Vérifiez votre adresse e-mail - DavinTrade',

  'reset.heading': 'Réinitialisez votre mot de passe',
  'reset.body':
    'Bonjour {name}, nous avons reçu une demande de réinitialisation de votre mot de passe. Cliquez sur le bouton ci-dessous pour en créer un nouveau.',
  'reset.button': 'Réinitialiser le mot de passe',
  'reset.ignore':
    "Si vous n'avez pas demandé cette réinitialisation, vous pouvez ignorer cet e-mail. Votre mot de passe restera inchangé.",
  'reset.expiry': 'Ce lien expirera dans 1 heure.',
  'reset.subject': 'Réinitialisez votre mot de passe - DavinTrade',

  'newDevice.signedOut':
    'À la suite de cette connexion, nous avons déconnecté ces appareils : {devices}',
  'newDevice.heading': 'Connexion détectée depuis un nouvel appareil',
  'newDevice.body':
    'Bonjour {name}, nous avons détecté une connexion à votre compte DavinTrade depuis un nouvel appareil :',
  'newDevice.ifYou':
    "**Si c'était vous :** aucune action n'est nécessaire. Vous pouvez ignorer cet e-mail.",
  'newDevice.ifNotYou':
    "**Si ce n'était pas vous :** quelqu'un a peut-être accès à votre compte. Nous vous recommandons de :",
  'newDevice.tip2':
    'Vérifier vos sessions actives et déconnecter les appareils inconnus',
  'newDevice.tip3':
    "Activer l'authentification à deux facteurs pour plus de sécurité",
  'newDevice.subject':
    'Alerte de sécurité : connexion détectée depuis un nouvel appareil',

  'passwordChanged.heading': 'Mot de passe modifié avec succès',
  'passwordChanged.body':
    'Bonjour {name}, le mot de passe de votre compte DavinTrade a été modifié.',
  'passwordChanged.ifYou':
    "**Si vous avez effectué cette modification :** aucune action n'est nécessaire. Votre compte est en sécurité.",
  'passwordChanged.ifNotYou':
    "**Si vous n'êtes pas à l'origine de cette modification :** votre compte est peut-être compromis. Veuillez :",
  'passwordChanged.tip1':
    'Réinitialiser immédiatement votre mot de passe grâce à la fonction « Mot de passe oublié ? »',
  'passwordChanged.tip2':
    'Vérifier que votre compte ne comporte aucune modification non autorisée',
  'passwordChanged.tip3':
    "Contacter notre équipe d'assistance si vous avez besoin d'aide",
  'passwordChanged.subject': 'Alerte de sécurité : mot de passe modifié',

  'twoFactorEnabled.heading': 'Authentification à deux facteurs activée',
  'twoFactorEnabled.body':
    "Bonjour {name}, l'authentification à deux facteurs a bien été activée sur votre compte DavinTrade.",
  'twoFactorEnabled.remindersHeading': 'Rappels importants :',
  'twoFactorEnabled.reminder1': 'Conservez vos codes de secours en lieu sûr',
  'twoFactorEnabled.reminder2':
    "Vous aurez besoin de votre application d'authentification pour vous connecter",
  'twoFactorEnabled.reminder3':
    "Si vous perdez l'accès à votre application d'authentification, utilisez un code de secours",
  'twoFactorEnabled.ifNotYou':
    "**Si vous n'avez pas activé l'authentification à deux facteurs :** votre compte est peut-être compromis. Contactez immédiatement l'assistance.",
  'twoFactorEnabled.button': 'Gérer les paramètres de sécurité',
  'twoFactorEnabled.subject':
    'Alerte de sécurité : authentification à deux facteurs activée',

  'twoFactorDisabled.heading': 'Authentification à deux facteurs désactivée',
  'twoFactorDisabled.body':
    "Bonjour {name}, l'authentification à deux facteurs a été désactivée sur votre compte DavinTrade.",
  'twoFactorDisabled.warning':
    'Sans authentification à deux facteurs, votre compte est désormais moins sécurisé.',
  'twoFactorDisabled.ifYou':
    "**Si c'est vous qui l'avez désactivée :** nous vous recommandons de la réactiver pour une sécurité maximale.",
  'twoFactorDisabled.ifNotYou':
    "**Si ce n'est pas vous qui l'avez désactivée :** votre compte est peut-être compromis. Veuillez :",
  'twoFactorDisabled.tip2': "Réactiver l'authentification à deux facteurs",
  'twoFactorDisabled.tip3':
    'Vérifier que votre compte ne comporte aucune modification non autorisée',
  'twoFactorDisabled.subject':
    'Alerte de sécurité : authentification à deux facteurs désactivée',

  'payoutDetails.heading': 'Coordonnées de paiement modifiées',
  'payoutDetails.body':
    'Bonjour {name}, les coordonnées de paiement de votre compte affilié DavinTrade ont été ajoutées ou modifiées.',
  'payoutDetails.resellerBody':
    'Bonjour {name}, les coordonnées de paiement de votre compte revendeur DavinTrade ont été ajoutées ou modifiées.',
  'payoutDetails.resellerDashboard': 'Ouvrir votre tableau de bord revendeur',
  'payoutDetails.holdLabel': "Paiements suspendus jusqu'au :",
  'payoutDetails.hold':
    'Pour votre protection, les paiements vers ces coordonnées sont suspendus pendant {hours} heures. Vos gains sont en sécurité et seront versés à la fin de la suspension.',
  'payoutDetails.ifYou':
    "**Si vous avez effectué cette modification :** aucune action n'est nécessaire.",
  'payoutDetails.ifNotYou':
    "**Si vous n'avez pas effectué cette modification :** votre compte est peut-être compromis. Veuillez :",
  'payoutDetails.tip2':
    "Contacter notre équipe d'assistance avant la fin de la suspension",
  'payoutDetails.tip3':
    'Vérifier que votre compte ne comporte aucune modification non autorisée',
  'payoutDetails.subject':
    'Alerte de sécurité : vos coordonnées de paiement ont été modifiées',

  'accountDeletion.heading': 'Confirmez la suppression de votre compte',
  'accountDeletion.body':
    'Bonjour {name}, nous avons reçu une demande de suppression définitive de votre compte DavinTrade.',
  'accountDeletion.confirmIntro':
    '**Pour continuer,** confirmez la suppression avec le bouton ci-dessous. Cette action est irréversible.',
  'accountDeletion.confirmButton': 'Confirmer la suppression du compte',
  'accountDeletion.cancelIntro':
    "**Si vous avez changé d'avis ou si ce n'était pas vous,** annulez plutôt la demande :",
  'accountDeletion.cancelButton': 'Annuler la demande de suppression',
  'accountDeletion.expiry':
    'Ces liens expirent le {date}. Toute personne disposant de ces liens peut agir sur votre demande ; veuillez donc ne pas transférer cet e-mail.',
  'accountDeletion.subject':
    'Confirmez la suppression de votre compte - DavinTrade',

  'subscription.heading': 'Abonnement confirmé !',
  'subscription.body':
    'Bonjour {name}, votre abonnement **{plan}** est maintenant actif.',
  'subscription.planDetails': "Détails de l'offre",
  'subscription.tier': 'Niveau :',
  'subscription.billing': 'Facturation :',
  'subscription.trial':
    "Essai gratuit : votre carte ne sera pas débitée avant la fin de l'essai.",
  'subscription.carried':
    "Il vous restait des jours sur votre formule ou période d'essai précédente. Ils sont conservés : votre nouveau paiement commence après eux. **Jours reportés :** {days}. **Votre PRO est maintenant valable jusqu'au :** {date}.",
  'subscription.proHeading': 'Ce que vous obtenez avec Pro :',
  'subscription.pro1': '**100 alertes de prix**',
  'subscription.pro2':
    '**Alertes sur lignes du moteur de dessin** - Tracez une ligne sur le graphique et soyez alerté lorsque le prix la touche',
  'subscription.pro3':
    '**Visualisation multi-timeframe** - Superposez la structure M5 aux graphiques M15',
  'subscription.pro4':
    '**Analyses exclusives sur XAUUSD** - Données complètes des indicateurs M5/M15 (les 79 colonnes)',
  'subscription.freeHeading': 'Votre offre gratuite comprend :',
  'subscription.free1': '**XAUUSD (or)** - graphiques M5 et M15',
  'subscription.free2':
    '**Données complètes des indicateurs** - Les mêmes données de marché que Pro',
  'subscription.upgradeLead':
    '{link} pour bénéficier des alertes, des alertes sur lignes et de la vue multi-timeframe !',
  'subscription.upgradeLink': 'Passez à Pro',
  'subscription.subject': 'Abonnement {plan} confirmé',

  'cancellation.heading': 'Abonnement résilié',
  'cancellation.body': 'Votre abonnement PRO à {app} a été résilié.',
  'cancellation.freeAccess': 'Vous avez maintenant accès au niveau FREE :',
  'cancellation.changedMind': "Vous avez changé d'avis ?",
  'cancellation.upgradeAgain':
    "Vous pouvez repasser à PRO à tout moment pour retrouver l'accès à toutes les fonctionnalités PRO.",
  'cancellation.button': 'Voir les tarifs',
  'cancellation.thanks': "Merci d'avoir essayé PRO !",
  'cancellation.subject': 'Votre abonnement PRO a été résilié',

  'paymentFailed.heading': 'Échec du paiement',
  'paymentFailed.body':
    "Nous n'avons pas pu traiter votre paiement pour {app} PRO ({amount}).",
  'paymentFailed.reason': '**Motif :** {reason}',
  'paymentFailed.action':
    '**Veuillez mettre à jour votre moyen de paiement sous 3 jours** pour conserver votre accès PRO.',
  'paymentFailed.monthlyAtRisk':
    'Conservez votre formule mensuelle : réglez la facture en attente ou mettez à jour votre carte. Si la formule est résiliée, vous risquez de ne plus pouvoir revenir à la facturation mensuelle.',
  'paymentFailed.button': 'Mettre à jour le moyen de paiement',
  'paymentFailed.downgrade':
    "Si le problème n'est pas résolu, votre compte repassera au niveau FREE.",
  'paymentFailed.subject': 'Échec du paiement - Action requise',

  'receipt.title': 'Reçu de paiement',
  'receipt.heading': 'Paiement réussi',
  'receipt.body': 'Votre paiement a bien été effectué !',
  'receipt.description': 'Description',
  'receipt.descriptionValue': '{app} PRO - Mensuel',
  'receipt.amount': 'Montant',
  'receipt.date': 'Date',
  'receipt.nextBilling': 'Prochaine date de facturation',
  'receipt.button': 'Télécharger la facture',
  'receipt.thanks': 'Merci de faire partie des membres PRO !',
  'receipt.subject': 'Reçu de paiement - {app} PRO',

  'canceled.heading': 'Abonnement résilié',
  'canceled.body': 'Votre abonnement **{plan}** a été résilié.',
  'canceled.accessUntil': "**Accès jusqu'au :** {date}",
  'canceled.accessNote': "Vous conserverez l'accès {plan} jusqu'au {date}.",
  'canceled.afterwards':
    "Ensuite, votre compte repassera à l'offre **Free**, qui comprend :",
  'canceled.reactivate': "Vous avez changé d'avis ? {link}",
  'canceled.reactivateLink': 'Réactivez votre abonnement',
  'canceled.subject': 'Abonnement résilié - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Abonnement repris',
  'resumed.body': 'Votre abonnement **{plan}** se poursuit.',
  'resumed.nextBilling': '**Prochaine date de facturation :** {date}',
  'resumed.note':
    "Votre résiliation a été annulée. Vous conservez l'accès complet à {plan} et votre abonnement sera renouvelé automatiquement le {date}.",
  'resumed.manage':
    'Vous pouvez consulter votre abonnement à tout moment. {link}',
  'resumed.manageLink': 'Ouvrir les paramètres de facturation',
  'resumed.subject': 'Votre abonnement {plan} se poursuit - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Passage à la facturation annuelle',
  'upgraded.body':
    'Votre abonnement **{plan}** est désormais facturé chaque année.',
  'upgraded.charged': "**Débité aujourd'hui :** {amount}",
  'upgraded.price': '**Prix annuel :** {price}',
  'upgraded.nextBilling': '**Prochaine date de facturation :** {date}',
  'upgraded.firstCharge': '**Premier prélèvement :** {date}',
  'upgraded.note':
    "Le prélèvement d'aujourd'hui correspond au prix annuel moins le crédit pour la partie inutilisée de votre période mensuelle en cours.",
  'upgraded.trialNote':
    "Votre essai gratuit se poursuit et rien n'a été débité aujourd'hui. Votre premier prélèvement, au prix annuel, aura lieu le {date}.",
  'upgraded.subject':
    'Vous êtes maintenant en facturation annuelle - DavinTrade',
  'switchScheduled.heading': 'Passage à la facturation mensuelle programmé',
  'switchScheduled.body':
    'Votre abonnement **{plan}** passera à la facturation mensuelle le {date}.',
  'switchScheduled.date': '**Date du changement :** {date}',
  'switchScheduled.price': '**Prix mensuel à partir de cette date :** {price}',
  'switchScheduled.note':
    "Vous conservez votre accès annuel jusqu'au {date}. Rien n'est débité ni remboursé maintenant, et il n'y a pas de crédit pour l'année en cours.",
  'switchScheduled.keep':
    "Vous avez changé d'avis ? Vous pouvez conserver la facturation annuelle avant cette date. {link}",
  'switchScheduled.subject':
    'Votre passage à la facturation mensuelle est programmé - DavinTrade',
  'planChange.manage':
    'Vous pouvez consulter votre abonnement à tout moment. {link}',
  'planChange.manageLink': 'Ouvrir les paramètres de facturation',

  'commission.heading': 'Commission gagnée !',
  'commission.body':
    "Bonne nouvelle ! Votre code d'affilié vient d'être utilisé et vous avez gagné une commission.",
  'commission.codeUsed': 'Code utilisé',
  'commission.earned': 'Commission gagnée',
  'commission.total': 'Gains totaux',
  'commission.rate':
    "**Taux de commission :** {percent} % des revenus d'abonnement",
  'commission.button': 'Voir le tableau de bord',
  'commission.subject': 'Commission gagnée ! {amount} - {app}',
  'trialEnding.subject': 'Votre essai gratuit se termine le {date}',
  'trialEnding.heading': 'Votre essai gratuit touche à sa fin',
  'trialEnding.body': 'Votre essai gratuit PRO se termine le {date}.',
  'trialEnding.pay':
    'Pour conserver PRO, payez par virement bancaire ou PromptPay avant cette date. La page de paiement affiche le montant actuel.',
  'trialEnding.bonus':
    "Si vous effectuez le virement avant la fin de l'essai, vous obtenez un mois supplémentaire offert.",
  'trialEnding.notice':
    'Votre essai gratuit PRO se termine le {date}. Payez par virement bancaire ou PromptPay avant cette date pour conserver PRO.',
  'renewal.subject': 'Votre accès PRO prend fin le {date}',
  'renewal.heading': 'Il est temps de renouveler votre accès PRO',
  'renewal.body':
    'Votre accès PRO prépayé prend fin le {date}. Il ne se renouvelle pas automatiquement.',
  'renewal.pay':
    'Pour continuer, payez par virement bancaire ou PromptPay. La nouvelle période commence à la fin de la période en cours : payer en avance ne vous fait perdre aucun jour.',
  'renewal.notice':
    'Votre accès PRO prend fin le {date}. Renouvelez par virement bancaire ou PromptPay ; payer en avance ne fait perdre aucun jour.',
  'reminder.otherwise':
    "Si vous ne faites rien, votre compte repasse à l'offre FREE. Rien n'est débité.",
  'reminder.payLink': 'Ouvrir la page de paiement',
  'resellerRedeemed.subject': 'Votre pass PRO est actif - DavinTrade',
  'resellerRedeemed.heading': 'Pass PRO activé',
  'resellerRedeemed.body':
    'Votre code a été utilisé et **{days} jours** de PRO ont été ajoutés à votre compte.',
  'resellerRedeemed.expires':
    "**Votre pass PRO est actif jusqu'au :** {expiresAt}",
  'resellerRedeemed.manageLink': 'Ouvrir les paramètres de facturation',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'Pour continuer avec PRO, utilisez un pass PRO de votre revendeur ou choisissez une offre.',
  'sample.redeemLink': 'Utiliser un code de pass PRO',
  'sample.plansLink': 'Voir les offres',
  'sampleStarted.subject': 'Votre échantillon PRO gratuit a commencé',
  'sampleStarted.heading': 'Bienvenue dans PRO',
  'sampleStarted.body':
    'Votre échantillon PRO gratuit est actif. **Jours de PRO offerts :** {days}.',
  'sampleStarted.expires': '**Votre accès PRO gratuit se termine le :** {date}',
  'sampleEnding.subject': 'Votre échantillon PRO gratuit se termine le {date}',
  'sampleEnding.heading': 'Votre échantillon PRO gratuit touche à sa fin',
  'sampleEnding.body': 'Votre échantillon PRO gratuit se termine le {date}.',
  'sampleEnding.notice':
    'Votre échantillon PRO gratuit se termine le {date}. Utilisez un pass PRO de votre revendeur ou choisissez une offre.',
  'resellerWaiting.subject':
    'Un client attend le code {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'Un client attend',
  'resellerWaiting.body':
    'Un client a enregistré votre code **{sequenceLabel}** et attend. Il sera activé dès que DavinTrade aura confirmé votre paiement.',
  'claimClosed.subject': 'Votre code ne peut plus être activé - DavinTrade',
  'claimClosed.heading': 'Code plus disponible',
  'claimClosed.body':
    'Le code se terminant par **{codeLast4}** du revendeur **{partnerHandle}** a été annulé ou a expiré avant son activation. Ne le payez pas une nouvelle fois. Demandez à votre revendeur un remplacement ou un remboursement.',
  'claimClosed.redeem': 'Utiliser un autre code',
  'claimClosed.directory':
    'Trouver ce revendeur dans l’annuaire des revendeurs',
  'codeReported.subject': 'Un acheteur a signalé un code - DavinTrade',
  'codeReported.heading': 'Nouveau signalement de code',
  'codeReported.body': 'Motif : **{kind}**. Nom du revendeur : **{handle}**.',
  'codeReported.open': 'Ouvrir les signalements de codes',
  'adminQueue.subject':
    'Des paiements de revendeurs vous attendent - DavinTrade',
  'adminQueue.heading': 'En attente de votre vérification',
  'adminQueue.body':
    'Paiements à vérifier : **{pendingPayments}**. Acheteurs en attente d’activation : **{waitingBuyers}**.',
  'adminQueue.open': 'Ouvrir la file d’activation',
  'codeAppealFiled.subject':
    'Un acheteur a fait un recours au sujet d’un code revendeur - DavinTrade',
  'codeAppealFiled.heading': 'Nouveau recours',
  'codeAppealFiled.body':
    'Un acheteur attend votre décision. Nom du revendeur : **{handle}**.',
  'codeAppealFiled.open': 'Ouvrir les recours',
  'codeAppealGranted.subject': 'Votre recours a été accepté - DavinTrade',
  'codeAppealGranted.heading': 'Votre recours a été accepté',
  'codeAppealGranted.body':
    'DavinTrade vous a émis un code de **{days}** jours de PRO. Il se trouve sur la page d’activation : saisissez-le là pour l’activer.',
  'codeAppealRejected.subject': 'Notre réponse à votre recours - DavinTrade',
  'codeAppealRejected.heading': 'Notre réponse à votre recours',
  'codeAppealRejected.body':
    'Nous n’avons pas pu accepter votre recours. Le motif est indiqué sur la page d’activation.',
  'codeAppeal.redeem': 'Ouvrir la page d’activation',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'Votre compte est suspendu - DavinTrade',
  'suspension.heading': 'Votre compte est suspendu',
  'suspension.body':
    'Nous avons suspendu ce compte en raison d’une activité susceptible d’enfreindre nos conditions ou de mettre le service en danger.',
  'suspension.review':
    'Vous pouvez demander un réexamen : connectez-vous sur la page ci-dessous.',
  'caseMail.signIn': 'Se connecter',
  'caseMail.reference': 'Numéro de référence : {ref}',
  'appealReceived.subject': 'Nous avons reçu votre contestation - DavinTrade',
  'appealReceived.heading': 'Nous avons reçu votre contestation',
  'appealReceived.body':
    'Une personne l’examinera. Nous visons à le faire sous 3 jours.',
  'appealKept.subject': 'Nous avons examiné votre contestation - DavinTrade',
  'appealKept.heading': 'Nous avons examiné votre contestation',
  'appealKept.body':
    'La suspension est maintenue. Si vous avez des questions, écrivez à {email} en indiquant {ref}.',
  'accessRestored.subject': 'Votre accès a été rétabli - DavinTrade',
  'accessRestored.heading': 'Votre accès a été rétabli',
  'accessRestored.body':
    'Nous avons examiné votre compte et rétabli l’accès. Veuillez vous reconnecter.',
  'accountClosed.subject': 'Votre compte a été fermé - DavinTrade',
  'accountClosed.heading': 'Votre compte a été fermé',
  'accountClosed.body':
    'Après examen, nous avons définitivement fermé ce compte. Si vous pensez qu’il s’agit d’une erreur, écrivez à {email} en indiquant {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject':
    'Votre pass PRO de {days} jours est actif - DavinTrade',
  'remitConfirmed.heading': 'Paiement confirmé',
  'remitConfirmed.body':
    'Nous avons confirmé votre paiement pour la commande **{reference}**. Votre pass PRO de **{days}** jours est actif.',
  'remitConfirmed.price': '**Prix du pass :** {price}',
  'remitConfirmed.expires': "**Votre accès PRO est actif jusqu'au :** {date}",
  'remitRenewal.subject': 'Votre pass PRO se termine le {date}',
  'remitRenewal.heading': 'Il est temps de renouveler votre pass PRO',
  'remitRenewal.body':
    'Votre pass PRO se termine le {date}. Il ne se renouvelle pas automatiquement.',
  'remitRenewal.price':
    "Un nouveau pass de {days} jours coûte actuellement {price}. Si vous le renouvelez avant la fin, les nouveaux jours s'ajoutent à vos jours en cours.",
  'remitRenewal.button': 'Renouveler votre pass',
  'remitProvisional.subject':
    'Votre pass PRO est actif pendant la fin de la vérification - DavinTrade',
  'remitProvisional.heading': 'Votre pass PRO est actif pour le moment',
  'remitProvisional.body':
    'Votre pass PRO pour la commande **{reference}** est actif, et nous terminons encore la vérification de votre paiement.',
  'remitProvisional.limits':
    "Jusqu'au {date}, certaines fonctions gourmandes sont limitées, comme les requêtes IA, la connexion d'appareils supplémentaires et les exports en masse.",
  'remitProvisional.noRepay':
    'Vous n’avez pas besoin de payer à nouveau. Conservez votre justificatif de paiement.',
  'remitRevoked.subject': 'Votre pass PRO a été retiré - DavinTrade',
  'remitRevoked.heading': 'Pass PRO retiré',
  'remitRevoked.body':
    "Nous avons examiné la commande **{reference}** et n'avons pas pu confirmer la réception du paiement. Les jours PRO de cette commande ont été retirés.",
  'remitRevoked.contact':
    "Si vous pensez qu'il s'agit d'une erreur, écrivez à {email} en indiquant {reference}.",
  'remitAgent.open': 'Ouvrir votre tableau de bord agent',
  'remitNewProof.subject':
    'Nouveau paiement à vérifier : {reference} - DavinTrade',
  'remitNewProof.heading': 'Nouveau paiement à vérifier',
  'remitNewProof.body':
    'Un client a envoyé un justificatif de paiement pour la commande **{reference}**.',
  'remitNewProof.action':
    'Vérifiez votre application bancaire, puis confirmez la réception avant **{deadline}**. Si votre banque traite encore les fonds, marquez la commande comme Pending Clearing.',
  'remitNewProof.queue':
    'Confirmer à temps vous permet de continuer à recevoir de nouvelles commandes clients.',
  'remitSlaReminder.subject':
    'Rappel : la commande {reference} vous attend - DavinTrade',
  'remitSlaReminder.heading': 'Une commande vous attend',
  'remitSlaReminder.body':
    'La commande **{reference}** attend toujours. Vérifiez votre application bancaire et confirmez la réception avant **{deadline}** pour que votre place dans la file reste active.',
  'remitSlaFinal.subject':
    'Dernier avertissement : confirmez la commande {reference} - DavinTrade',
  'remitSlaFinal.heading': 'Dernier avertissement',
  'remitSlaFinal.body':
    'Si vous ne confirmez pas la réception de la commande **{reference}** avant **{deadline}**, ou ne la marquez pas comme Pending Clearing pour un virement lent, votre compte sera automatiquement mis en pause.',
  'remitSlaFinal.loss':
    'Les prochaines commandes clients, et leurs frais de transfert, iront alors à d’autres agents actifs dans votre pays.',
  'remitPaused.subject': 'Votre compte agent est en pause - DavinTrade',
  'remitPaused.heading': 'Votre compte agent est en pause',
  'remitPaused.body':
    'Les nouvelles commandes clients, et leurs frais de transfert, vont maintenant à d’autres agents actifs dans votre pays.',
  'remitPaused.resume':
    'Cela dure jusqu’à ce que vos commandes en attente soient traitées et que votre compte soit réactivé. Ouvrez votre tableau de bord pour y répondre.',
  'remitAdmin.subject':
    'Urgent : la commande de transfert {reference} attend une décision - DavinTrade',
  'remitAdmin.heading': 'Commande de transfert urgente',
  'remitAdmin.body':
    'La commande **{reference}** nécessite maintenant la décision d’un administrateur.',
  'remitAdmin.open': "Ouvrir l'administration des transferts",
};
