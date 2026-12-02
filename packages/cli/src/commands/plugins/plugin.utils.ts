import * as path from "path";
import fs from 'fs-extra';
import execa from "execa";
import {
    AvailablePlugin,
    InstalledPlugin,
    PluginManifest,
    PNestConfig,
    PNestPlugin,
} from "./plugin.interface";
import { NestUtils } from '../nest/nest.utils';
import { PLUGINS_DIR } from '../../utils/paths.utils';

const CONFIG_FILE = 'pnest.json';

/** Where `plugin add` puts packed plugin tarballs, relative to the project. */
export const VENDORED_PLUGINS_DIR = path.join('.pnest', 'plugins');

export interface InstallResult {
    plugin: InstalledPlugin;
    /** Code the user adds to their AppModule. */
    moduleImport: string;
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
    static async installPlugin(plugin: AvailablePlugin, provider: string, cwd: string = process.cwd()): Promise<InstallResult> {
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

        const instance = PluginUtils.loadProjectPlugin(plugin.packageName, cwd);
        await instance.setup(provider);

        const installed: InstalledPlugin = {
            name: plugin.name,
            version: plugin.version,
            provider,
            packageName: plugin.packageName,
            source,
        };
        config.plugins.push(installed);
        await PluginUtils.writeConfig(cwd, config);

        return { plugin: installed, moduleImport: instance.getModuleImport(provider) };
    }

    /**
     * Remove a plugin from a project: run its cleanup, npm-uninstall it, delete
     * its vendored tarball, and drop it from pnest.json.
     */
    static async removePlugin(pluginName: string, cwd: string = process.cwd()): Promise<void> {
        const config = await PluginUtils.readConfig(cwd);
        const index = config.plugins.findIndex(p => p.name === pluginName);
        if (index === -1) {
            throw new Error(`Plugin "${pluginName}" is not installed.`);
        }
        const installed = config.plugins[index];
        const packageName = installed.packageName || `@pnest/plugin-${pluginName}`;

        try {
            await PluginUtils.loadProjectPlugin(packageName, cwd).cleanup();
        } catch (error) {
            console.warn(`Warning: could not run cleanup for ${packageName}: ${error.message}`);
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
            entry = require.resolve(packageName, { paths: [cwd] });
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

    private static async removeIfEmpty(dir: string): Promise<void> {
        if (await fs.pathExists(dir) && (await fs.readdir(dir)).length === 0) {
            await fs.remove(dir);
        }
    }
}
