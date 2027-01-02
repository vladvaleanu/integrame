import type { Puzzle } from './board';

/** Ce alege gazda unui duel; se aplică tuturor jucătorilor. */
export interface DuelSettings {
  /** Câți jucători: 2 sau 3. */
  players: number;
  /** Latura grilei, cu tot cu ramă. */
  size: number;
  durationMs: number;
  attacks: boolean;
  /** Categoria din care se generează grilele; null = toată biblioteca. */
  category: number | null;
  /** Numele categoriei, completat de server. */
  categoryName?: string | null;
}

export const DEFAULT_SETTINGS: DuelSettings = { players: 2, size: 8, durationMs: 180_000, attacks: true, category: null };
export const DURATION_CHOICES = [120_000, 180_000, 300_000];
export const SIZE_CHOICES = [
  { size: 7, label: 'Mică', hint: '6–7 cuvinte' },
  { size: 8, label: 'Medie', hint: '8–9 cuvinte' },
  { size: 10, label: 'Mare', hint: '12–14 cuvinte' },
];

export function describeSettings(s: DuelSettings): string {
  return `${s.categoryName ?? 'toate categoriile'} · ${s.players} jucători · grilă ${s.size}×${s.size} · ${s.durationMs / 60_000} minute · ${s.attacks ? 'cu puteri' : 'fără puteri'}`;
}

/** Eroare de la server, cu codul ei (de exemplu „unauthorized”, „too_few_words”). */
export class ApiError extends Error {
  constructor(
    public code: string,
    public detail: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError('network');
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    throw new ApiError(typeof detail.error === 'string' ? detail.error : 'server', detail);
  }
  return body as T;
}

const json = (method: string, body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

/* ---------- pentru jucători ---------- */

/** O categorie care se poate juca. `by` e cine a propus-o, dacă vine din comunitate. */
export interface Category {
  id: number;
  slug: string;
  name: string;
  description: string;
  words: number;
  by: string | null;
}

export const listCategories = () => request<{ categories: Category[] }>('/api/categories').then((r) => r.categories);

/** O integramă nouă, generată de server din biblioteca de cuvinte. */
export function generatePuzzle(size: number, category: number | null = null): Promise<Puzzle> {
  return request<Puzzle>(`/api/generate?size=${size}${category === null ? '' : `&category=${category}`}`);
}

export interface Proposal {
  author: string;
  /** Categoria existentă pentru care propui cuvinte… */
  categoryId?: number;
  /** …sau o categorie nouă. */
  category?: { name: string; description: string };
  words: { display: string; clue: string }[];
}

export const sendProposal = (p: Proposal) => request<{ added: number }>('/api/proposals', json('POST', p));

/* ---------- biblioteca de cuvinte (admin) ---------- */

export interface LibraryWord {
  id: number;
  answer: string;
  display: string;
  clue: string;
  active: boolean;
  categoryId: number | null;
  /** 'proposed' = vine din comunitate și așteaptă aprobarea. */
  status: 'approved' | 'proposed';
  proposedBy: string | null;
}

export type WordInput = Pick<LibraryWord, 'display' | 'clue' | 'active' | 'categoryId' | 'status'>;

export interface LibraryCategory {
  id: number;
  slug: string;
  name: string;
  description: string;
  /** active = o văd jucătorii; hidden = doar în admin; proposed = așteaptă aprobarea. */
  status: 'active' | 'hidden' | 'proposed';
  proposedBy: string | null;
}

export type CategoryInput = Pick<LibraryCategory, 'name' | 'description' | 'status'>;

export interface Library {
  words: LibraryWord[];
  categories: LibraryCategory[];
  /** Câte cuvinte active îi trebuie unei categorii ca să apară la jucători. */
  minCategoryWords: number;
}

const auth = (pw: string) => ({ authorization: `Bearer ${pw}` });

export const admin = {
  library: (pw: string) => request<Library>('/api/admin/library', { headers: auth(pw) }),
  addWord: (pw: string, w: WordInput) => request<LibraryWord>('/api/admin/words', json('POST', w, auth(pw))),
  updateWord: (pw: string, id: number, w: WordInput) => request<LibraryWord>(`/api/admin/words/${id}`, json('PUT', w, auth(pw))),
  removeWord: (pw: string, id: number) => request<unknown>(`/api/admin/words/${id}`, { method: 'DELETE', headers: auth(pw) }),
  addCategory: (pw: string, c: CategoryInput) => request<LibraryCategory>('/api/admin/categories', json('POST', c, auth(pw))),
  updateCategory: (pw: string, id: number, c: CategoryInput) => request<LibraryCategory>(`/api/admin/categories/${id}`, json('PUT', c, auth(pw))),
  removeCategory: (pw: string, id: number) => request<unknown>(`/api/admin/categories/${id}`, { method: 'DELETE', headers: auth(pw) }),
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
