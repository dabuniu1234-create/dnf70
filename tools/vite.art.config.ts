import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig, type Plugin } from 'vite';
import base from '../vite.config';

/**
 * 美术验证专用构建配置（tools/art-shots.mjs 用）：与正式配置完全相同，
 * 只额外容忍其他成员进行中的小问题（例如某文件 import 了尚未落地的相对路径），
 * 让表现层的改动在主分支 typecheck 未全绿时也能出 dist 截图。
 * 正式 build 仍走 vite.config.ts，不要把这个文件接进 package.json。
 */
const here = dirname(fileURLToPath(import.meta.url));

const tolerateWip: Plugin = {
  name: 'art-tolerate-wip',
  enforce: 'pre',
  resolveId(source, importer) {
    // src/ui/touch.ts 在 t13 进行中曾写成 '../panels.css'（实际在 src/ui/panels.css）
    if (source.endsWith('panels.css') && importer && importer.replace(/\\/g, '/').endsWith('/src/ui/touch.ts')) {
      return resolve(here, '../src/ui/panels.css');
    }
    return null;
  },
};

export default mergeConfig(base, defineConfig({ plugins: [tolerateWip] }));
