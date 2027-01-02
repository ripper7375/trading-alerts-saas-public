/**
 * The USD rate table an order is quoted from: the shared hourly table of ../fx/usd-rates.
 * Only a live CurrencyBeacon rate is ever quoted (see remittance-quote).
 *
 * @module remittance/remittance-fx.service
 */

import { Injectable } from '@nestjs/common';

import { getUsdRateTable, type UsdRateTable } from '../fx/usd-rates';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class RemittanceFxService {
  constructor(private readonly redis: RedisService) {}

  table(): Promise<UsdRateTable> {
    return getUsdRateTable(this.redis.getClient());
  }
}
