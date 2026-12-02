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

/** A plugin entry as recorded in the project's pnest.json */
export interface InstalledPlugin {
  name: string;
  provider: string;
  version: string;
}

export interface ListPluginsOptions {
  installed?: boolean;
}

export interface AddPluginOptions {
  provider: string;
}
