/** Choices of this browser. Nothing here is about money or other people. */

export type Theme = 'system' | 'light' | 'dark';

const PREFIX = 'splitify.';
const get = (name: string): string | null => localStorage.getItem(PREFIX + name);
function set(name: string, value: string | null): void {
  if (value === null) localStorage.removeItem(PREFIX + name);
  else localStorage.setItem(PREFIX + name, value);
}

export const settings = {
  /** "This is my own device": keep the sign-in and a copy of the data. */
  get trusted(): boolean {
    return get('trusted') === '1';
  },
  set trusted(value: boolean) {
    set('trusted', value ? '1' : null);
  },
  get lastUser(): string | null {
    return get('user');
  },
  set lastUser(value: string | null) {
    set('user', value);
  },
  get clearCache(): boolean {
    return get('clear') === '1';
  },
  set clearCache(value: boolean) {
    set('clear', value ? '1' : null);
  },
  get theme(): Theme {
    const value = get('theme');
    return value === 'light' || value === 'dark' ? value : 'system';
  },
  set theme(value: Theme) {
    set('theme', value === 'system' ? null : value);
    applyTheme();
  },
  get lastGroup(): string | null {
    return get('group');
  },
  set lastGroup(value: string | null) {
    set('group', value);
  },
};

export function applyTheme(): void {
  const { theme } = settings;
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

const INVITATION = `${PREFIX}invitation`;
/** An opened invitation survives the sign-in, and is gone when the tab closes. */
export const pendingInvitation = {
  get: (): string | null => sessionStorage.getItem(INVITATION),
  set: (token: string): void => sessionStorage.setItem(INVITATION, token),
  clear: (): void => sessionStorage.removeItem(INVITATION),
};
