// Builds the keyless demo into ../docs/dashboard (served by GitHub Pages from /docs).
// Cross-platform replacement for `REACT_APP_DEMO=true BUILD_PATH=... react-scripts build`.
import { spawnSync } from 'node:child_process';
const env = { ...process.env, REACT_APP_DEMO: 'true', BUILD_PATH: '../docs/dashboard', GENERATE_SOURCEMAP: 'false' };
const r = spawnSync('npx', ['react-scripts', 'build'], { stdio: 'inherit', env, shell: process.platform === 'win32' });
process.exit(r.status ?? 1);
