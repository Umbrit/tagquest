// Build and publish the app to the gh-pages branch by hand (CI does this on every push to main).
//   npm run deploy
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit' });
const remote = execSync('git remote get-url origin', { cwd: root }).toString().trim();
const sha = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();

run('npm run build');
const out = mkdtempSync(join(tmpdir(), 'tq-pages-'));
cpSync(join(root, 'dist'), out, { recursive: true });
writeFileSync(join(out, '.nojekyll'), '');
cpSync(join(out, 'index.html'), join(out, '404.html'));
const strip = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) strip(p);
    else if (f.endsWith('.map')) unlinkSync(p);
  }
};
strip(out);
run('git init -q', out);
run('git checkout -q -b gh-pages', out);
run('git add -A', out);
run(`git -c user.name="Tag Quest deploy" -c user.email="deploy@users.noreply.github.com" commit -q -m "Deploy ${sha}"`, out);
run(`git push -f ${remote} gh-pages`, out);
rmSync(out, { recursive: true, force: true });
console.log('Published. GitHub Pages updates in about a minute.');
