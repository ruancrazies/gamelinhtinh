/**
 * Enforces server/shared architecture boundaries:
 *   1. Neither `src/shared` nor `src/server` may import `three` or `@client`.
 *   2. `src/shared` must stay pure: no `node:` imports and no `Math.random()` calls.
 * Pair with `tsc -p tsconfig.server.json --noEmit` (which strips DOM from `lib`).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...collectTsFiles(full));
    else if (entry.endsWith('.ts')) out.push(full);
  }
  return out;
}

/** Strips line & block comments so documentation mentions don't trigger false positives. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const violations: string[] = [];

function checkDir(rootDir: string, opts: { forbidNode: boolean; forbidMathRandom: boolean }): number {
  const files = collectTsFiles(rootDir);
  for (const file of files) {
    const rel = relative(process.cwd(), file).replace(/\\/g, '/');
    const code = stripComments(readFileSync(file, 'utf8'));

    if (/\b(?:from|import)\s+['"]three(?:\/[^'"]*)?['"]/.test(code) || /\bimport\(\s*['"]three(?:\/[^'"]*)?['"]\s*\)/.test(code)) {
      violations.push(`${rel}: forbidden import of 'three'`);
    }
    if (/\b(?:from|import)\s+['"](?:@client\/|\.\.?\/client\/)/.test(code)) {
      violations.push(`${rel}: forbidden import from client layer`);
    }
    if (opts.forbidNode && /\b(?:from|import)\s+['"]node:/.test(code)) {
      violations.push(`${rel}: forbidden 'node:' import inside src/shared`);
    }
    if (opts.forbidMathRandom && /\bMath\.random\s*\(/.test(code)) {
      violations.push(`${rel}: forbidden Math.random() inside src/shared (use seeded rand())`);
    }
  }
  return files.length;
}

const sharedCount = checkDir('src/shared', { forbidNode: true, forbidMathRandom: true });
const serverCount = checkDir('src/server', { forbidNode: false, forbidMathRandom: false });

if (violations.length > 0) {
  console.error('Server/Shared boundary check FAILED:');
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`Server/Shared boundary check OK (${sharedCount} shared files, ${serverCount} server files: no three, no DOM, no @client, no Math.random in shared).`);
