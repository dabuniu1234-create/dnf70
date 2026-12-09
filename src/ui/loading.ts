export function showLoading(message: string): (progress: number) => void {
  const screen = document.getElementById('loading-screen');
  const progress = document.getElementById('loading-progress');
  progress?.setAttribute('aria-label', message);
  progress?.removeAttribute('aria-valuenow');
  progress?.style.removeProperty('--loading-fill');
  if (screen) screen.hidden = false;

  return (value) => {
    if (!progress || value <= 0) return;
    progress.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    progress.style.setProperty('--loading-fill', String(value));
  };
}

export function hideLoading(): void {
  const screen = document.getElementById('loading-screen');
  if (screen) screen.hidden = true;
}
