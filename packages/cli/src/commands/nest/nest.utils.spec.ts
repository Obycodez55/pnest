import os from 'os';
import path from 'path';
import fs from 'fs-extra';
import { NestUtils } from './nest.utils';

describe('NestUtils.resolveNestBinary', () => {
    let tmp: string;

    beforeEach(async () => {
        tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'pnest-nest-'));
    });
    afterEach(async () => {
        await fs.remove(tmp);
    });

    it("prefers the project's own @nestjs/cli", async () => {
        const projectBin = path.join(tmp, 'node_modules', '@nestjs', 'cli', 'bin', 'nest.js');
        await fs.outputFile(projectBin, '');
        await fs.outputJson(path.join(tmp, 'node_modules', '@nestjs', 'cli', 'package.json'), { name: '@nestjs/cli' });

        const nest = NestUtils.resolveNestBinary(tmp);

        expect(nest.source).toBe('project');
        expect(nest.file).toBe(process.execPath);
        expect(await fs.realpath(nest.prefixArgs[0])).toBe(await fs.realpath(projectBin));
    });

    it('falls back to the @nestjs/cli bundled with pnest outside a Nest project', () => {
        const nest = NestUtils.resolveNestBinary(tmp);

        expect(nest.source).toBe('bundled');
        expect(nest.prefixArgs[0]).toMatch(/@nestjs[\\/]cli[\\/]bin[\\/]nest\.js$/);
    });
});
