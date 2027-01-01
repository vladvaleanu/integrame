// Dueluri live: doi jucători, aceeași grilă, în același timp.
//
// Camerele trăiesc în memoria procesului. E suficient pentru un singur server;
// când jocul rulează pe mai multe instanțe, starea trebuie mutată într-un loc
// comun (de exemplu Redis), altfel doi jucători pot ajunge pe servere diferite.
//
// Clientul trimite:   create | peek | join | rejoin | claim | attack
// Serverul răspunde:  joined | peek | state (starea completă a camerei) | hit | did | error
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';

const RULES = {
  maxEnergy: 5,
  startEnergy: 1,
  energyEveryMs: 12_000,
  cost: { freeze: 2, fog: 3, steal: 5 },
  freezeMs: 5_000,
  fogMs: 6_000,
  countdownMs: 4_000,
  /** Cât rămâne deschisă o cameră în care nu a intrat al doilea jucător. */
  lobbyTtlMs: 15 * 60_000,
  /** Cât are un jucător deconectat ca să revină înainte să piardă meciul. */
  graceMs: 20_000,
  overTtlMs: 5 * 60_000,
};
const DURATIONS = [120_000, 180_000, 300_000];

const rooms = new Map();

const newId = (bytes) => randomBytes(bytes).toString('base64url');
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

function cleanName(v) {
  const name = typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) : '';
  return name || 'anonim';
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function snapshot(room, now) {
  return {
    t: 'state',
    room: room.id,
    phase: room.phase,
    puzzleId: room.puzzleId,
    settings: room.settings,
    players: room.players.map((p) => ({ name: p.name, online: p.ws !== null })),
    claims: room.claims,
    energy: room.players.map((p) => p.energy),
    startsInMs: room.phase === 'countdown' ? Math.max(0, room.startAt - now) : 0,
    leftMs: room.phase === 'playing' ? Math.max(0, room.endAt - now) : room.phase === 'over' ? 0 : room.settings.durationMs,
    winner: room.winner,
    reason: room.reason,
  };
}

function broadcast(room) {
  const snap = snapshot(room, Date.now());
  for (const p of room.players) send(p.ws, snap);
}

function finish(room, reason, winner) {
  const score = (i) => room.claims.filter((c) => c.who === i).length;
  room.phase = 'over';
  room.reason = reason;
  room.winner = winner ?? (score(0) === score(1) ? null : score(0) > score(1) ? 0 : 1);
  room.overAt = Date.now();
}

/** Rulează o dată pe secundă: pornește meciuri, dă energie, închide ce a expirat. */
function tick() {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.phase === 'lobby') {
      if (now - room.createdAt > RULES.lobbyTtlMs) rooms.delete(room.id);
      continue;
    }
    if (room.phase === 'over') {
      if (now - room.overAt > RULES.overTtlMs) rooms.delete(room.id);
      continue;
    }
    if (room.phase === 'countdown' && now >= room.startAt) {
      room.phase = 'playing';
      room.endAt = now + room.settings.durationMs;
      for (const p of room.players) p.energyAt = now;
    }
    if (room.phase === 'playing') {
      for (const p of room.players) {
        if (now - p.energyAt >= RULES.energyEveryMs) {
          p.energyAt = now;
          p.energy = Math.min(RULES.maxEnergy, p.energy + 1);
        }
      }
      const gone = room.players.findIndex((p) => p.ws === null && now - p.leftAt > RULES.graceMs);
      if (gone !== -1) finish(room, 'left', 1 - gone);
      else if (now >= room.endAt) finish(room, 'time');
    }
    broadcast(room);
  }
}

function newPlayer(name, ws) {
  return { name, token: newId(12), ws, energy: RULES.startEnergy, energyAt: 0, leftAt: 0 };
}

const handlers = {
  create(ws, m) {
    if (typeof m.puzzleId !== 'string' || !/^[a-z0-9-]{1,40}$/.test(m.puzzleId) || !int(m.words, 1, 99)) return send(ws, { t: 'error', code: 'invalid' });
    const s = m.settings && typeof m.settings === 'object' ? m.settings : {};
    const room = {
      id: newId(5),
      puzzleId: m.puzzleId,
      words: m.words,
      settings: { durationMs: DURATIONS.includes(s.durationMs) ? s.durationMs : 180_000, attacks: s.attacks !== false },
      phase: 'lobby',
      players: [newPlayer(cleanName(m.name), ws)],
      claims: [],
      createdAt: Date.now(),
      startAt: 0,
      endAt: 0,
      overAt: 0,
      winner: null,
      reason: null,
    };
    rooms.set(room.id, room);
    ws.seat = { room: room.id, index: 0 };
    send(ws, { t: 'joined', room: room.id, token: room.players[0].token, you: 0 });
    broadcast(room);
  },

  peek(ws, m) {
    const room = rooms.get(m.room);
    if (!room) return send(ws, { t: 'error', code: 'not_found' });
    send(ws, { t: 'peek', host: room.players[0].name, puzzleId: room.puzzleId, settings: room.settings, open: room.phase === 'lobby' && room.players.length < 2 });
  },

  join(ws, m) {
    const room = rooms.get(m.room);
    if (!room) return send(ws, { t: 'error', code: 'not_found' });
    if (room.phase !== 'lobby' || room.players.length >= 2) return send(ws, { t: 'error', code: 'full' });
    const player = newPlayer(cleanName(m.name), ws);
    room.players.push(player);
    room.phase = 'countdown';
    room.startAt = Date.now() + RULES.countdownMs;
    ws.seat = { room: room.id, index: 1 };
    send(ws, { t: 'joined', room: room.id, token: player.token, you: 1 });
    broadcast(room);
  },

  rejoin(ws, m) {
    const room = rooms.get(m.room);
    const index = room ? room.players.findIndex((p) => p.token === m.token) : -1;
    if (index === -1) return send(ws, { t: 'error', code: 'not_found' });
    const player = room.players[index];
    if (player.ws && player.ws !== ws) player.ws.close();
    player.ws = ws;
    ws.seat = { room: room.id, index };
    send(ws, { t: 'joined', room: room.id, token: player.token, you: index });
    broadcast(room);
  },

  /** Clientul anunță că a completat corect un cuvânt. Primul sosit îl ia. */
  claim(ws, m, room, index) {
    if (room.phase !== 'playing' || !int(m.word, 0, room.words - 1)) return;
    if (room.claims.some((c) => c.word === m.word)) return;
    room.claims.push({ word: m.word, who: index });
    const me = room.players[index];
    me.energy = Math.min(RULES.maxEnergy, me.energy + 1);
    if (room.claims.length >= room.words) finish(room, 'all');
    broadcast(room);
  },

  attack(ws, m, room, index) {
    const cost = RULES.cost[m.kind];
    const me = room.players[index];
    if (room.phase !== 'playing' || !room.settings.attacks || cost === undefined || me.energy < cost) return;
    const other = room.players[1 - index];

    if (m.kind === 'steal') {
      const theirs = room.claims.filter((c) => c.who === 1 - index);
      if (theirs.length === 0) return;
      theirs[Math.floor(Math.random() * theirs.length)].who = index;
    } else {
      send(other.ws, { t: 'hit', kind: m.kind, ms: m.kind === 'freeze' ? RULES.freezeMs : RULES.fogMs, by: me.name });
    }
    me.energy -= cost;
    send(ws, { t: 'did', kind: m.kind, to: other.name });
    broadcast(room);
  },
};

/** Leagă duelurile live de un server HTTP existent, pe calea /ws. */
export function attachLive(httpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  httpServer.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    if (pathname !== '/ws') return; // alte upgrade-uri (de exemplu HMR-ul Vite) nu sunt ale noastre
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  wss.on('connection', (ws) => {
    ws.seat = null;
    ws.on('message', (raw) => {
      let m;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!m || typeof m !== 'object' || typeof m.t !== 'string' || !Object.hasOwn(handlers, m.t)) return;
      try {
        if (m.t === 'claim' || m.t === 'attack') {
          const room = ws.seat && rooms.get(ws.seat.room);
          if (room) handlers[m.t](ws, m, room, ws.seat.index);
        } else {
          handlers[m.t](ws, m);
        }
      } catch (err) {
        console.error(err);
      }
    });

    ws.on('close', () => {
      const room = ws.seat && rooms.get(ws.seat.room);
      if (!room) return;
      const player = room.players[ws.seat.index];
      if (player.ws !== ws) return; // a revenit deja pe altă conexiune
      player.ws = null;
      player.leftAt = Date.now();
      broadcast(room);
    });
  });

  const timer = setInterval(tick, 1000);
  timer.unref();
  return wss;
}
