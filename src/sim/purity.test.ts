import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 分层守卫：src/sim（规则层）与 src/data（数据表）必须是纯 TypeScript，
 * 不得 import phaser，也不得访问浏览器 API。谁违反，这条测试就会红。
 */

const ROOT = join(__dirname, '..');
const GUARDED_DIRS = ['sim', 'data', 'save'];
/** 目录下必须有源码的层（save 允许先为空，由存档成员填充） */
const MUST_BE_NON_EMPTY = new Set(['sim', 'data']);
const FORBIDDEN: readonly [RegExp, string][] = [
  [/\bfrom\s+['"]phaser/, "import phaser"],
  [/\bimport\s*\(\s*['"]phaser/, "import('phaser')"],
  [/\brequire\s*\(\s*['"]phaser/, "require('phaser')"],
  [/\bwindow\b/, 'window'],
  [/\bdocument\b/, 'document'],
  [/\bnavigator\b/, 'navigator'],
  [/\blocalStorage\b/, 'localStorage'],
  [/\bsessionStorage\b/, 'sessionStorage'],
  [/\brequestAnimationFrame\b/, 'requestAnimationFrame'],
  [/\bfetch\s*\(/, 'fetch()'],
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

/** 只检查代码，不检查注释（注释里允许写「禁止使用 window」这类规则说明） */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('分层守卫', () => {
  for (const dir of GUARDED_DIRS) {
    it(`src/${dir} 不依赖 Phaser 或浏览器 API`, () => {
      const files = walk(join(ROOT, dir));
      if (!MUST_BE_NON_EMPTY.has(dir) && files.length === 0) return;
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        const text = stripComments(readFileSync(file, 'utf8'));
        for (const [pattern, label] of FORBIDDEN) {
          const match = pattern.exec(text);
          expect(match, `${relative(ROOT, file)} 命中禁用项 ${label}`).toBeNull();
        }
      }
    });
  }
});
