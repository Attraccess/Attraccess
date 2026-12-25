// Builds a fixture plugin with the real backend script and asks it over HTTP, through Nest with the global pipe options
// of the host's main.bootstrap.ts.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const script = new URL('./esbuild-backend.mjs', import.meta.url).pathname;
const root = new URL('../../../', import.meta.url).pathname;

const FILES = {
  'types.ts': `
    export interface Clock { now(): number }
    export type Status = 'open' | 'closed';
  `,
  'dto.ts': `
    import { IsBoolean, IsOptional, IsString } from 'class-validator';
    export class FlagDto {
      @IsBoolean() flag!: boolean;
      @IsOptional() @IsString() name?: string;
    }
  `,
  // A DTO that is not imported by a relative path, which the build only looks up when it has to.
  'package.json': `{ "name": "dto-fixture", "imports": { "#aliased": "./aliased.ts" } }`,
  'aliased.ts': `
    import { FlagDto } from './dto';
    export class AliasedDto extends FlagDto {}
  `,
  'controller.ts': `
    import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
    import { AliasedDto } from '#aliased';
    import { FlagDto } from './dto';
    import { Clock, Status } from './types';

    @Controller()
    export class FixtureController {
      @Post('required') @HttpCode(200) required(@Body() body: FlagDto) { return body; }
      @Post('optional') @HttpCode(200) optional(@Param('x') x: string, @Body() body: FlagDto | undefined) { return body; }
      @Post('nullable') @HttpCode(200) nullable(@Body() body?: FlagDto | null) { return body; }
      @Post('interface') @HttpCode(200) untyped(@Body() body: Clock, @Query('status') status?: Status) { return body; }
      @Post('aliased') @HttpCode(200) aliased(@Body() body: AliasedDto) { return body; }
      @Post('later') @HttpCode(200) later(@Body() body: LaterDto) { return body; }
      @Get('query') query(@Query('value') value?: string, @Query('count') count?: number) {
        return { value: value ?? null, count: count ?? null };
      }
      @Get('search') search(@Query() query: FlagDto) { return query; }
    }

    export class LaterDto extends FlagDto {}
  `,
  'plugin.ts': `export { FixtureController } from './controller';`,
  'tsconfig.json': `{ "compilerOptions": { "experimentalDecorators": true } }`,
};

for (const tsconfig of [false, true]) {
  describe(`bundle built ${tsconfig ? 'with' : 'without'} --tsconfig`, () => {
    let directory;
    let app;
    let url;

    before(async () => {
      // Inside the repo, so packages resolve; outside node_modules, which the build leaves as it is.
      const cache = join(root, 'dist');
      await mkdir(cache, { recursive: true });
      directory = await mkdtemp(join(cache, 'dto-metadata-'));
      for (const [name, content] of Object.entries(FILES)) await writeFile(join(directory, name), content);
      const args = ['--entry', 'plugin.ts', '--outfile', 'dist/index.js'];
      if (tsconfig) args.push('--tsconfig', 'tsconfig.json');
      await run(process.execPath, [script, ...args], { cwd: directory });

      const { Module, ValidationPipe } = require('@nestjs/common');
      const { NestFactory } = require('@nestjs/core');
      const { FixtureController } = require(join(directory, 'dist', 'index.js'));
      class FixtureModule {}
      Module({ controllers: [FixtureController] })(FixtureModule);
      app = await NestFactory.create(FixtureModule, { logger: false });
      app.useGlobalPipes(
        new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }),
      );
      await app.listen(0, '127.0.0.1');
      url = await app.getUrl();
    });

    after(async () => {
      await app?.close();
      await rm(directory, { recursive: true, force: true });
    });

    const post = async (path, body) => {
      const response = await fetch(`${url}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
      });
      return { status: response.status, body: await response.json().catch(() => undefined) };
    };
    const get = async (path) => (await fetch(`${url}/${path}`)).json();

    for (const path of ['required', 'optional', 'nullable', 'later', 'aliased']) {
      test(`validates the DTO body of /${path} without converting`, async () => {
        assert.deepEqual(await post(path, { flag: false, extra: 1 }), { status: 200, body: { flag: false } });
        assert.equal((await post(path, { flag: 'false' })).status, 400);
        assert.equal((await post(path, { flag: true, name: 123 })).status, 400);
      });
    }

    test('leaves a body typed as an interface alone', async () => {
      assert.deepEqual(await post('interface', { anything: '1' }), { status: 200, body: { anything: '1' } });
    });

    test('converts no query values', async () => {
      assert.deepEqual(await get('query?value=a&value=b&count=0x10'), { value: ['a', 'b'], count: '0x10' });
      assert.deepEqual(await get('query?value=&count='), { value: '', count: '' });
    });

    test('validates a @Query() DTO class', async () => {
      assert.equal((await fetch(`${url}/search?flag=true`)).status, 400);
    });
  });
}
