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

    describe('updateRootModule', () => {
        const STARTER_MODULE = [
            "import { Module } from '@nestjs/common';",
            '',
            '@Module({',
            '  imports: [],',
            '})',
            'export class AppModule {}',
            '',
        ].join('\n');
        const plugin = {
            name: 'fake', version: '1.0.0', description: '', dependencies: {}, providers: ['alpha'],
            setup: async () => undefined,
            cleanup: async () => undefined,
            getModuleImport: () => 'snippet',
            getModuleConfig: (provider: string) => ({
                importName: 'FakeModule',
                importFrom: '@pnest/plugin-fake',
                moduleExpression: `FakeModule.forRoot('${provider}')`,
            }),
        };

        it('adds the plugin to src/app.module.ts once, then removes it', async () => {
            const file = path.join(tmp, 'src', 'app.module.ts');
            await fs.outputFile(file, STARTER_MODULE);

            expect(await PluginUtils.updateRootModule(plugin, 'alpha', tmp, 'add'))
                .toEqual({ status: 'updated', file: path.join('src', 'app.module.ts') });
            expect(await fs.readFile(file, 'utf8')).toContain("imports: [FakeModule.forRoot('alpha')],");
            expect(await fs.readFile(file, 'utf8')).toContain("import { FakeModule } from '@pnest/plugin-fake';");

            expect((await PluginUtils.updateRootModule(plugin, 'alpha', tmp, 'add')).status).toBe('unchanged');

            expect((await PluginUtils.updateRootModule(plugin, 'alpha', tmp, 'remove')).status).toBe('updated');
            expect(await fs.readFile(file, 'utf8')).toBe(STARTER_MODULE);
        });

        it("uses nest-cli.json's sourceRoot", async () => {
            await fs.outputJson(path.join(tmp, 'nest-cli.json'), { sourceRoot: 'apps/api/src' });
            await fs.outputFile(path.join(tmp, 'apps', 'api', 'src', 'app.module.ts'), STARTER_MODULE);

            expect(await PluginUtils.updateRootModule(plugin, 'alpha', tmp, 'add'))
                .toEqual({ status: 'updated', file: path.join('apps', 'api', 'src', 'app.module.ts') });
        });

        it('falls back to manual steps instead of failing', async () => {
            expect(await PluginUtils.updateRootModule(plugin, 'alpha', tmp, 'add'))
                .toEqual({ status: 'manual', reason: 'no app.module.ts was found' });

            await fs.outputFile(path.join(tmp, 'src', 'app.module.ts'), '@Module({ imports: shared })\nexport class AppModule {}\n');
            expect(await PluginUtils.updateRootModule(plugin, 'alpha', tmp, 'add')).toEqual({
                status: 'manual',
                reason: `${path.join('src', 'app.module.ts')}: the @Module \`imports\` value is not an array literal`,
            });

            const { getModuleConfig, ...withoutConfig } = plugin;
            expect((await PluginUtils.updateRootModule(withoutConfig, 'alpha', tmp, 'add')).status).toBe('manual');
        });
    });

    describe('project steps', () => {
        it('reads the module type and sourceRoot', async () => {
            await fs.outputJson(path.join(tmp, 'package.json'), { type: 'module' });
            await fs.outputJson(path.join(tmp, 'nest-cli.json'), { sourceRoot: 'apps/api/src/' });

            expect(await PluginUtils.getProjectContext(tmp))
                .toEqual({ projectDir: tmp, sourceRoot: 'apps/api/src', moduleType: 'esm' });

            await fs.outputJson(path.join(tmp, 'package.json'), {});
            expect((await PluginUtils.getProjectContext(tmp)).moduleType).toBe('cjs');
        });

        it('writes new files, keeps existing ones and refuses paths outside the project', async () => {
            await fs.outputFile(path.join(tmp, '.env.example'), 'MINE=1\n');
            const plugin = {
                name: 'fake',
                getProjectFiles: () => [
                    { path: 'src/config/env.schema.ts', content: 'schema' },
                    { path: '.env.example', content: 'theirs' },
                ],
            } as any;
            const context = { projectDir: tmp, sourceRoot: 'src', moduleType: 'cjs' as const };

            expect(await PluginUtils.writeProjectFiles(plugin, 'alpha', context))
                .toEqual({ created: ['src/config/env.schema.ts'], skipped: ['.env.example'] });
            expect(await fs.readFile(path.join(tmp, '.env.example'), 'utf8')).toBe('MINE=1\n');

            const escaping = { name: 'fake', getProjectFiles: () => [{ path: '../outside.ts', content: '' }] } as any;
            await expect(PluginUtils.writeProjectFiles(escaping, 'alpha', context)).rejects.toThrow('outside the project');
        });

        it("loads the plugin's pnest.entry instead of its main file", async () => {
            const dir = path.join(tmp, 'node_modules', '@pnest', 'plugin-split');
            await fs.outputJson(path.join(dir, 'package.json'), {
                name: '@pnest/plugin-split', main: 'runtime.js', pnest: { entry: 'installer.js' },
            });
            // The runtime entry needs a package the project doesn't have yet.
            await fs.outputFile(path.join(dir, 'runtime.js'), "require('not-installed-yet');");
            await fs.outputFile(path.join(dir, 'installer.js'), FAKE_PLUGIN_SOURCE);

            expect(PluginUtils.loadProjectPlugin('@pnest/plugin-split', tmp).name).toBe('fake');
        });
    });
});
