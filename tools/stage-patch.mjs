// 一次性脚本：从 GameScene.ts 的完整 diff 里只挑出像素美术相关的改动，生成可 `git apply --cached` 的补丁。
// 用法：node tools/stage-patch.mjs src/phaser/scenes/GameScene.ts out/game.patch
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const file = process.argv[2];
const out = process.argv[3] ?? 'out/stage.patch';
const diff = execFileSync('git', ['diff', '-U2', '--', file], { encoding: 'utf8' });
const lines = diff.split('\n');
const headerEnd = lines.findIndex((l) => l.startsWith('@@'));
const header = lines.slice(0, headerEnd).join('\n');

// 把 diff 切成 hunk
const hunks = [];
let current = null;
for (const line of lines.slice(headerEnd)) {
  if (line.startsWith('@@')) {
    current = [line];
    hunks.push(current);
  } else if (current) current.push(line);
}

// 我的改动特征（像素美术相关）
const MINE = /(pixel\/|ActorLibrary|skinForCharacter|ActorSkin|CastPose|heroCastPose|this\.skin|this\.actors|FALLBACK_LOOK|actorLookFrom|getCharacter|HeroView\(this, this\.actors|像素小人)/;
// 队友（剑魂成员）的改动特征
const THEIRS = /(actionHint|WEAPON_KEY_RE|PAGE_KEY_RE|swordmaster|Swordmaster|pendingLoadout|pendingWeapon|hintsKeybinds|hintsCache|loadout|worldOptions|new CombatWorld\(|规则世界|F1|Tab|受身|切页|换武器)/;

const kept = [];
for (const hunk of hunks) {
  const body = hunk.slice(1);
  const changed = body.filter((l) => l.startsWith('+') || l.startsWith('-'));
  if (!changed.some((l) => MINE.test(l))) continue; // 整块都是队友的
  // 混合块：队友的新增行整行去掉；队友的删除行改回上下文行（它们在 HEAD 里仍在）
  const filtered = body
    .filter((l) => !(l.startsWith('+') && THEIRS.test(l) && !MINE.test(l)))
    .map((l) => (l.startsWith('-') && THEIRS.test(l) && !MINE.test(l) ? ` ${l.slice(1)}` : l));
  kept.push([hunk[0], ...filtered]);
}

const patch = [header, ...kept.flat()].join('\n').replace(/\n*$/, '\n');
writeFileSync(out, patch, 'utf8');
console.log(`hunks total ${hunks.length}, kept ${kept.length} → ${out}`);
