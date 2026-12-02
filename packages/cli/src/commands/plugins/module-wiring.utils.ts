import ts from 'typescript';
import { PluginImport, PluginModuleConfig } from './plugin.interface';

/** Thrown when a root module has a shape pnest won't edit safely. */
export class ModuleWiringError extends Error { }

export interface WiringResult {
    source: string;
    changed: boolean;
}

interface TextEdit {
    start: number;
    end: number;
    text: string;
}

/**
 * Add a plugin to a root module's source: its import declarations and an
 * entry in the `@Module({ imports: [...] })` array. Only the affected spans
 * are rewritten, so the rest of the file keeps its formatting. Running it
 * twice changes nothing the second time.
 */
export function addPluginToModule(source: string, config: PluginModuleConfig, fileName = 'app.module.ts'): WiringResult {
    // Each step re-parses the result of the previous one, so edits never overlap.
    const sourceFile = parse(source, fileName);
    const moduleObject = findModuleObject(sourceFile);
    let result = source;

    const importsProperty = findProperty(moduleObject, 'imports');
    if (importsProperty) {
        const array = importsProperty.initializer;
        if (!ts.isArrayLiteralExpression(array)) {
            throw new ModuleWiringError('the @Module `imports` value is not an array literal');
        }
        if (!array.elements.some(element => refersTo(element, config.importName))) {
            result = applyEdits(result, [appendArrayElement(source, sourceFile, importsProperty, array, config.moduleExpression)]).source;
        }
    } else {
        result = applyEdits(result, [addImportsProperty(source, sourceFile, moduleObject, config.moduleExpression)]).source;
    }

    for (const declaration of allImports(config)) {
        result = applyEdits(result, addImportDeclaration(parse(result, fileName), declaration)).source;
    }

    return { source: result, changed: result !== source };
}

/**
 * Undo addPluginToModule: drop the plugin's entries from `imports` and each
 * of its imports that nothing else in the file uses.
 */
export function removePluginFromModule(source: string, config: PluginModuleConfig, fileName = 'app.module.ts'): WiringResult {
    const sourceFile = parse(source, fileName);
    const moduleObject = findModuleObject(sourceFile);
    let result = source;

    const importsProperty = findProperty(moduleObject, 'imports');
    if (importsProperty && ts.isArrayLiteralExpression(importsProperty.initializer)) {
        const array = importsProperty.initializer;
        const elements = array.elements;
        const matching = elements.filter(element => refersTo(element, config.importName));
        const edits: TextEdit[] = [];
        if (matching.length > 0 && matching.length === elements.length) {
            edits.push({ start: array.getStart(sourceFile), end: array.end, text: '[]' });
        } else {
            matching.forEach(element => {
                const index = elements.indexOf(element);
                edits.push(index < elements.length - 1
                    // Remove the element, its comma and the space up to the next element.
                    ? { start: element.getStart(sourceFile), end: elements[index + 1].getStart(sourceFile), text: '' }
                    // Last element: remove from the end of the previous one.
                    : { start: elements[index - 1].end, end: element.end, text: '' });
            });
        }
        result = applyEdits(result, edits).source;
    }

    for (const { importName, importFrom } of allImports(config)) {
        const current = parse(result, fileName);
        const declaration = findImportDeclaration(current, importFrom);
        const specifier = declaration && findNamedImport(declaration, importName);
        if (!declaration || !specifier) continue;
        const usedElsewhere = identifierUses(current, importName).some(node => !isWithin(node, declaration));
        if (!usedElsewhere) {
            result = applyEdits(result, [removeNamedImport(result, current, declaration, specifier)]).source;
        }
    }

    return { source: result, changed: result !== source };
}

function allImports(config: PluginModuleConfig): PluginImport[] {
    return [{ importName: config.importName, importFrom: config.importFrom }, ...(config.extraImports ?? [])];
}

function parse(source: string, fileName: string): ts.SourceFile {
    return ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

/** The object literal passed to `@Module(...)` on a class in the file. */
function findModuleObject(sourceFile: ts.SourceFile): ts.ObjectLiteralExpression {
    for (const statement of sourceFile.statements) {
        if (!ts.isClassDeclaration(statement)) continue;
        for (const decorator of getDecorators(statement)) {
            const call = decorator.expression;
            if (ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === 'Module') {
                const [argument] = call.arguments;
                if (argument && ts.isObjectLiteralExpression(argument)) {
                    return argument;
                }
                throw new ModuleWiringError('@Module() is not called with an object literal');
            }
        }
    }
    throw new ModuleWiringError('no class decorated with @Module({ ... }) was found');
}

function getDecorators(node: ts.ClassDeclaration): readonly ts.Decorator[] {
    // TypeScript 4.8 moved decorators into modifiers and added ts.getDecorators.
    const tsWithDecorators = ts as typeof ts & { getDecorators?(node: ts.Node): readonly ts.Decorator[] | undefined };
    return tsWithDecorators.getDecorators?.(node)
        ?? (node as unknown as { decorators?: readonly ts.Decorator[] }).decorators
        ?? [];
}

function findProperty(object: ts.ObjectLiteralExpression, name: string): ts.PropertyAssignment | undefined {
    return object.properties.find((property): property is ts.PropertyAssignment =>
        ts.isPropertyAssignment(property) &&
        (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
        property.name.text === name);
}

/** True for `Name`, `Name.forRoot(...)`, `Name.forFeature(...).x` and so on. */
function refersTo(expression: ts.Expression, name: string): boolean {
    if (ts.isIdentifier(expression)) return expression.text === name;
    if (ts.isCallExpression(expression)) return refersTo(expression.expression, name);
    if (ts.isPropertyAccessExpression(expression)) return refersTo(expression.expression, name);
    return false;
}

function findImportDeclaration(sourceFile: ts.SourceFile, from: string): ts.ImportDeclaration | undefined {
    return sourceFile.statements.find((statement): statement is ts.ImportDeclaration =>
        ts.isImportDeclaration(statement) &&
        ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text === from &&
        !statement.importClause?.isTypeOnly);
}

function findNamedImport(declaration: ts.ImportDeclaration, name: string): ts.ImportSpecifier | undefined {
    const bindings = declaration.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) return undefined;
    return bindings.elements.find(element => element.name.text === name);
}

function addImportDeclaration(sourceFile: ts.SourceFile, config: PluginImport): TextEdit[] {
    const statement = `import { ${config.importName} } from '${config.importFrom}';`;
    const existing = findImportDeclaration(sourceFile, config.importFrom);

    if (existing) {
        if (findNamedImport(existing, config.importName)) return [];
        const bindings = existing.importClause?.namedBindings;
        if (bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0) {
            const last = bindings.elements[bindings.elements.length - 1];
            return [{ start: last.end, end: last.end, text: `, ${config.importName}` }];
        }
    }

    const imports = sourceFile.statements.filter(ts.isImportDeclaration);
    if (imports.length === 0) {
        return [{ start: 0, end: 0, text: `${statement}\n` }];
    }
    const lastImport = imports[imports.length - 1];
    return [{ start: lastImport.end, end: lastImport.end, text: `\n${statement}` }];
}

function removeNamedImport(source: string, sourceFile: ts.SourceFile, declaration: ts.ImportDeclaration, specifier: ts.ImportSpecifier): TextEdit {
    const bindings = declaration.importClause.namedBindings as ts.NamedImports;
    const elements = bindings.elements;
    if (elements.length === 1 && !declaration.importClause.name) {
        // Remove the whole line, including its line break.
        const start = declaration.getStart(sourceFile);
        let end = declaration.end;
        if (source[end] === '\r') end++;
        if (source[end] === '\n') end++;
        return { start, end, text: '' };
    }
    const index = elements.indexOf(specifier);
    return index < elements.length - 1
        ? { start: specifier.getStart(sourceFile), end: elements[index + 1].getStart(sourceFile), text: '' }
        : { start: elements[index - 1].end, end: specifier.end, text: '' };
}

function appendArrayElement(
    source: string,
    sourceFile: ts.SourceFile,
    property: ts.PropertyAssignment,
    array: ts.ArrayLiteralExpression,
    expression: string,
): TextEdit {
    const propertyIndent = lineIndent(source, property.getStart(sourceFile));
    const elements = array.elements;

    if (elements.length === 0) {
        const inline = `[${expression.trim()}]`;
        if (fitsOnOneLine(`${propertyIndent}${property.name.getText(sourceFile)}: ${inline},`)) {
            return { start: array.getStart(sourceFile), end: array.end, text: inline };
        }
        const elementIndent = propertyIndent + '  ';
        return {
            start: array.getStart(sourceFile),
            end: array.end,
            text: `[\n${elementIndent}${indentBlock(expression, elementIndent)},\n${propertyIndent}]`,
        };
    }

    const first = elements[0];
    const last = elements[elements.length - 1];
    const multiline = lineOf(sourceFile, array.getStart(sourceFile)) !== lineOf(sourceFile, first.getStart(sourceFile));
    const elementIndent = multiline ? lineIndent(source, first.getStart(sourceFile)) : propertyIndent + '  ';
    const body = indentBlock(expression, elementIndent);

    if (!multiline && body.includes('\n')) {
        // A multi-line entry doesn't fit a one-line array (as `nest g module`
        // writes it): put every entry on its own line.
        const entries = [...elements.map(element => element.getText(sourceFile)), body];
        return {
            start: array.getStart(sourceFile),
            end: array.end,
            text: `[\n${entries.map(entry => `${elementIndent}${entry},`).join('\n')}\n${propertyIndent}]`,
        };
    }
    const separator = multiline ? `\n${elementIndent}` : ' ';

    if (elements.hasTrailingComma) {
        const comma = source.indexOf(',', last.end) + 1;
        return { start: comma, end: comma, text: `${separator}${body},` };
    }
    return { start: last.end, end: last.end, text: `,${separator}${body}` };
}

function addImportsProperty(source: string, sourceFile: ts.SourceFile, object: ts.ObjectLiteralExpression, expression: string): TextEdit {
    if (object.properties.length === 0) {
        const objectIndent = lineIndent(source, object.getStart(sourceFile));
        const propertyIndent = objectIndent + '  ';
        const elementIndent = propertyIndent + '  ';
        const inline = `imports: [${expression.trim()}],`;
        if (fitsOnOneLine(propertyIndent + inline)) {
            return { start: object.getStart(sourceFile), end: object.end, text: `{\n${propertyIndent}${inline}\n${objectIndent}}` };
        }
        return {
            start: object.getStart(sourceFile),
            end: object.end,
            text: `{\n${propertyIndent}imports: [\n${elementIndent}${indentBlock(expression, elementIndent)},\n${propertyIndent}],\n${objectIndent}}`,
        };
    }
    const first = object.properties[0];
    const start = first.getStart(sourceFile);
    const propertyIndent = lineIndent(source, start);
    const elementIndent = propertyIndent + '  ';
    const inline = `imports: [${expression.trim()}],`;
    if (fitsOnOneLine(propertyIndent + inline)) {
        return { start, end: start, text: `${inline}\n${propertyIndent}` };
    }
    return {
        start,
        end: start,
        text: `imports: [\n${elementIndent}${indentBlock(expression, elementIndent)},\n${propertyIndent}],\n${propertyIndent}`,
    };
}

function identifierUses(sourceFile: ts.SourceFile, name: string): ts.Identifier[] {
    const uses: ts.Identifier[] = [];
    const visit = (node: ts.Node) => {
        if (ts.isIdentifier(node) && node.text === name) uses.push(node);
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return uses;
}

function isWithin(node: ts.Node, ancestor: ts.Node): boolean {
    for (let current: ts.Node | undefined = node; current; current = current.parent) {
        if (current === ancestor) return true;
    }
    return false;
}

function lineOf(sourceFile: ts.SourceFile, position: number): number {
    return sourceFile.getLineAndCharacterOfPosition(position).line;
}

/** Single-line and within Prettier's default 80 columns, where Prettier would keep it on one line. */
function fitsOnOneLine(line: string): boolean {
    return !line.includes('\n') && line.length <= 80;
}

/** The whitespace at the start of the line containing `position`. */
function lineIndent(source: string, position: number): string {
    const lineStart = source.lastIndexOf('\n', position - 1) + 1;
    return /^[ \t]*/.exec(source.slice(lineStart))[0];
}

/** Indent every line after the first; the first line goes after existing indentation. */
function indentBlock(text: string, indent: string): string {
    return text.trim().split('\n').map((line, index) => (index === 0 || line.trim() === '' ? line.trimEnd() : indent + line.trimEnd())).join('\n');
}

function applyEdits(source: string, edits: TextEdit[]): WiringResult {
    const sorted = [...edits].sort((a, b) => b.start - a.start);
    let result = source;
    for (const edit of sorted) {
        result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
    }
    return { source: result, changed: result !== source };
}
