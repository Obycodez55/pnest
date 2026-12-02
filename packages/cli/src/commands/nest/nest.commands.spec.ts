import { Command } from 'commander';
import { NestCommand } from './nest.commands';
import { NestHandlers } from './nest.handlers';

type Call = { command: string; args: readonly string[] };

/** Parse `argv` through the real passthrough wiring and record what reaches the Nest CLI. */
async function forwarded(...argv: string[]): Promise<Call[]> {
    const calls: Call[] = [];
    const handler = new NestHandlers(async (command, args) => {
        calls.push({ command, args });
        return 0;
    });
    const program = new Command().name('pnest').exitOverride();
    program.command('plugin').command('list').action(() => undefined);
    new NestCommand(program, handler).register();
    await program.parseAsync(['node', 'pnest', ...argv]);
    // Unknown commands are forwarded from an event listener, which parseAsync
    // doesn't await; let it run.
    await new Promise(resolve => setImmediate(resolve));
    return calls;
}

describe('Nest passthrough', () => {
    const originalExitCode = process.exitCode;
    let stderr: jest.SpyInstance;

    beforeEach(() => {
        stderr = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });
    afterEach(() => {
        stderr.mockRestore();
        process.exitCode = originalExitCode;
    });

    it.each([
        [['new', 'app'], 'new', ['app']],
        [['new', 'app', '--skip-git', '-p', 'npm'], 'new', ['app', '--skip-git', '-p', 'npm']],
        [['generate', 'module', 'users'], 'generate', ['module', 'users']],
        [['generate', 'service', 'users', '--flat', '--no-spec'], 'generate', ['service', 'users', '--flat', '--no-spec']],
        [['build'], 'build', []],
        [['build', '--webpack'], 'build', ['--webpack']],
        [['start', '--watch'], 'start', ['--watch']],
        [['start', '--debug', '--watch'], 'start', ['--debug', '--watch']],
        [['add', '@nestjs/swagger'], 'add', ['@nestjs/swagger']],
        [['info'], 'info', []],
    ])('pnest %j runs nest %s %j', async (argv, command, args) => {
        expect(await forwarded(...argv)).toEqual([{ command, args }]);
    });

    it.each([
        [['g', 'controller', 'cats'], 'generate', ['controller', 'cats']],
        [['n', 'app'], 'new', ['app']],
        [['i'], 'info', []],
    ])('expands the alias in pnest %j to nest %s', async (argv, command, args) => {
        expect(await forwarded(...argv)).toEqual([{ command, args }]);
    });

    it('keeps a leading -- so arguments reach the app', async () => {
        expect(await forwarded('start', '--', '--port', '3000')).toEqual([
            { command: 'start', args: ['--', '--port', '3000'] },
        ]);
    });

    it('passes an argument containing spaces as one argument', async () => {
        expect(await forwarded('generate', 'service', 'my users')).toEqual([
            { command: 'generate', args: ['service', 'my users'] },
        ]);
    });

    it('forwards --help and --version to the Nest CLI instead of answering itself', async () => {
        expect(await forwarded('generate', '--help')).toEqual([{ command: 'generate', args: ['--help'] }]);
        expect(await forwarded('start', '--version')).toEqual([{ command: 'start', args: ['--version'] }]);
    });

    it('forwards `pnest help generate` as nest generate --help', async () => {
        expect(await forwarded('help', 'generate')).toEqual([{ command: 'generate', args: ['--help'] }]);
    });

    it('forwards commands pnest does not know to the Nest CLI', async () => {
        expect(await forwarded('update', '--force')).toEqual([{ command: 'update', args: ['--force'] }]);
    });

    it('leaves pnest commands alone', async () => {
        expect(await forwarded('plugin', 'list')).toEqual([]);
    });

    it('exits with the Nest CLI exit code', async () => {
        const handler = new NestHandlers(async () => 3);
        await handler.handlePassthroughCommand('build', []);
        expect(process.exitCode).toBe(3);
    });
});
