import chalk from 'chalk';
import { NestUtils } from './nest.utils';

export type NestRunner = (command: string, args: readonly string[]) => Promise<number>;

export class NestHandlers {
    constructor(private readonly runNest: NestRunner = (command, args) => NestUtils.runNestCommand(command, args)) { }

    /**
     * Forward a command to the Nest CLI and exit with its exit code.
     */
    async handlePassthroughCommand(command: string, args: readonly string[]): Promise<void> {
        try {
            process.exitCode = await this.runNest(command, args);
        } catch (error) {
            console.error(chalk.red(error.message));
            process.exitCode = 1;
        }
    }
}
