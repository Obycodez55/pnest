import path from "path";
import fs from "fs-extra";
import execa from "execa";
import chalk from "chalk";

export class NestUtils {
    /**
     * Run the NestJS CLI with the given arguments, e.g. ['generate', 'module', 'users'].
     * Prefers the project's local `nest` binary, then a global one.
     */
    static async executeNestCommand(args: string[]): Promise<void> {
        try {
            let nestBin = path.resolve("node_modules", ".bin", "nest");
            if (!await fs.pathExists(nestBin)) {
                // Check for global installation of nestjs
                try {
                    await execa('which', ['nest']);
                    nestBin = 'nest';
                } catch (error) {
                    throw new Error('NestJS CLI not found. Please install it with "npm install -g @nestjs/cli"');
                }
            }

            // Inherit all stdio so Nest's prompts (e.g. `nest new`) and colours work.
            await execa(nestBin, args, { stdio: "inherit" });
        } catch (error) {
            // The Nest CLI already printed its own error; just pass its exit code on.
            if (typeof error.exitCode === "number") {
                process.exit(error.exitCode);
            }
            console.error(chalk.red(`Failed to execute NestJS command: ${error.message}`));
            process.exit(1);
        }
    }

    static async isNestProject(): Promise<boolean> {
        try {
            const packageJsonPath = path.resolve(process.cwd(), "package.json");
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
}