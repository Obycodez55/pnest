export interface PNestPlugin {
  name: string;
  version: string;
  description: string;
  dependencies: Record<string, string>;
  devDependencies?: Record<string, string>;
  providers: string[];
  setup(provider: string, options?: any): Promise<void>;
  cleanup(): Promise<void>;
  getModuleImport(provider: string): string;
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
}
