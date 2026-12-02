# PNest CLI

A command-line wrapper around the NestJS CLI. It starts new projects from a fuller template than `nest new`, and it is meant to add integrations such as logging to existing projects through plugins.

Why it exists: `nest new` gives you a minimal starter, so the same setup (validation, Swagger, an API prefix, a response format, Docker) gets redone by hand for every new service. PNest keeps that setup in templates and puts the usual Nest commands behind the same `pnest` command.

## Status

Early prototype, version 0.1.0. It is not published to npm yet, so install it from source (see below).

| Command | State |
| --- | --- |
| `pnest new`, `build`, `start`, `generate`, `add`, `info` | Works. Forwarded to the Nest CLI with the same arguments, including the `n`, `g` and `i` shorthands. |
| `pnest template <name>`, `pnest template list` | Works. The generated `rest-api` project builds, lints and passes its unit and e2e tests. |
| `pnest plugin list`, `add`, `remove` | Works from a source install. `add` installs the plugin into your project from a tarball and adds it to `app.module.ts`; `remove` takes it out again. |

## Install from source

You need Node.js 22.22.3 or newer (on the 22 line) or 24.15 or newer, which is what the Nest 12 CLI requires, and npm. You don't need a global Nest CLI: PNest ships with Nest CLI 12.

```bash
git clone https://github.com/Obycodez55/pnest.git
cd pnest
npm install
npm run build
cd packages/cli
npm link          # puts `pnest` on your PATH
pnest --version   # 0.1.0
```

To remove it later, run `npm rm -g @pnest/cli`.

## Nest commands

```bash
pnest new my-app
pnest generate module users
pnest start --watch
```

These run the Nest CLI with the same arguments, unchanged: `pnest generate --help` shows Nest's help, and `pnest start -- --port 4000` passes `--port 4000` on to your app. PNest runs the project's own `@nestjs/cli` when there is one, so the version matches the project. Otherwise it uses the copy it ships with (Nest CLI 12), then a global `nest`. The exit code is Nest's.

`pnest new` creates Nest's own starter, which pins Vitest 4. npm 10, the version bundled with Node 22, crashes while installing that (`Cannot read properties of null (reading 'edgesOut')`). Use npm 11, which Node 24 ships, or run `pnest new <name> --skip-install` and install with npm 11. Projects from the `rest-api` template don't have this problem.

Commands PNest doesn't know are forwarded too, and the Nest CLI reports them if it doesn't know them either:

```text
$ pnest update
pnest: forwarding 'update' to the Nest CLI

 Error  Invalid command: update
```

## Create a project from a template

```bash
pnest template list
pnest template rest-api --name my-api
```

```text
$ pnest template rest-api --name my-api
Creating new project from rest-api template...
Processing template files...
Installing dependencies...
Initialized empty Git repository in /Users/you/code/my-api/.git/
Project created successfully in my-api!
Next steps:
  cd my-api
  npm run start:dev
```

| Option | Effect |
| --- | --- |
| `-n, --name <name>` | Project name. You are prompted for one if you leave it out. |
| `-d, --directory <dir>` | Output folder. Defaults to the project name. |
| `--docker` | Also copy a `Dockerfile` and `docker-compose.yml`. |
| `--skip-install` | Don't run `npm install`. |
| `--skip-git` | Don't run `git init`. |

The `rest-api` template (in `packages/templates/rest-api`) is a Nest 12 project: ESM, TypeScript 6 in strict mode, Vitest, oxlint and Prettier, matching what `nest new` generates. On top of that it sets up:

- a global `api/v1` route prefix, CORS, and a `ValidationPipe` that strips and rejects unknown fields
- Swagger UI at `/api`, with bearer auth configured
- a `ResponseDto` with a `{ status, message, data }` shape, used by `GET /api/v1/health-check`
- config files for development, test and production in `src/config/environment` (the `ConfigModule` that loads them is not imported in `AppModule` yet)
- unit and e2e tests for its routes

The generated project's npm scripts run the Nest CLI from its own dev dependencies, so it builds and runs without `pnest` installed.

## Plugins

```bash
pnest plugin list
pnest plugin add <name> [--provider <provider>] [--skip-module]
pnest plugin list --installed
pnest plugin remove <name>
```

Two plugins exist so far. Both work with Nest 9 through 12, in CommonJS and ESM projects. Auth, email and upload plugins are planned but not started.

| Plugin | Providers | What it adds |
| --- | --- | --- |
| `logger` (`packages/plugins/logger`) | `winston` (default), `pino` | A `LoggerModule` and `LoggerService` backed by the provider. |
| `config` (`packages/plugins/config`) | `zod` (default), `class-validator` | Environment config checked at startup, built on `@nestjs/config`. |

```text
$ pnest plugin list
[CLI] Available plugins:

  ● logger (0.1.0): Logging integration for NestJS applications. Providers: winston, pino
```

`pnest plugin add`, run from a Nest project folder:

1. Looks the plugin up in `packages/plugins`.
2. Asks you to pick a provider if the plugin has more than one, unless you pass `--provider`.
3. Checks that `package.json` lists `@nestjs/core` or `@nestjs/common` (or `@nestjs/cli` as a dev dependency).
4. Builds the plugin and packs it into `.pnest/plugins/` in your project, then installs that tarball. `package.json` gets `"@pnest/plugin-logger": "file:.pnest/plugins/pnest-plugin-logger-0.1.0.tgz"`. Commit `.pnest/` so the project still installs on other machines and in CI. If your `.gitignore` ignores `*.tgz`, PNest warns you; add `!.pnest/plugins/*.tgz` (the `rest-api` template already has it).
5. Runs the plugin's setup and records the plugin and provider in `pnest.json`.
6. Adds the import and the module to `app.module.ts` (under `sourceRoot` from `nest-cli.json`, `src` by default). Only those lines change, and running it again changes nothing. If the file isn't there, or its `@Module` `imports` isn't a plain array, it leaves the file alone and prints the code to add instead. So does `--skip-module`.

The plugin packages aren't on npm yet, so this needs PNest installed from source. Once they are published, plugins without a local copy will install from npm.

```text
$ pnest plugin add logger --provider winston
added 48 packages in 8s
Setting up logger plugin with provider: winston
[CLI] ✔ Plugin "logger" with provider "winston" installed.
[CLI] ✔ Added it to src/app.module.ts.
```

```diff
 import { AppService } from './app.service';
+import { LoggerModule } from '@pnest/plugin-logger';

 @Module({
-  imports: [],
+  imports: [
+    LoggerModule.forRoot({
+      provider: 'winston',
+      isGlobal: true,
+      // Passed to winston.createLogger(). Setting `transports` replaces the
+      // default console transport.
+      providerOptions: {
+        level: 'info',
+      },
+    }),
+  ],
   controllers: [AppController],
```

To send Nest's own logs through it as well, create the app with `{ bufferLogs: true }` and call `app.useLogger(app.get(LoggerService))`.

### The config plugin

`pnest plugin add config` writes `src/config/env.schema.ts` and `.env.example`, adds `@nestjs/config` (the major that matches your Nest version) and `zod` or `class-validator` if the project doesn't have them, and wires it in:

```ts
import { EnvConfigModule } from '@pnest/plugin-config';
import { envSchema } from './config/env.schema.js';

@Module({
  imports: [EnvConfigModule.forRoot({ schema: envSchema })],
})
```

The schema lists the variables the app reads, with types and defaults:

```ts
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});
```

`ConfigService` then returns the parsed values (`config.get('PORT')` is the number `3000` unless `PORT` or `.env` says otherwise), and the app refuses to start if a value is wrong:

```text
EnvValidationError: Invalid environment variables:
  - NODE_ENV: Invalid option: expected one of "development"|"test"|"production"
  - PORT: Invalid input: expected number, received NaN
```

`EnvConfigModule.forRoot({ schema })` takes any Standard Schema (Zod, Valibot, ArkType), on any `@nestjs/config` version. With `--provider class-validator` the schema file has an `Env` class with decorators and a `validateEnv()` function, passed as `forRoot({ validate: validateEnv })`. The module is global, caches values, and expands `${VAR}` references in `.env`.

`pnest plugin remove <name>` runs the plugin's cleanup, removes it from `app.module.ts`, uninstalls the package, deletes its tarball and removes it from `pnest.json`. It keeps an import if something else in the file still uses it. Files the plugin created (like the env schema) and packages it added for them (like `zod`) stay, since your code may use them; it tells you which.

## Repository layout

```text
packages/
  cli/                 the pnest command (commander)
  plugins/config/      config plugin: env validation on @nestjs/config
  plugins/logger/      logger plugin with Winston and Pino providers
  templates/rest-api/  the rest-api project template
```

`npm run build` builds the CLI and the plugins; `npm test` runs the CLI's tests.

## License

MIT
