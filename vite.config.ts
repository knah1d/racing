import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

/** Changes whenever a model or picture does, so browsers can keep these files and still never show an old one. */
const models = createHash('sha256');
for (const name of readdirSync('public/models').sort()) models.update(name).update(readFileSync(`public/models/${name}`));

export default defineConfig({
  define: { 'import.meta.env.VITE_MODELS': JSON.stringify(models.digest('hex').slice(0, 8)) },
});
