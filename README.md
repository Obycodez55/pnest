# PNest CLI

A command-line wrapper around the NestJS CLI. It starts new projects from a fuller template than `nest new`, and it is meant to add integrations such as logging to existing projects through plugins.

Why it exists: `nest new` gives you a minimal starter, so the same setup (validation, Swagger, an API prefix, a response format, Docker) gets redone by hand for every new service. PNest keeps that setup in templates and puts the usual Nest commands behind the same `pnest` command.

## Status

Early prototype, version 0.1.0. It is not published to npm yet, so install it from source (see below).

| Command | State |
| --- | --- |
| `pnest new`, `build`, `start`, `generate`, `add`, `info` | Works. Forwarded to the Nest CLI with the same arguments. |
| `pnest template <name>`, `pnest template list` | Works. The `rest-api` project it generates doesn't compile yet (see below). |
| `pnest plugin list`, `add`, `remove` | Partly. Plugins are found and recorded in `pnest.json`, but `add` can't install or set them up yet because the plugin packages are not on npm. |

## Install from source

You need Node.js 22.12 or newer and npm. `pnest new` also needs the Nest CLI installed globally (`npm install -g @nestjs/cli`), because there is no project-local copy to use yet.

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

These run the Nest CLI with the same arguments. PNest uses the project's own `node_modules/.bin/nest` when there is one, and a global `nest` otherwise. Commands PNest doesn't know, such as the `g` shorthand, are forwarded too:

```text
$ pnest g s users
Forwarding command to NestJS CLI: g s users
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

The `rest-api` template (in `packages/templates/rest-api`) sets up:

- a global `api/v1` route prefix, CORS, and a `ValidationPipe` that strips and rejects unknown fields
- Swagger UI at `/api`, with bearer auth configured
- a `ResponseDto` with a `{ status, message, data }` shape, used by `GET /api/v1/health-check`
- config files for development, test and production in `src/config/environment` (the `ConfigModule` that loads them is not imported in `AppModule` yet)
- Jest unit and e2e test setup

The generated project's `npm run build` and `npm run start:dev` call `pnest build` and `pnest start`, so `pnest` has to be on your PATH. Right now both stop with type errors: the template depends on `@faker-js/faker` 9, whose type definitions need TypeScript 5, while the template pins TypeScript 4.

## Plugins

```bash
pnest plugin list
pnest plugin add <name> [--provider <provider>]
pnest plugin list --installed
pnest plugin remove <name>
```

One plugin exists so far: `logger`, with `winston` and `pino` providers (`packages/plugins/logger`). Auth, email, upload and config plugins are planned but not started.

```text
$ pnest plugin list
[CLI] Available plugins:

  ● logger (0.1.0): Logging integration for NestJS applications
```

`pnest plugin add`, run from a Nest project folder:

1. Looks the plugin up in `packages/plugins`.
2. Asks you to pick a provider if the plugin has more than one, unless you pass `--provider`.
3. Checks that `package.json` lists `@nestjs/core` or `@nestjs/common` (or `@nestjs/cli` as a dev dependency).
4. Records the plugin and provider in `pnest.json`.
5. Runs `npm install @pnest/plugin-<name>`.
6. Runs the plugin's setup and prints the import to add to `app.module.ts`. It does not edit the file for you yet.

Steps 5 and 6 fail for now because `@pnest/plugin-logger` is not on npm, so the plugin is only recorded in `pnest.json`:

```text
$ pnest plugin add logger --provider winston
Installing @pnest/plugin-logger...
npm error 404 Not Found - GET https://registry.npmjs.org/@pnest%2fplugin-logger - Not found
...
Warning: Could not install @pnest/plugin-logger package. It may not exist yet.
Continuing with plugin setup...
Warning: Could not load plugin module. It may not exist yet.
Plugin was added to configuration but not fully set up.
```

## Repository layout

```text
packages/
  cli/                 the pnest command (commander)
  plugins/logger/      logger plugin with Winston and Pino providers
  templates/rest-api/  the rest-api project template
```

## License

MIT
