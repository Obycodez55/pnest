// packages/plugins/logger/src/index.ts
import type { PluginModuleConfig, PNestPlugin } from '@pnest/cli';

// Export all the components for direct usage
export * from './logger.module';
export * from './logger.service';
export * from './interfaces';
export * from './constants';
export * from './providers/winston';
export * from './providers/pino';

class LoggerPlugin implements PNestPlugin {
  name = 'logger';
  version = '0.1.0';
  description = 'Logging plugin for NestJS applications';

  dependencies = {
    '@nestjs/common': '^9.0.0'
  };

  providers = ['winston', 'pino'];

  async setup(provider: string, options?: any): Promise<void> {
    // Add provider-specific dependencies
    switch (provider) {
      case 'winston':
        this.dependencies['winston'] = '^3.8.2';
        break;
      case 'pino':
        this.dependencies['pino'] = '^8.7.0';
        this.dependencies['pino-pretty'] = '^9.1.0';
        break;
      default:
        throw new Error(`Unsupported provider: ${provider}`);
    }

    // Setup would install dependencies and configure the application
    console.log(`Setting up logger plugin with provider: ${provider}`);
  }

  async cleanup(): Promise<void> {
    console.log('Cleaning up logger plugin');
  }

  getModuleConfig(provider: string): PluginModuleConfig {
    switch (provider) {
      case 'winston':
        return {
          importName: 'LoggerModule',
          importFrom: '@pnest/plugin-logger',
          moduleExpression: `LoggerModule.forRoot({
  provider: 'winston',
  isGlobal: true,
  // Passed to winston.createLogger(). Setting \`transports\` replaces the
  // default console transport.
  providerOptions: {
    level: 'info',
  },
})`,
        };
      case 'pino':
        return {
          importName: 'LoggerModule',
          importFrom: '@pnest/plugin-logger',
          moduleExpression: `LoggerModule.forRoot({
  provider: 'pino',
  isGlobal: true,
  // Passed to pino(). The default transport is pino-pretty.
  providerOptions: {
    level: 'info',
  },
})`,
        };
      default:
        throw new Error(`Unsupported provider: ${provider}`);
    }
  }

  getModuleImport(provider: string): string {
    const { importName, importFrom, moduleExpression } = this.getModuleConfig(provider);
    return `import { ${importName} } from '${importFrom}';

// Add to the @Module imports array:
${moduleExpression}`;
  }
}

export default LoggerPlugin;