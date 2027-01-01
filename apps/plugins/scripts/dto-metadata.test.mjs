// Builds a fixture plugin with the real backend script and asks it over HTTP, through Nest with the global pipe options
// of the host's main.bootstrap.ts.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const script = new URL('./esbuild-backend.mjs', import.meta.url).pathname;
const root = new URL('../../../', import.meta.url).pathname;

const PIPE_OPTIONS = { whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } };

/** A directory with the files, inside the repo, so packages resolve; outside node_modules, which the build skips. */
async function fixture(files) {
  await mkdir(join(root, 'dist'), { recursive: true });
  const directory = await mkdtemp(join(root, 'dist', 'dto-metadata-'));
  for (const [name, content] of Object.entries(files)) await writeFile(join(directory, name), content);
  return directory;
}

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
    import * as nest from '@nestjs/common';
    import { Body as Payload, ParseArrayPipe } from '@nestjs/common';
    import * as aliasedPackage from '#aliased';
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
      @Post('package-namespace') @HttpCode(200) packageNamespace(@Body() body: aliasedPackage.AliasedDto) { return body; }
      @Post('renamed-decorator') @HttpCode(200) renamedDecorator(@Payload() body: FlagDto) { return body; }
      @Post('namespaced-decorator') @HttpCode(200) namespacedDecorator(@nest.Body() body: FlagDto) { return body; }
      @Post('list') @HttpCode(200) list(@Body(new ParseArrayPipe({ items: FlagDto })) body: FlagDto[]) { return body; }
      @Post('global') @HttpCode(200) global(@Body() body: NodeJS.Dict<string>) { return body; }
      @Get('params/:flag') params(@Param() params: FlagDto) { return params; }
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
    let controller;
    let url;
    const warnings = [];

    before(async () => {
      directory = await fixture(FILES);
      const args = ['--entry', 'plugin.ts', '--outfile', 'dist/index.js'];
      if (tsconfig) args.push('--tsconfig', 'tsconfig.json');
      await run(process.execPath, [script, ...args], { cwd: directory });

      const { Module, ValidationPipe } = require('@nestjs/common');
      const { NestFactory } = require('@nestjs/core');
      const { FixtureController } = require(join(directory, 'dist', 'index.js'));
      controller = FixtureController;
      class FixtureModule {}
      Module({ controllers: [FixtureController] })(FixtureModule);
      app = await NestFactory.create(FixtureModule, {
        logger: { log() {}, error() {}, debug() {}, verbose() {}, warn: (message) => warnings.push(String(message)) },
      });
      app.useGlobalPipes(new ValidationPipe(PIPE_OPTIONS));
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

    for (const path of [
      'required',
      'optional',
      'nullable',
      'later',
      'aliased',
      'package-namespace',
      'renamed-decorator',
      'namespaced-decorator',
    ]) {
      test(`validates the DTO body of /${path} without converting`, async () => {
        assert.deepEqual(await post(path, { flag: false, extra: 1 }), { status: 200, body: { flag: false } });
        assert.equal((await post(path, { flag: 'false' })).status, 400);
        assert.equal((await post(path, { flag: true, name: 123 })).status, 400);
      });
    }

    test('leaves Nest nothing to warn about, also for handlers with primitive parameters only', async () => {
      assert.deepEqual(warnings, []);
      // A handler of nothing but @Query() primitives, which Nest would warn about without any `design:paramtypes`.
      const types = Reflect.getMetadata('design:paramtypes', controller.prototype, 'query');
      assert.equal(types.length, 2);
      assert.deepEqual(Object.keys(types), []);
    });

    test('leaves a body typed as an interface alone', async () => {
      assert.deepEqual(await post('interface', { anything: '1' }), { status: 200, body: { anything: '1' } });
    });

    test('converts no query values', async () => {
      assert.deepEqual(await get('query?value=a&value=b&count=0x10'), { value: ['a', 'b'], count: '0x10' });
      assert.deepEqual(await get('query?value=&count='), { value: '', count: '' });
    });

    test('leaves a list to its own pipe', async () => {
      assert.deepEqual(await post('list', [{ flag: true }]), { status: 200, body: [{ flag: true }] });
    });

    test('validates a @Query() and a @Param() DTO class', async () => {
      assert.equal((await fetch(`${url}/search?flag=true`)).status, 400);
      assert.equal((await fetch(`${url}/params/true`)).status, 400);
    });
  });
}

// A DTO class that cannot be validated must not pass for one that is.
describe('a build that would leave a DTO unvalidated', () => {
  const build = async (parameter, { imports = `import { FlagDto } from './dto';`, tsconfig } = {}) => {
    const directory = await fixture({
      ...FILES,
      'plugin.ts': `import { Body, Controller, ParseArrayPipe, Post } from '@nestjs/common';
${imports}
type Alias = FlagDto;
@Controller()
export class FixtureController {
  @Post()
  handler(
    ${parameter},
  ) { return [ParseArrayPipe, body]; }
}`,
      ...(tsconfig && { 'tsconfig.json': JSON.stringify(tsconfig) }),
    });
    try {
      const args = ['--entry', 'plugin.ts', '--outfile', 'dist/index.js'];
      if (tsconfig) args.push('--tsconfig', 'tsconfig.json');
      await run(process.execPath, [script, ...args], { cwd: directory });
      return await readFile(join(directory, 'dist', 'index.js'), 'utf8');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  };
  const failsWith = (message) => (error) => {
    assert.ok(error.stderr.includes(message), error.stderr);
    assert.match(error.stderr, /plugin\.ts:8:\d+/);
    return true;
  };

  for (const type of [
    'FlagDto | string',
    'FlagDto[]',
    'Array<FlagDto>',
    'Partial<FlagDto>',
    'FlagDto & { a: 1 }',
    'Alias',
    'readonly FlagDto[]',
    `import('./dto').FlagDto`,
  ]) {
    test(`fails for ${type} and names the line`, async () => {
      await assert.rejects(build(`@Body() body: ${type}`), failsWith(`${type} contains a DTO class`));
    });
  }

  test('fails for a DTO class imported as a type', async () => {
    const imports = `import type { FlagDto } from './dto';`;
    await assert.rejects(build('@Body() body: FlagDto', { imports }), failsWith('import it without "type"'));
  });

  test('leaves types alone that are no DTO', async () => {
    const imports = `import { FlagDto } from './dto';\nimport type { ParsedUrlQuery } from 'node:querystring';`;
    const parameters =
      '@Body() body: ParsedUrlQuery, @Body("key") key: keyof FlagDto, @Body("flag") flag: FlagDto["flag"]';
    // The handler still gets its (empty) `design:paramtypes`, but no class in it.
    assert.doesNotMatch(await build(parameters, { imports }), /enumerable: true, get: \(\) =>/);
  });

  test('looks a DTO class up through the paths of --tsconfig', async () => {
    const bundle = await build('@Body() body: FlagDto', {
      imports: `import { FlagDto } from '@fixture/dto';`,
      tsconfig: { compilerOptions: { experimentalDecorators: true, paths: { '@fixture/dto': ['./dto.ts'] } } },
    });
    assert.match(bundle, /design:paramtypes/);
  });
});

test('the pipe options here are those of the host', async () => {
  const source = await readFile(join(root, 'apps/api/src/main.bootstrap.ts'), 'utf8');
  const options = /new ValidationPipe\((\{.*?\})\s*,?\s*\)/s.exec(source)?.[1];
  // Also update apps/plugins/scripts/built-plugin.test-utils.ts when this fails.
  assert.deepEqual(new Function(`return ${options}`)(), PIPE_OPTIONS);
});
