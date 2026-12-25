// esbuild plugin: gives Nest the DTO classes of route handler parameters, which esbuild itself cannot emit (it
// ignores `emitDecoratorMetadata`). Without them the host's global ValidationPipe sees no class for `@Body() body: Dto`
// and passes the request on unvalidated.
//
// Only that is added: `design:paramtypes` for handlers with a `@Body()`, `@Query()` or `@Param()` parameter whose type
// is a class. Deliberately nothing else:
//   - no `design:type` on DTO properties: the host validates with `enableImplicitConversion`, which would use it to
//     turn "false" into true or 123 into "123" instead of refusing them;
//   - no primitive parameter types: the host would convert path and query values before the route's own pipe;
//   - no constructor types: constructor injection keeps its explicit `@Inject(...)`.
// The TypeScript checker tells a class from an interface or type alias, so an import of a type is never referenced at
// runtime.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import ts from 'typescript';

const ROUTE_PARAMETER_DECORATORS = new Set(['Body', 'Query', 'Param']);
const USES_A_ROUTE_PARAMETER = /@(Body|Query|Param)\s*\(/;

function createProgram(entries, tsconfig, followPackages) {
  let options = {};
  if (tsconfig) {
    const host = {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
      },
    };
    options = ts.getParsedCommandLineOfConfigFile(tsconfig, {}, host).options;
  }
  // Only symbols are looked up, never types checked, so no lib files and no ambient types are needed.
  options = {
    ...options,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    experimentalDecorators: true,
    noEmit: true,
    noLib: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  // Parsing the declarations of every imported package costs most of the build, and DTO classes live next to their
  // controller. So only relative imports are followed, until a handler's type turns out to come from somewhere else.
  if (!followPackages) {
    host.resolveModuleNameLiterals = (literals, containingFile) =>
      literals.map(({ text }) =>
        text.startsWith('.')
          ? ts.resolveModuleName(text, containingFile, options, host)
          : { resolvedModule: undefined },
      );
  }
  return ts.createProgram(entries, options, host);
}

class UnresolvedType extends Error {}

function isRouteParameter(parameter) {
  return (ts.getDecorators(parameter) ?? []).some(
    ({ expression }) =>
      ts.isCallExpression(expression) &&
      ts.isIdentifier(expression.expression) &&
      ROUTE_PARAMETER_DECORATORS.has(expression.expression.text),
  );
}

const isNullish = (node) =>
  node.kind === ts.SyntaxKind.UndefinedKeyword ||
  (ts.isLiteralTypeNode(node) && node.literal.kind === ts.SyntaxKind.NullKeyword);

/** `import type` (on the clause or the specifier) is erased, so the class behind it does not exist at runtime. */
function isTypeOnlyImport(declaration) {
  for (let node = declaration; node && !ts.isSourceFile(node); node = node.parent) {
    if ((ts.isImportSpecifier(node) || ts.isImportClause(node)) && node.isTypeOnly) return true;
  }
  return false;
}

/** The runtime expression of the class a type names, or null when it names none (interface, type alias, keyword). */
function classReference(checker, sourceFile, typeNode, fail) {
  if (ts.isParenthesizedTypeNode(typeNode)) return classReference(checker, sourceFile, typeNode.type, fail);
  if (ts.isUnionTypeNode(typeNode)) {
    const members = typeNode.types.filter((member) => !isNullish(member));
    const references = members.map((member) => classReference(checker, sourceFile, member, fail));
    if (members.length === 1) return references[0];
    if (references.some(Boolean)) fail(typeNode, 'a union with a DTO class cannot be validated; use one class');
    return null;
  }
  if (!ts.isTypeReferenceNode(typeNode)) return null;

  const name = typeNode.typeName;
  let symbol = checker.getSymbolAtLocation(ts.isQualifiedName(name) ? name.right : name);
  const unresolved = () =>
    new UnresolvedType(`${sourceFile.fileName}: cannot resolve the type ${name.getText(sourceFile)}`);
  if (!symbol) {
    if (ts.isQualifiedName(name)) throw unresolved();
    return null;
  }
  let first = name;
  while (ts.isQualifiedName(first)) first = first.left;
  const local = checker.getSymbolAtLocation(first);
  if (symbol.flags & ts.SymbolFlags.Alias) {
    symbol = checker.getAliasedSymbol(symbol);
    if (!symbol.declarations?.length) throw unresolved();
  }
  if (!(symbol.flags & ts.SymbolFlags.Class)) return null;
  if (local?.declarations?.some(isTypeOnlyImport)) {
    fail(typeNode, `${name.getText(sourceFile)} is a DTO class, so import it without "type" to have it validated`);
  }
  return name.getText(sourceFile);
}

/** Source with a `design:paramtypes` decorator in front of each handler that takes a DTO class; same line numbers. */
function addDtoMetadata(checker, sourceFile) {
  const fail = (node, message) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    throw new Error(`${sourceFile.fileName}:${line + 1}: ${message}`);
  };
  const insertions = [];
  const visit = (node) => {
    if (ts.isMethodDeclaration(node) && ts.isClassLike(node.parent)) {
      const properties = node.parameters.flatMap((parameter, index) => {
        if (!parameter.type || !isRouteParameter(parameter)) return [];
        const reference = classReference(checker, sourceFile, parameter.type, fail);
        // A getter, because the class may be declared further down or be part of an import cycle.
        return reference ? [`${index}: { enumerable: true, get: () => ${reference} }`] : [];
      });
      if (properties.length > 0) {
        const types = `Object.defineProperties(new Array(${node.parameters.length}), { ${properties.join(', ')} })`;
        insertions.push({
          position: node.getStart(sourceFile),
          text: `@Reflect.metadata('design:paramtypes', ${types}) `,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  let contents = sourceFile.text;
  for (const { position, text } of insertions.reverse()) {
    contents = contents.slice(0, position) + text + contents.slice(position);
  }
  return insertions.length > 0 ? contents : null;
}

export function dtoMetadataPlugin({ entries, tsconfig }) {
  return {
    name: 'dto-metadata',
    setup(build) {
      let program;
      let followsPackages = false;
      const annotate = (path) => {
        program ??= createProgram(entries, tsconfig, followsPackages);
        const sourceFile = program.getSourceFile(resolve(path));
        if (sourceFile) {
          try {
            return addDtoMetadata(program.getTypeChecker(), sourceFile);
          } catch (error) {
            if (!(error instanceof UnresolvedType) || followsPackages) throw error;
          }
        } else if (followsPackages) {
          throw new Error(`${path}: not reachable for the TypeScript program, so its DTO classes cannot be resolved`);
        }
        followsPackages = true;
        program = undefined;
        return annotate(path);
      };
      build.onLoad({ filter: /\.[cm]?tsx?$/ }, async ({ path }) => {
        if (path.includes('/node_modules/') || !USES_A_ROUTE_PARAMETER.test(await readFile(path, 'utf8'))) {
          return undefined;
        }
        const contents = annotate(path);
        return contents === null ? undefined : { contents, loader: path.endsWith('x') ? 'tsx' : 'ts' };
      });
    },
  };
}
