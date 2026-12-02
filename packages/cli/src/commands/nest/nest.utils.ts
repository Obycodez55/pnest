import path from "path";
import fs from "fs-extra";
import execa from "execa";

const NEST_BIN_MODULE = "@nestjs/cli/bin/nest.js";

export interface NestBinary {
    /** Executable to spawn. */
    file: string;
    /** Arguments that go before the Nest command (the script path when run through node). */
    prefixArgs: string[];
    /** Where the binary was found, for messages and tests. */
    source: "project" | "bundled" | "global";
}

export class NestUtils {
    /**
     * Find the Nest CLI to run. Prefers the project's own @nestjs/cli so its
     * version matches the project, then the copy bundled with pnest, then a
     * global `nest` on PATH.
     */
    static resolveNestBinary(cwd: string = process.cwd()): NestBinary {
        const projectBin = NestUtils.tryResolve(NEST_BIN_MODULE, [cwd]);
        if (projectBin) {
            return { file: process.execPath, prefixArgs: [projectBin], source: "project" };
        }

        const bundledBin = NestUtils.tryResolve(NEST_BIN_MODULE);
        if (bundledBin) {
            return { file: process.execPath, prefixArgs: [bundledBin], source: "bundled" };
        }

        return { file: "nest", prefixArgs: [], source: "global" };
    }

    /**
     * Run a Nest CLI command with the terminal attached, so prompts and colours
     * work. Arguments are passed as an array (no shell), so values with spaces
     * or quotes arrive intact. Resolves with the Nest CLI's exit code.
     */
    static async runNestCommand(command: string, args: readonly string[], cwd: string = process.cwd()): Promise<number> {
        const nest = NestUtils.resolveNestBinary(cwd);
        const result = await execa(nest.file, [...nest.prefixArgs, command, ...args], {
            cwd,
            stdio: "inherit",
            reject: false,
        });

        if (result.failed && result.exitCode === undefined && !result.signal) {
            // The process never started (for example, no global `nest`).
            throw new Error(
                `Could not run the Nest CLI (${nest.file}). Install it with "npm install -g @nestjs/cli".`
            );
        }
        if (typeof result.exitCode === "number") {
            return result.exitCode;
        }
        return result.signal ? 1 : 0;
    }

    static async isNestProject(cwd: string = process.cwd()): Promise<boolean> {
        try {
            const packageJsonPath = path.resolve(cwd, "package.json");
            if (await fs.pathExists(packageJsonPath)) {
                const packageJson = await fs.readJSON(packageJsonPath);
                // Check for NestJS dependencies
                const hasDependency = packageJson.dependencies &&
                    (packageJson.dependencies['@nestjs/core'] || packageJson.dependencies['@nestjs/common']);

                const hasDevDependency = packageJson.devDependencies &&
                    packageJson.devDependencies['@nestjs/cli'];

                return !!(hasDependency || hasDevDependency);
            }
            return false;
        } catch (error) {
            return false;
        }
    }

    private static tryResolve(request: string, paths?: string[]): string | undefined {
        try {
            return paths ? require.resolve(request, { paths }) : require.resolve(request);
        } catch {
            return undefined;
        }
    }
}
