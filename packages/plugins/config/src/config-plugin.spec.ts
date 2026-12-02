import os from 'os';
import path from 'path';
import fs from 'fs';
import ConfigPlugin from './plugin';
import { EnvValidationError, standardSchemaValidator } from './validation';

// Nest 12 packages are ESM-only, which Jest can't load on Node 22. Stand in
// for the two calls EnvConfigModule makes; the end-to-end run uses the real ones.
jest.mock('@nestjs/common', () => ({ Module: () => () => undefined }), { virtual: true });
jest.mock('@nestjs/config', () => ({ ConfigModule: { forRoot: (options: unknown) => ({ forRootOptions: options }) } }), { virtual: true });
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { EnvConfigModule } = require('./env-config.module');
import { StandardSchemaV1 } from './standard-schema';

/** A tiny Standard Schema: PORT must be a number-like string; defaults to 3000. */
const portSchema: StandardSchemaV1<unknown, { PORT: number }> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: (value) => {
      const raw = (value as Record<string, unknown>).PORT ?? '3000';
      const port = Number(raw);
      return Number.isInteger(port)
        ? { value: { PORT: port } }
        : { issues: [{ message: 'Expected a whole number', path: [{ key: 'PORT' }] }] };
    },
  },
};

describe('standardSchemaValidator', () => {
  it('returns the schema output, with coercion and defaults', () => {
    const validate = standardSchemaValidator(portSchema);

    expect(validate({ PORT: '4000' })).toEqual({ PORT: 4000 });
    expect(validate({})).toEqual({ PORT: 3000 });
  });

  it('throws one readable error listing every problem', () => {
    const validate = standardSchemaValidator(portSchema);

    expect(() => validate({ PORT: 'abc' })).toThrow(EnvValidationError);
    expect(() => validate({ PORT: 'abc' })).toThrow('Invalid environment variables:\n  - PORT: Expected a whole number');
  });

  it('rejects async schemas', () => {
    const asyncSchema = { '~standard': { version: 1, vendor: 'test', validate: async () => ({ value: {} }) } } as StandardSchemaV1;

    expect(() => standardSchemaValidator(asyncSchema)({})).toThrow('must validate synchronously');
  });
});

describe('EnvConfigModule.forRoot', () => {
  it('sets up a global, cached ConfigModule that validates with the schema', () => {
    const { forRootOptions } = EnvConfigModule.forRoot({ schema: portSchema, envFilePath: '.env.local' });

    expect(forRootOptions).toMatchObject({ isGlobal: true, cache: true, expandVariables: true, envFilePath: '.env.local' });
    expect(forRootOptions.validate({ PORT: '81' })).toEqual({ PORT: 81 });
  });

  it('passes a validate function through', () => {
    const validate = (config: Record<string, unknown>) => config;

    expect(EnvConfigModule.forRoot({ validate, isGlobal: false }).forRootOptions).toMatchObject({ validate, isGlobal: false });
  });

  it('needs exactly one of schema or validate', () => {
    expect(() => EnvConfigModule.forRoot({})).toThrow('exactly one');
    expect(() => EnvConfigModule.forRoot({ schema: portSchema, validate: (c: Record<string, unknown>) => c })).toThrow('exactly one');
  });
});

describe('ConfigPlugin (installer)', () => {
  const plugin = new ConfigPlugin();
  const context = (overrides = {}) => ({ projectDir: '/nowhere', sourceRoot: 'src', moduleType: 'cjs' as const, ...overrides });

  it('wires the zod schema, with a .js suffix in ESM projects', () => {
    expect(plugin.getModuleConfig('zod', context({ moduleType: 'esm' }))).toEqual({
      importName: 'EnvConfigModule',
      importFrom: '@pnest/plugin-config',
      moduleExpression: 'EnvConfigModule.forRoot({ schema: envSchema })',
      extraImports: [{ importName: 'envSchema', importFrom: './config/env.schema.js' }],
    });
  });

  it('wires validateEnv for class-validator, without a suffix in CommonJS projects', () => {
    const config = plugin.getModuleConfig('class-validator', context());

    expect(config.moduleExpression).toBe('EnvConfigModule.forRoot({ validate: validateEnv })');
    expect(config.extraImports).toEqual([{ importName: 'validateEnv', importFrom: './config/env.schema' }]);
  });

  it('writes the schema under sourceRoot, plus .env.example', () => {
    const files = plugin.getProjectFiles('zod', context({ sourceRoot: 'apps/api/src' }));

    expect(files.map((file) => file.path)).toEqual(['apps/api/src/config/env.schema.ts', '.env.example']);
    expect(files[0].content).toContain('export const envSchema = z.object({');
  });

  it.each([
    ['9.4.3', '^2.3.4'],
    ['10.4.1', '^3.3.0'],
    ['11.2.12', '^4.0.2'],
    ['12.6.3', '^12.1.1'],
  ])('picks @nestjs/config for Nest %s', (nestVersion, configRange) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnest-config-'));
    try {
      fs.mkdirSync(path.join(dir, 'node_modules', '@nestjs', 'core'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'node_modules', '@nestjs', 'core', 'package.json'), JSON.stringify({ version: nestVersion }));

      expect(plugin.getProjectDependencies('zod', context({ projectDir: dir }))).toEqual({
        '@nestjs/config': configRange,
        zod: '^4.0.0',
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ['4.7.4', '^3.24.0'],
    ['5.4.5', '^3.24.0'],
    ['5.5.0', '^4.0.0'],
    ['6.0.3', '^4.0.0'],
  ])('picks zod for TypeScript %s', (tsVersion, zodRange) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnest-config-'));
    try {
      fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { typescript: tsVersion } }));

      expect(plugin.getProjectDependencies('zod', context({ projectDir: dir })).zod).toBe(zodRange);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('asks for class-validator and class-transformer for that provider', () => {
    expect(Object.keys(plugin.getProjectDependencies('class-validator'))).toEqual([
      '@nestjs/config',
      'class-validator',
      'class-transformer',
    ]);
  });

  it('rejects unknown providers', () => {
    expect(() => plugin.getModuleConfig('yup')).toThrow('Unsupported provider: yup');
  });
});
