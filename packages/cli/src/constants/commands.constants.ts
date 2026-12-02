export const CLI_VERSION = '0.1.0';

export interface NestCommandDefinition {
  name: string;
  alias?: string;
}

/**
 * Nest CLI commands that pnest forwards unchanged.
 * Aliases match the ones the Nest CLI itself registers.
 */
export const NEST_COMMANDS: NestCommandDefinition[] = [
  { name: 'new', alias: 'n' },
  { name: 'build' },
  { name: 'start' },
  { name: 'generate', alias: 'g' },
  { name: 'add' },
  { name: 'info', alias: 'i' },
];
