import {
  BUSINESS_ADDRESS,
  BUSINESS_PHONE,
  BUSINESS_PHONE_HREF,
} from '@/lib/legal/entity';

/**
 * The business address and phone, the same wherever they are shown. Left to
 * right in every language: both are written in Latin script.
 */
export function BusinessContact(): React.ReactElement {
  return (
    <div className="space-y-1">
      <p>
        <bdi dir="ltr">{BUSINESS_ADDRESS}</bdi>
      </p>
      <p>
        <a
          href={BUSINESS_PHONE_HREF}
          dir="ltr"
          className="underline underline-offset-4"
        >
          {BUSINESS_PHONE}
        </a>
      </p>
    </div>
  );
}
