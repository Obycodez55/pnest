import chalk from 'chalk';
import { PluginUtils } from './plugin.utils';
import { AddPluginOptions, ListPluginsOptions } from './plugin.interface';
import { logger } from '../../utils/logger';
import inquirer from 'inquirer';
import { errorMessage } from '../../utils/error.utils';

export class PluginHandlers {
    constructor() { }

    async listPlugins(options: ListPluginsOptions) {
        if (options.installed) {
            const installedPlugins = await PluginUtils.getInstalledPlugins();
            if (installedPlugins.length === 0) {
                logger.info("No plugins installed in this project.");
                return;
            }
            logger.section("Installed plugins:");
            installedPlugins.forEach(plugin => {
                logger.listItem(`${chalk.cyan(plugin.name)} (${plugin.version}, ${plugin.provider})`);
            });
        } else {
            const availablePlugins = await PluginUtils.getAvailablePlugins();
            if (availablePlugins.length === 0) {
                logger.info("No plugins available.");
                return;
            }
            logger.section("Available plugins:");
            availablePlugins.forEach(plugin => {
                const providers = plugin.providers.map(p => p.name).join(', ');
                logger.listItem(
                    `${chalk.cyan(plugin.name)} (${plugin.version}): ${plugin.description}. Providers: ${providers}`,
                );
            });
        }
    }


    async addPlugin(pluginName: string, options: AddPluginOptions) {
        try {
            const availablePlugins = await PluginUtils.getAvailablePlugins();
            const pluginToInstall = availablePlugins.find(p => p.name === pluginName);

            if (!pluginToInstall) {
                const names = availablePlugins.map(p => p.name).join(', ') || 'none';
                logger.error(`Plugin "${pluginName}" not found. Available plugins: ${names}.`);
                process.exitCode = 1;
                return;
            }

            const providerNames = pluginToInstall.providers.map(p => p.name);
            let provider = options.provider;

            if (provider && !providerNames.includes(provider)) {
                logger.error(`Plugin "${pluginName}" has no provider "${provider}". Choose one of: ${providerNames.join(', ')}.`);
                process.exitCode = 1;
                return;
            }

            // If provider not specified, prompt user if multiple providers exist
            if (!provider && pluginToInstall.providers.length > 1) {
                const response = await inquirer.prompt([{
                    type: 'list',
                    name: 'provider',
                    message: 'Select a provider:',
                    default: pluginToInstall.providers.find(p => p.isDefault)?.name,
                    choices: pluginToInstall.providers.map(p => ({
                        name: `${p.name} - ${p.description}`,
                        value: p.name,
                        short: p.name
                    }))
                }]);
                provider = response.provider;
            } else if (!provider && pluginToInstall.providers.length > 0) {
                // Use default provider if only one exists
                provider = pluginToInstall.providers[0].name;
            } else if (!provider) {
                logger.error(`No providers available for plugin "${pluginName}".`);
                process.exitCode = 1;
                return;
            }

            const { moduleImport, moduleUpdate, addedDependencies, files, warnings } = await PluginUtils.installPlugin(
                pluginToInstall, provider, process.cwd(), { updateModule: !options.skipModule },
            );
            logger.success(`Plugin "${pluginName}" with provider "${provider}" installed.`);
            if (addedDependencies.length > 0) {
                logger.success(`Added ${addedDependencies.join(', ')} to package.json.`);
            }
            files.created.forEach(file => logger.success(`Created ${file}.`));
            files.skipped.forEach(file => logger.info(`Kept your existing ${file}.`));
            warnings.forEach(warning => logger.warn(warning));
            if (moduleUpdate.status === 'updated') {
                logger.success(`Added it to ${moduleUpdate.file}.`);
            } else if (moduleUpdate.status === 'unchanged') {
                logger.info(`${moduleUpdate.file} already imports it.`);
            } else {
                logger.info(`Didn't edit your AppModule (${moduleUpdate.reason}).`);
                logger.section('Add it to your AppModule:');
                console.log(moduleImport.trim());
            }
        } catch (error) {
            logger.error(`Failed to install plugin: ${errorMessage(error)}`);
            process.exitCode = 1;
        }
    }

    async removePlugin(pluginName: string) {
        try {
            const { moduleUpdate, keptFiles } = await PluginUtils.removePlugin(pluginName);
            logger.success(`Plugin "${pluginName}" removed.`);
            if (keptFiles.length > 0) {
                logger.info(`Left ${keptFiles.join(', ')} in place, since you may have edited them. Delete them if you don't need them.`);
            }
            if (moduleUpdate.status === 'updated') {
                logger.success(`Removed it from ${moduleUpdate.file}.`);
            } else if (moduleUpdate.status === 'manual') {
                logger.info(`Didn't edit your AppModule (${moduleUpdate.reason}). Remove its import there yourself.`);
            }
        } catch (error) {
            logger.error(`Failed to remove plugin: ${errorMessage(error)}`);
            process.exitCode = 1;
        }
    }
}
