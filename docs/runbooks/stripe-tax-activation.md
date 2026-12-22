# Charging VAT when a country nears its registration threshold

Written 2026-12-11 for whoever picks this up when a threshold alert arrives. Facts about Stripe and the code
were checked on that date; check them again before acting.

Business rule (owner, 2026-12-10): prices exclude tax, the customer pays the tax, and no tax is collected in a
country before DavinTrade is registered there.

## Read first: the current account cannot use Stripe Tax

- The live Stripe account is a **Thai** account (see the Stripe US migration order in
  `.claude/state/waiting-on.md`).
- Stripe's [supported countries](https://docs.stripe.com/tax/supported-countries) table marks Thailand and
  Malaysia as **not supported as a business location**. Both are supported as customer locations, for digital
  products. So Stripe Tax needs an account based in a supported country, such as the United States.
- **Do not set `STRIPE_TAX_ENABLED=true` on the current account.** Checkout would then send
  `automatic_tax` to Stripe (`lib/stripe/stripe.ts` and `money-service/src/stripe/stripe.service.ts`), and an
  account without Stripe Tax is expected to refuse it. This has not been tested.
- Bank-transfer (PromptPay) orders have no VAT line at all. It has to be built before registering in Thailand.

## The owner's plan (2026-12-11)

- Davin forms DavinTrade LLC himself, without a formation agent. This is in progress and will take a while.
- He expects to use Northwest Registered Agent as the registered agent. The address on the privacy page is the
  one he expects to get from them; confirm it against their paperwork once engaged.
- Payments then move to a Stripe US account **before ads start**, so route A below is the intended one.
- Before ads: confirm the company is registered, and that the legal name and address shown on the site
  (footer, privacy page) match the registration.

## When to start

The daily job `/api/cron/tax-threshold` e-mails `ADMIN_NOTIFY_EMAIL` when a country passes 60, 80, 95 or 100
per cent of its threshold. Start at the first alert: registration and the account change both take time.
Thresholds live in `lib/admin/analytics/jurisdictions.ts`.

## Decide the route (owner, with an accountant)

| Route | What it needs |
| --- | --- |
| A. Move card payments to a Stripe US account (DavinTrade LLC) and use Stripe Tax | The Stripe US migration order (`waiting-on.md`), gates G1 to G3 |
| B. Stay on the Thai account and add tax with manually defined Stripe tax rates | A code change that does not exist; how well this fits has not been checked |

## Route A: steps once the US account is live

1. Open <https://dashboard.stripe.com/settings/tax> and choose **Get started**. Give the head office address and
   the preset product tax code ([setup](https://docs.stripe.com/tax/set-up)).
2. Set **Include tax in prices** to **Exclusive**. **Automatic** also means exclusive for USD
   ([tax behavior](https://docs.stripe.com/tax/products-prices-tax-codes-tax-behavior)).
3. Check the price in `STRIPE_PRO_PRICE_ID`. Its tax behaviour must be unset or exclusive; once a price is set
   to inclusive or exclusive it cannot be changed, so an inclusive one has to be replaced. The four-month and
   yearly prices are built at checkout and copy this price's behaviour (`buildProLineItem`).
4. Register with the country's tax authority, then add the registration at
   <https://dashboard.stripe.com/tax/locations>. Without a registration Stripe calculates no tax.
5. For Thailand, ship the VAT line for bank-transfer orders first.
6. Set `STRIPE_TAX_ENABLED=true` on Vercel and on `money-service` (Railway), then redeploy both.
   Changing a variable on Railway stages a redeploy: apply it.
7. Update existing subscriptions with `automatic_tax.enabled=true`; turning Stripe Tax on does not change them.
8. Verify with one checkout from the registered country: the tax line shows, and the invoice records the
   country.

Already in the checkout code: billing address required, address and name saved back to the customer, and tax ID
collection.

## Not verified

- No checkout has been run with automatic tax on.
- Whether a US seller must register or file in Thailand or Malaysia, and how, is a question for the accountant.
