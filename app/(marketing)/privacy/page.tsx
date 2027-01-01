import { Lock } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CookieSettingsTrigger } from '@/components/consent/cookie-settings-trigger';
import { getServerTranslator } from '@/lib/i18n/server-translator';
import { BusinessContact } from '@/components/legal/business-contact';
import { LEGAL_NAME, legalEntityLine } from '@/lib/legal/entity';
import { isResellerReviewsEnabled } from '@/lib/reseller/config';
import { isThTransferEnabled } from '@/lib/trial/th-transfer-flag';

const LIST =
  'list-disc space-y-1 ps-5 text-xs text-slate-600 dark:text-slate-400 md:text-sm';
const STRONG = 'text-slate-900 dark:text-slate-200';
const SUBHEADING = 'text-sm font-semibold text-slate-900 dark:text-slate-200';

/**
 * The wording of sections 1, 2, 4, 5 and 6 was approved by counsel on 2026-12-07 (order TA-T2,
 * `davintrade-landing-page-for-ads/legal/`). A change of what it says about consent also bumps
 * `CONSENT_VERSION` (`lib/consent/consent.ts`), which asks every visitor again.
 */
export default async function PrivacyPage() {
  const t = await getServerTranslator();
  // The line about public reviews shows only while there are any (ratings and reviews, D18).
  const reviewsOn = await isResellerReviewsEnabled();

  return (
    <div className="bg-slate-50 text-slate-900 dark:bg-[#050609] dark:text-slate-100">
      <div className="container mx-auto max-w-4xl px-4 py-16 md:px-6">
        <div className="space-y-8">
          <div className="space-y-3">
            <Badge className="border-amber-500/40 bg-amber-500/15 px-3 py-1 font-mono text-xs text-amber-700 dark:text-amber-400">
              {t('Privacy & Data Governance')}
            </Badge>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 md:text-4xl">
              {t('DavinTrade AI Privacy Policy')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {t('privacy.effective_date', 'Effective Date: December 7, 2026')}
            </p>
          </div>

          <Card className="border-slate-200 bg-white shadow-md dark:border-slate-800/80 dark:bg-[#090b14]/80 dark:backdrop-blur-xl">
            <CardContent className="flex items-start gap-4 p-6">
              <Lock className="mt-0.5 h-6 w-6 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-200">
                  {t('Our Commitment to Your Privacy')}
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {t(
                    'DavinTrade AI adheres to strict data privacy principles under GDPR, CCPA, and global cybersecurity frameworks. We do not sell personal data, we do not store plaintext passwords, and all analytics telemetry is fully encrypted at rest and in transit.'
                  )}
                </p>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-6 border-t border-slate-200 pt-6 text-sm leading-relaxed text-slate-700 dark:border-slate-800/80 dark:text-slate-300">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                1. {t('Information We Collect')}
              </h2>
              <p>
                {t(
                  'privacy.collect_body',
                  'We collect information you provide directly (such as name, email address, password hashes, and billing details processed securely via Stripe (or our authorized payment processors)), as well as technical usage data (IP address, browser type, device identifiers, session timestamps, and workspace interaction events).'
                )}
              </p>
              {/* what `lib/sample-code/redeem.ts` stores and
                  `lib/reseller/retention.ts` deletes: keep the two in step */}
              <p>
                {t(
                  'privacy.sample_body',
                  'When you redeem a free PRO sample we record a cookie we set on your device; a one-way digest of your time zone, browser language, screen size, pixel ratio and colour depth, processor count, approximate memory, platform, touch support and graphics card name; your operating system family and country; and a one-way digest of your IP address and network. We use them only to limit free periods to one per person and to prevent abuse, and we delete the digests and the operating system family after 90 days. We also keep a one-way digest of your email address, which is not deleted after 90 days, so that each address gets one free sample.'
                )}
              </p>
              {/* what `lib/identity/record.ts` stores: keep the two in step */}
              <p>
                {t(
                  'privacy.signin_record_body',
                  'To protect accounts and the service, our sign-up and sign-in pages may set a cookie that identifies your browser, and your browser may send us a one-way digest of your time zone, browser language, screen size, pixel ratio and colour depth, processor count, approximate memory, platform, touch support and graphics card name. When you then sign up or sign in, we link to your account one-way digests of that cookie identifier, of that device digest, of your browser’s user-agent string and of your IP address, together with your operating system family, your browser family and the dates of use. We use these records only for security and to prevent abuse, on the basis of our legitimate interest in keeping the service safe. They are kept even if the account is later closed.'
                )}
              </p>
              {/* what `operation-service/src/user-ban/blocklist.ts` and the sign-up guard
                  store: keep the two in step */}
              <p>
                {t(
                  'privacy.termination_body',
                  'If we terminate an account, we keep one-way digests of identifiers it used, such as its browser cookie identifier, device digest, email address, social sign-in account identifier and IP address, for as long as needed to prevent re-registration, even if the account is later closed. The IP address digest expires after 12 months. If a new sign-up matches them, we may refuse it or review it, and we keep a record of that attempt, also as one-way digests.'
                )}
              </p>
              {/* what `lib/security/user-ban/` sends and the detection engine of
                  operation-service stores: keep the two in step */}
              <p>
                {t(
                  'privacy.security_monitoring_body',
                  'To protect accounts and the service, we keep a security record of a request that our security rules flag: the time, the page or API address requested, your IP address, your country, your operating system and browser family, and one-way digests of your IP address and of any identifiers set by our sign-up and sign-in pages. If the rules flag something you sent, such as text in a form, part of a web address or a file, the record also keeps which field it was in, an extract of at most 200 characters and a one-way digest of the value. Our rules do not look at password, one-time code, card, bank, payout, tax or identity fields. We may link the record to the signed-in account. We use these records only for security and to prevent abuse, on the basis of our legitimate interest in keeping the service safe. Only our administrators can see them, and they are deleted after 90 days.'
                )}
              </p>
              {/* what `lib/reseller/problem-slips.ts` stores and
                  `lib/reseller/retention.ts` deletes: keep the two in step. Not behind the
                  claim switch: a case opened before it is turned off keeps its slip. */}
              <p>
                {t(
                  'privacy.reseller_slip_body',
                  'If your reseller code does not work, you can upload an image of your payment slip at davintrade.app/redeem after you agree that we keep it. It may show your name and bank account details. We use it to review your case. Only DavinTrade admins can view it, and we record each view. You can replace it until you send your appeal. We delete the image 90 days after your case is closed, or about 90 days after you upload it if you never appeal. If you delete your account, we delete it too. We keep a one-way digest of the image, which is not deleted, so that we can recognise the same slip if it is sent again.'
                )}
              </p>
              {isThTransferEnabled() && (
                <>
                  <p>
                    {t(
                      'If you verify a LINE account to start the free trial in Thailand, we receive an account identifier from LINE and keep only a keyed hash of it, so that each LINE account gets one free trial.'
                    )}
                  </p>
                  <p>
                    {t(
                      'If you pay by bank transfer or PromptPay, we collect the payment slip you upload, which may show your name and bank account details. We store it privately and use it to check your payment and keep accounting records.'
                    )}
                  </p>
                </>
              )}
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                2. {t('How We Use Your Data')}
              </h2>
              <ul className={LIST}>
                <li>
                  {t(
                    'To provision and maintain your real-time trading workspaces and alert deliveries.'
                  )}
                </li>
                <li>
                  {t(
                    'To process subscription billing, recurring receipts, and affiliate commissions.'
                  )}
                </li>
                <li>
                  {t(
                    'To detect and prevent platform abuse, account takeovers, and fraudulent transactions.'
                  )}
                </li>
                <li>
                  {t(
                    'privacy.use_reliability',
                    'To operate, maintain, and improve DavinTrade features and service reliability (we do not use private trading credentials or guest preview inputs to train external models).'
                  )}
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                3. {t('Your Rights and Data Control')}
              </h2>
              <p>
                {t(
                  'You have the full right to export your data, modify your preferences, revoke active login sessions via /settings/security/activity, or initiate permanent account deletion at /settings/account.'
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                4. {t('How We Share Your Information')}
              </h2>
              <p>
                {t(
                  'We do not sell your personal information. We share data only with:'
                )}
              </p>
              <ul className={LIST}>
                <li>
                  <strong className="text-slate-900 dark:text-slate-200">
                    {t('Payment processors')}
                  </strong>{' '}
                  {t(
                    'privacy.share_payments',
                    'Stripe (or our authorized payment processors) — to process your subscription payment.'
                  )}
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-slate-200">
                    {t('Infrastructure providers')}
                  </strong>{' '}
                  {t(
                    '(hosting, database, email delivery) — solely to operate the platform.'
                  )}
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-slate-200">
                    {t('Affiliate partners')}
                  </strong>{' '}
                  {t(
                    '— only an anonymized referral code and commission amount, if you signed up through an affiliate link.'
                  )}
                </li>
                {reviewsOn && (
                  <li>
                    <strong className={STRONG}>
                      {t('privacy.share_reviews_title', 'Public reviews')}
                    </strong>{' '}
                    {t(
                      'privacy.share_reviews_body',
                      'If you rate a reseller, we publish your stars, your comment, a shortened form of your name, your country and the month, and the reseller can reply. You can change or delete your review, and deleting your account removes it. If you enter a reseller’s code that cannot be used, we record that so you can rate the reseller.'
                    )}
                  </li>
                )}
                <li>
                  <strong className="text-slate-900 dark:text-slate-200">
                    {t('Law enforcement')}
                  </strong>{' '}
                  {t(
                    '— when required by law, subpoena, or to protect the rights and safety of our users.'
                  )}
                </li>
                <li>
                  <strong className={STRONG}>
                    {t(
                      'privacy.share_ads_title',
                      'Advertising measurement partners (Meta Platforms — opt-in only):'
                    )}
                  </strong>{' '}
                  {t(
                    'privacy.share_ads_body',
                    'Only if you click Accept on our consent banner, we share conversion and engagement events (such as preview interactions, account registration, trial start, and subscription start) via Meta Pixel and Meta Conversions API (CAPI) using a shared Meta dataset across davintrade.app and davintrade.com. When you are signed in, we send a SHA-256 hash of your internal user ID (external_id) and (where available) a SHA-256 hash of your email address (computed at send time and not stored in our attribution database), together with browser/network routing metadata (client_ip_address, client_user_agent, _fbp, _fbc, and country code) to support event matching and deduplication.'
                  )}
                </li>
                <li>
                  <strong className={STRONG}>
                    {t(
                      'privacy.share_analytics_title',
                      'Cookieless aggregate analytics:'
                    )}
                  </strong>{' '}
                  {t(
                    'privacy.share_analytics_body',
                    'We may use Vercel Web Analytics in cookieless mode to measure aggregate page traffic and performance without setting advertising cookies or tracking individuals across sites.'
                  )}
                </li>
              </ul>
            </section>

            <section id="cookies" className="space-y-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                5.{' '}
                {t(
                  'privacy.cookies_title',
                  'Cookies, Local Storage & Consent Choices'
                )}
              </h2>

              <h3 className={SUBHEADING}>
                {t(
                  'privacy.necessary_title',
                  'Strictly necessary cookies and storage (no opt-in required):'
                )}
              </h3>
              <ul className={LIST}>
                <li>
                  {t(
                    'privacy.necessary_auth',
                    'Authentication session, security/CSRF, language (davintrade-locale), and display appearance (davintrade-appearance) cookies.'
                  )}
                </li>
                <li>
                  <strong className={STRONG}>
                    {t(
                      'privacy.necessary_signin_title',
                      'Sign-up and sign-in security cookies (dt_did, 400 days from your last visit to those pages; dt_fp, 30 minutes):'
                    )}
                  </strong>{' '}
                  {t(
                    'privacy.necessary_signin_body',
                    'dt_did identifies this browser. dt_fp holds the device digest for a short time, so that it is still there after a social sign-in. Both are used only for security and to prevent abuse, never for advertising, and are not sent to Meta.'
                  )}
                </li>
                <li>
                  <strong className={STRONG}>
                    {t(
                      'privacy.necessary_quota_title',
                      'Guest preview quota (dt_tads_used cookie, 365 days; and dt_tads_preview_v1 in localStorage) and plan comparison notice (dt_tads_free_modal_seen_v1 in localStorage):'
                    )}
                  </strong>{' '}
                  {t(
                    'privacy.necessary_quota_body',
                    'Used on /terminal-ads when you start a 5-minute guest preview, to track remaining visible preview time and enforce the one-preview-per-browser limit. If you later open the Free workspace in the same browser, the preview record is read there so that a Free and PRO comparison can be shown once, and dt_tads_free_modal_seen_v1 records that it was shown. These contain no personal identifier, email, or tracking ID and are never sent to Meta or stored in our attribution database.'
                  )}
                </li>
                <li>
                  <strong className={STRONG}>
                    {t(
                      'privacy.necessary_consent_title',
                      'Consent choice record (dt_consent cookie):'
                    )}
                  </strong>{' '}
                  {t(
                    'privacy.necessary_consent_body',
                    'Records your Accept/Reject choice and policy version (v1).'
                  )}
                </li>
              </ul>

              <h3 className={SUBHEADING}>
                {t(
                  'privacy.marketing_title',
                  'Marketing & attribution cookies/storage (loaded ONLY after you click Accept):'
                )}
              </h3>
              <ul className={LIST}>
                <li>
                  {t(
                    'privacy.marketing_token',
                    'First-party visitor token (dt_vt, HttpOnly cookie) and Meta cookies (_fbp, _fbc).'
                  )}
                </li>
                <li>
                  {t(
                    'privacy.marketing_session',
                    'Transient sessionStorage holds campaign query parameters (utm_*, fbclid) only while the page is open before you choose Accept or Reject; if you click Reject, nothing is sent to Meta and no attribution row is created.'
                  )}
                </li>
              </ul>

              <p>
                <strong className={STRONG}>
                  {t('privacy.withdraw_title', 'Withdrawing consent:')}
                </strong>{' '}
                {t(
                  'privacy.withdraw_body',
                  'You may withdraw consent at any time via Cookie settings in the website footer or in Settings → Privacy. Withdrawing consent immediately stops future Meta Pixel and CAPI events and deletes your dt_vt cookie. Because hashed event data already transmitted to Meta prior to withdrawal is processed by Meta under its own systems, previously sent events cannot be recalled retroactively.'
                )}
              </p>
              <CookieSettingsTrigger className="rounded-lg border border-amber-500/50 px-4 py-2 text-sm font-semibold text-amber-700 hover:bg-amber-500/10 dark:text-amber-400" />
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                6. {t('Data Retention & Security')}
              </h2>
              <p>
                {t(
                  'We retain your account data for as long as your account is active, or as needed to comply with legal obligations, resolve disputes, and enforce our agreements. We use industry-standard technical and organizational measures — encryption in transit and at rest, hashed credentials, and access controls — to protect your data. No method of transmission or storage is 100% secure, and we cannot guarantee absolute security.'
                )}
              </p>
              <ul className={LIST}>
                <li>
                  <strong className={STRONG}>
                    {t(
                      'privacy.attribution_db_title',
                      'Shared first-party attribution database (davintrade.app & davintrade.com):'
                    )}
                  </strong>{' '}
                  {t(
                    'privacy.attribution_db_body',
                    'Both davintrade.app and davintrade.com are operated by DavinTrade under the same data controller and share one isolated marketing attribution database.'
                  )}
                </li>
                <li>
                  <strong className={STRONG}>
                    {t('privacy.minimization_title', 'Data minimization:')}
                  </strong>{' '}
                  {t(
                    'privacy.minimization_body',
                    'The marketing attribution database stores only consented session/event records, campaign UTM parameters, country code, and — once registered — a one-way SHA-256 hash of your user ID (externalIdHash). It never stores raw email addresses, raw passwords, raw user IDs from davintrade.app, or raw IP addresses.'
                  )}
                </li>
                <li>
                  <strong className={STRONG}>
                    {t(
                      'privacy.retention_title',
                      'Retention & account deletion:'
                    )}
                  </strong>{' '}
                  {t(
                    'privacy.retention_body',
                    'Consented attribution sessions and conversion events automatically expire and are purged after 13 months. If you permanently delete your DavinTrade account (/settings/account), once deletion is completed our automated deletion workflow removes/nulls your externalIdHash across the marketing attribution database.'
                  )}
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                7. {t("Children's Privacy")}
              </h2>
              <p>
                {t(
                  'DavinTrade AI is not directed to individuals under 18. We do not knowingly collect personal information from children. If you believe a child has provided us with personal data, please contact us and we will delete it.'
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                8. {t('Changes to This Policy')}
              </h2>
              <p>
                {t(
                  'We may update this Privacy Policy from time to time. We will notify you of material changes by posting the new policy on this page and updating the "Effective Date" above.'
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                9. {t('Contact Us')}
              </h2>
              <p>
                {t('Questions about this Privacy Policy? Contact us at')}{' '}
                <a
                  href="mailto:privacy@davintrade.app"
                  className="text-amber-600 underline hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300"
                >
                  privacy@davintrade.app
                </a>
                .
              </p>
              {/* the data controller */}
              <address className="not-italic">
                <div className="font-semibold">
                  <bdi>{LEGAL_NAME}</bdi>
                </div>
                <div>{legalEntityLine(t)}</div>
                <BusinessContact />
              </address>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
