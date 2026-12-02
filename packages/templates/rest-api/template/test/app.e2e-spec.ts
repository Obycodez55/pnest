import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { AppEnum } from './../src/common/enums/app.enum.js';
import { SuccessMessages } from './../src/common/enums/success-messages.enum.js';

describe('AppController (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    // Match main.ts so routes live under the same prefix.
    app.setGlobalPrefix(AppEnum.API_PREFIX);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it(`/${AppEnum.API_PREFIX} (GET)`, () => {
    return request(app.getHttpServer())
      .get(`/${AppEnum.API_PREFIX}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.status).toBe('SUCCESS');
        expect(body.message).toBe(SuccessMessages.WELCOME);
        expect(typeof body.data.response).toBe('string');
      });
  });

  it(`/${AppEnum.API_PREFIX}/health-check (GET)`, () => {
    return request(app.getHttpServer())
      .get(`/${AppEnum.API_PREFIX}/health-check`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.message).toBe(SuccessMessages.HEALTH_CHECK_SUCCESS);
        expect(body.data.status).toBe('OK');
      });
  });
});
