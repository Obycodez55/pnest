#!/usr/bin/env node
import { program } from 'commander';
import { CLI_VERSION } from './constants/commands.constants';
import { registerCommands } from './register';

// Setup CLI program
program
  .name('pnest')
  .description('Extended NestJS CLI with plugin management')
  .version(CLI_VERSION);

// Registers plugin and template commands, the Nest passthrough commands, and
// forwarding of unknown commands to the Nest CLI.
registerCommands(program);

program.parseAsync(process.argv);
