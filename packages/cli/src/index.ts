#!/usr/bin/env node
import { program } from 'commander';
import chalk from 'chalk';
import { CLI_VERSION } from './constants/commands.constants';
import { registerCommands } from './register';
import { NestUtils } from './commands/nest/nest.utils';

// Setup CLI program
program
  .name('pnest')
  .description('Extended NestJS CLI with plugin management')
  .version(CLI_VERSION);

registerCommands(program);

// Handle unknown commands by passing to NestJS CLI
program.on('command:*', () => {
  const nestArgs = process.argv.slice(2);
  console.log(chalk.blue(`Forwarding command to NestJS CLI: ${nestArgs.join(' ')}`));
  void NestUtils.executeNestCommand(nestArgs);
});

program.parse(process.argv);
