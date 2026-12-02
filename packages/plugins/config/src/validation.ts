// Validation helpers with no Nest imports, so they load anywhere (including Jest).
import { StandardSchemaV1 } from './standard-schema';

/** Validates the raw environment and returns the config (a plain object or a class instance), or throws. */
export type EnvValidator = (config: Record<string, unknown>) => object;

/** Thrown at startup when the environment doesn't match the schema. */
export class EnvValidationError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid environment variables:\n${problems.map(problem => `  - ${problem}`).join('\n')}`);
    this.name = 'EnvValidationError';
  }
}

/**
 * Turn a Standard Schema into the `validate` function @nestjs/config takes.
 * This works with every @nestjs/config version, including those that predate
 * its own Standard Schema support.
 */
export function standardSchemaValidator(schema: StandardSchemaV1): EnvValidator {
  return config => {
    const result = schema['~standard'].validate(config);
    if (result instanceof Promise) {
      throw new Error('EnvConfigModule: the environment schema must validate synchronously.');
    }
    if (result.issues) {
      throw new EnvValidationError(result.issues.map(formatIssue));
    }
    // No issues means success (narrowing needs strictNullChecks, which this repo has off).
    return (result as StandardSchemaV1.SuccessResult<Record<string, unknown>>).value;
  };
}

function formatIssue(issue: StandardSchemaV1.Issue): string {
  const path = (issue.path ?? [])
    .map(segment => String(typeof segment === 'object' ? segment.key : segment))
    .join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}
