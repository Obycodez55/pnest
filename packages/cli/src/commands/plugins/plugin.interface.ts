export interface PNestPlugin {
  name: string;
  version: string;
  description: string;
  dependencies: Record<string, string>;
  devDependencies?: Record<string, string>;
  providers: string[];
  setup(provider: string, context?: PluginContext): Promise<void>;
  cleanup(): Promise<void>;
  getModuleImport(provider: string, context?: PluginContext): string;
  /**
   * What to add to the project's root module. When a plugin provides this,
   * `pnest plugin add` edits app.module.ts itself; otherwise it prints
   * getModuleImport() for the user to paste.
   */
  getModuleConfig?(provider: string, context?: PluginContext): PluginModuleConfig;
  /**
   * Packages the project's own code needs (for example `zod`, when the plugin
   * writes a schema file that imports it). `plugin add` installs the ones the
   * project doesn't already list; `plugin remove` leaves them.
   */
  getProjectDependencies?(provider: string, context?: PluginContext): Record<string, string>;
  /**
   * Starter files for the project, relative to its root. `plugin add` writes
   * each one that doesn't exist yet; `plugin remove` leaves them, since the
   * user may have edited them.
   */
  getProjectFiles?(provider: string, context?: PluginContext): PluginFile[];
}

/** What a plugin knows about the project it's added to. */
export interface PluginContext {
  /** Absolute path of the project root. */
  projectDir: string;
  /** Source folder relative to the root, from nest-cli.json (default `src`). */
  sourceRoot: string;
  /** `esm` when package.json has "type": "module"; relative imports then need a `.js` suffix. */
  moduleType: 'esm' | 'cjs';
}

export interface PluginFile {
  /** Path relative to the project root, with forward slashes. */
  path: string;
  content: string;
}

/** A named import to add to the root module. */
export interface PluginImport {
  /** Name to import, for example `LoggerModule`. */
  importName: string;
  /** Module to import it from, for example `@pnest/plugin-logger` or `./config/env.schema.js`. */
  importFrom: string;
}

/** How a plugin is wired into the root module. */
export interface PluginModuleConfig extends PluginImport {
  /** Expression for the `imports` array, for example `LoggerModule.forRoot({ ... })`. */
  moduleExpression: string;
  /** Other names the expression uses, for example a schema from a generated file. */
  extraImports?: PluginImport[];
}

/** The `pnest` block of a plugin's package.json. */
export interface PluginManifest {
  name: string;
  version: string;
  description: string;
  providers: {
    name: string;
    description: string;
    isDefault?: boolean;
  }[];
}

/** A plugin found in the registry, with where to install it from. */
export interface AvailablePlugin extends PluginManifest {
  /** npm package name, for example `@pnest/plugin-logger`. */
  packageName: string;
  /** Directory of the plugin's package in the local registry. Without it, the plugin installs from npm. */
  localPath?: string;
}

/** An entry in a project's pnest.json. */
export interface InstalledPlugin {
  name: string;
  version: string;
  provider: string;
  packageName: string;
  /** What was passed to `npm install`, for example `file:.pnest/plugins/pnest-plugin-logger-0.1.0.tgz`. */
  source: string;
}

export interface PNestConfig {
  plugins: InstalledPlugin[];
}

export interface ListPluginsOptions {
  installed?: boolean;
}

export interface AddPluginOptions {
  provider: string;
  /** Set by --skip-module: print the AppModule code instead of editing the file. */
  skipModule?: boolean;
}
