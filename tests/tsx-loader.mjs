// Test-only loader: Node's built-in type stripping handles .ts, not .tsx.
// Transform .tsx files with the project's esbuild so component tests can import them.
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

export async function load(url, context, nextLoad) {
  if (!url.endsWith('.tsx')) return nextLoad(url, context);
  const source = await readFile(new URL(url), 'utf8');
  const { code } = await transform(source, {
    loader: 'tsx',
    format: 'esm',
    target: 'node22',
    jsx: 'transform',
    jsxFactory: 'React.createElement',
    jsxFragment: 'React.Fragment',
    sourcefile: url,
    sourcemap: 'inline'
  });
  return { format: 'module', source: code, shortCircuit: true };
}
