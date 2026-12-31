import { Module } from '@nestjs/common';

import { SignupGuardService } from './signup-guard.service';

/** Its own module: the sign-up route needs the guard without the ban service and its workers. */
@Module({
  providers: [SignupGuardService],
  exports: [SignupGuardService],
})
export class SignupGuardModule {}
