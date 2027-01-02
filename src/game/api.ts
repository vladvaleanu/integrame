import type { Puzzle } from './board';

/** Ce alege gazda unui duel; se aplică ambilor jucători. */
export interface DuelSettings {
  /** Câți jucători: 2 sau 3. */
  players: number;
  /** Latura grilei, cu tot cu ramă. */
  size: number;
  durationMs: number;
  attacks: boolean;
}

export const DEFAULT_SETTINGS: DuelSettings = { players: 2, size: 8, durationMs: 180_000, attacks: true };
export const DURATION_CHOICES = [120_000, 180_000, 300_000];
export const SIZE_CHOICES = [
  { size: 7, label: 'Mică', hint: '6–7 cuvinte' },
  { size: 8, label: 'Medie', hint: '8–9 cuvinte' },
  { size: 10, label: 'Mare', hint: '12–14 cuvinte' },
];

export function describeSettings(s: DuelSettings): string {
  return `${s.players} jucători · grilă ${s.size}×${s.size} · ${s.durationMs / 60_000} minute · ${s.attacks ? 'cu puteri' : 'fără puteri'}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) throw new Error(res.status === 401 ? 'unauthorized' : res.status === 503 ? 'admin_off' : res.status === 400 ? 'invalid' : 'server');
  return res.json() as Promise<T>;
}

/** O integramă nouă, generată de server din biblioteca de cuvinte. */
export function generatePuzzle(size: number): Promise<Puzzle> {
  return request<Puzzle>(`/api/generate?size=${size}`);
}

/* ---------- biblioteca de cuvinte (admin) ---------- */

export interface LibraryWord {
  id: number;
  answer: string;
  display: string;
  clue: string;
  active: boolean;
}

export type WordInput = Pick<LibraryWord, 'display' | 'clue' | 'active'>;

function adminInit(password: string, method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { authorization: `Bearer ${password}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export const admin = {
  list: (pw: string) => request<{ words: LibraryWord[] }>('/api/admin/words', adminInit(pw, 'GET')).then((r) => r.words),
  add: (pw: string, word: WordInput) => request<LibraryWord>('/api/admin/words', adminInit(pw, 'POST', word)),
  update: (pw: string, id: number, word: WordInput) => request<LibraryWord>(`/api/admin/words/${id}`, adminInit(pw, 'PUT', word)),
  remove: (pw: string, id: number) => request<unknown>(`/api/admin/words/${id}`, adminInit(pw, 'DELETE')),
};

/* ---------- ce ține minte telefonul ---------- */

const NAME_KEY = 'integrame.name';

export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* fără stocare locală jocul merge la fel, doar nu ține minte numele */
  }
}
