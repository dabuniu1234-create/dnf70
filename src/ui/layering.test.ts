import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 分层守卫（UI 侧）：
 * - src/ui 不得 import phaser（表现层 → UI 单向依赖，UI 只通过 SceneDriver / GameSession 回调切场景）；
 * - 纯逻辑模块（flow-data / run-stats / keys / keybind-store）不得访问 DOM，保证可在 node 里单测。
 */

const ROOT = join(__dirname);

const PURE_MODULES = ['flow-data.ts', 'run-stats.ts', 'keys.ts', 'keybind-store.ts', 'inventory-data.ts', 'skill-window-data.ts', 'map-window-data.ts'];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('UI 分层守卫', () => {
  const files = walk(ROOT);

  it('src/ui 不依赖 Phaser', () => {
    for (const file of files) {
      const text = stripComments(readFileSync(file, 'utf8'));
      expect(text, relative(ROOT, file)).not.toMatch(/\bfrom\s+['"]phaser/);
      expect(text, relative(ROOT, file)).not.toMatch(/\bimport\s*\(\s*['"]phaser/);
    }
  });

  it('纯逻辑模块不访问 DOM / window', () => {
    for (const name of PURE_MODULES) {
      const text = stripComments(readFileSync(join(ROOT, name), 'utf8'));
      expect(text, name).not.toMatch(/\bdocument\b/);
      expect(text, name).not.toMatch(/\bwindow\b/);
    }
  });
});
