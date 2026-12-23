/**
 * Keeps the three parts of the game apart (`npm run check:server`):
 *   1. `packages/shared` imports neither the client nor the server, and stays pure: no `three`, no `node:`
 *      imports, no `Math.random()`.
 *   2. `apps/server` imports neither the client nor `three`.
 *   3. `apps/client` does not import the server.
 * Pair with `tsc -p packages/shared` and `tsc -p apps/server`, which strip DOM from `lib`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const LAYERS = { client: 'apps/client/src', server: 'apps/server/src', shared: 'packages/shared/src' } as const;
type Layer = keyof typeof LAYERS;

const FORBIDDEN: Readonly<Record<Layer, readonly Layer[]>> = {
  client: ['server'],
  server: ['client'],
  shared: ['client', 'server'],
};

/** Strips line & block comments so documentation mentions don't trigger false positives. */
const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const importsOf = (code: string): string[] => [...code.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);

/** The part of the game an import leads to; null for packages and data. */
function layerOf(file: string, specifier: string): Layer | null {
  const alias = /^(?:@|@hubcity\/)(client|server|shared)(?:\/|$)/.exec(specifier);
  if (alias) return alias[1] as Layer;
  if (!specifier.startsWith('.')) return null;
  const target = relative(process.cwd(), resolve(dirname(file), specifier)).replace(/\\/g, '/');
  return (Object.keys(LAYERS) as Layer[]).find((l) => target.startsWith(dirname(LAYERS[l]) + '/')) ?? null;
}

const violations: string[] = [];
const counts = { client: 0, server: 0, shared: 0 };

for (const layer of Object.keys(LAYERS) as Layer[]) {
  const files = readdirSync(LAYERS[layer], { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  counts[layer] = files.length;
  for (const name of files) {
    const file = join(LAYERS[layer], name);
    const complain = (what: string) => violations.push(`${file.replace(/\\/g, '/')}: ${what}`);
    const code = stripComments(readFileSync(file, 'utf8'));
    for (const specifier of importsOf(code)) {
      const target = layerOf(file, specifier);
      if (target && FORBIDDEN[layer].includes(target)) complain(`${layer} may not import ${target} ('${specifier}')`);
      if (layer !== 'client' && /^three(?:\/|$)/.test(specifier)) complain(`${layer} may not import 'three'`);
      if (layer === 'shared' && specifier.startsWith('node:')) complain(`shared may not import '${specifier}'`);
    }
    if (layer === 'shared' && /\bMath\.random\s*\(/.test(code)) complain('shared may not call Math.random() (use the seeded generator)');
  }
}

if (violations.length > 0) {
  console.error('Boundary check FAILED:');
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}
console.log(`Boundary check OK (${counts.client} client, ${counts.server} server, ${counts.shared} shared files).`);
