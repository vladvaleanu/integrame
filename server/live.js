// Dueluri live: doi jucători, fiecare cu grila lui, în același timp.
//
// Reguli:
//   - fiecare jucător primește o grilă generată, diferită de a adversarului;
//   - un cuvânt rezolvat pe grila ta aduce POINTS.own puncte;
//   - un cuvânt rezolvat pe grila adversarului („atac”) aduce POINTS.raid puncte
//     și îl blochează: adversarul nu-l mai poate lua și nu-i vede literele;
//   - puterile se plătesc cu energie, câștigată din cuvinte și din timp.
//
// Camerele trăiesc în memoria procesului. E suficient pentru un singur server;
// pe mai multe instanțe, starea trebuie mutată într-un loc comun (de exemplu Redis).
//
// Clientul trimite:   create | peek | join | rejoin | claim | attack
// Serverul răspunde:  joined | peek | state | hit | did | note | error
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { SIZES } from './generate.js';

const RULES = {
  points: { own: 10, raid: 15 },
  maxEnergy: 5,
  startEnergy: 1,
  energyEveryMs: 12_000,
  cost: { freeze: 2, fog: 2, shield: 3, steal: 5 },
  /** Îngheț: adversarul nu poate tasta deloc. */
  freezeMs: 4_000,
  /** Ceață: adversarul nu-și vede definițiile. */
  fogMs: 6_000,
  /** Scut: nimeni nu poate ataca grila ta. */
  shieldMs: 10_000,
  countdownMs: 4_000,
  lobbyTtlMs: 15 * 60_000,
  /** Cât are un jucător deconectat ca să revină înainte să piardă meciul. */
  graceMs: 20_000,
  overTtlMs: 5 * 60_000,
  bot: { name: 'mara_bot', moveMinMs: 9_000, moveJitterMs: 7_000, raidChance: 0.25, powerMinMs: 18_000, powerJitterMs: 12_000 },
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

function scores(room) {
  const out = [0, 0];
  for (const c of room.claims) out[c.who] += c.who === c.board ? RULES.points.own : RULES.points.raid;
  return out;
}

/** `full` adaugă și grilele: se trimit doar când cineva intră sau pornește meciul. */
function snapshot(room, now, full) {
  return {
    t: 'state',
    room: room.id,
    phase: room.phase,
    settings: room.settings,
    players: room.players.map((p) => ({ name: p.name, online: p.bot || p.ws !== null })),
    claims: room.claims,
    scores: scores(room),
    energy: room.players.map((p) => p.energy),
    shieldMs: room.shieldUntil.map((t) => Math.max(0, t - now)),
    startsInMs: room.phase === 'countdown' ? Math.max(0, room.startAt - now) : 0,
    leftMs: room.phase === 'playing' ? Math.max(0, room.endAt - now) : room.phase === 'over' ? 0 : room.settings.durationMs,
    winner: room.winner,
    reason: room.reason,
    ...(full ? { puzzles: room.puzzles } : {}),
  };
}

function broadcast(room, full = false) {
  const snap = snapshot(room, Date.now(), full);
  for (const p of room.players) send(p.ws, snap);
}

function finish(room, reason, winner) {
  const s = scores(room);
  room.phase = 'over';
  room.reason = reason;
  room.winner = winner ?? (s[0] === s[1] ? null : s[0] > s[1] ? 0 : 1);
  room.overAt = Date.now();
}

const openWords = (room, board) => room.puzzles[board].words.map((_, i) => i).filter((w) => !room.claims.some((c) => c.board === board && c.word === w));

/** Un jucător ia un cuvânt de pe o grilă. Întoarce un cod dacă a fost refuzat. */
function doClaim(room, index, board, word) {
  if (room.phase !== 'playing' || !int(board, 0, 1) || !int(word, 0, room.puzzles[board].words.length - 1)) return 'invalid';
  if (room.claims.some((c) => c.board === board && c.word === word)) return 'taken';
  if (board !== index && Date.now() < room.shieldUntil[board]) return 'shielded';
  room.claims.push({ board, word, who: index });
  const me = room.players[index];
  me.energy = Math.min(RULES.maxEnergy, me.energy + 1);
  if (room.claims.length >= room.puzzles[0].words.length + room.puzzles[1].words.length) finish(room, 'all');
  return null;
}

function doAttack(room, index, kind) {
  const cost = RULES.cost[kind];
  const me = room.players[index];
  const other = room.players[1 - index];
  if (room.phase !== 'playing' || !room.settings.attacks || cost === undefined || me.energy < cost) return false;
  const now = Date.now();

  if (kind === 'steal') {
    // Furi un cuvânt pe care adversarul l-a rezolvat pe grila lui: devine atacul tău.
    const theirs = room.claims.filter((c) => c.who === 1 - index && c.board === 1 - index);
    if (theirs.length === 0) return false;
    theirs[Math.floor(Math.random() * theirs.length)].who = index;
  } else if (kind === 'shield') {
    room.shieldUntil[index] = now + RULES.shieldMs;
  } else {
    const ms = kind === 'freeze' ? RULES.freezeMs : RULES.fogMs;
    if (other.bot) {
      if (kind === 'freeze') other.frozenUntil = now + ms;
      else other.nextMoveAt += ms;
    } else {
      send(other.ws, { t: 'hit', kind, ms, by: me.name });
    }
  }
  me.energy -= cost;
  send(me.ws, { t: 'did', kind, to: other.name });
  return true;
}

/** Botul: rezolvă pe grila lui, din când în când atacă grila jucătorului și folosește puteri. */
function botTurn(room, index, now) {
  const bot = room.players[index];
  if (now < bot.frozenUntil) return;

  if (now >= bot.nextMoveAt) {
    bot.nextMoveAt = now + RULES.bot.moveMinMs + Math.random() * RULES.bot.moveJitterMs;
    const raidable = now >= room.shieldUntil[1 - index] ? openWords(room, 1 - index) : [];
    const own = openWords(room, index);
    const raid = raidable.length > 0 && (own.length === 0 || Math.random() < RULES.bot.raidChance);
    const list = raid ? raidable : own;
    if (list.length) doClaim(room, index, raid ? 1 - index : index, list[Math.floor(Math.random() * list.length)]);
  }

  if (room.phase === 'playing' && now >= bot.nextPowerAt) {
    bot.nextPowerAt = now + RULES.bot.powerMinMs + Math.random() * RULES.bot.powerJitterMs;
    const affordable = ['freeze', 'fog', 'shield'].filter((k) => RULES.cost[k] <= bot.energy);
    if (affordable.length) doAttack(room, index, affordable[Math.floor(Math.random() * affordable.length)]);
  }
}

/** Rulează o dată pe secundă: pornește meciuri, dă energie, mută botul, închide ce a expirat. */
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
      for (const p of room.players) {
        p.energyAt = now;
        p.nextMoveAt = now + RULES.bot.moveMinMs;
        p.nextPowerAt = now + RULES.bot.powerMinMs;
      }
    }
    if (room.phase === 'playing') {
      room.players.forEach((p, i) => {
        if (now - p.energyAt >= RULES.energyEveryMs) {
          p.energyAt = now;
          p.energy = Math.min(RULES.maxEnergy, p.energy + 1);
        }
        if (p.bot && room.phase === 'playing') botTurn(room, i, now);
      });
    }
    if (room.phase === 'playing') {
      const gone = room.players.findIndex((p) => !p.bot && p.ws === null && now - p.leftAt > RULES.graceMs);
      if (gone !== -1) finish(room, 'left', 1 - gone);
      else if (now >= room.endAt) finish(room, 'time');
    }
    broadcast(room);
  }
}

function newPlayer(name, ws, bot = false) {
  return { name, token: newId(12), ws, bot, energy: RULES.startEnergy, energyAt: 0, leftAt: 0, frozenUntil: 0, nextMoveAt: 0, nextPowerAt: 0 };
}

/**
 * Leagă duelurile live de un server HTTP existent, pe calea /ws.
 * @param makePuzzles (size) => [grila gazdei, grila invitatului]
 */
export function attachLive(httpServer, makePuzzles) {
  const handlers = {
    create(ws, m) {
      const s = m.settings && typeof m.settings === 'object' ? m.settings : {};
      const settings = {
        size: SIZES.includes(s.size) ? s.size : 8,
        durationMs: DURATIONS.includes(s.durationMs) ? s.durationMs : 180_000,
        attacks: s.attacks !== false,
      };
      const room = {
        id: newId(5),
        settings,
        puzzles: makePuzzles(settings.size),
        phase: 'lobby',
        players: [newPlayer(cleanName(m.name), ws)],
        claims: [],
        shieldUntil: [0, 0],
        createdAt: Date.now(),
        startAt: 0,
        endAt: 0,
        overAt: 0,
        winner: null,
        reason: null,
      };
      if (m.bot === true) {
        room.players.push(newPlayer(RULES.bot.name, null, true));
        room.phase = 'countdown';
        room.startAt = Date.now() + RULES.countdownMs;
      }
      rooms.set(room.id, room);
      ws.seat = { room: room.id, index: 0 };
      send(ws, { t: 'joined', room: room.id, token: room.players[0].token, you: 0 });
      broadcast(room, true);
    },

    peek(ws, m) {
      const room = rooms.get(m.room);
      if (!room) return send(ws, { t: 'error', code: 'not_found' });
      send(ws, { t: 'peek', host: room.players[0].name, settings: room.settings, open: room.phase === 'lobby' && room.players.length < 2 });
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
      broadcast(room, true);
    },

    rejoin(ws, m) {
      const room = rooms.get(m.room);
      const index = room ? room.players.findIndex((p) => !p.bot && p.token === m.token) : -1;
      if (index === -1) return send(ws, { t: 'error', code: 'not_found' });
      const player = room.players[index];
      if (player.ws && player.ws !== ws) player.ws.close();
      player.ws = ws;
      ws.seat = { room: room.id, index };
      send(ws, { t: 'joined', room: room.id, token: player.token, you: index });
      broadcast(room, true);
    },

    /** Clientul anunță că a completat corect un cuvânt. Primul sosit îl ia. */
    claim(ws, m, room, index) {
      const refused = doClaim(room, index, m.board, m.word);
      if (refused === 'shielded') send(ws, { t: 'note', code: 'shielded' });
      if (!refused) broadcast(room);
    },

    attack(ws, m, room, index) {
      if (doAttack(room, index, m.kind)) broadcast(room);
    },
  };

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
