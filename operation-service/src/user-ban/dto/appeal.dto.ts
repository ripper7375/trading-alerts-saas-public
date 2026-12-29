/**
 * Bodies of the appeal routes. Who is appealing comes from the ticket, never from a body: the
 * global ValidationPipe refuses any other field.
 *
 * The words are cleaned before they are measured (order UB-4, UB4-7): control and
 * bidirectional-override characters are removed, line breaks and tabs stay.
 */

import { IsOptional, IsString, Length, Matches } from 'class-validator';

import { CleanText } from './user-ban.dto';

const AUTHENTICATOR_CODE = /^[0-9]{6}$/;
const LOCALE = /^[a-z]{2}(-[A-Z]{2})?$/;

export class AddendumDto {
  @CleanText()
  @IsString()
  @Length(20, 2000)
  message!: string;

  /** Required of an account with two-factor; the service decides. */
  @IsOptional()
  @Matches(AUTHENTICATOR_CODE)
  code?: string;
}

export class AppealDto extends AddendumDto {
  /** The language the person wrote in, for the administrator. */
  @IsOptional()
  @Matches(LOCALE)
  locale?: string;
}
