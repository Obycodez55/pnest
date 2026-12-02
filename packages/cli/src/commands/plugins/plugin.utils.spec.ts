import os from 'os';
import path from 'path';
import fs from 'fs-extra';
import { PluginUtils } from './plugin.utils';
import { PLUGINS_DIR } from '../../utils/paths.utils';

const FAKE_PLUGIN_SOURCE = `
class FakePlugin {
    constructor() { this.name = 'fake'; this.calls = []; }
    async setup(provider) { this.calls.push(['setup', provider]); }
    async cleanup() {}
    getModuleImport(provider) { return 'FakeModule.forRoot({ provider: "' + provider + '" })'; }
}
module.exports = { __esModule: true, default: FakePlugin };
`;

async function writeFakePluginPackage(dir: string, name = '@pnest/plugin-fake'): Promise<void> {
    await fs.outputJson(path.join(dir, 'package.json'), {
        name,
        version: '1.2.3',
        main: 'index.js',
        pnest: {
            name: 'fake',
            version: '1.2.3',
            description: 'A fake plugin',
            providers: [{ name: 'alpha', description: 'Alpha', isDefault: true }],
        },
    });
    await fs.outputFile(path.join(dir, 'index.js'), FAKE_PLUGIN_SOURCE);
}

describe('PluginUtils', () => {
    let tmp: string;

    beforeEach(async () => {
        tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'pnest-plugin-')));
    });
    afterEach(async () => {
        await fs.remove(tmp);
    });

    describe('getAvailablePlugins', () => {
        it('reads the registry from packages/plugins in the monorepo', () => {
            expect(PLUGINS_DIR).toBe(path.resolve(__dirname, '../../../../plugins'));
            expect(fs.existsSync(path.join(PLUGINS_DIR, 'logger', 'package.json'))).toBe(true);
        });

        it('finds the logger plugin with its providers and package', async () => {
            const plugins = await PluginUtils.getAvailablePlugins();
            const logger = plugins.find(p => p.name === 'logger');

            expect(logger).toBeDefined();
            expect(logger.packageName).toBe('@pnest/plugin-logger');
            expect(logger.localPath).toBe(path.join(PLUGINS_DIR, 'logger'));
            expect(logger.providers.map(p => p.name)).toEqual(['winston', 'pino']);
        });

        it('skips directories without a pnest manifest', async () => {
            await writeFakePluginPackage(path.join(tmp, 'fake'));
            await fs.outputJson(path.join(tmp, 'not-a-plugin', 'package.json'), { name: 'x' });
            await fs.ensureDir(path.join(tmp, 'empty'));

            const plugins = await PluginUtils.getAvailablePlugins(tmp);

            expect(plugins.map(p => p.name)).toEqual(['fake']);
        });

        it('returns nothing when the registry is missing', async () => {
            expect(await PluginUtils.getAvailablePlugins(path.join(tmp, 'missing'))).toEqual([]);
        });
    });

    describe('loadProjectPlugin', () => {
        it("loads the plugin from the project's node_modules", async () => {
            await writeFakePluginPackage(path.join(tmp, 'node_modules', '@pnest', 'plugin-fake'));

            const plugin = PluginUtils.loadProjectPlugin('@pnest/plugin-fake', tmp);

            expect(plugin.name).toBe('fake');
            expect(plugin.getModuleImport('alpha')).toContain('"alpha"');
        });

        it("doesn't fall back to pnest's own node_modules", () => {
            // @pnest/plugin-logger is linked into the monorepo's node_modules,
            // but not into this project.
            expect(() => PluginUtils.loadProjectPlugin('@pnest/plugin-logger', tmp))
                .toThrow('@pnest/plugin-logger is not installed in this project.');
        });

        it('rejects a package that is not a plugin', async () => {
            const dir = path.join(tmp, 'node_modules', 'not-a-plugin');
            await fs.outputJson(path.join(dir, 'package.json'), { name: 'not-a-plugin', main: 'index.js' });
            await fs.outputFile(path.join(dir, 'index.js'), 'module.exports = { hello: 1 };');

            expect(() => PluginUtils.loadProjectPlugin('not-a-plugin', tmp))
                .toThrow('not-a-plugin does not export a PNest plugin.');
        });
    });

    describe('packLocalPlugin', () => {
        it("packs the plugin into the project's .pnest/plugins and returns a file: spec", async () => {
            const pluginDir = path.join(tmp, 'registry', 'fake');
            const projectDir = path.join(tmp, 'project');
            await writeFakePluginPackage(pluginDir);
            await fs.outputJson(path.join(projectDir, 'package.json'), { name: 'project' });

            const spec = await PluginUtils.packLocalPlugin(pluginDir, projectDir);

            expect(spec).toBe('file:.pnest/plugins/pnest-plugin-fake-1.2.3.tgz');
            expect(await fs.pathExists(path.join(projectDir, '.pnest', 'plugins', 'pnest-plugin-fake-1.2.3.tgz'))).toBe(true);
        }, 60_000);
    });

    describe('pnest.json', () => {
        it('reads an empty config when the project has none', async () => {
            expect(await PluginUtils.readConfig(tmp)).toEqual({ plugins: [] });
        });

        it('round-trips installed plugins', async () => {
            const config = {
                plugins: [{
                    name: 'fake',
                    version: '1.2.3',
                    provider: 'alpha',
                    packageName: '@pnest/plugin-fake',
                    source: 'file:.pnest/plugins/pnest-plugin-fake-1.2.3.tgz',
                }],
            };
            await PluginUtils.writeConfig(tmp, config);

            expect(await PluginUtils.getInstalledPlugins(tmp)).toEqual(config.plugins);
        });
    });
});
