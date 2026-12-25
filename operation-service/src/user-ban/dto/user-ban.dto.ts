/**
 * Bodies of the internal user-ban endpoints. The global ValidationPipe refuses unknown fields, so a
 * caller cannot set a trigger, a mode or an actor type through them.
 */

import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

const CASE_REF = /^BC-[0-9A-HJKMNP-TV-Z]{6}$/;

export class ManualBanDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  userId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  adminId!: string;

  @IsString()
  @Length(3, 450)
  reason!: string;
}

class CaseActionDto {
  @Matches(CASE_REF)
  caseRef!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  adminId!: string;
}

export class UnbanDto extends CaseActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

/** A missing step-up proof is answered by the service (401 `STEP_UP_REQUIRED`), not as a bad body. */
export class UndoTerminateDto extends CaseActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  stepUpToken?: string;
}

export class TerminateDto extends UndoTerminateDto {
  @IsString()
  @Length(3, 1000)
  reason!: string;

  @IsString()
  @MaxLength(64)
  confirmation!: string;
}
