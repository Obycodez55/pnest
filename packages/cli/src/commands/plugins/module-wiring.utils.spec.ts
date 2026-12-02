import { addPluginToModule, ModuleWiringError, removePluginFromModule } from './module-wiring.utils';
import { PluginModuleConfig } from './plugin.interface';

const logger: PluginModuleConfig = {
    importName: 'LoggerModule',
    importFrom: '@pnest/plugin-logger',
    moduleExpression: `LoggerModule.forRoot({
  provider: 'winston',
  isGlobal: true,
})`,
};

const lines = (...rows: string[]) => rows.join('\n') + '\n';

describe('addPluginToModule', () => {
    it('fills an empty imports array (the Nest starter)', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            "import { AppController } from './app.controller';",
            '',
            '@Module({',
            '  imports: [],',
            '  controllers: [AppController],',
            '})',
            'export class AppModule {}',
        );

        expect(addPluginToModule(source, logger).source).toBe(lines(
            "import { Module } from '@nestjs/common';",
            "import { AppController } from './app.controller';",
            "import { LoggerModule } from '@pnest/plugin-logger';",
            '',
            '@Module({',
            '  imports: [',
            '    LoggerModule.forRoot({',
            "      provider: 'winston',",
            '      isGlobal: true,',
            '    }),',
            '  ],',
            '  controllers: [AppController],',
            '})',
            'export class AppModule {}',
        ));
    });

    it('appends after existing modules', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            "import { UsersModule } from './users/users.module';",
            '',
            '@Module({',
            '  imports: [',
            '    UsersModule',
            '  ],',
            '})',
            'export class AppModule {}',
        );

        expect(addPluginToModule(source, logger).source).toContain(lines(
            '  imports: [',
            '    UsersModule,',
            '    LoggerModule.forRoot({',
            "      provider: 'winston',",
            '      isGlobal: true,',
            '    })',
            '  ],',
        ));
    });

    it('keeps a trailing comma style', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            '@Module({',
            '  imports: [',
            '    UsersModule,',
            '  ],',
            '})',
            'export class AppModule {}',
        );

        expect(addPluginToModule(source, logger).source).toContain(lines(
            '    UsersModule,',
            '    LoggerModule.forRoot({',
            "      provider: 'winston',",
            '      isGlobal: true,',
            '    }),',
            '  ],',
        ));
    });

    it('appends inline to a one-line array', () => {
        const simple = { ...logger, moduleExpression: 'LoggerModule' };
        const source = lines(
            "import { Module } from '@nestjs/common';",
            '@Module({ imports: [UsersModule], providers: [] })',
            'export class AppModule {}',
        );

        expect(addPluginToModule(source, simple).source)
            .toContain('@Module({ imports: [UsersModule, LoggerModule], providers: [] })');
    });

    it('spreads a one-line array over several lines for a multi-line entry', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            '@Module({',
            '  imports: [UsersModule, CatsModule],',
            '})',
            'export class AppModule {}',
        );

        expect(addPluginToModule(source, logger).source).toContain(lines(
            '  imports: [',
            '    UsersModule,',
            '    CatsModule,',
            '    LoggerModule.forRoot({',
            "      provider: 'winston',",
            '      isGlobal: true,',
            '    }),',
            '  ],',
        ));
    });

    it('adds an imports property when there is none', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            '@Module({',
            '  controllers: [AppController],',
            '})',
            'export class AppModule {}',
        );

        expect(addPluginToModule(source, logger).source).toContain(lines(
            '@Module({',
            '  imports: [',
            '    LoggerModule.forRoot({',
            "      provider: 'winston',",
            '      isGlobal: true,',
            '    }),',
            '  ],',
            '  controllers: [AppController],',
            '})',
        ));
    });

    it('fills an empty @Module({})', () => {
        const source = lines("import { Module } from '@nestjs/common';", '@Module({})', 'export class AppModule {}');

        expect(addPluginToModule(source, { ...logger, moduleExpression: 'LoggerModule' }).source).toBe(lines(
            "import { Module } from '@nestjs/common';",
            "import { LoggerModule } from '@pnest/plugin-logger';",
            '@Module({',
            '  imports: [',
            '    LoggerModule,',
            '  ],',
            '})',
            'export class AppModule {}',
        ));
    });

    it('adds the name to an existing import from the same package', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            "import { LoggerService } from '@pnest/plugin-logger';",
            '@Module({ imports: [] })',
            'export class AppModule {}',
        );

        expect(addPluginToModule(source, logger).source)
            .toContain("import { LoggerService, LoggerModule } from '@pnest/plugin-logger';");
    });

    it('changes nothing when the plugin is already wired', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            "import { LoggerModule } from '@pnest/plugin-logger';",
            '@Module({',
            "  imports: [LoggerModule.forRoot({ provider: 'pino' })],",
            '})',
            'export class AppModule {}',
        );

        expect(addPluginToModule(source, logger)).toEqual({ source, changed: false });
    });

    it('refuses a module whose imports is not an array literal', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            'const modules = [];',
            '@Module({ imports: modules })',
            'export class AppModule {}',
        );

        expect(() => addPluginToModule(source, logger)).toThrow(ModuleWiringError);
    });

    it('refuses a file without a @Module class', () => {
        expect(() => addPluginToModule('export const x = 1;\n', logger)).toThrow(ModuleWiringError);
    });
});

describe('removePluginFromModule', () => {
    it('reverses addPluginToModule on the Nest starter', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            "import { AppController } from './app.controller';",
            '',
            '@Module({',
            '  imports: [],',
            '  controllers: [AppController],',
            '})',
            'export class AppModule {}',
        );
        const added = addPluginToModule(source, logger).source;

        expect(removePluginFromModule(added, logger).source).toBe(source);
    });

    it('keeps the other modules', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            "import { LoggerModule } from '@pnest/plugin-logger';",
            '@Module({',
            '  imports: [',
            '    UsersModule,',
            "    LoggerModule.forRoot({ provider: 'pino' }),",
            '    CatsModule,',
            '  ],',
            '})',
            'export class AppModule {}',
        );

        expect(removePluginFromModule(source, logger).source).toBe(lines(
            "import { Module } from '@nestjs/common';",
            '@Module({',
            '  imports: [',
            '    UsersModule,',
            '    CatsModule,',
            '  ],',
            '})',
            'export class AppModule {}',
        ));
    });

    it('keeps the import when the name is still used elsewhere', () => {
        const source = lines(
            "import { Module } from '@nestjs/common';",
            "import { LoggerModule, LoggerService } from '@pnest/plugin-logger';",
            '@Module({ imports: [UsersModule, LoggerModule.forRoot({})], exports: [LoggerModule] })',
            'export class AppModule {}',
        );

        const result = removePluginFromModule(source, logger).source;

        expect(result).toContain('imports: [UsersModule]');
        expect(result).toContain("import { LoggerModule, LoggerService } from '@pnest/plugin-logger';");
    });

    it('changes nothing when the plugin is not wired', () => {
        const source = lines("import { Module } from '@nestjs/common';", '@Module({ imports: [] })', 'export class AppModule {}');

        expect(removePluginFromModule(source, logger)).toEqual({ source, changed: false });
    });
});
