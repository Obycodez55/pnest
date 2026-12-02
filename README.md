# PNest CLI

A command-line wrapper around the NestJS CLI. It starts new projects from a fuller template than `nest new`, and it is meant to add integrations such as logging to existing projects through plugins.

Why it exists: `nest new` gives you a minimal starter, so the same setup (validation, Swagger, an API prefix, a response format, Docker) gets redone by hand for every new service. PNest keeps that setup in templates and puts the usual Nest commands behind the same `pnest` command.

## Status

Early prototype, version 0.1.0. It is not published to npm yet, so install it from source (see below).

| Command | State |
| --- | --- |
| `pnest template <name>`, `pnest template list` | Works |
| `pnest plugin list`, `add`, `remove` | Not working yet. The CLI looks for plugins in `packages/cli/plugins` instead of `packages/plugins`, so it finds none. |
| `pnest new`, `build`, `start`, `generate`, `add`, `info` | Not working yet. The command is forwarded to the Nest CLI without its name, so `pnest new my-app` runs `nest my-app`. |

## Install from source

You need Node.js 22.12 or newer and npm.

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

The generated project's `npm run build` and `npm run start:dev` scripts call `pnest build` and `pnest start`, so they hit the forwarding bug above. Until it is fixed, run `npx nest build` and `npx nest start --watch` inside the project.

## Plugins

```bash
pnest plugin list
pnest plugin add <name> [--provider <provider>]
pnest plugin remove <name>
```

One plugin exists so far: `logger`, with `winston` and `pino` providers (`packages/plugins/logger`). Auth, email, upload and config plugins are planned but not started.

When it works, `pnest plugin add`, run from a Nest project folder:

1. Looks the plugin up in `packages/plugins`.
2. Asks you to pick a provider if the plugin has more than one, unless you pass `--provider`.
3. Checks that `package.json` lists `@nestjs/core` or `@nestjs/common` (or `@nestjs/cli` as a dev dependency).
4. Records the plugin and provider in `pnest.json`.
5. Runs `npm install @pnest/plugin-<name>`.
6. Runs the plugin's setup and prints the import to add to `app.module.ts`. It does not edit the file for you yet.

Today it stops at step 1:

```text
$ pnest plugin add logger
Warning: Could not read plugins directory.
[CLI] ✖️ Plugin "logger" not found.
```

Step 5 would also fail for now, because `@pnest/plugin-logger` is not on npm.

## Repository layout

```text
packages/
  cli/                 the pnest command (commander)
  plugins/logger/      logger plugin with Winston and Pino providers
  templates/rest-api/  the rest-api project template
```

## License

MIT
