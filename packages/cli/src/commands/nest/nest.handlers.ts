import { Command } from 'commander';
import { NestUtils } from './nest.utils';

export class NestHandlers {
    constructor() { }

    /**
     * Forward a passthrough command to the NestJS CLI.
     * Commander calls actions with (declared args, options, command); the
     * `[options...]` argument collects everything after the command name.
     */
    async handlePasssthroughCommand(args: string[], _options: Record<string, unknown>, command: Command): Promise<void> {
        return NestUtils.executeNestCommand([command.name(), ...args]);
    }
}
