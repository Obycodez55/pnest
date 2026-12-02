import * as path from "path";
import fs from 'fs-extra';
import execa from "execa";
import {
    AvailablePlugin,
    InstalledPlugin,
    PluginContext,
    PluginManifest,
    PNestConfig,
    PNestPlugin,
} from "./plugin.interface";
import { NestUtils } from '../nest/nest.utils';
import { addPluginToModule, ModuleWiringError, removePluginFromModule } from './module-wiring.utils';
import { PLUGINS_DIR } from '../../utils/paths.utils';
import { errorMessage } from '../../utils/error.utils';

const CONFIG_FILE = 'pnest.json';

/** Where `plugin add` puts packed plugin tarballs, relative to the project. */
export const VENDORED_PLUGINS_DIR = path.join('.pnest', 'plugins');

/** What happened to the project's root module. */
export type ModuleUpdate =
    | { status: 'updated'; file: string }
    | { status: 'unchanged'; file: string }
    /** Not edited; `reason` says why, and the user adds the code by hand. */
    | { status: 'manual'; reason: string };

export interface InstallResult {
    plugin: InstalledPlugin;
    /** Code to add to the AppModule by hand when `moduleUpdate` is manual. */
    moduleImport: string;
    moduleUpdate: ModuleUpdate;
    /** Packages added to the project's package.json for the plugin's files. */
    addedDependencies: string[];
    /** Starter files written, and ones left alone because they already existed. */
    files: { created: string[]; skipped: string[] };
    /** Things the user should fix, such as a git-ignored plugin tarball. */
    warnings: string[];
}

export interface RemoveResult {
    moduleUpdate: ModuleUpdate;
    /** Starter files from the plugin that are still in the project (they may have been edited). */
    keptFiles: string[];
}

export interface InstallOptions {
    /** Edit the root module (default true). */
    updateModule?: boolean;
}

export class PluginUtils {
    /**
     * Get all plugins in the local registry (`packages/plugins`). A plugin is a
     * directory whose package.json has a `pnest` manifest block.
     */
    static async getAvailablePlugins(registryDir: string = PLUGINS_DIR): Promise<AvailablePlugin[]> {
        if (!await fs.pathExists(registryDir)) {
            return [];
        }

        const plugins: AvailablePlugin[] = [];
        for (const dir of await fs.readdir(registryDir)) {
            const packageJsonPath = path.join(registryDir, dir, 'package.json');
            if (!await fs.pathExists(packageJsonPath)) continue;

            const packageJson = await fs.readJSON(packageJsonPath);
            const manifest = packageJson.pnest as PluginManifest | undefined;
            if (!manifest) continue;

            plugins.push({
                ...manifest,
                name: manifest.name || dir,
                packageName: packageJson.name,
                localPath: path.join(registryDir, dir),
            });
        }
        return plugins;
    }

    /**
     * Get plugins installed in a project, from its pnest.json.
     */
    static async getInstalledPlugins(cwd: string = process.cwd()): Promise<InstalledPlugin[]> {
        return (await PluginUtils.readConfig(cwd)).plugins;
    }

    /**
     * Install a plugin into a project: npm-install its package, run its setup,
     * and record it in pnest.json.
     *
     * Plugins from the local registry are packed into the project's
     * `.pnest/plugins/` and installed from that tarball, so the project keeps
     * working on other machines. Others are installed from npm.
     */
    static async installPlugin(
        plugin: AvailablePlugin,
        provider: string,
        cwd: string = process.cwd(),
        options: InstallOptions = {},
    ): Promise<InstallResult> {
        if (!await NestUtils.isNestProject(cwd)) {
            throw new Error('Not a NestJS project. Please run this command in a NestJS project directory.');
        }

        const config = await PluginUtils.readConfig(cwd);
        if (config.plugins.some(p => p.name === plugin.name)) {
            throw new Error(`Plugin "${plugin.name}" is already installed.`);
        }

        const source = plugin.localPath
            ? await PluginUtils.packLocalPlugin(plugin.localPath, cwd)
            : plugin.packageName;
        await PluginUtils.npm(['install', source], cwd);
        const warnings: string[] = [];
        if (source.startsWith('file:') && await PluginUtils.isGitIgnored(source.slice('file:'.length), cwd)) {
            warnings.push(
                `${source.slice('file:'.length)} is ignored by git, so the project won't install elsewhere. ` +
                `Add "!.pnest/plugins/*.tgz" to .gitignore.`,
            );
        }

        const context = await PluginUtils.getProjectContext(cwd);
        const instance = PluginUtils.loadProjectPlugin(plugin.packageName, cwd);
        await instance.setup(provider, context);
        const addedDependencies = await PluginUtils.installProjectDependencies(instance, provider, context);
        const files = await PluginUtils.writeProjectFiles(instance, provider, context);

        const installed: InstalledPlugin = {
            name: plugin.name,
            version: plugin.version,
            provider,
            packageName: plugin.packageName,
            source,
        };
        config.plugins.push(installed);
        await PluginUtils.writeConfig(cwd, config);

        const moduleUpdate = options.updateModule === false
            ? { status: 'manual' as const, reason: 'you passed --skip-module' }
            : await PluginUtils.updateRootModule(instance, provider, cwd, 'add');

        return {
            plugin: installed,
            moduleImport: instance.getModuleImport(provider, context),
            moduleUpdate,
            addedDependencies,
            files,
            warnings,
        };
    }

    /**
     * Remove a plugin from a project: run its cleanup, npm-uninstall it, delete
     * its vendored tarball, and drop it from pnest.json.
     */
    static async removePlugin(pluginName: string, cwd: string = process.cwd()): Promise<RemoveResult> {
        const config = await PluginUtils.readConfig(cwd);
        const index = config.plugins.findIndex(p => p.name === pluginName);
        if (index === -1) {
            throw new Error(`Plugin "${pluginName}" is not installed.`);
        }
        const installed = config.plugins[index];
        const packageName = installed.packageName || `@pnest/plugin-${pluginName}`;

        // Load the plugin while it's still installed, to clean up and unwire it.
        let moduleUpdate: ModuleUpdate = { status: 'manual', reason: `${packageName} could not be loaded` };
        let instance: PNestPlugin | undefined;
        try {
            instance = PluginUtils.loadProjectPlugin(packageName, cwd);
            await instance.cleanup();
        } catch (error) {
            console.warn(`Warning: could not run cleanup for ${packageName}: ${errorMessage(error)}`);
        }
        const keptFiles: string[] = [];
        if (instance) {
            moduleUpdate = await PluginUtils.updateRootModule(instance, installed.provider, cwd, 'remove');
            const context = await PluginUtils.getProjectContext(cwd);
            for (const file of instance.getProjectFiles?.(installed.provider, context) ?? []) {
                if (await fs.pathExists(path.resolve(cwd, file.path))) keptFiles.push(file.path);
            }
        }

        await PluginUtils.npm(['uninstall', packageName], cwd);

        if (installed.source?.startsWith('file:')) {
            const tarball = path.resolve(cwd, installed.source.slice('file:'.length));
            const vendoredDir = path.resolve(cwd, VENDORED_PLUGINS_DIR);
            if (path.dirname(tarball) === vendoredDir) {
                await fs.remove(tarball);
                await PluginUtils.removeIfEmpty(vendoredDir);
                await PluginUtils.removeIfEmpty(path.dirname(vendoredDir));
            }
        }

        config.plugins.splice(index, 1);
        await PluginUtils.writeConfig(cwd, config);
        return { moduleUpdate, keptFiles };
    }

    /**
     * Add the plugin to (or remove it from) the project's root module. Never
     * throws: anything it can't do safely comes back as a manual step.
     */
    static async updateRootModule(
        plugin: PNestPlugin,
        provider: string,
        cwd: string,
        action: 'add' | 'remove',
    ): Promise<ModuleUpdate> {
        if (typeof plugin.getModuleConfig !== 'function') {
            return { status: 'manual', reason: 'this plugin does not describe its module' };
        }
        const context = await PluginUtils.getProjectContext(cwd);
        const file = await PluginUtils.findRootModule(cwd);
        if (!file) {
            return { status: 'manual', reason: 'no app.module.ts was found' };
        }
        const relative = path.relative(cwd, file);
        try {
            const source = await fs.readFile(file, 'utf8');
            const config = plugin.getModuleConfig(provider, context);
            const result = action === 'add'
                ? addPluginToModule(source, config, file)
                : removePluginFromModule(source, config, file);
            if (!result.changed) {
                return { status: 'unchanged', file: relative };
            }
            await fs.writeFile(file, result.source);
            return { status: 'updated', file: relative };
        } catch (error) {
            const reason = error instanceof ModuleWiringError ? `${relative}: ${errorMessage(error)}` : errorMessage(error);
            return { status: 'manual', reason };
        }
    }

    /** `<sourceRoot>/app.module.ts`, with sourceRoot from nest-cli.json (default `src`). */
    static async findRootModule(cwd: string): Promise<string | undefined> {
        const { sourceRoot } = await PluginUtils.getProjectContext(cwd);
        const file = path.join(cwd, sourceRoot, 'app.module.ts');
        return await fs.pathExists(file) ? file : undefined;
    }

    /** What a plugin needs to know about the project: root, source folder, module system. */
    static async getProjectContext(cwd: string): Promise<PluginContext> {
        let sourceRoot = 'src';
        const nestCliPath = path.join(cwd, 'nest-cli.json');
        if (await fs.pathExists(nestCliPath)) {
            try {
                sourceRoot = (await fs.readJson(nestCliPath)).sourceRoot || sourceRoot;
            } catch {
                // Keep the default when nest-cli.json isn't plain JSON.
            }
        }
        let moduleType: PluginContext['moduleType'] = 'cjs';
        try {
            if ((await fs.readJson(path.join(cwd, 'package.json'))).type === 'module') {
                moduleType = 'esm';
            }
        } catch {
            // No readable package.json: assume CommonJS.
        }
        return { projectDir: cwd, sourceRoot: sourceRoot.replace(/\\/g, '/').replace(/\/+$/, ''), moduleType };
    }

    /**
     * npm-install the packages the plugin's files need, skipping any the
     * project already lists. Returns the names that were added.
     */
    static async installProjectDependencies(plugin: PNestPlugin, provider: string, context: PluginContext): Promise<string[]> {
        const wanted = plugin.getProjectDependencies?.(provider, context) ?? {};
        const packageJson = await fs.readJson(path.join(context.projectDir, 'package.json'));
        const listed = { ...packageJson.dependencies, ...packageJson.devDependencies };
        const missing = Object.entries(wanted).filter(([name]) => !(name in listed));
        if (missing.length > 0) {
            await PluginUtils.npm(['install', ...missing.map(([name, range]) => `${name}@${range}`)], context.projectDir);
        }
        return missing.map(([name]) => name);
    }

    /**
     * Write the plugin's starter files. Existing files are never overwritten,
     * and paths that would land outside the project are refused.
     */
    static async writeProjectFiles(
        plugin: PNestPlugin,
        provider: string,
        context: PluginContext,
    ): Promise<{ created: string[]; skipped: string[] }> {
        const created: string[] = [];
        const skipped: string[] = [];
        const root = path.resolve(context.projectDir);
        for (const file of plugin.getProjectFiles?.(provider, context) ?? []) {
            const target = path.resolve(root, file.path);
            if (!target.startsWith(root + path.sep)) {
                throw new Error(`${plugin.name} tried to write outside the project: ${file.path}`);
            }
            if (await fs.pathExists(target)) {
                skipped.push(file.path);
                continue;
            }
            await fs.outputFile(target, file.content);
            created.push(file.path);
        }
        return { created, skipped };
    }

    /**
     * Pack a local plugin package into `<cwd>/.pnest/plugins/` (its prepack
     * script builds it first) and return the npm install spec for the tarball.
     */
    static async packLocalPlugin(pluginDir: string, cwd: string): Promise<string> {
        const destination = path.join(cwd, VENDORED_PLUGINS_DIR);
        await fs.ensureDir(destination);

        const stdout = await PluginUtils.npm(
            ['pack', pluginDir, '--pack-destination', destination, '--loglevel=warn'], cwd, true,
        );
        // npm pack prints the tarball's file name as its last line of output.
        const filename = stdout.trim().split(/\r?\n/).pop()?.trim();
        if (!filename || !await fs.pathExists(path.join(destination, filename))) {
            throw new Error(`npm pack did not produce a tarball for ${pluginDir}.`);
        }
        return `file:${path.posix.join('.pnest', 'plugins', filename)}`;
    }

    /**
     * Load a plugin from the project's node_modules (not pnest's own) and
     * return an instance of its default export.
     */
    static loadProjectPlugin(packageName: string, cwd: string): PNestPlugin {
        let entry: string;
        try {
            entry = PluginUtils.resolvePluginEntry(packageName, cwd);
        } catch {
            throw new Error(`${packageName} is not installed in this project.`);
        }

        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const pluginModule = require(entry);
        const PluginClass = pluginModule.default ?? pluginModule;
        const instance = typeof PluginClass === 'function' ? new PluginClass() : PluginClass;
        if (typeof instance?.setup !== 'function' || typeof instance?.getModuleImport !== 'function') {
            throw new Error(`${packageName} does not export a PNest plugin.`);
        }
        return instance as PNestPlugin;
    }

    /**
     * The file that exports the plugin class: `pnest.entry` from the plugin's
     * package.json when set, so the installer can load without the runtime
     * code (and its peer dependencies); otherwise the package's main entry.
     */
    static resolvePluginEntry(packageName: string, cwd: string): string {
        const main = require.resolve(packageName, { paths: [cwd] });
        let packageJsonPath: string | undefined;
        try {
            packageJsonPath = require.resolve(`${packageName}/package.json`, { paths: [cwd] });
        } catch {
            return main;
        }
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const entry: unknown = require(packageJsonPath).pnest?.entry;
        return typeof entry === 'string' ? path.resolve(path.dirname(packageJsonPath), entry) : main;
    }

    static async readConfig(cwd: string): Promise<PNestConfig> {
        const configPath = path.join(cwd, CONFIG_FILE);
        if (!await fs.pathExists(configPath)) {
            return { plugins: [] };
        }
        const config = await fs.readJson(configPath);
        return { ...config, plugins: config.plugins || [] };
    }

    static async writeConfig(cwd: string, config: PNestConfig): Promise<void> {
        await fs.writeJson(path.join(cwd, CONFIG_FILE), config, { spaces: 2 });
    }

    /**
     * Run npm in `cwd`. Output goes to the terminal unless `capture` is set,
     * in which case stdout is returned.
     */
    static async npm(args: string[], cwd: string, capture = false): Promise<string> {
        const result = await execa('npm', args, {
            cwd,
            stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
        });
        return result.stdout ?? '';
    }

    /** True when `file` is in a git repository and git ignores it. */
    static async isGitIgnored(file: string, cwd: string): Promise<boolean> {
        // Exit code 0: ignored; 1: not ignored; 128: not a repository (or no git).
        const result = await execa('git', ['check-ignore', '--quiet', file], { cwd, reject: false });
        return result.exitCode === 0;
    }

    private static async removeIfEmpty(dir: string): Promise<void> {
        if (await fs.pathExists(dir) && (await fs.readdir(dir)).length === 0) {
            await fs.remove(dir);
        }
    }
}
