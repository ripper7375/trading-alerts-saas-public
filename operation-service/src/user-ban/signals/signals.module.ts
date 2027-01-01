/**
 * The security signals of this service (order UB-6d1). Global, so the guard, the error filter and
 * the realtime gateway can report wherever they are used.
 */

import { Global, Module } from '@nestjs/common';

import { SecuritySignals } from './security-signals';
import { SecuritySignalEmitter } from './signal-emitter';

@Global()
@Module({
  providers: [SecuritySignalEmitter, SecuritySignals],
  exports: [SecuritySignals],
})
export class SecuritySignalsModule {}
