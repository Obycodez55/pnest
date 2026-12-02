import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { StandardSchemaV1 } from './standard-schema';
import { EnvValidator, standardSchemaValidator } from './validation';

export interface EnvConfigOptions {
  /**
   * Schema for the environment (process.env plus .env files). Any Standard
   * Schema works: Zod, Valibot, ArkType. Its output (with coercions and
   * defaults applied) is what ConfigService returns.
   */
  schema?: StandardSchemaV1;
  /** Or a function that validates the raw environment and returns the config, or throws. */
  validate?: EnvValidator;
  /** .env file(s) to load. Defaults to `.env`. */
  envFilePath?: string | string[];
  /** Make ConfigService available everywhere without importing the module. Defaults to true. */
  isGlobal?: boolean;
}

/**
 * @nestjs/config's ConfigModule, set up to validate the environment at
 * startup: the app refuses to boot with a missing or malformed variable
 * instead of failing later at the first config.get().
 */
@Module({})
export class EnvConfigModule {
  static forRoot(options: EnvConfigOptions): ReturnType<typeof ConfigModule.forRoot> {
    if (!options.schema === !options.validate) {
      throw new Error('EnvConfigModule.forRoot() needs exactly one of `schema` or `validate`.');
    }
    return ConfigModule.forRoot({
      isGlobal: options.isGlobal ?? true,
      cache: true,
      expandVariables: true,
      envFilePath: options.envFilePath,
      // @nestjs/config types the result as a record; a class instance works the same at runtime.
      validate: (options.validate ?? standardSchemaValidator(options.schema as StandardSchemaV1)) as (
        config: Record<string, unknown>,
      ) => Record<string, unknown>,
    });
  }
}
