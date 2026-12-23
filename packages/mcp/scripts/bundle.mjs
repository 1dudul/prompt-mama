import { build } from 'esbuild';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');

await build({
  entryPoints: [path.join(pkgRoot, 'src/cli.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: path.join(pkgRoot, 'dist/prompt-mama-mcp.mjs'),
});

console.log('Bundled standalone MCP CLI -> dist/prompt-mama-mcp.mjs');
