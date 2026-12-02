// The installer half of the plugin, which `pnest plugin add config` loads.
// It must not import @nestjs/* at runtime: the project may not have
// @nestjs/config until getProjectDependencies() has been installed.
import * as fs from 'fs';
import * as path from 'path';
import type { PluginContext, PluginFile, PluginModuleConfig, PNestPlugin } from '@pnest/cli';

type Provider = 'zod' | 'class-validator';

const PROVIDERS: Provider[] = ['zod', 'class-validator'];

/** @nestjs/config major that pairs with each Nest major. */
const NEST_CONFIG_RANGES: Record<number, string> = {
  9: '^2.3.4',
  10: '^3.3.0',
  11: '^4.0.2',
  12: '^12.1.1',
};

class ConfigPlugin implements PNestPlugin {
  name = 'config';
  version = '0.1.0';
  description = 'Environment config validated at startup, built on @nestjs/config';
  dependencies = {};
  providers = PROVIDERS;

  async setup(provider: string): Promise<void> {
    assertProvider(provider);
  }

  async cleanup(): Promise<void> {
    // Nothing to undo beyond what pnest does: the schema and .env.example
    // belong to the project now.
  }

  getProjectDependencies(provider: string, context?: PluginContext): Record<string, string> {
    assertProvider(provider);
    const dependencies: Record<string, string> = {
      '@nestjs/config': nestConfigRange(context),
    };
    if (provider === 'zod') {
      dependencies.zod = zodRange(context);
    } else {
      dependencies['class-validator'] = '^0.15.1';
      dependencies['class-transformer'] = '^0.5.1';
    }
    return dependencies;
  }

  getProjectFiles(provider: string, context?: PluginContext): PluginFile[] {
    assertProvider(provider);
    const sourceRoot = context?.sourceRoot ?? 'src';
    return [
      {
        path: `${sourceRoot}/config/env.schema.ts`,
        content: provider === 'zod' ? zodSchemaFile() : classValidatorSchemaFile(),
      },
      {
        path: '.env.example',
        content: [
          `# Copy to .env and adjust. Checked at startup against ${sourceRoot}/config/env.schema.ts.`,
          'NODE_ENV=development',
          'PORT=3000',
          '',
        ].join('\n'),
      },
    ];
  }

  getModuleConfig(provider: string, context?: PluginContext): PluginModuleConfig {
    assertProvider(provider);
    const schemaModule = `./config/env.schema${context?.moduleType === 'esm' ? '.js' : ''}`;
    const [name, option] = provider === 'zod' ? ['envSchema', 'schema'] : ['validateEnv', 'validate'];
    return {
      importName: 'EnvConfigModule',
      importFrom: '@pnest/plugin-config',
      moduleExpression: `EnvConfigModule.forRoot({ ${option}: ${name} })`,
      extraImports: [{ importName: name, importFrom: schemaModule }],
    };
  }

  getModuleImport(provider: string, context?: PluginContext): string {
    const { importName, importFrom, moduleExpression, extraImports = [] } = this.getModuleConfig(provider, context);
    const imports = [{ importName, importFrom }, ...extraImports]
      .map(item => `import { ${item.importName} } from '${item.importFrom}';`)
      .join('\n');
    return `${imports}\n\n// Add to the @Module imports array:\n${moduleExpression}`;
  }
}

function assertProvider(provider: string): asserts provider is Provider {
  if (!PROVIDERS.includes(provider as Provider)) {
    throw new Error(`Unsupported provider: ${provider}`);
  }
}

/** Match @nestjs/config to the project's Nest major; default to the newest. */
function nestConfigRange(context?: PluginContext): string {
  const major = context ? nestMajor(context.projectDir) : undefined;
  return (major && NEST_CONFIG_RANGES[major]) || NEST_CONFIG_RANGES[12];
}

function nestMajor(projectDir: string): number | undefined {
  return installedVersion(projectDir, '@nestjs/core')?.[0];
}

/**
 * Zod 4 needs TypeScript 5.5+. Older projects (Nest 9 and 10 starters use
 * TypeScript 4.x) get Zod 3.24+, the first Zod 3 with Standard Schema support.
 * The generated schema uses API both versions share.
 */
function zodRange(context?: PluginContext): string {
  const ts = context ? installedVersion(context.projectDir, 'typescript') : undefined;
  const supportsZod4 = !ts || ts[0] > 5 || (ts[0] === 5 && ts[1] >= 5);
  return supportsZod4 ? '^4.0.0' : '^3.24.0';
}

/** [major, minor] of a package in the project: installed version first, else its package.json range. */
function installedVersion(projectDir: string, name: string): [number, number] | undefined {
  const read = (file: string) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(projectDir, file), 'utf8'));
    } catch {
      return undefined;
    }
  };
  const packageJson = read('package.json');
  const version: string | undefined =
    read(`node_modules/${name}/package.json`)?.version ??
    packageJson?.dependencies?.[name] ??
    packageJson?.devDependencies?.[name];
  const match = version && /(\d+)(?:\.(\d+))?/.exec(version);
  return match ? [Number(match[1]), Number(match[2] ?? 0)] : undefined;
}

function zodSchemaFile(): string {
  return `import { z } from 'zod';

/**
 * The environment variables this app reads. EnvConfigModule checks process.env
 * (and .env) against this schema at startup, and the app won't boot if a value
 * is missing or invalid. Add your own variables here and to .env.example.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});

/** For typed lookups: \`ConfigService<Env, true>\`, then \`config.get('PORT', { infer: true })\`. */
export type Env = z.infer<typeof envSchema>;
`;
}

function classValidatorSchemaFile(): string {
  return `import { plainToInstance, Type } from 'class-transformer';
import { IsEnum, IsInt, Max, Min, validateSync } from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

/**
 * The environment variables this app reads, with their defaults. Add your own
 * variables here and to .env.example.
 */
export class Env {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;
}

/**
 * EnvConfigModule calls this at startup with process.env (and .env). The app
 * won't boot if a value is missing or invalid.
 */
export function validateEnv(config: Record<string, unknown>): Env {
  const env = plainToInstance(Env, config, { exposeDefaultValues: true });
  const errors = validateSync(env);
  if (errors.length > 0) {
    const problems = errors.map(
      (error) =>
        \`  - \${error.property}: \${Object.values(error.constraints ?? {}).join(', ')}\`,
    );
    throw new Error(\`Invalid environment variables:\\n\${problems.join('\\n')}\`);
  }
  return env;
}
`;
}

export default ConfigPlugin;
