// House & Hammer — hand-in builder.
//
// Copies the playable game (game/) and its screenshots (screenshots/) into
// the output directory and writes dossier.json describing them, using
// make.fun's own library from vendor/. The output directory comes from
// MAKEFUN_OUTPUT_DIR, defaulting to /output as the grader expects.
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

mkdirSync(outDir, { recursive: true });

for (const part of ['game', 'screenshots']) {
  cpSync(join(here, part), join(outDir, part), { recursive: true });
  console.log(`copied ${part}/ -> ${join(outDir, part)}`);
}

// Caps from the bounty gate: a 160 KiB dossier text, at most four
// screenshots of 256 KiB each, and the game tree limits.
const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});

writeFileSync(join(outDir, 'dossier.json'), dossier);
console.log(`wrote dossier.json (${dossier.length} bytes)`);
console.log('House & Hammer is ready to hand in.');
