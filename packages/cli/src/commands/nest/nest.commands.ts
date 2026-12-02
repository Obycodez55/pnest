import { Command } from "commander";
import chalk from "chalk";
import { NestHandlers } from "./nest.handlers";
import { NEST_COMMANDS } from "../../constants/commands.constants";

/**
 * Return the arguments typed after the command name, exactly as given.
 *
 * Commander's parsed `args` drop a leading `--` (as in `pnest start -- --port 3000`),
 * so read the root program's raw argv instead. pnest's own options (--version,
 * --help) are positional and exit before a command runs, so the command name is
 * the first user argument. When it isn't (as in `pnest help generate`, where
 * commander adds `--help`), fall back to commander's parsed args.
 */
export function argsAfterCommand(cmd: Command, names: readonly string[]): string[] {
    let root = cmd;
    while (root.parent) {
        root = root.parent;
    }
    // `rawArgs` is set by parse() but missing from commander 9's typings.
    const rawArgs: string[] = (root as unknown as { rawArgs?: string[] }).rawArgs ?? [];
    const userArgs = rawArgs.slice(2);
    return names.includes(userArgs[0]) ? userArgs.slice(1) : [...cmd.args];
}

export class NestCommand {

    constructor(private readonly program: Command, private readonly nestHandler: NestHandlers) {}

    register() {
        // Parse pnest's own options (--version, --help) only before the command
        // name, so `pnest start --help` reaches the Nest CLI.
        this.program.enablePositionalOptions();

        NEST_COMMANDS.forEach(({ name, alias }) => {
            const names = alias ? [name, alias] : [name];
            const command = this.program
                .command(name)
                .description(`Run 'nest ${name}' (arguments are passed through unchanged)`)
                .argument('[args...]')
                .helpOption(false)
                .allowUnknownOption()
                .action((...actionArgs) => {
                    // Commander passes the Command itself as the last argument.
                    const cmd = actionArgs[actionArgs.length - 1] as Command;
                    return this.nestHandler.handlePassthroughCommand(name, argsAfterCommand(cmd, names));
                });
            if (alias) {
                command.alias(alias);
            }
        });

        // Anything pnest doesn't know (for example a newer Nest command) goes to
        // the Nest CLI, which reports it if it doesn't know it either.
        this.program.on('command:*', (operands: string[]) => {
            const command = operands[0];
            const args = argsAfterCommand(this.program, [command]);
            console.error(chalk.dim(`pnest: forwarding '${command}' to the Nest CLI`));
            return this.nestHandler.handlePassthroughCommand(command, args);
        });
    }
}
