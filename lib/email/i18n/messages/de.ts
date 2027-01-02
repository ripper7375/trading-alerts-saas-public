import type { EmailMessages } from './en-US';

export const de: EmailMessages = {
  'common.greeting': 'Hallo {name},',
  'common.userFallback': 'Nutzer',
  'common.questions':
    'Bei Fragen antworten Sie einfach auf diese E-Mail oder besuchen Sie unser Hilfecenter.',
  'common.signature': 'Das {app}-Team',
  'common.needHelpContact': 'Brauchen Sie Hilfe? Schreiben Sie uns an {email}',
  'common.needHelpReply':
    'Brauchen Sie Hilfe? Antworten Sie auf diese E-Mail oder schreiben Sie uns an {email}',
  'common.securityAlertsNote':
    'Sie erhalten diese E-Mail, weil Sicherheitsbenachrichtigungen für Ihr Konto aktiviert sind.',
  'common.manageNotifications': 'Benachrichtigungseinstellungen verwalten',

  'label.time': 'Zeit:',
  'label.location': 'Standort:',
  'label.ipAddress': 'IP-Adresse:',
  'label.device': 'Gerät:',
  'label.browser': 'Browser:',
  'label.os': 'Betriebssystem:',

  'value.unknown': 'Unbekannt',
  'value.unknownLocation': 'Unbekannter Standort',
  'value.device.desktop': 'Desktop',
  'value.device.mobile': 'Smartphone',
  'value.device.tablet': 'Tablet',

  'billing.perMonth': '{price}/Monat',
  'billing.perYear': '{price}/Jahr',
  'billing.perThreeDays': '{price}/3 Tage',
  'billing.perFourMonths': '{price}/4 Monate',

  'security.changePassword': 'Ändern Sie sofort Ihr Passwort',
  'security.secureButton': 'Mein Konto schützen',

  'freeTier.xauusd': 'XAUUSD (Gold) auf M5 und M15',
  'freeTier.marketData': 'Vollständige Marktdaten und Indikator-Overlays',
  'freeTier.noAlerts': 'Keine Preisalarme (PRO-Funktion)',

  'welcome.title': 'Willkommen bei DavinTrade',
  'welcome.heading': 'Willkommen bei DavinTrade, {name}!',
  'welcome.body':
    'Ihr Konto wurde erfolgreich erstellt. Sie können jetzt Ihren ersten Preisalarm einrichten!',
  'welcome.getStarted': 'So starten Sie:',
  'welcome.step1': 'Öffnen Sie den XAUUSD-Chart auf M5 oder M15',
  'welcome.step2': 'Entdecken Sie die Kanal- und Struktur-Overlays',
  'welcome.step3': 'Passen Sie Ihre Benachrichtigungseinstellungen an',
  'welcome.button': 'Zur Workbench',
  'welcome.subject': 'Willkommen bei DavinTrade!',

  'affiliateWelcome.title': 'Willkommen im Partnerprogramm',
  'affiliateWelcome.heading': 'Sie sind jetzt Affiliate-Partner, {name}!',
  'affiliateWelcome.body':
    'Ihr Affiliate-Konto ist aktiv. Wir haben Ihre ersten {count} Empfehlungscodes erstellt – sie stehen ab sofort in Ihrem Dashboard bereit.',
  'affiliateWelcome.button': 'Zum Affiliate-Dashboard',
  'affiliateWelcome.footer':
    'Auszahlungen erfolgen über Wise, sobald Ihr Guthaben den monatlichen Mindestbetrag übersteigt. Bei Fragen antworten Sie einfach auf diese E-Mail oder besuchen Sie unser Hilfecenter.',
  'affiliateWelcome.subject': 'Sie sind Affiliate-Partner - DavinTrade',

  'verify.heading': 'Bestätigen Sie Ihre E-Mail-Adresse',
  'verify.body':
    'Hallo {name}, klicken Sie auf die Schaltfläche unten, um Ihre E-Mail-Adresse zu bestätigen und Ihr Konto zu aktivieren.',
  'verify.button': 'E-Mail-Adresse bestätigen',
  'verify.ignore':
    'Wenn Sie kein Konto bei DavinTrade erstellt haben, können Sie diese E-Mail einfach ignorieren.',
  'verify.expiry': 'Dieser Link läuft in 24 Stunden ab.',
  'verify.subject': 'Bestätigen Sie Ihre E-Mail-Adresse - DavinTrade',

  'reset.heading': 'Passwort zurücksetzen',
  'reset.body':
    'Hallo {name}, wir haben eine Anfrage zum Zurücksetzen Ihres Passworts erhalten. Klicken Sie auf die Schaltfläche unten, um ein neues Passwort festzulegen.',
  'reset.button': 'Passwort zurücksetzen',
  'reset.ignore':
    'Wenn Sie das Zurücksetzen nicht angefordert haben, können Sie diese E-Mail ignorieren. Ihr Passwort bleibt unverändert.',
  'reset.expiry': 'Dieser Link läuft in 1 Stunde ab.',
  'reset.subject': 'Passwort zurücksetzen - DavinTrade',

  'newDevice.signedOut':
    'Aufgrund dieser Anmeldung wurden diese Geräte abgemeldet: {devices}',
  'newDevice.heading': 'Anmeldung von einem neuen Gerät erkannt',
  'newDevice.body':
    'Hallo {name}, wir haben eine Anmeldung bei Ihrem Trading-Alerts-Konto von einem neuen Gerät festgestellt:',
  'newDevice.ifYou':
    '**Wenn Sie das waren:** Sie müssen nichts tun. Sie können diese E-Mail ignorieren.',
  'newDevice.ifNotYou':
    '**Wenn Sie das nicht waren:** Möglicherweise hat jemand Zugriff auf Ihr Konto. Wir empfehlen:',
  'newDevice.tip2':
    'Prüfen Sie Ihre aktiven Sitzungen und melden Sie unbekannte Geräte ab',
  'newDevice.tip3':
    'Aktivieren Sie die Zwei-Faktor-Authentifizierung für zusätzliche Sicherheit',
  'newDevice.subject':
    'Sicherheitshinweis: Anmeldung von einem neuen Gerät erkannt',

  'passwordChanged.heading': 'Passwort erfolgreich geändert',
  'passwordChanged.body':
    'Hallo {name}, das Passwort Ihres Trading-Alerts-Kontos wurde geändert.',
  'passwordChanged.ifYou':
    '**Wenn Sie die Änderung vorgenommen haben:** Sie müssen nichts tun. Ihr Konto ist sicher.',
  'passwordChanged.ifNotYou':
    '**Wenn Sie die Änderung nicht vorgenommen haben:** Ihr Konto könnte gefährdet sein. Bitte:',
  'passwordChanged.tip1':
    'Setzen Sie Ihr Passwort sofort über „Passwort vergessen“ zurück',
  'passwordChanged.tip2':
    'Prüfen Sie Ihr Konto auf nicht autorisierte Änderungen',
  'passwordChanged.tip3':
    'Wenden Sie sich an unser Support-Team, wenn Sie Hilfe benötigen',
  'passwordChanged.subject': 'Sicherheitshinweis: Passwort geändert',

  'twoFactorEnabled.heading': 'Zwei-Faktor-Authentifizierung aktiviert',
  'twoFactorEnabled.body':
    'Hallo {name}, die Zwei-Faktor-Authentifizierung wurde für Ihr Trading-Alerts-Konto erfolgreich aktiviert.',
  'twoFactorEnabled.remindersHeading': 'Wichtige Hinweise:',
  'twoFactorEnabled.reminder1': 'Bewahren Sie Ihre Backup-Codes sicher auf',
  'twoFactorEnabled.reminder2':
    'Für die Anmeldung benötigen Sie Ihre Authenticator-App',
  'twoFactorEnabled.reminder3':
    'Wenn Sie den Zugriff auf Ihre Authenticator-App verlieren, verwenden Sie einen Backup-Code',
  'twoFactorEnabled.ifNotYou':
    '**Wenn Sie 2FA nicht aktiviert haben:** Ihr Konto könnte gefährdet sein. Bitte wenden Sie sich umgehend an den Support.',
  'twoFactorEnabled.button': 'Sicherheitseinstellungen verwalten',
  'twoFactorEnabled.subject':
    'Sicherheitshinweis: Zwei-Faktor-Authentifizierung aktiviert',

  'twoFactorDisabled.heading': 'Zwei-Faktor-Authentifizierung deaktiviert',
  'twoFactorDisabled.body':
    'Hallo {name}, die Zwei-Faktor-Authentifizierung wurde für Ihr Trading-Alerts-Konto deaktiviert.',
  'twoFactorDisabled.warning':
    'Ihr Konto ist ohne Zwei-Faktor-Authentifizierung nun weniger sicher.',
  'twoFactorDisabled.ifYou':
    '**Wenn Sie 2FA deaktiviert haben:** Wir empfehlen, sie für maximale Sicherheit wieder zu aktivieren.',
  'twoFactorDisabled.ifNotYou':
    '**Wenn Sie 2FA nicht deaktiviert haben:** Ihr Konto könnte gefährdet sein. Bitte:',
  'twoFactorDisabled.tip2':
    'Aktivieren Sie die Zwei-Faktor-Authentifizierung erneut',
  'twoFactorDisabled.tip3':
    'Prüfen Sie Ihr Konto auf nicht autorisierte Änderungen',
  'twoFactorDisabled.subject':
    'Sicherheitshinweis: Zwei-Faktor-Authentifizierung deaktiviert',

  'payoutDetails.heading': 'Auszahlungsdaten geändert',
  'payoutDetails.body':
    'Hallo {name}, für Ihr Trading-Alerts-Partnerkonto wurden Auszahlungsdaten hinzugefügt oder geändert.',
  'payoutDetails.resellerBody':
    'Hallo {name}, für Ihr DavinTrade-Reseller-Konto wurden Auszahlungsdaten hinzugefügt oder geändert.',
  'payoutDetails.resellerDashboard': 'Ihr Reseller-Dashboard öffnen',
  'payoutDetails.holdLabel': 'Auszahlungen gesperrt bis:',
  'payoutDetails.hold':
    'Zu Ihrer Sicherheit sind Auszahlungen an diese Daten für {hours} Stunden gesperrt. Ihre Einnahmen sind sicher und werden nach Ende der Sperre ausgezahlt.',
  'payoutDetails.ifYou':
    '**Wenn Sie diese Änderung vorgenommen haben:** Sie müssen nichts weiter tun.',
  'payoutDetails.ifNotYou':
    '**Wenn Sie diese Änderung nicht vorgenommen haben:** Ihr Konto könnte gefährdet sein. Bitte:',
  'payoutDetails.tip2':
    'Wenden Sie sich an unser Support-Team, bevor die Sperre endet',
  'payoutDetails.tip3':
    'Prüfen Sie Ihr Konto auf nicht autorisierte Änderungen',
  'payoutDetails.subject':
    'Sicherheitshinweis: Ihre Auszahlungsdaten wurden geändert',

  'accountDeletion.heading': 'Löschung Ihres Kontos bestätigen',
  'accountDeletion.body':
    'Hallo {name}, wir haben eine Anfrage erhalten, Ihr Trading-Alerts-Konto dauerhaft zu löschen.',
  'accountDeletion.confirmIntro':
    '**Um fortzufahren,** bestätigen Sie die Löschung mit der Schaltfläche unten. Dies kann nicht rückgängig gemacht werden.',
  'accountDeletion.confirmButton': 'Kontolöschung bestätigen',
  'accountDeletion.cancelIntro':
    '**Wenn Sie es sich anders überlegt haben oder die Anfrage nicht von Ihnen stammt,** brechen Sie sie stattdessen ab:',
  'accountDeletion.cancelButton': 'Löschanfrage abbrechen',
  'accountDeletion.expiry':
    'Diese Links laufen am {date} ab. Wer diese Links besitzt, kann über Ihre Anfrage entscheiden – leiten Sie diese E-Mail daher bitte nicht weiter.',
  'accountDeletion.subject': 'Löschung Ihres Kontos bestätigen - DavinTrade',

  'subscription.heading': 'Abonnement bestätigt!',
  'subscription.body':
    'Hallo {name}, Ihr Abonnement **{plan}** ist jetzt aktiv.',
  'subscription.planDetails': 'Plandetails',
  'subscription.tier': 'Stufe:',
  'subscription.billing': 'Abrechnung:',
  'subscription.trial':
    'Kostenlos testen: Ihre Karte wird erst belastet, wenn die Testphase endet.',
  'subscription.carried':
    'Sie hatten noch Tage in Ihrem früheren Tarif oder Ihrer Testphase übrig. Sie bleiben erhalten: Ihre neue Zahlung beginnt danach. **Übertragene Tage:** {days}. **Ihr PRO läuft jetzt bis:** {date}.',
  'subscription.proHeading': 'Das erhalten Sie mit Pro:',
  'subscription.pro1': '**100 Preisalarme**',
  'subscription.pro2':
    '**Linienalarme der Zeichen-Engine** - Zeichnen Sie eine Linie im Chart und lassen Sie sich benachrichtigen, wenn der Preis sie berührt',
  'subscription.pro3':
    '**Multi-Timeframe-Darstellung** - M5-Struktur über M15-Charts legen',
  'subscription.pro4':
    '**Exklusive XAUUSD-Einblicke** - Vollständige M5/M15-Indikatordaten (alle 79 Spalten)',
  'subscription.freeHeading': 'Ihr kostenloser Plan enthält:',
  'subscription.free1': '**XAUUSD (Gold)** - M5- und M15-Charts',
  'subscription.free2':
    '**Vollständige Indikatordaten** - Dieselben Marktdaten wie bei Pro',
  'subscription.upgradeLead':
    '{link} für Alarme, Linienalarme und die Multi-Timeframe-Ansicht!',
  'subscription.upgradeLink': 'Auf Pro upgraden',
  'subscription.subject': 'Abonnement {plan} bestätigt',

  'cancellation.heading': 'Abonnement gekündigt',
  'cancellation.body': 'Ihr PRO-Abonnement bei {app} wurde gekündigt.',
  'cancellation.freeAccess': 'Sie haben jetzt Zugriff auf die FREE-Stufe:',
  'cancellation.changedMind': 'Anders entschieden?',
  'cancellation.upgradeAgain':
    'Sie können jederzeit wieder upgraden und erhalten erneut Zugriff auf alle PRO-Funktionen.',
  'cancellation.button': 'Preise ansehen',
  'cancellation.thanks': 'Danke, dass Sie PRO ausprobiert haben!',
  'cancellation.subject': 'Ihr PRO-Abonnement wurde gekündigt',

  'paymentFailed.heading': 'Zahlung fehlgeschlagen',
  'paymentFailed.body':
    'Wir konnten Ihre Zahlung für {app} PRO ({amount}) nicht verarbeiten.',
  'paymentFailed.reason': '**Grund:** {reason}',
  'paymentFailed.action':
    '**Bitte aktualisieren Sie Ihre Zahlungsmethode innerhalb von 3 Tagen,** um Ihren PRO-Zugang zu behalten.',
  'paymentFailed.monthlyAtRisk':
    'Behalten Sie Ihren Monatstarif: Bezahlen Sie die offene Rechnung oder aktualisieren Sie Ihre Karte. Wird der Tarif gekündigt, können Sie möglicherweise nicht mehr zur monatlichen Abrechnung zurückkehren.',
  'paymentFailed.button': 'Zahlungsmethode aktualisieren',
  'paymentFailed.downgrade':
    'Wird das Problem nicht behoben, wird Ihr Konto auf die FREE-Stufe zurückgestuft.',
  'paymentFailed.subject': 'Zahlung fehlgeschlagen - Handeln erforderlich',

  'receipt.title': 'Zahlungsbeleg',
  'receipt.heading': 'Zahlung erfolgreich',
  'receipt.body': 'Ihre Zahlung war erfolgreich!',
  'receipt.description': 'Beschreibung',
  'receipt.descriptionValue': '{app} PRO - Monatlich',
  'receipt.amount': 'Betrag',
  'receipt.date': 'Datum',
  'receipt.nextBilling': 'Nächstes Abrechnungsdatum',
  'receipt.button': 'Rechnung herunterladen',
  'receipt.thanks': 'Danke, dass Sie PRO-Mitglied sind!',
  'receipt.subject': 'Zahlungsbeleg - {app} PRO',

  'canceled.heading': 'Abonnement gekündigt',
  'canceled.body': 'Ihr Abonnement **{plan}** wurde gekündigt.',
  'canceled.accessUntil': '**Zugang bis:** {date}',
  'canceled.accessNote': 'Sie haben bis zum {date} weiterhin {plan}-Zugang.',
  'canceled.afterwards':
    'Danach wechselt Ihr Konto zurück zum **Free**-Plan mit:',
  'canceled.reactivate': 'Anders entschieden? {link}',
  'canceled.reactivateLink': 'Abonnement reaktivieren',
  'canceled.subject': 'Abonnement gekündigt - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Abonnement fortgesetzt',
  'resumed.body': 'Ihr Abonnement **{plan}** läuft weiter.',
  'resumed.nextBilling': '**Nächstes Abrechnungsdatum:** {date}',
  'resumed.note':
    'Ihre Kündigung wurde zurückgenommen. Sie behalten den vollen {plan}-Zugang, und Ihr Abonnement verlängert sich am {date} automatisch.',
  'resumed.manage': 'Sie können Ihr Abonnement jederzeit einsehen. {link}',
  'resumed.manageLink': 'Abrechnungseinstellungen öffnen',
  'resumed.subject': 'Ihr Abonnement {plan} läuft weiter - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Auf jährliche Abrechnung umgestellt',
  'upgraded.body': 'Ihr Abonnement **{plan}** wird jetzt jährlich abgerechnet.',
  'upgraded.charged': '**Heute berechnet:** {amount}',
  'upgraded.price': '**Jahrespreis:** {price}',
  'upgraded.nextBilling': '**Nächstes Abrechnungsdatum:** {date}',
  'upgraded.firstCharge': '**Erste Abbuchung:** {date}',
  'upgraded.note':
    'Die heutige Abbuchung ist der Jahrespreis abzüglich der Gutschrift für den nicht genutzten Teil Ihres aktuellen Monatszeitraums.',
  'upgraded.trialNote':
    'Ihre kostenlose Testphase läuft weiter, und heute wurde nichts berechnet. Ihre erste Abbuchung zum Jahrespreis erfolgt am {date}.',
  'upgraded.subject': 'Sie zahlen jetzt jährlich - DavinTrade',
  'switchScheduled.heading': 'Umstellung auf monatliche Abrechnung geplant',
  'switchScheduled.body':
    'Ihr Abonnement **{plan}** wird am {date} auf monatliche Abrechnung umgestellt.',
  'switchScheduled.date': '**Datum der Umstellung:** {date}',
  'switchScheduled.price': '**Monatspreis ab dann:** {price}',
  'switchScheduled.note':
    'Ihren Jahreszugang behalten Sie bis zum {date}. Jetzt wird nichts berechnet oder erstattet, und für das laufende Jahr gibt es keine Gutschrift.',
  'switchScheduled.keep':
    'Anders entschieden? Sie können die jährliche Abrechnung bis dahin beibehalten. {link}',
  'switchScheduled.subject':
    'Ihre Umstellung auf monatliche Abrechnung ist geplant - DavinTrade',
  'planChange.manage': 'Sie können Ihr Abonnement jederzeit einsehen. {link}',
  'planChange.manageLink': 'Abrechnungseinstellungen öffnen',

  'commission.heading': 'Provision verdient!',
  'commission.body':
    'Gute Neuigkeiten! Ihr Affiliate-Code wurde gerade verwendet und Sie haben eine Provision verdient.',
  'commission.codeUsed': 'Verwendeter Code',
  'commission.earned': 'Verdiente Provision',
  'commission.total': 'Gesamteinnahmen',
  'commission.rate': '**Provisionssatz:** {percent} % der Abonnementeinnahmen',
  'commission.button': 'Dashboard ansehen',
  'commission.subject': 'Provision verdient! {amount} - {app}',
  'trialEnding.subject': 'Ihr kostenloser Test endet am {date}',
  'trialEnding.heading': 'Ihr kostenloser Test läuft bald ab',
  'trialEnding.body': 'Ihr kostenloser PRO-Test endet am {date}.',
  'trialEnding.pay':
    'Um PRO zu behalten, bezahlen Sie vorher per Banküberweisung oder PromptPay. Die Zahlungsseite zeigt den aktuellen Betrag.',
  'trialEnding.bonus':
    'Wenn Sie vor Ende des Tests überweisen, bekommen Sie einen Monat zusätzlich gratis.',
  'trialEnding.notice':
    'Ihr kostenloser PRO-Test endet am {date}. Bezahlen Sie vorher per Banküberweisung oder PromptPay, um PRO zu behalten.',
  'renewal.subject': 'Ihr PRO-Zugang endet am {date}',
  'renewal.heading': 'Zeit, Ihren PRO-Zugang zu verlängern',
  'renewal.body':
    'Ihr vorausbezahlter PRO-Zugang endet am {date}. Er verlängert sich nicht automatisch.',
  'renewal.pay':
    'Um fortzufahren, bezahlen Sie per Banküberweisung oder PromptPay. Der neue Zeitraum beginnt, wenn der aktuelle endet, Sie verlieren also durch frühes Bezahlen keine Tage.',
  'renewal.notice':
    'Ihr PRO-Zugang endet am {date}. Verlängern Sie per Banküberweisung oder PromptPay; durch frühes Bezahlen verlieren Sie keine Tage.',
  'reminder.otherwise':
    'Wenn Sie nichts tun, wechselt Ihr Konto zurück zum FREE-Tarif. Es wird nichts abgebucht.',
  'reminder.payLink': 'Zahlungsseite öffnen',
  'resellerRedeemed.subject': 'Ihr PRO-Pass ist aktiv - DavinTrade',
  'resellerRedeemed.heading': 'PRO-Pass aktiviert',
  'resellerRedeemed.body':
    'Ihr Code wurde eingelöst und **{days} Tage** PRO wurden Ihrem Konto hinzugefügt.',
  'resellerRedeemed.expires': '**Ihr PRO-Pass ist aktiv bis:** {expiresAt}',
  'resellerRedeemed.manageLink': 'Abrechnungseinstellungen öffnen',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'Um PRO weiter zu nutzen, lösen Sie einen PRO-Pass Ihres Resellers ein oder wählen Sie einen Tarif.',
  'sample.redeemLink': 'PRO-Pass-Code einlösen',
  'sample.plansLink': 'Tarife ansehen',
  'sampleStarted.subject': 'Ihr kostenloses PRO-Probeangebot hat begonnen',
  'sampleStarted.heading': 'Willkommen bei PRO',
  'sampleStarted.body':
    'Ihr kostenloses PRO-Probeangebot ist aktiv. **Kostenlose PRO-Tage:** {days}.',
  'sampleStarted.expires': '**Ihr kostenloser PRO-Zugang endet am:** {date}',
  'sampleEnding.subject': 'Ihr kostenloses PRO-Probeangebot endet am {date}',
  'sampleEnding.heading': 'Ihr kostenloses PRO-Probeangebot läuft bald ab',
  'sampleEnding.body': 'Ihr kostenloses PRO-Probeangebot endet am {date}.',
  'sampleEnding.notice':
    'Ihr kostenloses PRO-Probeangebot endet am {date}. Lösen Sie einen PRO-Pass Ihres Resellers ein oder wählen Sie einen Tarif.',
  'resellerWaiting.subject':
    'Ein Kunde wartet auf den Code {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'Ein Kunde wartet',
  'resellerWaiting.body':
    'Ein Kunde hat Ihren Code **{sequenceLabel}** registriert und wartet. Er wird aktiviert, sobald DavinTrade Ihre Zahlung bestätigt.',
  'claimClosed.subject':
    'Ihr Code kann nicht mehr aktiviert werden - DavinTrade',
  'claimClosed.heading': 'Code nicht mehr verfügbar',
  'claimClosed.body':
    'Der Code mit der Endung **{codeLast4}** des Resellers **{partnerHandle}** wurde storniert oder ist abgelaufen, bevor er aktiviert wurde. Bezahlen Sie nicht erneut dafür. Bitten Sie Ihren Reseller um Ersatz oder Rückerstattung.',
  'claimClosed.redeem': 'Einen anderen Code einlösen',
  'claimClosed.directory': 'Diesen Reseller im Reseller-Verzeichnis suchen',
  'codeReported.subject': 'Ein Käufer hat einen Code gemeldet - DavinTrade',
  'codeReported.heading': 'Neue Codemeldung',
  'codeReported.body': 'Grund: **{kind}**. Name des Resellers: **{handle}**.',
  'codeReported.open': 'Codemeldungen öffnen',
  'adminQueue.subject': 'Reseller-Zahlungen warten auf Sie - DavinTrade',
  'adminQueue.heading': 'Wartet auf Ihre Prüfung',
  'adminQueue.body':
    'Zu prüfende Zahlungen: **{pendingPayments}**. Auf Aktivierung wartende Käufer: **{waitingBuyers}**.',
  'adminQueue.open': 'Aktivierungswarteschlange öffnen',
  'codeAppealFiled.subject':
    'Ein Käufer hat wegen eines Reseller-Codes Einspruch eingelegt - DavinTrade',
  'codeAppealFiled.heading': 'Neuer Einspruch',
  'codeAppealFiled.body':
    'Ein Käufer wartet auf Ihre Entscheidung. Name des Resellers: **{handle}**.',
  'codeAppealFiled.open': 'Einsprüche öffnen',
  'codeAppealGranted.subject': 'Ihr Einspruch wurde angenommen - DavinTrade',
  'codeAppealGranted.heading': 'Ihr Einspruch wurde angenommen',
  'codeAppealGranted.body':
    'DavinTrade hat Ihnen einen Code für **{days}** Tage PRO ausgestellt. Er steht auf der Einlöseseite: Geben Sie ihn dort ein, um ihn zu aktivieren.',
  'codeAppealRejected.subject':
    'Unsere Antwort auf Ihren Einspruch - DavinTrade',
  'codeAppealRejected.heading': 'Unsere Antwort auf Ihren Einspruch',
  'codeAppealRejected.body':
    'Wir konnten Ihren Einspruch nicht annehmen. Den Grund finden Sie auf der Einlöseseite.',
  'codeAppeal.redeem': 'Einlöseseite öffnen',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'Ihr Konto ist gesperrt - DavinTrade',
  'suspension.heading': 'Ihr Konto ist gesperrt',
  'suspension.body':
    'Wir haben dieses Konto wegen Aktivitäten gesperrt, die gegen unsere Bedingungen verstoßen oder den Dienst gefährden könnten.',
  'suspension.review':
    'Sie können eine Überprüfung beantragen: Melden Sie sich auf der folgenden Seite an.',
  'caseMail.signIn': 'Anmelden',
  'caseMail.reference': 'Referenznummer: {ref}',
  'appealReceived.subject': 'Wir haben Ihren Einspruch erhalten - DavinTrade',
  'appealReceived.heading': 'Wir haben Ihren Einspruch erhalten',
  'appealReceived.body':
    'Eine Person wird ihn prüfen. Wir möchten dies innerhalb von 3 Tagen tun.',
  'appealKept.subject': 'Wir haben Ihren Einspruch geprüft - DavinTrade',
  'appealKept.heading': 'Wir haben Ihren Einspruch geprüft',
  'appealKept.body':
    'Die Sperre bleibt bestehen. Bei Fragen schreiben Sie an {email} und nennen Sie {ref}.',
  'accessRestored.subject': 'Ihr Zugang wurde wiederhergestellt - DavinTrade',
  'accessRestored.heading': 'Ihr Zugang wurde wiederhergestellt',
  'accessRestored.body':
    'Wir haben Ihr Konto geprüft und den Zugang wiederhergestellt. Bitte melden Sie sich erneut an.',
  'accountClosed.subject': 'Ihr Konto wurde geschlossen - DavinTrade',
  'accountClosed.heading': 'Ihr Konto wurde geschlossen',
  'accountClosed.body':
    'Nach einer Prüfung haben wir dieses Konto dauerhaft geschlossen. Wenn Sie dies für einen Fehler halten, schreiben Sie an {email} und nennen Sie {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject':
    'Ihr PRO-Pass für {days} Tage ist aktiv - DavinTrade',
  'remitConfirmed.heading': 'Zahlung bestätigt',
  'remitConfirmed.body':
    'Wir haben Ihre Zahlung für den Auftrag **{reference}** bestätigt. Ihr PRO-Pass für **{days}** Tage ist aktiv.',
  'remitConfirmed.price': '**Preis des Passes:** {price}',
  'remitConfirmed.expires': '**Ihr PRO-Zugang ist aktiv bis:** {date}',
  'remitRenewal.subject': 'Ihr PRO-Pass endet am {date}',
  'remitRenewal.heading': 'Zeit, Ihren PRO-Pass zu verlängern',
  'remitRenewal.body':
    'Ihr PRO-Pass endet am {date}. Er verlängert sich nicht automatisch.',
  'remitRenewal.price':
    'Ein neuer Pass für {days} Tage kostet derzeit {price}. Wenn Sie vor dem Ablauf verlängern, werden die neuen Tage an Ihre aktuellen angehängt.',
  'remitRenewal.button': 'Pass verlängern',
  'remitProvisional.subject':
    'Ihr PRO-Pass ist aktiv, während wir noch prüfen - DavinTrade',
  'remitProvisional.heading': 'Ihr PRO-Pass ist vorläufig aktiv',
  'remitProvisional.body':
    'Ihr PRO-Pass für den Auftrag **{reference}** ist aktiv. Die Prüfung Ihrer Zahlung schließen wir noch ab.',
  'remitProvisional.limits':
    'Bis zum {date} sind einige rechenintensive Funktionen eingeschränkt, etwa KI-Anfragen, das Verbinden weiterer Geräte und Massenexporte.',
  'remitProvisional.noRepay':
    'Sie müssen nicht noch einmal zahlen. Bitte bewahren Sie Ihren Zahlungsbeleg auf.',
  'remitRevoked.subject': 'Ihr PRO-Pass wurde zurückgenommen - DavinTrade',
  'remitRevoked.heading': 'PRO-Pass zurückgenommen',
  'remitRevoked.body':
    'Wir haben den Auftrag **{reference}** geprüft und konnten den Zahlungseingang nicht bestätigen. Die PRO-Tage aus diesem Auftrag wurden entfernt.',
  'remitRevoked.contact':
    'Wenn Sie dies für einen Fehler halten, schreiben Sie an {email} und nennen Sie {reference}.',
  'remitAgent.open': 'Agenten-Dashboard öffnen',
  'remitNewProof.subject': 'Neue Zahlung zu prüfen: {reference} - DavinTrade',
  'remitNewProof.heading': 'Neue Zahlung zu prüfen',
  'remitNewProof.body':
    'Ein Kunde hat einen Zahlungsnachweis für den Auftrag **{reference}** hochgeladen.',
  'remitNewProof.action':
    'Prüfen Sie Ihre Banking-App und bestätigen Sie den Eingang bis **{deadline}**. Wenn Ihre Bank das Geld noch verarbeitet, markieren Sie den Auftrag als Pending Clearing.',
  'remitNewProof.queue':
    'Wenn Sie rechtzeitig bestätigen, erhalten Sie weiterhin neue Kundenaufträge.',
  'remitSlaReminder.subject':
    'Erinnerung: Auftrag {reference} wartet auf Sie - DavinTrade',
  'remitSlaReminder.heading': 'Ein Auftrag wartet auf Sie',
  'remitSlaReminder.body':
    'Der Auftrag **{reference}** wartet noch. Prüfen Sie Ihre Banking-App und bestätigen Sie den Eingang bis **{deadline}**, damit Ihr Platz in der Warteschlange aktiv bleibt.',
  'remitSlaFinal.subject':
    'Letzte Warnung: Bestätigen Sie Auftrag {reference} - DavinTrade',
  'remitSlaFinal.heading': 'Letzte Warnung',
  'remitSlaFinal.body':
    'Wenn Sie den Eingang für den Auftrag **{reference}** nicht bis **{deadline}** bestätigen oder ihn bei langsamer Überweisung als Pending Clearing markieren, wird Ihr Konto automatisch pausiert.',
  'remitSlaFinal.loss':
    'Künftige Kundenaufträge und die dazugehörige Überweisungsgebühr gehen dann an andere aktive Agenten in Ihrem Land.',
  'remitPaused.subject': 'Ihr Agentenkonto ist pausiert - DavinTrade',
  'remitPaused.heading': 'Ihr Agentenkonto ist pausiert',
  'remitPaused.body':
    'Neue Kundenaufträge und die dazugehörigen Überweisungsgebühren gehen jetzt an andere aktive Agenten in Ihrem Land.',
  'remitPaused.resume':
    'Das gilt, bis Ihre offenen Aufträge geklärt sind und Ihr Konto wieder freigegeben ist. Öffnen Sie Ihr Dashboard, um darauf zu antworten.',
  'remitAdmin.subject':
    'Dringend: Überweisungsauftrag {reference} braucht eine Entscheidung - DavinTrade',
  'remitAdmin.heading': 'Dringender Überweisungsauftrag',
  'remitAdmin.body':
    'Der Auftrag **{reference}** braucht jetzt eine Entscheidung eines Administrators.',
  'remitAdmin.open': 'Überweisungsverwaltung öffnen',
};
