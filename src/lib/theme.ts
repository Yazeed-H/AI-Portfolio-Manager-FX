export type ThemeId = 'daylight' | 'obsidian' | 'parchment' | 'seafoam' | 'western';

export interface ThemeOption {
  id: ThemeId;
  label: string;
  swatch: string;
  accent: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'daylight', label: 'Daylight', swatch: '#f5f8ff', accent: '#075dff' },
  { id: 'obsidian', label: 'Obsidian', swatch: '#0b111e', accent: '#4f8eff' },
  { id: 'parchment', label: 'Parchment', swatch: '#faf7f0', accent: '#0f6a5c' },
  { id: 'seafoam', label: 'Mint & Sky', swatch: '#B2F5A8', accent: '#8ABBFE' },
  { id: 'western', label: 'Western', swatch: '#FFFFFF', accent: '#4F2683' },
];

const STORAGE_KEY = 'universal_theme';

export function getStoredTheme(): ThemeId {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (
      raw === 'daylight' ||
      raw === 'obsidian' ||
      raw === 'parchment' ||
      raw === 'seafoam' ||
      raw === 'western'
    ) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'daylight';
}

export function applyTheme(theme: ThemeId): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  if (theme === 'obsidian') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}
