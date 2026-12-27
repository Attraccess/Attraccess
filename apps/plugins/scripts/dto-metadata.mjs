// esbuild plugin: gives Nest the DTO classes of route handler parameters, which esbuild itself cannot emit (it
// ignores `emitDecoratorMetadata`). Without them the host's global ValidationPipe sees no class for `@Body() body: Dto`
// and passes the request on unvalidated.
//
// Only that is added: `design:paramtypes` for handlers with a `@Body()`, `@Query()` or `@Param()` parameter, holding the
// class of each parameter whose type is one and a hole for every other (without any entry, Nest warns at boot that the
// handler has no decorator metadata). Deliberately nothing else:
//   - no `design:type` on DTO properties: the host validates with `enableImplicitConversion`, which would use it to
//     turn "false" into true or 123 into "123" instead of refusing them;
//   - no primitive parameter types: the host would convert path and query values before the route's own pipe;
//   - no constructor types: constructor injection keeps its explicit `@Inject(...)`.
// The TypeScript checker tells a class from an interface or type alias, so an import of a type is never referenced at
// runtime.
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { relative, resolve } from 'node:path';
import ts from 'typescript';

const ROUTE_PARAMETER_DECORATORS = ['Body', 'Query', 'Param'];
const NAMES_A_ROUTE_PARAMETER = new RegExp(`\\b(${ROUTE_PARAMETER_DECORATORS.join('|')})\\b`);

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

/** A build error that points to the source. */
class SourceError extends Error {
  constructor(node, message) {
    super(message);
    const sourceFile = node.getSourceFile();
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
    this.location = {
      file: relative(process.cwd(), sourceFile.fileName),
      line: line + 1,
      column: character,
      length: node.getWidth(),
      lineText: sourceFile.text.split(/\r?\n/, line + 1)[line],
    };
  }
}

class UnresolvedType extends SourceError {
  constructor(name) {
    super(name, `cannot resolve the type ${name.getText()}, so it is unknown whether it is a DTO class`);
  }
}

/** The `@Body()`, `@Query()` or `@Param()` call of a parameter, also when it is imported under another name. */
function routeDecorator(checker, parameter) {
  return (ts.getDecorators(parameter) ?? [])
    .map(({ expression }) => expression)
    .find((call) => {
      if (!ts.isCallExpression(call)) return false;
      if (ts.isPropertyAccessExpression(call.expression)) {
        return ROUTE_PARAMETER_DECORATORS.includes(call.expression.name.text);
      }
      if (!ts.isIdentifier(call.expression)) return false;
      const imported = checker.getSymbolAtLocation(call.expression)?.declarations?.find(ts.isImportSpecifier);
      return ROUTE_PARAMETER_DECORATORS.includes((imported?.propertyName ?? call.expression).text);
    });
}

const isNullish = (node) =>
  node.kind === ts.SyntaxKind.UndefinedKeyword ||
  (ts.isLiteralTypeNode(node) && node.literal.kind === ts.SyntaxKind.NullKeyword);

/** Whether a name is imported from Node itself, whose types the program does not hold. */
function isFromNode(symbol) {
  const statement = ts.findAncestor(symbol.declarations?.[0], ts.isImportDeclaration);
  return Boolean(statement) && isBuiltin(statement.moduleSpecifier.text);
}

/** `import type` (on the clause or the specifier) is erased, so the class behind it does not exist at runtime. */
function isTypeOnlyImport(declaration) {
  for (let node = declaration; node && !ts.isSourceFile(node); node = node.parent) {
    if ((ts.isImportSpecifier(node) || ts.isImportClause(node)) && node.isTypeOnly) return true;
  }
  return false;
}

/** The symbol before the first dot: the one the file itself declares or imports. */
function localSymbol(checker, name) {
  let first = name;
  while (ts.isQualifiedName(first)) first = first.left;
  return checker.getSymbolAtLocation(first);
}

/** The symbol a type name stands for, or undefined for one of Node or a global one, which the program does not hold. */
function resolveSymbol(checker, name) {
  let symbol = checker.getSymbolAtLocation(ts.isQualifiedName(name) ? name.right : name);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  if (symbol?.declarations?.length) return symbol;
  const local = localSymbol(checker, name);
  if (local && local.flags & ts.SymbolFlags.Alias && !isFromNode(local)) throw new UnresolvedType(name);
  return undefined;
}

const isClass = (symbol) => Boolean(symbol && symbol.flags & ts.SymbolFlags.Class);

/** Whether a DTO class is part of a type, such as `Dto[]`, `Partial<Dto>`, `Dto & Other` or an alias of one of them. */
function containsClass(checker, typeNode, seen = new Set()) {
  const contains = (node) => containsClass(checker, node, seen);
  if (ts.isTypeReferenceNode(typeNode)) {
    const symbol = resolveSymbol(checker, typeNode.typeName);
    if (isClass(symbol)) return true;
    const alias = symbol?.declarations.find(ts.isTypeAliasDeclaration);
    if (alias && !seen.has(alias) && !alias.getSourceFile().fileName.includes('/node_modules/')) {
      seen.add(alias);
      if (contains(alias.type)) return true;
    }
    return (typeNode.typeArguments ?? []).some(contains);
  }
  if (ts.isImportTypeNode(typeNode)) return isClass(typeNode.qualifier && resolveSymbol(checker, typeNode.qualifier));
  const isWrapper =
    ts.isArrayTypeNode(typeNode) ||
    ts.isTupleTypeNode(typeNode) ||
    ts.isUnionTypeNode(typeNode) ||
    ts.isIntersectionTypeNode(typeNode) ||
    ts.isParenthesizedTypeNode(typeNode) ||
    // Not `keyof Dto`: that is a name, not a DTO.
    (ts.isTypeOperatorNode(typeNode) && typeNode.operator === ts.SyntaxKind.ReadonlyKeyword);
  return isWrapper && Boolean(ts.forEachChild(typeNode, (child) => ts.isTypeNode(child) && contains(child)));
}

/**
 * The runtime expression of the DTO class a parameter takes, or null when its type has none (interface, keyword).
 * A type that has one but cannot be validated fails the build, unless the parameter brings its own pipe.
 */
function classReference(checker, typeNode, hasOwnPipe) {
  if (ts.isParenthesizedTypeNode(typeNode)) return classReference(checker, typeNode.type, hasOwnPipe);
  if (ts.isUnionTypeNode(typeNode)) {
    const members = typeNode.types.filter((member) => !isNullish(member));
    if (members.length === 1) return classReference(checker, members[0], hasOwnPipe);
  }
  if (ts.isTypeReferenceNode(typeNode) && isClass(resolveSymbol(checker, typeNode.typeName))) {
    const name = typeNode.typeName.getText();
    if (!localSymbol(checker, typeNode.typeName)?.declarations?.some(isTypeOnlyImport)) return name;
    if (hasOwnPipe) return null;
    throw new SourceError(typeNode, `${name} is a DTO class, so import it without "type" to have it validated`);
  }
  if (!hasOwnPipe && containsClass(checker, typeNode)) {
    throw new SourceError(
      typeNode,
      `${typeNode.getText()} contains a DTO class but would not be validated; use one class, or a pipe for this ` +
        'parameter such as ParseArrayPipe for a list',
    );
  }
  return null;
}

/** Source with a `design:paramtypes` decorator in front of each handler with route parameters; same line numbers. */
function addDtoMetadata(checker, sourceFile) {
  const insertions = [];
  const visit = (node) => {
    if (ts.isMethodDeclaration(node) && ts.isClassLike(node.parent)) {
      let takesRouteParameter = false;
      const properties = node.parameters.flatMap((parameter, index) => {
        const decorator = routeDecorator(checker, parameter);
        if (!decorator) return [];
        takesRouteParameter = true;
        if (!parameter.type) return [];
        const hasOwnPipe = decorator.arguments.some((argument) => !ts.isStringLiteralLike(argument));
        const reference = classReference(checker, parameter.type, hasOwnPipe);
        // A getter, because the class may be declared further down or be part of an import cycle.
        return reference ? [`${index}: { enumerable: true, get: () => ${reference} }`] : [];
      });
      // Also without a class: Nest warns about every handler with a @Body(), @Query() or @Param() parameter that has no
      // `design:paramtypes` at all, so primitives get an array with holes, which converts and validates nothing.
      if (takesRouteParameter) {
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
        program ??= createProgram(
          entries.map((entry) => realpathSync(entry)),
          tsconfig,
          followsPackages,
        );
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
        if (path.includes('/node_modules/') || !NAMES_A_ROUTE_PARAMETER.test(await readFile(path, 'utf8'))) {
          return undefined;
        }
        try {
          const contents = annotate(path);
          return contents === null ? undefined : { contents, loader: path.endsWith('x') ? 'tsx' : 'ts' };
        } catch (error) {
          if (!(error instanceof SourceError)) throw error;
          return { errors: [{ text: error.message, location: error.location }] };
        }
      });
    },
  };
}
