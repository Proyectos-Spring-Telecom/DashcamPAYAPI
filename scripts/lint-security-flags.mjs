/**
 * WP-4.1 / V3-B-01 (remediación V3): los flags de seguridad se leen SOLO a
 * través de SecurityFlags (src/common/security-flags.ts). V3-B-01 nació de un
 * `process.env.ENFORCE_IDEMPOTENCY_KEY === 'true'` leído directo, con un
 * default distinto al del resto del código.
 *
 * Falla si encuentra lecturas directas de ENFORCE_*, TPV_CARD_ENABLED o
 * QR_SIGNATURE_REQUIRED fuera de los archivos permitidos. main.ts lee
 * ENFORCE_HTTPS durante el bootstrap (antes de que exista la app).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src');
const PERMITIDOS = new Set([
  path.join('src', 'common', 'security-flags.ts'),
  path.join('src', 'main.ts'),
]);
const PATRON =
  /process\.env(?:\.|\[\s*['"`])(ENFORCE_[A-Z0-9_]+|TPV_CARD_ENABLED|QR_SIGNATURE_REQUIRED)\b/g;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      out.push(full);
    }
  }
  return out;
}

const hallazgos = [];
for (const file of walk(src)) {
  const rel = path.relative(root, file);
  if (PERMITIDOS.has(rel)) continue;
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const m of line.matchAll(PATRON)) {
      hallazgos.push(`${rel}:${i + 1} ${m[1]}`);
    }
  });
}

if (hallazgos.length > 0) {
  console.error('Flags de seguridad leídos fuera de SecurityFlags:');
  for (const h of hallazgos) console.error(`  ${h}`);
  process.exit(1);
}
console.log('Flags: todas las lecturas pasan por SecurityFlags');
