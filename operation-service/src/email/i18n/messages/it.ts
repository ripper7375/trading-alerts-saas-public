import type { EmailMessages } from './en-US';

export const it: EmailMessages = {
  'common.greeting': 'Ciao {name},',
  'common.userFallback': 'utente',
  'common.questions':
    'Per qualsiasi domanda, rispondi a questa email o visita il nostro centro assistenza.',
  'common.signature': 'Il team di {app}',
  'common.needHelpContact': 'Hai bisogno di aiuto? Scrivici a {email}',
  'common.needHelpReply':
    'Hai bisogno di aiuto? Rispondi a questa email o scrivici a {email}',
  'common.securityAlertsNote':
    'Ricevi questa email perché hai attivato gli avvisi di sicurezza.',
  'common.manageNotifications': 'Gestisci le preferenze di notifica',

  'label.time': 'Ora:',
  'label.location': 'Posizione:',
  'label.ipAddress': 'Indirizzo IP:',
  'label.device': 'Dispositivo:',
  'label.browser': 'Browser:',
  'label.os': 'Sistema operativo:',

  'value.unknown': 'Sconosciuto',
  'value.unknownLocation': 'Posizione sconosciuta',
  'value.device.desktop': 'Computer',
  'value.device.mobile': 'Smartphone',
  'value.device.tablet': 'Tablet',

  'billing.perMonth': '{price}/mese',
  'billing.perYear': '{price}/anno',
  'billing.perThreeDays': '{price}/3 giorni',
  'billing.perFourMonths': '{price}/4 mesi',

  'security.changePassword': 'Cambia subito la password',
  'security.secureButton': 'Proteggi il mio account',

  'freeTier.xauusd': 'XAUUSD (oro) su M5 e M15',
  'freeTier.marketData': 'Dati di mercato completi e overlay degli indicatori',
  'freeTier.noAlerts': 'Nessun avviso di prezzo (funzione PRO)',

  'welcome.title': 'Benvenuto su DavinTrade',
  'welcome.heading': 'Benvenuto su DavinTrade, {name}!',
  'welcome.body':
    'Il tuo account è stato creato con successo. Ora puoi configurare il tuo primo avviso di prezzo!',
  'welcome.getStarted': 'Come iniziare:',
  'welcome.step1': 'Apri il grafico XAUUSD su M5 o M15',
  'welcome.step2': 'Esplora gli overlay di canali e struttura',
  'welcome.step3': 'Personalizza le tue preferenze di notifica',
  'welcome.button': 'Vai al Workbench',
  'welcome.subject': 'Benvenuto su DavinTrade!',

  'affiliateWelcome.title': 'Benvenuto nel programma di affiliazione',
  'affiliateWelcome.heading': 'Ora sei un partner affiliato, {name}!',
  'affiliateWelcome.body':
    'Il tuo account affiliato è attivo. Abbiamo generato i tuoi primi {count} codici di invito: sono già disponibili nella tua dashboard.',
  'affiliateWelcome.button': 'Vai alla dashboard affiliati',
  'affiliateWelcome.footer':
    'I pagamenti vengono inviati tramite Wise quando il tuo saldo supera il minimo mensile. Per qualsiasi domanda, rispondi a questa email o visita il nostro centro assistenza.',
  'affiliateWelcome.subject': 'Sei un partner affiliato - DavinTrade',

  'verify.heading': 'Verifica il tuo indirizzo email',
  'verify.body':
    'Ciao {name}, fai clic sul pulsante qui sotto per verificare il tuo indirizzo email e attivare il tuo account.',
  'verify.button': 'Verifica indirizzo email',
  'verify.ignore':
    'Se non hai creato un account su DavinTrade, puoi ignorare questa email.',
  'verify.expiry': 'Questo link scadrà tra 24 ore.',
  'verify.subject': 'Verifica la tua email - DavinTrade',

  'reset.heading': 'Reimposta la tua password',
  'reset.body':
    'Ciao {name}, abbiamo ricevuto una richiesta di reimpostazione della tua password. Fai clic sul pulsante qui sotto per crearne una nuova.',
  'reset.button': 'Reimposta password',
  'reset.ignore':
    'Se non hai richiesto la reimpostazione della password, puoi ignorare questa email. La tua password rimarrà invariata.',
  'reset.expiry': 'Questo link scadrà tra 1 ora.',
  'reset.subject': 'Reimposta la tua password - DavinTrade',

  'newDevice.signedOut':
    'A seguito di questo accesso, abbiamo disconnesso questi dispositivi: {devices}',
  'newDevice.heading': 'Accesso rilevato da un nuovo dispositivo',
  'newDevice.body':
    'Ciao {name}, abbiamo rilevato un accesso al tuo account DavinTrade da un nuovo dispositivo:',
  'newDevice.ifYou':
    '**Se sei stato tu:** non è necessaria alcuna azione. Puoi ignorare questa email.',
  'newDevice.ifNotYou':
    '**Se non sei stato tu:** qualcuno potrebbe avere accesso al tuo account. Ti consigliamo di:',
  'newDevice.tip2':
    'Controllare le sessioni attive e disconnettere i dispositivi sconosciuti',
  'newDevice.tip3':
    "Attivare l'autenticazione a due fattori per una maggiore sicurezza",
  'newDevice.subject':
    'Avviso di sicurezza: accesso rilevato da un nuovo dispositivo',

  'passwordChanged.heading': 'Password modificata con successo',
  'passwordChanged.body':
    'Ciao {name}, la password del tuo account DavinTrade è stata modificata.',
  'passwordChanged.ifYou':
    '**Se hai effettuato tu la modifica:** non è necessaria alcuna azione. Il tuo account è al sicuro.',
  'passwordChanged.ifNotYou':
    '**Se non hai effettuato tu la modifica:** il tuo account potrebbe essere compromesso. Per favore:',
  'passwordChanged.tip1':
    'Reimposta subito la password con la funzione «Password dimenticata?»',
  'passwordChanged.tip2':
    'Controlla il tuo account per eventuali modifiche non autorizzate',
  'passwordChanged.tip3':
    'Contatta il nostro team di assistenza se hai bisogno di aiuto',
  'passwordChanged.subject': 'Avviso di sicurezza: password modificata',

  'twoFactorEnabled.heading': 'Autenticazione a due fattori attivata',
  'twoFactorEnabled.body':
    "Ciao {name}, l'autenticazione a due fattori è stata attivata con successo sul tuo account DavinTrade.",
  'twoFactorEnabled.remindersHeading': 'Promemoria importanti:',
  'twoFactorEnabled.reminder1':
    'Conserva i codici di backup in un luogo sicuro',
  'twoFactorEnabled.reminder2':
    'Ti servirà la tua app di autenticazione per accedere',
  'twoFactorEnabled.reminder3':
    "Se perdi l'accesso alla tua app di autenticazione, usa un codice di backup",
  'twoFactorEnabled.ifNotYou':
    "**Se non hai attivato tu l'autenticazione a due fattori:** il tuo account potrebbe essere compromesso. Contatta subito l'assistenza.",
  'twoFactorEnabled.button': 'Gestisci le impostazioni di sicurezza',
  'twoFactorEnabled.subject':
    'Avviso di sicurezza: autenticazione a due fattori attivata',

  'twoFactorDisabled.heading': 'Autenticazione a due fattori disattivata',
  'twoFactorDisabled.body':
    "Ciao {name}, l'autenticazione a due fattori è stata disattivata sul tuo account DavinTrade.",
  'twoFactorDisabled.warning':
    "Senza l'autenticazione a due fattori il tuo account è meno sicuro.",
  'twoFactorDisabled.ifYou':
    "**Se l'hai disattivata tu:** ti consigliamo di riattivarla per la massima sicurezza.",
  'twoFactorDisabled.ifNotYou':
    "**Se non l'hai disattivata tu:** il tuo account potrebbe essere compromesso. Per favore:",
  'twoFactorDisabled.tip2': "Riattiva l'autenticazione a due fattori",
  'twoFactorDisabled.tip3':
    'Controlla il tuo account per eventuali modifiche non autorizzate',
  'twoFactorDisabled.subject':
    'Avviso di sicurezza: autenticazione a due fattori disattivata',

  'payoutDetails.heading': 'Dati di pagamento modificati',
  'payoutDetails.body':
    'Ciao {name}, i dati di pagamento del tuo account affiliato DavinTrade sono stati aggiunti o modificati.',
  'payoutDetails.resellerBody':
    'Ciao {name}, i dati di pagamento del tuo account rivenditore DavinTrade sono stati aggiunti o modificati.',
  'payoutDetails.resellerDashboard': 'Apri la tua dashboard rivenditore',
  'payoutDetails.holdLabel': 'Pagamenti sospesi fino a:',
  'payoutDetails.hold':
    'Per la tua protezione, i pagamenti verso questi dati sono sospesi per {hours} ore. I tuoi guadagni sono al sicuro e verranno pagati al termine della sospensione.',
  'payoutDetails.ifYou':
    '**Se hai fatto tu questa modifica:** non devi fare nulla.',
  'payoutDetails.ifNotYou':
    '**Se non hai fatto tu questa modifica:** il tuo account potrebbe essere compromesso. Per favore:',
  'payoutDetails.tip2':
    'Contatta il nostro team di assistenza prima che finisca la sospensione',
  'payoutDetails.tip3':
    'Controlla il tuo account per eventuali modifiche non autorizzate',
  'payoutDetails.subject':
    'Avviso di sicurezza: i tuoi dati di pagamento sono stati modificati',

  'accountDeletion.heading': "Conferma l'eliminazione del tuo account",
  'accountDeletion.body':
    'Ciao {name}, abbiamo ricevuto una richiesta di eliminazione definitiva del tuo account DavinTrade.',
  'accountDeletion.confirmIntro':
    "**Per procedere,** conferma l'eliminazione con il pulsante qui sotto. L'operazione non può essere annullata.",
  'accountDeletion.confirmButton': "Conferma l'eliminazione dell'account",
  'accountDeletion.cancelIntro':
    '**Se hai cambiato idea o non sei stato tu,** annulla invece la richiesta:',
  'accountDeletion.cancelButton': 'Annulla la richiesta di eliminazione',
  'accountDeletion.expiry':
    'Questi link scadono il {date}. Chiunque disponga di questi link può agire sulla tua richiesta, quindi non inoltrare questa email.',
  'accountDeletion.subject':
    "Conferma l'eliminazione del tuo account - DavinTrade",

  'subscription.heading': 'Abbonamento confermato!',
  'subscription.body':
    'Ciao {name}, il tuo abbonamento **{plan}** è ora attivo.',
  'subscription.planDetails': 'Dettagli del piano',
  'subscription.tier': 'Livello:',
  'subscription.billing': 'Fatturazione:',
  'subscription.trial':
    'Prova gratuita: la tua carta non verrà addebitata fino al termine della prova.',
  'subscription.carried':
    'Ti restavano ancora dei giorni del piano o della prova precedente. Sono stati mantenuti: il nuovo pagamento inizia dopo di essi. **Giorni riportati:** {days}. **Il tuo PRO ora dura fino al:** {date}.',
  'subscription.proHeading': 'Cosa ottieni con Pro:',
  'subscription.pro1': '**100 avvisi di prezzo**',
  'subscription.pro2':
    '**Avvisi sulle linee del motore di disegno** - Traccia una linea sul grafico e ricevi un avviso quando il prezzo la tocca',
  'subscription.pro3':
    '**Visualizzazione multi-timeframe** - Sovrapponi la struttura M5 ai grafici M15',
  'subscription.pro4':
    '**Analisi esclusive su XAUUSD** - Dati completi degli indicatori M5/M15 (tutte le 79 colonne)',
  'subscription.freeHeading': 'Il tuo piano gratuito include:',
  'subscription.free1': '**XAUUSD (oro)** - grafici M5 e M15',
  'subscription.free2':
    '**Dati completi degli indicatori** - Gli stessi dati di mercato di Pro',
  'subscription.upgradeLead':
    '{link} per avvisi, avvisi sulle linee e visualizzazione multi-timeframe!',
  'subscription.upgradeLink': 'Passa a Pro',
  'subscription.subject': 'Abbonamento {plan} confermato',

  'cancellation.heading': 'Abbonamento annullato',
  'cancellation.body': 'Il tuo abbonamento PRO a {app} è stato annullato.',
  'cancellation.freeAccess': 'Ora hai accesso al livello FREE:',
  'cancellation.changedMind': 'Hai cambiato idea?',
  'cancellation.upgradeAgain':
    "Puoi passare di nuovo a PRO in qualsiasi momento per riottenere l'accesso a tutte le funzioni PRO.",
  'cancellation.button': 'Visualizza i prezzi',
  'cancellation.thanks': 'Grazie per aver provato PRO!',
  'cancellation.subject': 'Il tuo abbonamento PRO è stato annullato',

  'paymentFailed.heading': 'Pagamento non riuscito',
  'paymentFailed.body':
    'Non siamo riusciti a elaborare il tuo pagamento per {app} PRO ({amount}).',
  'paymentFailed.reason': '**Motivo:** {reason}',
  'paymentFailed.action':
    "**Aggiorna il tuo metodo di pagamento entro 3 giorni** per mantenere l'accesso PRO.",
  'paymentFailed.monthlyAtRisk':
    'Mantieni il tuo piano mensile: paga la fattura in sospeso o aggiorna la carta. Se il piano viene annullato, potresti non poter tornare alla fatturazione mensile.',
  'paymentFailed.button': 'Aggiorna il metodo di pagamento',
  'paymentFailed.downgrade':
    'Se il problema non viene risolto, il tuo account passerà al livello FREE.',
  'paymentFailed.subject': 'Pagamento non riuscito - Azione richiesta',

  'receipt.title': 'Ricevuta di pagamento',
  'receipt.heading': 'Pagamento riuscito',
  'receipt.body': 'Il tuo pagamento è andato a buon fine!',
  'receipt.description': 'Descrizione',
  'receipt.descriptionValue': '{app} PRO - Mensile',
  'receipt.amount': 'Importo',
  'receipt.date': 'Data',
  'receipt.nextBilling': 'Prossima data di fatturazione',
  'receipt.button': 'Scarica la fattura',
  'receipt.thanks': 'Grazie per essere un membro PRO!',
  'receipt.subject': 'Ricevuta di pagamento - {app} PRO',

  'canceled.heading': 'Abbonamento annullato',
  'canceled.body': 'Il tuo abbonamento **{plan}** è stato annullato.',
  'canceled.accessUntil': '**Accesso fino al:** {date}',
  'canceled.accessNote':
    "Continuerai ad avere l'accesso {plan} fino al {date}.",
  'canceled.afterwards':
    'Dopo tale data il tuo account tornerà al piano **Free**, che include:',
  'canceled.reactivate': 'Hai cambiato idea? {link}',
  'canceled.reactivateLink': 'Riattiva il tuo abbonamento',
  'canceled.subject': 'Abbonamento annullato - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Abbonamento ripreso',
  'resumed.body': 'Il tuo abbonamento **{plan}** continuerà.',
  'resumed.nextBilling': '**Prossima data di fatturazione:** {date}',
  'resumed.note':
    "L'annullamento è stato ritirato. Mantieni l'accesso completo a {plan} e il tuo abbonamento si rinnoverà automaticamente il {date}.",
  'resumed.manage':
    'Puoi rivedere il tuo abbonamento in qualsiasi momento. {link}',
  'resumed.manageLink': 'Apri le impostazioni di fatturazione',
  'resumed.subject': 'Il tuo abbonamento {plan} continuerà - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Passaggio alla fatturazione annuale',
  'upgraded.body':
    'Il tuo abbonamento **{plan}** ora viene fatturato ogni anno.',
  'upgraded.charged': '**Addebitato oggi:** {amount}',
  'upgraded.price': '**Prezzo annuale:** {price}',
  'upgraded.nextBilling': '**Prossima data di fatturazione:** {date}',
  'upgraded.firstCharge': '**Primo addebito:** {date}',
  'upgraded.note':
    "L'addebito di oggi è il prezzo annuale meno il credito per la parte non utilizzata del tuo periodo mensile in corso.",
  'upgraded.trialNote':
    'La tua prova gratuita continua e oggi non è stato addebitato nulla. Il tuo primo addebito, al prezzo annuale, avverrà il {date}.',
  'upgraded.subject': 'Ora hai la fatturazione annuale - DavinTrade',
  'switchScheduled.heading': 'Passaggio alla fatturazione mensile programmato',
  'switchScheduled.body':
    'Il tuo abbonamento **{plan}** passerà alla fatturazione mensile il {date}.',
  'switchScheduled.date': '**Data del passaggio:** {date}',
  'switchScheduled.price': '**Prezzo mensile da quella data:** {price}',
  'switchScheduled.note':
    "Mantieni il tuo accesso annuale fino al {date}. Ora non viene addebitato né rimborsato nulla e non è previsto alcun credito per l'anno in corso.",
  'switchScheduled.keep':
    'Hai cambiato idea? Puoi mantenere la fatturazione annuale prima di quella data. {link}',
  'switchScheduled.subject':
    'Il tuo passaggio alla fatturazione mensile è programmato - DavinTrade',
  'planChange.manage':
    'Puoi rivedere il tuo abbonamento in qualsiasi momento. {link}',
  'planChange.manageLink': 'Apri le impostazioni di fatturazione',

  'commission.heading': 'Commissione guadagnata!',
  'commission.body':
    'Ottime notizie! Il tuo codice affiliato è stato appena utilizzato e hai guadagnato una commissione.',
  'commission.codeUsed': 'Codice utilizzato',
  'commission.earned': 'Commissione guadagnata',
  'commission.total': 'Guadagni totali',
  'commission.rate':
    "**Percentuale di commissione:** {percent}% dei ricavi dell'abbonamento",
  'commission.button': 'Visualizza la dashboard',
  'commission.subject': 'Commissione guadagnata! {amount} - {app}',
  'trialEnding.subject': 'La tua prova gratuita termina il {date}',
  'trialEnding.heading': 'La tua prova gratuita sta per terminare',
  'trialEnding.body': 'La tua prova gratuita PRO termina il {date}.',
  'trialEnding.pay':
    "Per mantenere PRO, paga con bonifico bancario o PromptPay prima di allora. La pagina di pagamento mostra l'importo attuale.",
  'trialEnding.bonus':
    'Se effettui il bonifico prima della fine della prova, ricevi un mese in più gratis.',
  'trialEnding.notice':
    'La tua prova gratuita PRO termina il {date}. Paga con bonifico o PromptPay prima di allora per mantenere PRO.',
  'renewal.subject': 'Il tuo accesso PRO termina il {date}',
  'renewal.heading': 'È ora di rinnovare il tuo accesso PRO',
  'renewal.body':
    'Il tuo accesso PRO prepagato termina il {date}. Non si rinnova automaticamente.',
  'renewal.pay':
    'Per continuare, paga con bonifico bancario o PromptPay. Il nuovo periodo inizia quando finisce quello attuale, quindi pagando in anticipo non perdi giorni.',
  'renewal.notice':
    'Il tuo accesso PRO termina il {date}. Rinnova con bonifico o PromptPay; pagando in anticipo non perdi giorni.',
  'reminder.otherwise':
    'Se non fai nulla, il tuo account torna al piano FREE. Non viene addebitato nulla.',
  'reminder.payLink': 'Apri la pagina di pagamento',
  'resellerRedeemed.subject': 'Il tuo pass PRO è attivo - DavinTrade',
  'resellerRedeemed.heading': 'Pass PRO attivato',
  'resellerRedeemed.body':
    'Il tuo codice è stato riscattato e sono stati aggiunti **{days} giorni** di PRO al tuo account.',
  'resellerRedeemed.expires':
    '**Il tuo pass PRO è attivo fino al:** {expiresAt}',
  'resellerRedeemed.manageLink': 'Apri le impostazioni di fatturazione',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'Per continuare con PRO, riscatta un pass PRO del tuo rivenditore oppure scegli un piano.',
  'sample.redeemLink': 'Riscatta un codice pass PRO',
  'sample.plansLink': 'Vedi i piani',
  'sampleStarted.subject': 'La tua prova omaggio PRO è iniziata',
  'sampleStarted.heading': 'Benvenuto in PRO',
  'sampleStarted.body':
    'La tua prova omaggio PRO è attiva. **Giorni di PRO gratuiti:** {days}.',
  'sampleStarted.expires': '**Il tuo accesso PRO gratuito termina il:** {date}',
  'sampleEnding.subject': 'La tua prova omaggio PRO termina il {date}',
  'sampleEnding.heading': 'La tua prova omaggio PRO sta per terminare',
  'sampleEnding.body': 'La tua prova omaggio PRO termina il {date}.',
  'sampleEnding.notice':
    'La tua prova omaggio PRO termina il {date}. Riscatta un pass PRO del tuo rivenditore oppure scegli un piano.',
  'resellerWaiting.subject':
    'Un cliente è in attesa del codice {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'Un cliente è in attesa',
  'resellerWaiting.body':
    'Un cliente ha registrato il tuo codice **{sequenceLabel}** ed è in attesa. Si attiva quando DavinTrade conferma il tuo pagamento.',
  'claimClosed.subject':
    'Il tuo codice non può più essere attivato - DavinTrade',
  'claimClosed.heading': 'Codice non più disponibile',
  'claimClosed.body':
    'Il codice che termina con **{codeLast4}** del rivenditore **{partnerHandle}** è stato annullato o è scaduto prima di essere attivato. Non pagarlo di nuovo. Chiedi al tuo rivenditore una sostituzione o un rimborso.',
  'claimClosed.redeem': 'Riscatta un altro codice',
  'claimClosed.directory':
    'Cerca questo rivenditore nella directory dei rivenditori',
  'codeReported.subject': 'Un acquirente ha segnalato un codice - DavinTrade',
  'codeReported.heading': 'Nuova segnalazione di codice',
  'codeReported.body':
    'Motivo: **{kind}**. Nome del rivenditore: **{handle}**.',
  'codeReported.open': 'Apri le segnalazioni di codici',
  'adminQueue.subject':
    'Ci sono pagamenti dei rivenditori in attesa - DavinTrade',
  'adminQueue.heading': 'In attesa del tuo controllo',
  'adminQueue.body':
    'Pagamenti da verificare: **{pendingPayments}**. Acquirenti in attesa di attivazione: **{waitingBuyers}**.',
  'adminQueue.open': 'Apri la coda di attivazione',
  'codeAppealFiled.subject':
    'Un acquirente ha presentato ricorso per un codice rivenditore - DavinTrade',
  'codeAppealFiled.heading': 'Nuovo ricorso',
  'codeAppealFiled.body':
    'Un acquirente attende la tua decisione. Nome del rivenditore: **{handle}**.',
  'codeAppealFiled.open': 'Apri i ricorsi',
  'codeAppealGranted.subject': 'Il tuo ricorso è stato accolto - DavinTrade',
  'codeAppealGranted.heading': 'Il tuo ricorso è stato accolto',
  'codeAppealGranted.body':
    'DavinTrade ti ha emesso un codice da **{days}** giorni di PRO. Si trova nella pagina di riscatto: inseriscilo lì per attivarlo.',
  'codeAppealRejected.subject':
    'La nostra risposta al tuo ricorso - DavinTrade',
  'codeAppealRejected.heading': 'La nostra risposta al tuo ricorso',
  'codeAppealRejected.body':
    'Non abbiamo potuto accogliere il tuo ricorso. Il motivo è indicato nella pagina di riscatto.',
  'codeAppeal.redeem': 'Apri la pagina di riscatto',
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'Il tuo account è sospeso - DavinTrade',
  'suspension.heading': 'Il tuo account è sospeso',
  'suspension.body':
    'Abbiamo sospeso questo account per un’attività che potrebbe violare i nostri termini o mettere a rischio il servizio.',
  'suspension.review':
    'Puoi chiedere un riesame: accedi dalla pagina qui sotto.',
  'caseMail.signIn': 'Accedi',
  'caseMail.reference': 'Numero di riferimento: {ref}',
  'appealReceived.subject': 'Abbiamo ricevuto il tuo ricorso - DavinTrade',
  'appealReceived.heading': 'Abbiamo ricevuto il tuo ricorso',
  'appealReceived.body':
    'Lo esaminerà una persona. Puntiamo a farlo entro 3 giorni.',
  'appealKept.subject': 'Abbiamo esaminato il tuo ricorso - DavinTrade',
  'appealKept.heading': 'Abbiamo esaminato il tuo ricorso',
  'appealKept.body':
    'La sospensione resta in vigore. Per domande, scrivi a {email} indicando {ref}.',
  'accessRestored.subject': 'Il tuo accesso è stato ripristinato - DavinTrade',
  'accessRestored.heading': 'Il tuo accesso è stato ripristinato',
  'accessRestored.body':
    'Abbiamo esaminato il tuo account e ripristinato l’accesso. Accedi di nuovo.',
  'accountClosed.subject': 'Il tuo account è stato chiuso - DavinTrade',
  'accountClosed.heading': 'Il tuo account è stato chiuso',
  'accountClosed.body':
    'Dopo un esame, abbiamo chiuso definitivamente questo account. Se ritieni che si tratti di un errore, scrivi a {email} indicando {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject':
    'Il tuo pass PRO di {days} giorni è attivo - DavinTrade',
  'remitConfirmed.heading': 'Pagamento confermato',
  'remitConfirmed.body':
    "Abbiamo confermato il pagamento dell'ordine **{reference}**. Il tuo pass PRO di **{days}** giorni è attivo.",
  'remitConfirmed.price': '**Prezzo del pass:** {price}',
  'remitConfirmed.expires': '**Il tuo accesso PRO è attivo fino al:** {date}',
  'remitRenewal.subject': 'Il tuo pass PRO termina il {date}',
  'remitRenewal.heading': 'È ora di rinnovare il tuo pass PRO',
  'remitRenewal.body':
    'Il tuo pass PRO termina il {date}. Non si rinnova automaticamente.',
  'remitRenewal.price':
    'Un nuovo pass di {days} giorni costa attualmente {price}. Se rinnovi prima della scadenza, i nuovi giorni si aggiungono a quelli attuali.',
  'remitRenewal.button': 'Rinnova il tuo pass',
  'remitProvisional.subject':
    'Il tuo pass PRO è attivo mentre completiamo la verifica - DavinTrade',
  'remitProvisional.heading': 'Il tuo pass PRO è attivo per ora',
  'remitProvisional.body':
    "Il tuo pass PRO per l'ordine **{reference}** è attivo e stiamo ancora completando la verifica del pagamento.",
  'remitProvisional.limits':
    'Fino al {date} alcune funzioni pesanti sono limitate, come le richieste IA, il collegamento di altri dispositivi e le esportazioni in blocco.',
  'remitProvisional.noRepay':
    'Non devi pagare di nuovo. Conserva la ricevuta del pagamento.',
  'remitRevoked.subject': 'Il tuo pass PRO è stato ritirato - DavinTrade',
  'remitRevoked.heading': 'Pass PRO ritirato',
  'remitRevoked.body':
    "Abbiamo esaminato l'ordine **{reference}** e non abbiamo potuto confermare l'arrivo del pagamento. I giorni PRO di questo ordine sono stati rimossi.",
  'remitRevoked.contact':
    'Se ritieni che sia un errore, scrivi a {email} indicando {reference}.',
  'remitAgent.open': 'Apri la tua dashboard agente',
  'remitNewProof.subject':
    'Nuovo pagamento da verificare: {reference} - DavinTrade',
  'remitNewProof.heading': 'Nuovo pagamento da verificare',
  'remitNewProof.body':
    "Un cliente ha caricato una prova di pagamento per l'ordine **{reference}**.",
  'remitNewProof.action':
    "Controlla l'app della tua banca e conferma la ricezione entro **{deadline}**. Se la banca sta ancora elaborando il denaro, segna l'ordine come Pending Clearing.",
  'remitNewProof.queue':
    'Confermando in tempo continuerai a ricevere nuovi ordini dai clienti.',
  'remitSlaReminder.subject':
    "Promemoria: l'ordine {reference} ti sta aspettando - DavinTrade",
  'remitSlaReminder.heading': 'Un ordine ti sta aspettando',
  'remitSlaReminder.body':
    "L'ordine **{reference}** è ancora in attesa. Controlla l'app della tua banca e conferma la ricezione entro **{deadline}** perché il tuo posto in coda resti attivo.",
  'remitSlaFinal.subject':
    "Ultimo avviso: conferma l'ordine {reference} - DavinTrade",
  'remitSlaFinal.heading': 'Ultimo avviso',
  'remitSlaFinal.body':
    "Se non confermi la ricezione dell'ordine **{reference}** entro **{deadline}**, o non lo segni come Pending Clearing per un bonifico lento, il tuo account verrà sospeso automaticamente.",
  'remitSlaFinal.loss':
    'I prossimi ordini dei clienti, con la relativa commissione di rimessa, andranno allora ad altri agenti attivi nel tuo Paese.',
  'remitPaused.subject': 'Il tuo account agente è in pausa - DavinTrade',
  'remitPaused.heading': 'Il tuo account agente è in pausa',
  'remitPaused.body':
    'I nuovi ordini dei clienti, con le relative commissioni di rimessa, vanno ora ad altri agenti attivi nel tuo Paese.',
  'remitPaused.resume':
    'Continua così finché i tuoi ordini in sospeso non vengono risolti e il tuo account riattivato. Apri la dashboard per rispondere.',
  'remitAdmin.subject':
    "Urgente: l'ordine di rimessa {reference} richiede una decisione - DavinTrade",
  'remitAdmin.heading': 'Ordine di rimessa urgente',
  'remitAdmin.body':
    "L'ordine **{reference}** richiede ora la decisione di un amministratore.",
  'remitAdmin.open': "Apri l'amministrazione rimesse",
};
