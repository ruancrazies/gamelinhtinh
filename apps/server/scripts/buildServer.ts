/** Bundles the server for production (`npm run build:server`): `apps/server/dist/index.js` plus the SQL migrations and the administrator's page. */
import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';

const OUT = 'apps/server/dist';
rmSync(OUT, { recursive: true, force: true });
await build({
  entryPoints: ['apps/server/src/index.ts'],
  outfile: `${OUT}/index.js`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  // Installed from package.json; PGlite is for development and tests only.
  external: ['pg', 'ws', '@electric-sql/pglite'],
  sourcemap: true,
  legalComments: 'none',
});
cpSync('apps/server/src/db/migrations', `${OUT}/migrations`, { recursive: true });
cpSync('apps/server/src/admin/admin.html', `${OUT}/admin.html`);
