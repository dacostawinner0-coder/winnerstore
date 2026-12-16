// Déballe le code de WinnerStore (app.tgz) puis le démarre.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, 'app');
mkdirSync(app, { recursive: true });
execFileSync('tar', ['-xzf', path.join(here, 'app.tgz'), '-C', app], { stdio: 'inherit' });
await import(pathToFileURL(path.join(app, 'server.js')).href);
