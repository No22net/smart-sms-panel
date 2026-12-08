// Generates modules/<id>/module.json, modules/index.json and adapters/storage/schema.sql from the TypeScript registry.
// Run: npm run gen   (CI fails if the committed files differ: `npm run gen:check`)
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODULES, tablesOf } from '../src/modules';
import { DDL, VERSION, schemaSql } from '../src/db/schema';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const check = process.argv.includes('--check');
let drift = 0;

function out(rel: string, content: string) {
  const p = join(root, rel);
  if (check) {
    if (!existsSync(p) || readFileSync(p, 'utf8') !== content) { console.error(`out of date: ${rel}`); drift++; }
    return;
  }
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
}

for (const m of MODULES) {
  const manifest = {
    $schema: '../module.schema.json',
    id: m.id,
    version: VERSION,
    title: m.title,
    description: m.description,
    dependsOn: m.dependsOn,
    tables: tablesOf(m.id),
    tasks: m.tasks,
    routes: m.routes,
    menu: m.menu,
    env: m.env,
    hooks: m.hooks,
    events: { emits: m.emits, listens: m.listens },
    guide: 'guide.md',
    ui: 'ui.json',
  };
  out(`modules/${m.id}/module.json`, JSON.stringify(manifest, null, 2) + '\n');
}
out('modules/index.json', JSON.stringify({ version: VERSION, modules: MODULES.map((m) => ({ id: m.id, dependsOn: m.dependsOn })) }, null, 2) + '\n');
out('adapters/storage/schema.sql', schemaSql(['core', ...Object.keys(DDL).filter((k) => k !== 'core')]) + '\n');
if (check && drift) process.exit(1);
console.log(check ? 'generated files are in sync' : `generated ${MODULES.length} manifests + schema.sql`);
