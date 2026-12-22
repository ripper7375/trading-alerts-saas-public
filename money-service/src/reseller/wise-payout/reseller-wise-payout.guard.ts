/** Every endpoint of the monthly Wise payout answers 404 while the feature is switched off. */

import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';

import { isResellerWisePayoutEnabled } from './reseller-wise.constants';

@Injectable()
export class ResellerWisePayoutEnabledGuard implements CanActivate {
  canActivate(): boolean {
    if (!isResellerWisePayoutEnabled()) {
      throw new NotFoundException({ error: 'Not found' });
    }
    return true;
  }
}
