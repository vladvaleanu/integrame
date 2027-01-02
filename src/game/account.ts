import { ApiError } from './api';

export interface User {
  id: number;
  username: string;
  displayName: string;
  color: string;
  createdAt: string;
}

export interface MatchSummary {
  playedAt: string;
  category: string | null;
  seats: number;
  hasBot: boolean;
  players: { name: string; score: number; place: number; me: boolean }[];
}

export interface Stats {
  /** Dueluri cu oameni: doar ele contează la victorii și în clasament. */
  duels: number;
  wins: number;
  /** Meciuri cu boți, ținute separat ca antrenament. */
  botMatches: number;
  raids: number;
  points: number;
  solos: number;
  bestSoloMs: number | null;
  /** Cuvinte propuse de acest cont și aprobate. */
  contributions: number;
  recent: MatchSummary[];
}

export interface RankedPlayer {
  username: string;
  displayName: string;
  color: string;
  wins: number;
  duels: number;
}

export interface Friend {
  id: number;
  username: string;
  displayName: string;
  color: string;
  /** Are jocul deschis chiar acum. */
  online: boolean;
}

export interface FriendLists {
  friends: Friend[];
  /** Cereri primite, care așteaptă răspunsul tău. */
  incoming: Friend[];
  /** Cereri trimise de tine, încă fără răspuns. */
  outgoing: Friend[];
}

/** Legătura dintre contul curent și un profil. */
export type Relation = 'none' | 'self' | 'friends' | 'outgoing' | 'incoming';

export const AVATAR_COLORS = ['orange', 'blue', 'purple', 'mint', 'yellow', 'pink'];

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('network');
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string' ? (data as { error: string }).error : 'server');
  return data as T;
}

/**
 * Contul curent, ținut și aici pentru părțile de joc care doar îl citesc
 * (de exemplu câmpul de nume). Sursa de adevăr rămâne starea din App.
 */
export const session: { user: User | null } = { user: null };

const keep = (r: { user: User | null }) => {
  session.user = r.user;
  return r.user;
};

export const fetchMe = () => call<{ user: User | null }>('/api/me').then(keep);
export const register = (username: string, password: string) => call<{ user: User }>('/api/auth/register', 'POST', { username, password }).then(keep) as Promise<User>;
export const login = (username: string, password: string) => call<{ user: User }>('/api/auth/login', 'POST', { username, password }).then(keep) as Promise<User>;
export const logout = () => call<unknown>('/api/auth/logout', 'POST').then(() => keep({ user: null }));
export const updateMe = (change: { displayName?: string; color?: string }) => call<{ user: User }>('/api/me', 'PUT', change).then(keep) as Promise<User>;
export const fetchProfile = (username: string) => call<{ user: User; stats: Stats; relation: Relation }>(`/api/users/${encodeURIComponent(username)}`);

export const fetchFriends = () => call<FriendLists>('/api/friends');
/** Trimite o cerere de prietenie. 'accepted' = celălalt îți ceruse deja, deci sunteți prieteni. */
export const addFriend = (username: string) => call<{ result: 'sent' | 'accepted' | 'already' }>('/api/friends', 'POST', { username }).then((r) => r.result);
export const acceptFriend = (username: string) => call<unknown>(`/api/friends/${encodeURIComponent(username)}/accept`, 'POST');
/** Șterge prietenul, refuză cererea lui sau o retrage pe a ta. */
export const removeFriend = (username: string) => call<unknown>(`/api/friends/${encodeURIComponent(username)}`, 'DELETE');
export const fetchLeaderboard = () => call<{ players: RankedPlayer[] }>('/api/leaderboard').then((r) => r.players);

/** Salvează o integramă Solo terminată. Fără cont nu face nimic. */
export function recordSolo(title: string, ms: number, hints: number) {
  if (!session.user) return;
  call('/api/solo-results', 'POST', { title, ms, hints }).catch(() => undefined); // statistica nu trebuie să strice jocul
}

export const initials = (name: string) => name.trim().slice(0, 2).toUpperCase() || '?';
