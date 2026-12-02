import { Injectable } from '@nestjs/common';
import { RandomHelper } from './common/helpers/random.helper.js';

@Injectable()
export class AppService {
  getHello() {
    const name = RandomHelper.getRandomFullName();
    return RandomHelper.getCustomQuoteWithName(name, 'random');
  }

  healthCheck() {
    return {
      status: 'OK',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    };
  }
}
