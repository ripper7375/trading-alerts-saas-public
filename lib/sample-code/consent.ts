/**
 * The consent asked for on `/redeem` before a free sample code (`FREE-`): the
 * page sends the version of the text the person ticked, the server refuses a
 * redemption without it and keeps it in the redemption's audit row. Shared by
 * both sides, so it imports nothing.
 *
 * @module lib/sample-code/consent
 */

/**
 * Change it when the tick box text, or the privacy paragraph it points at
 * (`privacy.sample_body`), changes what is agreed to.
 */
export const SAMPLE_CONSENT_VERSION = '2026-12-30';
