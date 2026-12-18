/**
 * 顶部微型 BGM 状态胶囊：显示当前播放曲目，点击一键静音/恢复。
 */

import { bgm } from './bgm';
import { el } from './dom';

function shortTrackLabel(filename: string | null): string {
  if (!filename) return '静音';
  return filename.replace(/\.(mp3|ogg|wav|m4a|flac|webm)$/i, '');
}

export function mountBgmWidget(parent: HTMLElement): () => void {
  const btn = el('button', 'bgm-pill') as HTMLButtonElement;
  btn.type = 'button';
  btn.dataset.action = 'bgm-toggle-mute';

  const icon = el('span', 'bgm-pill-icon', '♪');
  const label = el('span', 'bgm-pill-title', '');
  btn.append(icon, label);

  const render = () => {
    const snap = bgm.snapshot();
    btn.classList.toggle('is-muted', snap.muted);
    btn.classList.toggle('is-hidden', !snap.loaded && !snap.track);
    icon.textContent = snap.muted ? '🔇' : '♪';
    label.textContent = snap.muted ? '已静音' : shortTrackLabel(snap.track);
    btn.title = snap.muted
      ? '背景音乐已静音（点击恢复）'
      : `当前 BGM：${shortTrackLabel(snap.track)}（点击静音，设置里可调音量）`;
    btn.setAttribute('aria-label', btn.title);
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    bgm.toggleMute();
  });

  render();
  const unsub = bgm.subscribe(render);
  parent.appendChild(btn);

  return () => {
    unsub();
    btn.remove();
  };
}
