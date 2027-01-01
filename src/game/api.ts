/** Momentul (în ms de la start) la care cineva a rezolvat un cuvânt. */
export interface RunClaim {
  word: number;
  atMs: number;
}

/** O cursă completă pe o grilă: devine adversarul celui provocat. */
export interface Run {
  totalMs: number;
  claims: RunClaim[];
}

/** Ce alege cel care trimite provocarea; se aplică duelului celui provocat. */
export interface DuelSettings {
  durationMs: number;
  attacks: boolean;
}

export const DEFAULT_SETTINGS: DuelSettings = { durationMs: 180_000, attacks: true };
export const DURATION_CHOICES = [120_000, 180_000, 300_000];

export function describeSettings(s: DuelSettings): string {
  return `${s.durationMs / 60_000} minute · ${s.attacks ? 'cu atacuri' : 'fără atacuri'}`;
}

export interface Attempt {
  name: string;
  mine: number;
  theirs: number;
  ms: number;
  createdAt: string;
}

export interface Challenge extends Run {
  id: string;
  puzzleId: string;
  creatorName: string;
  settings: DuelSettings;
  attempts: Attempt[];
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(res.status === 404 ? 'not_found' : 'server');
  return res.json() as Promise<T>;
}

export async function createChallenge(puzzleId: string, name: string, run: Run, settings: DuelSettings): Promise<string> {
  const { id } = await request<{ id: string }>('/api/challenges', { puzzleId, name, settings, ...run });
  return id;
}

export async function getChallenge(id: string): Promise<Challenge> {
  const c = await request<Challenge>(`/api/challenges/${encodeURIComponent(id)}`);
  // Provocările create înainte de ecranul de configurare nu au setări salvate.
  return { ...c, settings: { ...DEFAULT_SETTINGS, ...c.settings } };
}

export function addAttempt(id: string, attempt: Omit<Attempt, 'createdAt'>): Promise<unknown> {
  return request(`/api/challenges/${encodeURIComponent(id)}/attempts`, attempt);
}

/* Ce ține minte telefonul: numele jucătorului și provocările trimise de el. */

const NAME_KEY = 'integrame.name';
const MINE_KEY = 'integrame.mine';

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

function myChallenges(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(MINE_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberMine(id: string) {
  try {
    localStorage.setItem(MINE_KEY, JSON.stringify([...myChallenges(), id].slice(-50)));
  } catch {
    /* vezi saveName */
  }
}

export const isMine = (id: string) => myChallenges().includes(id);

export const challengeUrl = (id: string) => `${location.origin}/c/${id}`;
