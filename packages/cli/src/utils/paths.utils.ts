import path from 'path';

/**
 * The monorepo's `packages/` directory. This file compiles to
 * `packages/cli/dist/utils/`, and runs from `packages/cli/src/utils/` under
 * ts-node and jest; both are three levels below `packages/`.
 */
export const PACKAGES_DIR = path.resolve(__dirname, '../../..');

/** Local plugin registry: one directory per plugin package. */
export const PLUGINS_DIR = path.join(PACKAGES_DIR, 'plugins');

/** Project templates: one directory per template. */
export const TEMPLATES_DIR = path.join(PACKAGES_DIR, 'templates');
