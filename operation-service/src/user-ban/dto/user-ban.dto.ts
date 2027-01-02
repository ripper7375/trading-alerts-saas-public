/**
 * Bodies of the internal user-ban endpoints. The global ValidationPipe refuses unknown fields, so a
 * caller cannot set a trigger, a mode, an actor type or the acting admin through them: `adminId`
 * comes from the session. A step-up proof travels in a header, not here.
 *
 * Free text is cleaned before it is validated (order UB3-13): control and bidirectional-override
 * characters are removed, line breaks and tabs stay.
 */

import {
  TERMINATE_BLOCK_KINDS,
  type TerminateBlockKind,
} from '@trading-alerts/types/user-ban';
import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

import { REVIEW_VERDICTS, type ReviewVerdict } from '../signal-review.service';

const CASE_REF = /^BC-[0-9A-HJKMNP-TV-Z]{6}$/;
const SIGNUP_REF = /^SB-[0-9A-HJKMNP-TV-Z]{6}$/;

/** C0 and C1 controls but tab and line feed, then the bidirectional marks and isolates. */
const UNSAFE_CHARACTERS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

export const CleanText = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.replace(/\r\n?/g, '\n').replace(UNSAFE_CHARACTERS, '').trim()
      : value
  );

export class ManualBanDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  userId!: string;

  @CleanText()
  @IsString()
  @Length(3, 450)
  reason!: string;
}

export class CaseRefDto {
  @Matches(CASE_REF)
  caseRef!: string;
}

/** An action that changes a case names the version the administrator was looking at. */
export class CaseActionDto extends CaseRefDto {
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}

export class UnbanDto extends CaseActionDto {
  @IsOptional()
  @CleanText()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

/** The appeal is answered and the suspension stays. */
export class KeepSuspendedDto extends UnbanDto {}

/** Pause or resume billing: the reason is kept in the audit trail. */
export class BillingActionDto extends CaseActionDto {
  @CleanText()
  @IsString()
  @Length(3, 450)
  reason!: string;
}

export class TerminateDto extends CaseActionDto {
  @CleanText()
  @IsString()
  @Length(3, 1000)
  reason!: string;

  @IsString()
  @MaxLength(64)
  confirmation!: string;

  /** What to put on the sign-up block list. The values come from the database, never from here. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(TERMINATE_BLOCK_KINDS, { each: true })
  block?: TerminateBlockKind[];
}

/** Let a refused sign-up through (UB-5c). The record names the person, never the request. */
export class AllowSignupDto {
  @Matches(SIGNUP_REF)
  signupRef!: string;

  @CleanText()
  @IsString()
  @Length(3, 450)
  reason!: string;
}

/** Take one entry off the sign-up block list (UB-5c). */
export class RemoveBlockEntryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  entryId!: string;

  @CleanText()
  @IsString()
  @Length(3, 450)
  reason!: string;
}

/** An answer to a Watchlist row (UB-7d1): the account's signals up to the newest one shown. */
export class ReviewSignalsDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  userId!: string;

  @IsIn(REVIEW_VERDICTS)
  verdict!: ReviewVerdict;

  @CleanText()
  @IsString()
  @Length(3, 450)
  note!: string;

  @IsISO8601()
  seenAt!: string;
}

export class NoteDto extends CaseRefDto {
  @CleanText()
  @IsString()
  @Length(3, 1000)
  text!: string;
}
