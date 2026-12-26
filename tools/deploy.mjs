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

/**
 * Commit what's staged in `dir` as gh-pages, plus the live site's tiles/ folder (the map tiles that
 * .github/workflows/tiles.yml publishes), without downloading the tiles: only their folder listing.
 */
export function commitKeepingTiles(dir, from, message) {
  const git = (cmd) => execSync(`git ${cmd}`, { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim();
  let tiles = null;
  try {
    git(`fetch -q --depth=1 --filter=blob:none ${from} +gh-pages:refs/remotes/origin/gh-pages`);
    tiles = git('rev-parse --verify -q refs/remotes/origin/gh-pages:tiles');
  } catch {}
  let tree = git('write-tree');
  if (tiles) {
    const entries = git(`ls-tree ${tree}`)
      .split('\n')
      .filter((l) => l && !/\ttiles$/.test(l));
    entries.push(`040000 tree ${tiles}\ttiles`);
    tree = execSync('git mktree --missing', { cwd: dir, input: entries.join('\n') + '\n' }).toString().trim();
    console.log('Keeping the map tiles already on the live site.');
  } else console.log('No map tiles on the live site yet.');
  const commit = execSync(`git -c user.name="Tag Quest deploy" -c user.email="deploy@users.noreply.github.com" commit-tree ${tree} -m "${message}"`, { cwd: dir }).toString().trim();
  git(`update-ref refs/heads/gh-pages ${commit}`);
  git('symbolic-ref HEAD refs/heads/gh-pages');
}

if (process.argv[2] === '--commit-keeping-tiles') {
  commitKeepingTiles(process.cwd(), process.argv[3], process.argv[4] ?? 'Deploy');
  process.exit(0);
}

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
commitKeepingTiles(out, remote, `Deploy ${sha}`);
run(`git push -f ${remote} gh-pages`, out);
rmSync(out, { recursive: true, force: true });
console.log('Published. GitHub Pages updates in about a minute.');
