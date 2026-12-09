export function showLoading(message: string): (progress: number) => void {
  const screen = document.getElementById('loading-screen');
  const label = document.getElementById('loading-message');
  const progress = document.querySelector<HTMLProgressElement>('#loading-progress');
  if (label) label.textContent = message;
  if (screen) screen.hidden = false;
  if (progress) progress.value = 0;

  return (value) => {
    if (progress) progress.value = value;
  };
}

export function hideLoading(): void {
  const screen = document.getElementById('loading-screen');
  if (screen) screen.hidden = true;
}
