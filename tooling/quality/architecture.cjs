const fs = require('node:fs');
const path = require('node:path');
const { isBuiltin } = require('node:module');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
const slash = value => value.split(path.sep).join('/');
const testFile = file => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file) || /\/test\//.test(file);
const pure = file => /^src\/signals\/|^src\/(?:backtestV2|backtestModel|freshness|scenarioModel|us-market-calendar|priceSeriesCore|researchContracts)\.js$|^server\/(?:scoring\/|snapshot-merge\.js$)/.test(file);
function filesUnder(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    if (['node_modules', 'build', 'coverage', '.git'].includes(entry.name)) return [];
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(file) : /\.(?:[cm]?js|jsx|tsx?|[cm]ts)$/.test(file) ? [file] : [];
  });
}
function resolveRelative(file, spec, base = root) {
  if (!spec.startsWith('.')) return null;
  const resolved = path.resolve(base, path.dirname(file), spec);
  for (const candidate of [resolved, ...['.js','.jsx','.ts','.tsx','.cjs','.mjs','.json','.css'].map(ext => resolved + ext), ...['index.js','index.ts','index.jsx'].map(name => path.join(resolved, name))]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return slash(path.relative(base, candidate));
  }
  return undefined;
}
function inspect(file, source, resolve = resolveRelative) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.js') || file.endsWith('.jsx') ? ts.ScriptKind.JSX : undefined);
  const errors = [], edges = [], exports = new Set();
  function report(node, message) {
    const { line, character } = ast.getLineAndCharacterOfPosition(node.getStart(ast));
    errors.push(file + ':' + (line + 1) + ':' + (character + 1) + ' ' + message);
  }
  function imported(node, specifier, names = null) {
    if (!specifier || !ts.isStringLiteralLike(specifier)) return;
    const spec = specifier.text;
    const target = resolve(file, spec);
    edges.push({ spec, target, names });
    if (testFile(file)) return;
    if (spec.startsWith('.') && target === undefined) report(node, 'Unresolved relative import: ' + spec);
    const destination = target ?? spec;
    if (file.startsWith('src/') && (/^(?:server|scripts|security-probe-sensor|tooling)\//.test(destination) || isBuiltin(spec))) report(node, 'Browser source cannot import server, tooling, sensor or Node built-ins: ' + spec);
    if (file.startsWith('server/') && /^src\/(?:Components|Containers|auth)\//.test(destination)) report(node, 'Server cannot import browser presentation or authentication: ' + spec);
    if (pure(file) && (/^(?:react(?:-dom)?|@supabase\/supabase-js|axios|node:|https?$)/.test(spec) || /^(?:src\/(?:Components|Containers|auth)|server\/(?:http|sources|store|database)\.js)/.test(destination))) report(node, 'Pure research domain cannot import UI, network or persistence: ' + spec);
    if (!file.startsWith('security-probe-sensor/') && /^security-probe-sensor\//.test(destination)) report(node, 'Keep the independent passive sensor outside Gridline runtime');
    if (file.startsWith('src/') && spec === '@supabase/supabase-js' && file !== 'src/auth/client.js') report(node, 'Use the centralized publishable-key auth client');
  }
  function visit(node) {
    if (ts.isImportDeclaration(node)) {
      const names = [];
      if (node.importClause?.name) names.push('default');
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) imported(node, node.moduleSpecifier);
      else {
        if (bindings && ts.isNamedImports(bindings)) names.push(...bindings.elements.map(item => (item.propertyName || item.name).text));
        imported(node, node.moduleSpecifier, names);
      }
    }
    if (ts.isExportDeclaration(node)) {
      const names = node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements.map(item => (item.propertyName || item.name).text) : null;
      imported(node, node.moduleSpecifier, names);
      if (node.exportClause && ts.isNamedExports(node.exportClause)) for (const item of node.exportClause.elements) exports.add(item.name.text);
    }
    if (node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
      if (node.modifiers.some(modifier => modifier.kind === ts.SyntaxKind.DefaultKeyword)) exports.add('default');
      else if (node.name && ts.isIdentifier(node.name)) exports.add(node.name.text);
      else if (ts.isVariableStatement(node)) for (const declaration of node.declarationList.declarations) if (ts.isIdentifier(declaration.name)) exports.add(declaration.name.text);
    }
    if (ts.isExportAssignment(node)) exports.add('default');
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = callee.getText(ast);
      if (callee.kind === ts.SyntaxKind.ImportKeyword || ['require', 'require.resolve', 'jest.mock', 'jest.requireActual', 'jest.doMock'].includes(name)) imported(node, node.arguments[0]);
      if (!testFile(file) && pure(file) && (['fetch','window.fetch','globalThis.fetch','localStorage.getItem','localStorage.setItem','sessionStorage.getItem','sessionStorage.setItem'].includes(name))) report(node, 'Pure research domain cannot perform network or browser storage I/O');
    }
    if (!testFile(file) && file.startsWith('src/') && ts.isJsxAttribute(node) && node.name.getText(ast) === 'dangerouslySetInnerHTML') report(node, 'Render provider evidence as text, not raw HTML');
    ts.forEachChild(node, visit);
  }
  for (const diagnostic of ast.parseDiagnostics || []) errors.push(file + ': ' + ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
  visit(ast);
  return { edges, exports: [...exports], errors };
}
function audit(base = root) {
  const files = ['src','server','scripts','security-probe-sensor'].flatMap(dir => filesUnder(path.join(base, dir))).map(file => slash(path.relative(base,file)));
  const records = new Map(files.map(file => [file, inspect(file, fs.readFileSync(path.join(base,file),'utf8'), (name,spec) => resolveRelative(name,spec,base))]));
  const errors = [...records.values()].flatMap(item => item.errors);
  const consumed = new Map();
  for (const {edges} of records.values()) for (const edge of edges) {
    if (!edge.target || !records.has(edge.target)) continue;
    const previous = consumed.get(edge.target);
    if (previous === null || edge.names === null) consumed.set(edge.target, null);
    else consumed.set(edge.target, new Set([...(previous || []), ...edge.names]));
  }
  const candidates = [];
  for (const [file,{exports}] of records) {
    if (!file.startsWith('src/') || testFile(file) || file === 'src/index.js') continue;
    const used = consumed.get(file);
    if (used === null) continue; // Namespace, CommonJS or dynamic consumers may use any export.
    for (const name of exports) if (!used?.has(name)) candidates.push(file + ': ' + name);
  }
  return { files: files.length, errors, candidates: candidates.sort() };
}
if (require.main === module) {
  const result = audit();
  if (result.errors.length) { console.error(result.errors.join('\n')); process.exitCode = 1; }
  else console.log('Architecture checked:', result.files, 'source files');
  if (process.argv.includes('--inventory')) {
    console.log('Advisory unused ES export candidates (review dynamic, namespace and external consumers):');
    console.log(result.candidates.join('\n') || '(none)');
  }
}
module.exports = { inspect, audit };
