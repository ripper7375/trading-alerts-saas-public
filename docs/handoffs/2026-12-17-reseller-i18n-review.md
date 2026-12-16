# Reseller dashboard i18n review (2026-12-17)

> Branch `feat/reseller-architecture` (base `ed578a03`), worktree `.claude/worktrees/reseller-architecture`.
> **Uncommitted, for Davin's approval.** Nothing pushed or merged. Main checkout untouched.

## 1. Result in one paragraph

All 153 `reseller.*` keys were read in all 19 non-`en-US` dictionaries against `en-US.json`. The 19 files were already in good shape (placeholders, card-only wording and "confirming, not paid" wording were correct everywhere), so the pass was a **targeted polish: 57 values changed in 19 dictionaries** (plus one generated overlay, see §6). **No placeholder, no `$` figure and no key was added or removed.** `scripts/i18n-identical-ok.json` is **unchanged**: 0 of its 47 non-brand `reseller.*` exemptions were lazy English, each is a real word of its language (§3).

## 2. What was changed and why

| Class                                                                                                                        | Locales                                                             | Fix                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Wrong meaning**                                                                                                            | `ar`                                                                | "Bio link" was rendered "link of your CV" (`رابط سيرتك الذاتية`) in `check.link` and `profile.bio_link`; now "link of your profile bio". `REDEEMED` used `استرداد` (refund/recovery, collides with `REFUNDED`); now `استخدام`/"used". |
| **Ambiguous collection-date rule** (`report_error.date`, "not in the future, more than 90 days ago, or before the contract") | `es`, `pt`, `pt-BR`, `ms-MY`, `vi`, `ko`, `zh`, `zh-TW`, `ar`, `id` | "anterior a 90 días" (reads as "any date before 90 days") and similar fragments rewritten so the three limits are unmistakable: not later than now, not more than 90 days back, not before the contract start.                        |
| **Register inconsistency**                                                                                                   | `es`                                                                | `codes.report_*` mixed _usted_ with the _tú_ of the rest of the file; all aligned to _tú_.                                                                                                                                            |
| **"Disclosed" weakened to "declared/stated"** (`check.disclosed`)                                                            | `es`, `fr`, `it`, `tr`                                              | Now "divulgada / divulguée / divulgato / açıklandı".                                                                                                                                                                                  |
| **"Aged 18 and over" became "over 18"**                                                                                      | `es`                                                                | "mayor de 18" excludes 18-year-olds; now "de 18 años o más".                                                                                                                                                                          |
| **Educational framing**                                                                                                      | `ar`, `de`, `ms-MY`                                                 | More exact words for "framing" (`إطار تعليمي`, "Bildungsorientierte Darstellung", "Pendekatan bersifat pendidikan").                                                                                                                  |
| **"Fake balances"**                                                                                                          | `ms-MY`                                                             | "baki palsu" → "baki akaun palsu".                                                                                                                                                                                                    |
| **Compliance strike was too soft or ambiguous**                                                                              | `th`, `ja`, `ko`                                                    | Strike now named: "(สไตรก์)", "（ストライク）", "(스트라이크)".                                                                                                                                                                       |
| **Card-only note stated as a present fact, not a future one**                                                                | `hi`, `ur`                                                          | "unlock after Stripe confirms" now says the codes unlock only after confirmation.                                                                                                                                                     |
| **Awkward "no longer unpaid" double negatives**                                                                              | `de`, `id`, `ms-MY`, `tr`                                           | Rephrased ("nicht mehr zur Zahlung offen", "tidak lagi berstatus belum dibayar", "artık ödeme beklemiyor").                                                                                                                           |
| **Wrong word for "unpaid"**                                                                                                  | `hi`                                                                | `अवैतनिक` (unpaid wages/leave) → "भुगतान न किए गए".                                                                                                                                                                                   |
| **"Handle"/"payout due"/misc**                                                                                               | `id`, `ms-MY`, `tr`, `de`, `ar`, `zh`                               | "Nama pengguna mitra/rakan kongsi", "Ödeme vadesi", "Zahlung bis", `days_left` without a grammatical-number trap in Arabic, zh "简介链接", id "dalam proses pembayaran".                                                              |
| **British spelling**                                                                                                         | `en-GB`                                                             | `programme`, `authorisation` (both match the file's existing `Programme`/`authoris*` usage).                                                                                                                                          |

Not changed on purpose: `cancelled` (already British in en-US), the Latin brand names, `W-8BEN`, and the `reseller.*` values of `th`, `ja`, `zh`, `zh-TW`, `ko`, `vi`, `fr`, `it` beyond the rows listed in §5, because I found nothing wrong.

### Payment-state guard (checked in all 19 locales)

`codes.pay_note` says card only and that codes unlock after Stripe confirms; `checkout.success` says we are _confirming_ the payment and the codes unlock _once Stripe confirms_ (nowhere "paid" or "unlocked"). `claim_status.APPROVED` ≠ `PAID`, `SUBMITTED` ≠ `UNDER_REVIEW`, and the three `tax.*` values are distinct in every locale. `videos.ad_error` keeps the "30 to 60 days" window (source: `AD_CODE_MIN_DAYS/MAX_DAYS`, `lib/reseller/video-ops.ts`).

## 3. `scripts/i18n-identical-ok.json`: before / after

|                                                                               | Before | After |
| ----------------------------------------------------------------------------- | -----: | ----: |
| `reseller.*` entries                                                          |     89 |    89 |
| of which brand names (`platform.TIKTOK`, `INSTAGRAM_REELS`, `YOUTUBE_SHORTS`) |     42 |    42 |
| of which a plain word of the language                                         |     47 |    47 |
| **non-brand English converted to a real translation**                         |        | **0** |

The eight non-Latin-script locales (`th`, `ar`, `ur`, `hi`, `zh`, `zh-TW`, `ja`, `ko`) carry **only brand-name** exemptions, so there was no lazy English to replace there. The 47 others are Latin-script columns whose word is the normal word of that language (checked against each file's own non-reseller usage):

| Locale     | Words kept (all native or standard loanwords) |
| ---------- | --------------------------------------------- |
| `de`       | Video, Status, Bonus, Code, Codes             |
| `fr`       | Bonus, Code, Codes, Total                     |
| `it`       | Video, Bonus                                  |
| `es`, `pt` | Total                                         |
| `pt-BR`    | Status, Total                                 |
| `id`       | Video, Status, Bonus, Total, Platform, No.    |
| `ms-MY`    | Video, Status, Bonus, Platform, No.           |
| `tr`       | Video, Bonus, Platform, No.                   |
| `vi`       | Video                                         |

No entry was stale (every exemption still matches an identical value) and I added none. **Decision for Davin:** keeping them is the safe default; replacing e.g. `id`/`ms-MY` "No." with "Nomor"/"Bil." or `vi` "Video" with "Phim" would be a preference change, not a fix.

## 4. Verification

Run in this worktree (`NO_COLOR=1`, `NODE_NO_WARNINGS=1`, `npx jest --config jest.config.js --coverage=false <paths>`):

```
__tests__/lib/i18n   (13 suites) + __tests__/lib/systemconfig-figures-guard.test.ts + __tests__/components/reseller/reseller-dashboard.test.tsx
Test Suites: 15 passed, 15 total
Tests:       420 passed, 420 total
```

`npx prettier --check --end-of-line auto lib/i18n/dictionaries/*.json scripts/i18n-identical-ok.json lib/i18n/overlays/en-US.json` → `All matched files use Prettier code style!`

The first run (with coverage on) failed only because of the en-GB spelling change, see §6. A run _with_ coverage also trips the repo-wide coverage threshold when only these paths are selected; that is the threshold, not a failure of a test.

## 5. Side-by-side spot-check (en-US, th, ms-MY, es, ar, ja, zh)

### Clause 7 compliance checks (`check.*`)

**`reseller.check.educational`**

| Locale  | Text                           |
| ------- | ------------------------------ |
| en-US   | Educational framing            |
| th      | เนื้อหาเชิงให้ความรู้          |
| ms-MY ✱ | Pendekatan bersifat pendidikan |
| es      | Enfoque educativo              |
| ar ✱    | إطار تعليمي                    |
| ja      | 教育的な内容                   |
| zh      | 教育性定位                     |

**`reseller.check.no_guarantee`**

| Locale | Text                       |
| ------ | -------------------------- |
| en-US  | No profit guarantee        |
| th     | ไม่รับประกันกำไร           |
| ms-MY  | Tiada jaminan keuntungan   |
| es     | Sin garantía de beneficios |
| ar     | لا ضمان للأرباح            |
| ja     | 利益の保証なし             |
| zh     | 不保证盈利                 |

**`reseller.check.no_exact_calls`**

| Locale | Text                                           |
| ------ | ---------------------------------------------- |
| en-US  | No exact entry or stop-loss calls              |
| th     | ไม่มีสัญญาณเข้าเทรดหรือจุดตัดขาดทุนที่แน่นอน   |
| ms-MY  | Tiada isyarat masuk atau henti rugi yang tepat |
| es     | Sin señales exactas de entrada ni de stop loss |
| ar     | لا توصيات دقيقة للدخول أو وقف الخسارة          |
| ja     | 具体的なエントリーやストップロスの指示なし     |
| zh     | 不提供确切的入场或止损信号                     |

**`reseller.check.no_fake`**

| Locale  | Text                                           |
| ------- | ---------------------------------------------- |
| en-US   | No fake balances or AI claims                  |
| th      | ไม่มียอดเงินปลอมหรือการอ้างเรื่อง AI           |
| ms-MY ✱ | Tiada baki akaun palsu atau dakwaan AI         |
| es      | Sin saldos falsos ni afirmaciones sobre IA     |
| ar      | لا أرصدة مزيفة ولا ادعاءات عن الذكاء الاصطناعي |
| ja      | 偽の残高やAIに関する主張なし                   |
| zh      | 不使用虚假余额或 AI 宣称                       |

**`reseller.check.disclosed`**

| Locale | Text                               |
| ------ | ---------------------------------- |
| en-US  | Commercial relationship disclosed  |
| th     | เปิดเผยความสัมพันธ์เชิงพาณิชย์แล้ว |
| ms-MY  | Hubungan komersial dinyatakan      |
| es ✱   | Relación comercial divulgada       |
| ar     | الإفصاح عن العلاقة التجارية        |
| ja     | 商業的な関係の明示                 |
| zh     | 已披露商业合作关系                 |

**`reseller.check.age`**

| Locale | Text                             |
| ------ | -------------------------------- |
| en-US  | Audience aged 18 and over        |
| th     | กลุ่มผู้ชมอายุ 18 ปีขึ้นไป       |
| ms-MY  | Audiens berumur 18 tahun ke atas |
| es ✱   | Audiencia de 18 años o más       |
| ar     | جمهور بعمر 18 عامًا فأكثر        |
| ja     | 18歳以上の視聴者                 |
| zh     | 受众年满 18 岁                   |

**`reseller.check.link`**

| Locale | Text                              |
| ------ | --------------------------------- |
| en-US  | Your bio link is placed           |
| th     | วางลิงก์ไบโอของคุณแล้ว            |
| ms-MY  | Pautan bio anda telah diletakkan  |
| es ✱   | Tu enlace en la bio está colocado |
| ar ✱   | تم وضع رابطك في نبذتك التعريفية   |
| ja     | プロフィールのリンクを設置済み    |
| zh ✱   | 已放置您的简介链接                |

### Card checkout and pending confirmation

**`reseller.codes.pay_button`**

| Locale | Text                               |
| ------ | ---------------------------------- |
| en-US  | Pay now with card (Stripe)         |
| th     | ชำระด้วยบัตรเลย (Stripe)           |
| ms-MY  | Bayar sekarang dengan kad (Stripe) |
| es     | Pagar ahora con tarjeta (Stripe)   |
| ar     | ادفع الآن بالبطاقة (Stripe)        |
| ja     | カードで今すぐ支払う（Stripe）     |
| zh     | 立即用银行卡支付（Stripe）         |

**`reseller.codes.pay_note`**

| Locale | Text                                                                                |
| ------ | ----------------------------------------------------------------------------------- |
| en-US  | Card payments only. Your codes unlock after Stripe confirms the payment.            |
| th     | รับชำระด้วยบัตรเท่านั้น รหัสของคุณจะปลดล็อกหลังจาก Stripe ยืนยันการชำระเงิน         |
| ms-MY  | Pembayaran kad sahaja. Kod anda dibuka kunci selepas Stripe mengesahkan pembayaran. |
| es     | Solo pagos con tarjeta. Tus códigos se desbloquean cuando Stripe confirma el pago.  |
| ar     | الدفع بالبطاقة فقط. يُفتح قفل رموزك بعد أن تؤكد Stripe الدفع.                       |
| ja     | カード決済のみ。Stripeが支払いを確認するとコードのロックが解除されます。            |
| zh     | 仅支持银行卡付款。Stripe 确认付款后，您的代码将解锁。                               |

**`reseller.checkout.success`**

| Locale | Text                                                                                                                                                                       |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| en-US  | Thank you. We are confirming your card payment. Your codes unlock automatically as soon as Stripe confirms it, usually within a minute.                                    |
| th     | ขอบคุณ เรากำลังยืนยันการชำระเงินด้วยบัตรของคุณ รหัสของคุณจะปลดล็อกอัตโนมัติทันทีที่ Stripe ยืนยัน ซึ่งมักใช้เวลาไม่ถึงหนึ่งนาที                                            |
| ms-MY  | Terima kasih. Kami sedang mengesahkan pembayaran kad anda. Kod anda dibuka kunci secara automatik sebaik sahaja Stripe mengesahkannya, biasanya dalam masa kurang seminit. |
| es     | Gracias. Estamos confirmando tu pago con tarjeta. Tus códigos se desbloquean automáticamente en cuanto Stripe lo confirma, normalmente en menos de un minuto.              |
| ar     | شكرًا لك. نقوم بتأكيد دفعتك بالبطاقة. يُفتح قفل رموزك تلقائيًا فور تأكيد Stripe، وعادةً خلال أقل من دقيقة.                                                                 |
| ja     | ありがとうございます。カード決済を確認しています。Stripeが確認するとコードは自動的にロック解除されます。通常1分以内です。                                                  |
| zh     | 谢谢。我们正在确认您的银行卡付款。Stripe 确认后，您的代码会自动解锁，通常不到一分钟。                                                                                      |

**`reseller.checkout.cancelled`**

| Locale | Text                                                                 |
| ------ | -------------------------------------------------------------------- |
| en-US  | The payment was cancelled. Your codes are still waiting for payment. |
| th     | ยกเลิกการชำระเงินแล้ว รหัสของคุณยังรอการชำระเงินอยู่                 |
| ms-MY  | Pembayaran dibatalkan. Kod anda masih menunggu pembayaran.           |
| es     | El pago se canceló. Tus códigos siguen esperando el pago.            |
| ar     | تم إلغاء الدفع. لا تزال رموزك بانتظار الدفع.                         |
| ja     | 支払いはキャンセルされました。コードはまだ支払い待ちです。           |
| zh     | 付款已取消。您的代码仍在等待付款。                                   |

**`reseller.pay.error.contract`**

| Locale | Text                                                          |
| ------ | ------------------------------------------------------------- |
| en-US  | Your contract is not active, so payment is not possible.      |
| th     | สัญญาของคุณไม่มีผลใช้งาน จึงไม่สามารถชำระเงินได้              |
| ms-MY  | Kontrak anda tidak aktif, jadi pembayaran tidak dapat dibuat. |
| es     | Tu contrato no está activo, por lo que no es posible pagar.   |
| ar     | عقدك غير نشط، لذا لا يمكن الدفع.                              |
| ja     | 契約が有効ではないため、支払いはできません。                  |
| zh     | 您的合同未生效，因此无法付款。                                |

### Sale reporting and payment window

**`reseller.codes.pay_by`**

| Locale | Text                         |
| ------ | ---------------------------- |
| en-US  | Pay by {date}                |
| th     | ชำระภายใน {date}             |
| ms-MY  | Bayar sebelum {date}         |
| es     | Pagar antes del {date}       |
| ar     | ادفع قبل {date}              |
| ja     | {date}までにお支払いください |
| zh     | 请在 {date} 前付款           |

**`reseller.codes.report_date`**

| Locale | Text                                                                 |
| ------ | -------------------------------------------------------------------- |
| en-US  | Date and time you collected the money (optional, defaults to now)    |
| th     | วันที่และเวลาที่คุณรับเงิน (ไม่บังคับ ค่าเริ่มต้นคือตอนนี้)          |
| ms-MY  | Tarikh dan masa anda menerima wang (pilihan, lalai sekarang)         |
| es ✱   | Fecha y hora en que cobraste el dinero (opcional, por defecto ahora) |
| ar     | تاريخ ووقت استلامك للمبلغ (اختياري، الافتراضي الآن)                  |
| ja     | 代金を受け取った日時（任意、既定は現在）                             |
| zh     | 您收款的日期和时间（可选，默认为现在）                               |

**`reseller.codes.report_button`**

| Locale | Text                                 |
| ------ | ------------------------------------ |
| en-US  | Mark Sold / Report Sale              |
| th     | ทำเครื่องหมายว่าขายแล้ว / แจ้งการขาย |
| ms-MY  | Tandakan Terjual / Laporkan Jualan   |
| es     | Marcar como vendido / Reportar venta |
| ar     | تحديد كمباع / الإبلاغ عن البيع       |
| ja     | 販売済みにする / 販売を報告          |
| zh     | 标记为已售 / 报告销售                |

**`reseller.codes.report_note`**

| Locale | Text                                                                                       |
| ------ | ------------------------------------------------------------------------------------------ |
| en-US  | Reporting a sale starts your {hours}-hour window to pay for these codes.                   |
| th     | การแจ้งการขายจะเริ่มนับเวลา {hours} ชั่วโมงสำหรับการชำระเงินค่ารหัสเหล่านี้                |
| ms-MY  | Melaporkan jualan memulakan tempoh {hours} jam anda untuk membayar kod-kod ini.            |
| es ✱   | Al reportar una venta empieza a correr tu plazo de {hours} horas para pagar estos códigos. |
| ar ✱   | يبدأ الإبلاغ عن البيع مهلة {hours} ساعة لديك لدفع ثمن هذه الرموز.                          |
| ja     | 販売を報告すると、これらのコードの支払い期限（{hours}時間）が開始します。                  |
| zh     | 报告销售后，您将开始 {hours} 小时的付款期限，用于支付这些代码。                            |

**`reseller.codes.report_success`**

| Locale | Text                                                                           |
| ------ | ------------------------------------------------------------------------------ |
| en-US  | {count} code(s) reported as sold. Your payment window has started.             |
| th     | แจ้งว่าขายรหัสแล้ว {count} รหัส เวลาสำหรับการชำระเงินของคุณเริ่มแล้ว           |
| ms-MY  | {count} kod dilaporkan terjual. Tempoh pembayaran anda telah bermula.          |
| es ✱   | {count} código(s) reportado(s) como vendido(s). Tu plazo de pago ha comenzado. |
| ar ✱   | تم الإبلاغ عن {count} رمز كمباع. بدأت مهلة الدفع الخاصة بك.                    |
| ja     | {count}件のコードを販売済みとして報告しました。支払い期限が開始しました。      |
| zh     | 已将 {count} 个代码报告为已售出。您的付款期限已开始。                          |

**`reseller.codes.report_error.state`**

| Locale  | Text                                                                                                            |
| ------- | --------------------------------------------------------------------------------------------------------------- |
| en-US   | Some of these codes were already reported or are no longer unpaid. Refresh and choose again.                    |
| th      | รหัสบางรายการถูกแจ้งไปแล้วหรือไม่อยู่ในสถานะรอชำระอีกต่อไป โปรดรีเฟรชแล้วเลือกใหม่                              |
| ms-MY ✱ | Sebahagian kod ini telah dilaporkan atau tidak lagi berstatus belum dibayar. Muat semula dan pilih sekali lagi. |
| es ✱    | Algunos de estos códigos ya se reportaron o ya no están pendientes de pago. Actualiza y elige de nuevo.         |
| ar ✱    | تم الإبلاغ عن بعض هذه الرموز مسبقًا أو لم تعد بانتظار الدفع. حدّث الصفحة واختر مرة أخرى.                        |
| ja      | これらのコードの一部はすでに報告済みか、未払いではなくなっています。更新してもう一度選択してください。          |
| zh      | 其中一些代码已被报告，或不再处于未付款状态。请刷新后重新选择。                                                  |

**`reseller.codes.report_error.date`**

| Locale  | Text                                                                                                                  |
| ------- | --------------------------------------------------------------------------------------------------------------------- |
| en-US   | The collection date must not be in the future, more than 90 days ago, or before your contract started.                |
| th      | วันที่รับเงินต้องไม่เป็นอนาคต ไม่เกิน 90 วันที่ผ่านมา และไม่ก่อนวันเริ่มสัญญาของคุณ                                   |
| ms-MY ✱ | Tarikh penerimaan wang tidak boleh pada masa hadapan, lebih daripada 90 hari lalu, atau sebelum kontrak anda bermula. |
| es ✱    | La fecha de cobro no puede ser futura, ni de hace más de 90 días, ni anterior al inicio de tu contrato.               |
| ar ✱    | يجب ألا يكون تاريخ الاستلام في المستقبل، ولا قبل أكثر من 90 يومًا، ولا قبل بدء عقدك.                                  |
| ja      | 受取日は、未来の日付、90日より前、または契約開始前の日付にはできません。                                              |
| zh ✱    | 收款日期不能晚于当前时间，不能早于 90 天前，也不能早于合同开始日期。                                                  |

**`reseller.contract.sla`**

| Locale | Text                                      |
| ------ | ----------------------------------------- |
| en-US  | Payment deadline after a sale (hours)     |
| th     | กำหนดชำระหลังขาย (ชั่วโมง)                |
| ms-MY  | Tarikh akhir bayaran selepas jualan (jam) |
| es     | Plazo de pago tras una venta (horas)      |
| ar     | مهلة الدفع بعد البيع (بالساعات)           |
| ja     | 販売後の支払期限（時間）                  |
| zh     | 销售后的付款期限（小时）                  |

### Day-30 View Bonus, geo and tax

**`reseller.bonus.help`**

| Locale | Text                                                                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| en-US  | When the claim window of a published video has ended, upload a screenshot of its Audience Analytics to claim your View Bonus.                                 |
| th     | เมื่อช่วงเวลายื่นคำขอของวิดีโอที่เผยแพร่แล้วสิ้นสุดลง ให้อัปโหลดภาพหน้าจอการวิเคราะห์ผู้ชมเพื่อขอรับโบนัสยอดชม                                                |
| ms-MY  | Apabila tempoh tuntutan video yang diterbitkan tamat, muat naik tangkapan skrin analitik audiensnya untuk menuntut bonus tontonan anda.                       |
| es     | Cuando termine el plazo de solicitud de un vídeo publicado, sube una captura de su analítica de audiencia para solicitar tu bonificación por visualizaciones. |
| ar     | عند انتهاء نافذة المطالبة لفيديو منشور، ارفع لقطة شاشة لتحليلات الجمهور للمطالبة بمكافأة المشاهدات.                                                           |
| ja     | 公開済み動画の申請期間が終了したら、視聴者分析のスクリーンショットをアップロードして再生ボーナスを申請してください。                                          |
| zh     | 已发布视频的申请窗口结束后，请上传其受众分析截图，以申请您的播放奖金。                                                                                        |

**`reseller.bonus.opens`**

| Locale | Text                           |
| ------ | ------------------------------ |
| en-US  | claim opens on {date}          |
| th     | ยื่นคำขอได้ตั้งแต่ {date}      |
| ms-MY  | tuntutan dibuka pada {date}    |
| es     | la solicitud se abre el {date} |
| ar     | تُفتح المطالبة في {date}       |
| ja     | {date}から申請できます         |
| zh     | 可于 {date} 申请               |

**`reseller.bonus.col_due`**

| Locale | Text                 |
| ------ | -------------------- |
| en-US  | Payout due           |
| th     | กำหนดจ่ายเงิน        |
| ms-MY  | Bayaran perlu dibuat |
| es     | Pago previsto        |
| ar     | موعد استحقاق الدفع   |
| ja     | 支払期限             |
| zh     | 付款到期日           |

**`reseller.claim_status.SUBMITTED`**

| Locale | Text       |
| ------ | ---------- |
| en-US  | Submitted  |
| th     | ส่งแล้ว    |
| ms-MY  | Dihantar   |
| es     | Enviada    |
| ar     | تم الإرسال |
| ja     | 送信済み   |
| zh     | 已提交     |

**`reseller.claim_status.UNDER_REVIEW`**

| Locale | Text           |
| ------ | -------------- |
| en-US  | Under review   |
| th     | กำลังตรวจสอบ   |
| ms-MY  | Sedang disemak |
| es     | En revisión    |
| ar     | قيد المراجعة   |
| ja     | 審査中         |
| zh     | 审核中         |

**`reseller.claim_status.APPROVED`**

| Locale | Text         |
| ------ | ------------ |
| en-US  | Approved     |
| th     | อนุมัติแล้ว  |
| ms-MY  | Diluluskan   |
| es     | Aprobada     |
| ar     | تمت الموافقة |
| ja     | 承認済み     |
| zh     | 已批准       |

**`reseller.claim_status.PAID`**

| Locale | Text       |
| ------ | ---------- |
| en-US  | Paid       |
| th     | จ่ายแล้ว   |
| ms-MY  | Dibayar    |
| es     | Pagada     |
| ar     | تم الدفع   |
| ja     | 支払い済み |
| zh     | 已支付     |

**`reseller.contract.bonus_window`**

| Locale | Text                                 |
| ------ | ------------------------------------ |
| en-US  | Days until a claim opens             |
| th     | จำนวนวันก่อนที่จะยื่นคำขอได้         |
| ms-MY  | Hari sehingga tuntutan dibuka        |
| es     | Días hasta que se abre una solicitud |
| ar     | الأيام حتى تُفتح المطالبة            |
| ja     | 申請が開くまでの日数                 |
| zh     | 申请开放前的天数                     |

**`reseller.contract.min_geo`**

| Locale | Text                                               |
| ------ | -------------------------------------------------- |
| en-US  | Minimum audience share from eligible countries     |
| th     | สัดส่วนผู้ชมขั้นต่ำจากประเทศที่มีสิทธิ์            |
| ms-MY  | Bahagian audiens minimum dari negara yang layak    |
| es     | Porcentaje mínimo de audiencia de países elegibles |
| ar     | الحد الأدنى لحصة الجمهور من الدول المؤهلة          |
| ja     | 対象国からの最低視聴者比率                         |
| zh     | 来自符合条件国家的最低受众占比                     |

**`reseller.tax.NOT_REQUIRED`**

| Locale | Text             |
| ------ | ---------------- |
| en-US  | Not required     |
| th     | ไม่จำเป็น        |
| ms-MY  | Tidak diperlukan |
| es     | No requerido     |
| ar     | غير مطلوب        |
| ja     | 不要             |
| zh     | 无需提供         |

**`reseller.tax.PENDING`**

| Locale | Text                    |
| ------ | ----------------------- |
| en-US  | Waiting for your form   |
| th     | รอแบบฟอร์มของคุณ        |
| ms-MY  | Menunggu borang anda    |
| es     | Esperando tu formulario |
| ar     | بانتظار نموذجك          |
| ja     | フォームの提出待ち      |
| zh     | 等待您提交表格          |

**`reseller.tax.VERIFIED`**

| Locale | Text                  |
| ------ | --------------------- |
| en-US  | Form verified         |
| th     | ตรวจสอบแบบฟอร์มแล้ว   |
| ms-MY  | Borang disahkan       |
| es     | Formulario verificado |
| ar     | تم التحقق من النموذج  |
| ja     | フォーム確認済み      |
| zh     | 表格已验证            |

### Encrypted ad codes and strikes

**`reseller.videos.ads_note`**

| Locale | Text                                                                 |
| ------ | -------------------------------------------------------------------- |
| en-US  | Codes are stored encrypted and are never shown again.                |
| th     | รหัสจะถูกจัดเก็บแบบเข้ารหัสและจะไม่แสดงอีก                           |
| ms-MY  | Kod disimpan dalam bentuk disulitkan dan tidak akan dipaparkan lagi. |
| es     | Los códigos se guardan cifrados y no se vuelven a mostrar.           |
| ar     | تُحفظ الرموز مشفّرة ولا تُعرض مرة أخرى أبدًا.                        |
| ja     | コードは暗号化して保存され、再表示されることはありません。           |
| zh     | 代码以加密方式存储，不会再次显示。                                   |

**`reseller.videos.ad_error`**

| Locale | Text                                                                                      |
| ------ | ----------------------------------------------------------------------------------------- |
| en-US  | The code could not be saved. Check the code and its expiry date (30 to 60 days).          |
| th     | ไม่สามารถบันทึกรหัสได้ โปรดตรวจสอบรหัสและวันหมดอายุ (30 ถึง 60 วัน)                       |
| ms-MY  | Kod tidak dapat disimpan. Semak kod dan tarikh tamat tempohnya (30 hingga 60 hari).       |
| es     | No se pudo guardar el código. Revisa el código y su fecha de caducidad (de 30 a 60 días). |
| ar     | تعذّر حفظ الرمز. تحقق من الرمز وتاريخ انتهائه (من 30 إلى 60 يومًا).                       |
| ja     | コードを保存できませんでした。コードと有効期限（30〜60日）を確認してください。            |
| zh     | 无法保存代码。请检查代码及其到期日期（30 至 60 天）。                                     |

**`reseller.video_status.COMPLIANCE_STRIKE`**

| Locale | Text                               |
| ------ | ---------------------------------- |
| en-US  | Compliance strike                  |
| th ✱   | การละเมิดข้อกำหนด (สไตรก์)         |
| ms-MY  | Pelanggaran pematuhan              |
| es     | Infracción de cumplimiento         |
| ar     | مخالفة امتثال                      |
| ja ✱   | コンプライアンス違反（ストライク） |
| zh     | 合规违规                           |

**`reseller.profile.strikes`**

| Locale | Text                         |
| ------ | ---------------------------- |
| en-US  | Compliance strikes           |
| th ✱   | สไตรก์การละเมิดข้อกำหนด      |
| ms-MY  | Pelanggaran pematuhan        |
| es     | Infracciones de cumplimiento |
| ar     | مخالفات الامتثال             |
| ja     | コンプライアンス違反の回数   |
| zh     | 合规违规次数                 |

**`reseller.profile.bio_link`**

| Locale | Text                 |
| ------ | -------------------- |
| en-US  | Your bio link        |
| th     | ลิงก์ไบโอของคุณ      |
| ms-MY  | Pautan bio anda      |
| es ✱   | Tu enlace en la bio  |
| ar ✱   | رابط نبذتك التعريفية |
| ja     | プロフィールのリンク |
| zh ✱   | 您的简介链接         |

✱ = value changed in this pass.

## 6. Outside the stated file list (needs your OK)

- `lib/i18n/overlays/en-US.json`: regenerated with `node scripts/i18n-build-en-us-overlay.js`. The en-US overlay is _en-GB plus the keys where US differs_, and `client-dictionaries.test.ts` fails until it is rebuilt after any en-GB spelling change. The change is +2 keys (`reseller.unavailable.disabled`, `reseller.videos.spark_code`). To avoid touching it, revert those two en-GB values instead.

## 7. Not touched

Every non-`reseller.*` key, `SUPPORTED_LANGUAGES`, `ms-MY.json` naming (no `my.json`), `en-US.json`, the main checkout, protected auth/email/state files. Nothing committed, pushed or merged.

## 8. Full change list (57 values)

### ar (10)

| Key                        | Before                                                                                 | After                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `codes.col_redeemed`       | تاريخ الاسترداد                                                                        | تاريخ الاستخدام                                                                          |
| `codes.report_note`        | يبدأ الإبلاغ عن البيع مهلة {hours} ساعة لديك لدفع ثمن هذه الأكواد.                     | يبدأ الإبلاغ عن البيع مهلة {hours} ساعة لديك لدفع ثمن هذه الرموز.                        |
| `codes.report_success`     | تم الإبلاغ عن {count} كود كمباع. بدأت مهلة الدفع الخاصة بك.                            | تم الإبلاغ عن {count} رمز كمباع. بدأت مهلة الدفع الخاصة بك.                              |
| `codes.report_error.state` | تم الإبلاغ عن بعض هذه الأكواد مسبقًا أو لم تعد غير مدفوعة. حدّث الصفحة واختر مرة أخرى. | تم الإبلاغ عن بعض هذه الرموز مسبقًا أو لم تعد بانتظار الدفع. حدّث الصفحة واختر مرة أخرى. |
| `codes.report_error.date`  | لا يمكن أن يكون تاريخ الاستلام في المستقبل أو قبل أكثر من 90 يومًا أو قبل بدء عقدك.    | يجب ألا يكون تاريخ الاستلام في المستقبل، ولا قبل أكثر من 90 يومًا، ولا قبل بدء عقدك.     |
| `status.REDEEMED`          | تم استرداده                                                                            | تم استخدامه                                                                              |
| `check.educational`        | طرح تعليمي                                                                             | إطار تعليمي                                                                              |
| `check.link`               | تم وضع رابط سيرتك الذاتية                                                              | تم وضع رابطك في نبذتك التعريفية                                                          |
| `contract.days_left`       | متبقٍ {days} يومًا                                                                     | الأيام المتبقية: {days}                                                                  |
| `profile.bio_link`         | رابط سيرتك الذاتية                                                                     | رابط نبذتك التعريفية                                                                     |

### de (3)

| Key                        | Before                                                                                                                | After                                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `codes.pay_by`             | Zahlen bis {date}                                                                                                     | Zahlung bis {date}                                                                                                              |
| `codes.report_error.state` | Einige dieser Codes wurden bereits gemeldet oder sind nicht mehr unbezahlt. Bitte aktualisieren und erneut auswählen. | Einige dieser Codes wurden bereits gemeldet oder stehen nicht mehr zur Zahlung offen. Bitte aktualisieren und erneut auswählen. |
| `check.educational`        | Bildender Rahmen                                                                                                      | Bildungsorientierte Darstellung                                                                                                 |

### en-GB (2)

| Key                    | Before                                                            | After                                                               |
| ---------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------- |
| `unavailable.disabled` | The reseller program is paused right now. Please try again later. | The reseller programme is paused right now. Please try again later. |
| `videos.spark_code`    | Spark Ads authorization code                                      | Spark Ads authorisation code                                        |

### es (11)

| Key                          | Before                                                                                                  | After                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `codes.report_date`          | Fecha y hora en que cobró el dinero (opcional, por defecto ahora)                                       | Fecha y hora en que cobraste el dinero (opcional, por defecto ahora)                                    |
| `codes.report_note`          | Al reportar una venta comienza su plazo de {hours} horas para pagar estos códigos.                      | Al reportar una venta empieza a correr tu plazo de {hours} horas para pagar estos códigos.              |
| `codes.report_success`       | {count} código(s) reportado(s) como vendido(s). Su plazo de pago ha comenzado.                          | {count} código(s) reportado(s) como vendido(s). Tu plazo de pago ha comenzado.                          |
| `codes.report_error.state`   | Algunos de estos códigos ya se reportaron o ya no están pendientes de pago. Actualice y elija de nuevo. | Algunos de estos códigos ya se reportaron o ya no están pendientes de pago. Actualiza y elige de nuevo. |
| `codes.report_error.date`    | La fecha de cobro no puede ser futura, anterior a 90 días ni anterior al inicio de su contrato.         | La fecha de cobro no puede ser futura, ni de hace más de 90 días, ni anterior al inicio de tu contrato. |
| `codes.report_error.rate`    | Demasiados intentos. Espere un momento e inténtelo de nuevo.                                            | Demasiados intentos. Espera un momento e inténtalo de nuevo.                                            |
| `codes.report_error.generic` | No se pudo reportar la venta. Inténtelo de nuevo.                                                       | No se pudo reportar la venta. Inténtalo de nuevo.                                                       |
| `check.disclosed`            | Relación comercial declarada                                                                            | Relación comercial divulgada                                                                            |
| `check.age`                  | Audiencia mayor de 18 años                                                                              | Audiencia de 18 años o más                                                                              |
| `check.link`                 | Tu enlace de bio está colocado                                                                          | Tu enlace en la bio está colocado                                                                       |
| `profile.bio_link`           | Tu enlace de bio                                                                                        | Tu enlace en la bio                                                                                     |

### fr (1)

| Key               | Before                        | After                          |
| ----------------- | ----------------------------- | ------------------------------ |
| `check.disclosed` | Relation commerciale déclarée | Relation commerciale divulguée |

### hi (4)

| Key                        | Before                                                                                                  | After                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `codes.select_all`         | सभी अवैतनिक कोड चुनें                                                                                   | भुगतान न किए गए सभी कोड चुनें                                                                                       |
| `codes.pay_note`           | केवल कार्ड भुगतान। Stripe के भुगतान की पुष्टि करने के बाद आपके कोड अनलॉक हो जाते हैं।                   | केवल कार्ड भुगतान। Stripe द्वारा भुगतान की पुष्टि किए जाने के बाद ही आपके कोड अनलॉक होंगे।                          |
| `codes.report_error.state` | इनमें से कुछ कोड पहले ही रिपोर्ट किए जा चुके हैं या अब अवैतनिक नहीं हैं। रीफ़्रेश करें और फिर से चुनें। | इनमें से कुछ कोड पहले ही रिपोर्ट किए जा चुके हैं या अब भुगतान के लिए बकाया नहीं हैं। रीफ़्रेश करें और फिर से चुनें। |
| `contract.max_unpaid`      | अनुमत अवैतनिक कोड                                                                                       | भुगतान न किए गए कोड की अनुमत संख्या                                                                                 |

### id (4)

| Key                        | Before                                                                                                         | After                                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `codes.in_checkout`        | dalam checkout                                                                                                 | dalam proses pembayaran                                                                                                    |
| `codes.report_error.state` | Beberapa kode ini sudah dilaporkan atau tidak lagi belum dibayar. Muat ulang dan pilih lagi.                   | Beberapa kode ini sudah dilaporkan atau tidak lagi berstatus belum dibayar. Muat ulang dan pilih lagi.                     |
| `codes.report_error.date`  | Tanggal penerimaan uang tidak boleh di masa depan, lebih dari 90 hari lalu, atau sebelum kontrak Anda dimulai. | Tanggal penerimaan uang tidak boleh berada di masa depan, lebih dari 90 hari yang lalu, atau sebelum kontrak Anda dimulai. |
| `profile.handle`           | Handle mitra                                                                                                   | Nama pengguna mitra                                                                                                        |

### it (1)

| Key               | Before                          | After                          |
| ----------------- | ------------------------------- | ------------------------------ |
| `check.disclosed` | Rapporto commerciale dichiarato | Rapporto commerciale divulgato |

### ja (1)

| Key                              | Before               | After                              |
| -------------------------------- | -------------------- | ---------------------------------- |
| `video_status.COMPLIANCE_STRIKE` | コンプライアンス違反 | コンプライアンス違反（ストライク） |

### ko (2)

| Key                              | Before                                                             | After                                                                               |
| -------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `codes.report_error.date`        | 수령 날짜는 미래이거나 90일 이전이거나 계약 시작 전일 수 없습니다. | 수령 날짜는 미래일 수 없으며, 90일보다 이전이거나 계약 시작일 이전일 수도 없습니다. |
| `video_status.COMPLIANCE_STRIKE` | 규정 위반                                                          | 규정 위반(스트라이크)                                                               |

### ms-MY (5)

| Key                        | Before                                                                                                       | After                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `codes.report_error.state` | Sebahagian kod ini telah dilaporkan atau tidak lagi belum dibayar. Muat semula dan pilih sekali lagi.        | Sebahagian kod ini telah dilaporkan atau tidak lagi berstatus belum dibayar. Muat semula dan pilih sekali lagi.       |
| `codes.report_error.date`  | Tarikh penerimaan wang tidak boleh pada masa hadapan, lebih 90 hari lalu, atau sebelum kontrak anda bermula. | Tarikh penerimaan wang tidak boleh pada masa hadapan, lebih daripada 90 hari lalu, atau sebelum kontrak anda bermula. |
| `check.educational`        | Pendekatan pendidikan                                                                                        | Pendekatan bersifat pendidikan                                                                                        |
| `check.no_fake`            | Tiada baki palsu atau dakwaan AI                                                                             | Tiada baki akaun palsu atau dakwaan AI                                                                                |
| `profile.handle`           | Pengendali rakan kongsi                                                                                      | Nama pengguna rakan kongsi                                                                                            |

### pt-BR (1)

| Key                       | Before                                                                                            | After                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `codes.report_error.date` | A data de recebimento não pode ser futura, anterior a 90 dias nem anterior ao início do contrato. | A data de recebimento não pode ser futura, ter mais de 90 dias nem ser anterior ao início do contrato. |

### pt (1)

| Key                       | Before                                                                                            | After                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `codes.report_error.date` | A data de recebimento não pode ser futura, anterior a 90 dias nem anterior ao início do contrato. | A data de recebimento não pode ser futura, ter mais de 90 dias nem ser anterior ao início do contrato. |

### th (2)

| Key                              | Before            | After                      |
| -------------------------------- | ----------------- | -------------------------- |
| `video_status.COMPLIANCE_STRIKE` | ละเมิดข้อกำหนด    | การละเมิดข้อกำหนด (สไตรก์) |
| `profile.strikes`                | การละเมิดข้อกำหนด | สไตรก์การละเมิดข้อกำหนด    |

### tr (3)

| Key                        | Before                                                                                      | After                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `bonus.col_due`            | Ödeme tarihi                                                                                | Ödeme vadesi                                                                                 |
| `codes.report_error.state` | Bu kodlardan bazıları zaten bildirilmiş veya artık ödenmemiş değil. Yenileyip tekrar seçin. | Bu kodlardan bazıları zaten bildirilmiş veya artık ödeme beklemiyor. Yenileyip tekrar seçin. |
| `check.disclosed`          | Ticari ilişki belirtildi                                                                    | Ticari ilişki açıklandı                                                                      |

### ur (1)

| Key              | Before                                                                                        | After                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `codes.pay_note` | صرف کارڈ سے ادائیگی۔ Stripe کی جانب سے ادائیگی کی تصدیق کے بعد آپ کے کوڈز ان لاک ہو جاتے ہیں۔ | صرف کارڈ سے ادائیگی۔ آپ کے کوڈز Stripe کی جانب سے ادائیگی کی تصدیق کے بعد ہی ان لاک ہوں گے۔ |

### vi (1)

| Key                       | Before                                                                                            | After                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `codes.report_error.date` | Ngày nhận tiền không được ở tương lai, quá 90 ngày trước hoặc trước khi hợp đồng của bạn bắt đầu. | Ngày nhận tiền không được là ngày trong tương lai, cách đây quá 90 ngày hoặc trước ngày hợp đồng của bạn bắt đầu. |

### zh-TW (1)

| Key                       | Before                                                     | After                                                                |
| ------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------- |
| `codes.report_error.date` | 收款日期不可為未來日期、超過 90 天前，或早於合約開始日期。 | 收款日期不可晚於目前時間，不可早於 90 天前，也不可早於合約開始日期。 |

### zh (3)

| Key                       | Before                                                     | After                                                                |
| ------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------- |
| `codes.report_error.date` | 收款日期不能是未来日期、超过 90 天前，或早于合同开始日期。 | 收款日期不能晚于当前时间，不能早于 90 天前，也不能早于合同开始日期。 |
| `check.link`              | 已放置您的主页链接                                         | 已放置您的简介链接                                                   |
| `profile.bio_link`        | 您的主页链接                                               | 您的简介链接                                                         |

## 9. Known limits

These are reviewed drafts by a model, **not a native-speaker sign-off**. The highest-risk legal rows (`check.*`, `codes.report_error.date`, `checkout.success`, `videos.ads_note`) in the languages of your first reseller markets deserve a human read before launch; the side-by-side tables above are made for that.
