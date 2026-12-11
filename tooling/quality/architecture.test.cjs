const test = require('node:test');
const assert = require('node:assert/strict');
const { inspect } = require('./architecture.cjs');
const resolve = (file, spec) => ({ '../server/store': 'server/store.js', '../src/Components/Card': 'src/Components/Card.js', './local': 'src/signals/local.js', './auth': 'src/auth/client.js' })[spec] ?? (spec.startsWith('.') ? undefined : null);
test('architecture catches browser/server coupling and domain I/O using actual AST', () => {
  for (const [file, code] of [
    ['src/demo.js', "import store from '../server/store'"],
    ['src/demo.js', "const f = require('node:fs')"],
    ['server/demo.js', "import('../src/Components/Card')"],
    ['src/signals/demo.js', "fetch('https://example.com')"],
    ['src/signals/demo.js', "localStorage.setItem('a','b')"],
    ['src/demo.js', "import { createClient } from '@supabase/supabase-js'"],
    ['src/demo.js', "const x = <p dangerouslySetInnerHTML={{__html: data}}/>"],
    ['src/demo.js', "import './deleted'"],
  ]) assert.ok(inspect(file, code, resolve).errors.length, code);
});
test('allowed domain imports and centralized auth are not rejected; comments are not imports', () => {
  for (const [file, code] of [
    ['src/signals/demo.js', "import { compute } from './local'; // fetch('x')"],
    ['src/auth/client.js', "import { createClient } from '@supabase/supabase-js'"],
    ['src/demo.test.js', "jest.mock('../server/store')"],
  ]) assert.deepEqual(inspect(file, code, resolve).errors, []);
});
test('named imports and exports are tracked without treating textual names as references', () => {
  const result = inspect('src/demo.js', "import { compute as calculate } from './auth'; export const signal = calculate(); export default signal;", resolve);
  assert.deepEqual(result.edges[0].names, ['compute']);
  assert.deepEqual(result.exports, ['signal','default']);
});
