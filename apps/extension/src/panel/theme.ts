export function applyTheme(dark: boolean): void {
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.dataset.theme = dark ? 'dark' : 'light';
}

interface DevToolsPanelsThemeApi {
  themeName?: string;
  onThemeChanged?: {
    addListener?: (listener: (themeName: string) => void) => void;
    removeListener?: (listener: (themeName: string) => void) => void;
  };
}

export function initTheme(): () => void {
  const devtoolsPanels = (
    typeof chrome !== 'undefined'
      ? (chrome as typeof chrome & { devtools?: { panels?: DevToolsPanelsThemeApi } }).devtools?.panels
      : undefined
  );

  if (devtoolsPanels) {
    applyTheme(devtoolsPanels.themeName === 'dark');
    const onDevtoolsThemeChanged = (themeName: string) => {
      applyTheme(themeName === 'dark');
    };
    devtoolsPanels.onThemeChanged?.addListener?.(onDevtoolsThemeChanged);
    return () => {
      devtoolsPanels.onThemeChanged?.removeListener?.(onDevtoolsThemeChanged);
    };
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    applyTheme(media.matches);
    const onMediaChange = (event: { matches: boolean }) => {
      applyTheme(event.matches);
    };
    media.addEventListener?.('change', onMediaChange);
    return () => {
      media.removeEventListener?.('change', onMediaChange);
    };
  }

  applyTheme(false);
  return () => {};
}
