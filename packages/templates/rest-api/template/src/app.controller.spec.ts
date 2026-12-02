import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { SuccessMessages } from './common/enums/success-messages.enum';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('returns a welcome message with an attributed quote', () => {
      const response = appController.getHello();

      expect(response.status).toBe('SUCCESS');
      expect(response.message).toBe(SuccessMessages.WELCOME);
      expect(response.data.response).toMatch(/ - \S/);
    });
  });

  describe('health check', () => {
    it('reports OK', () => {
      const response = appController.healthCheck();

      expect(response.message).toBe(SuccessMessages.HEALTH_CHECK_SUCCESS);
      expect(response.data.status).toBe('OK');
    });
  });
});
