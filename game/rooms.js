'use strict';
/* Salas privadas para dois: criação (só o anfitrião, com palavra-passe), entrada, configuração,
   ações de jogo e a visão do estado que cada jogador recebe. */
const crypto = require('crypto');
const T = require('./tracks');
const Q = require('./questions');
const R = require('./rules');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const COLORS = ['rubi', 'safira'];
const ROOM_TTL = 1000 * 60 * 60 * 24 * 180; // salas sem atividade há 6 meses são apagadas

const cleanText = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanName = (v) => cleanText(v, 24) || 'Jogador';
const token = () => crypto.randomBytes(24).toString('hex');
const sameSecret = (a, b) => {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};

function defaultSettings() {
  return { mode: 'classico', track: 'c50', cats: Q.ORDER.slice(), surprise: true, first: 'aleatorio' };
}

class RoomManager {
  constructor({ store, adminPassword = '', rnd = Math.random } = {}) {
    this.store = store;
    this.adminPassword = adminPassword;
    this.rnd = rnd;
    this.rooms = new Map();
    this.online = new Map(); // code -> [Set(socketIds), Set(socketIds)]
  }

  load() {
    const now = Date.now();
    for (const r of this.store.all('rooms')) {
      if (now - (r.updatedAt || 0) > ROOM_TTL) { this.store.del('rooms', r.code); continue; }
      this.rooms.set(r.code, r);
    }
    return this.rooms.size;
  }

  save(room) { room.updatedAt = Date.now(); this.store.put('rooms', room.code, room); }
  get(code) { return this.rooms.get(String(code || '').trim().toUpperCase()); }

  newCode() {
    for (;;) {
      let c = '';
      const b = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) c += CODE_ALPHABET[b[i] % CODE_ALPHABET.length];
      if (!this.rooms.has(c)) return c;
    }
  }

  checkPassword(password) {
    if (!this.adminPassword) throw new R.GameError('O administrador ainda não configurou ADMIN_PASSWORD no Render.');
    if (!sameSecret(password || '', this.adminPassword)) throw new R.GameError('Palavra-passe de administrador incorreta.');
  }

  create(name, password) {
    this.checkPassword(password);
    const code = this.newCode();
    const room = {
      code, createdAt: Date.now(), updatedAt: Date.now(), phase: 'lobby', settings: defaultSettings(),
      players: [{ name: cleanName(name), token: token(), color: COLORS[0], joinedAt: Date.now() }],
      match: null, matchNo: 0, history: [], chat: [], qUsed: {}, cUsed: {}, lastCat: null, qCount: 0
    };
    this.system(room, `Sala criada por ${room.players[0].name}. À espera do segundo jogador…`);
    this.rooms.set(code, room);
    this.save(room);
    return { room, seat: 0, token: room.players[0].token };
  }

  /** Entrada ou regresso. Com token válido recupera o lugar; sem token só entra se houver lugar livre. */
  join(code, name, tok) {
    const room = this.get(code);
    if (!room) throw new R.GameError('Essa sala não existe ou já foi encerrada. Confirma o código ou o link.');
    if (tok) {
      const seat = room.players.findIndex((p) => p && sameSecret(p.token, tok));
      if (seat >= 0) return { room, seat, token: room.players[seat].token, back: true };
    }
    if (room.players.length >= 2) throw new R.GameError('Esta sala já tem dois jogadores. Só os dois podem jogar aqui.');
    const p = { name: cleanName(name), token: token(), color: COLORS[1], joinedAt: Date.now() };
    room.players.push(p);
    this.system(room, `${p.name} entrou na sala. ❤️`);
    this.save(room);
    return { room, seat: 1, token: p.token, back: false };
  }

  system(room, text) {
    room.chat.push({ id: crypto.randomBytes(5).toString('hex'), system: true, text, ts: Date.now() });
    if (room.chat.length > 150) room.chat.splice(0, room.chat.length - 150);
  }

  chat(room, seat, text) {
    const t = cleanText(text, 300);
    if (!t) throw new R.GameError('Mensagem vazia.');
    room.chat.push({ id: crypto.randomBytes(5).toString('hex'), seat, name: room.players[seat].name, text: t, ts: Date.now() });
    if (room.chat.length > 150) room.chat.splice(0, room.chat.length - 150);
    this.save(room);
  }

  // ------------------------------------------------------------------ configuração (só o anfitrião)
  settings(room, seat, body) {
    if (seat !== 0) throw new R.GameError('Só o anfitrião pode mudar a configuração.');
    if (room.phase === 'playing') throw new R.GameError('A configuração fica bloqueada durante a partida.');
    const s = room.settings;
    const b = body || {};
    if (b.mode === 'classico') { s.mode = 'classico'; s.track = 'c50'; }
    if (b.mode === 'aventura') { s.mode = 'aventura'; if (s.track === 'c50') s.track = 'a70'; }
    if (b.track && T.TRACKS[b.track]) { s.track = b.track; s.mode = T.TRACKS[b.track].mode; }
    if (Array.isArray(b.cats)) s.cats = Q.cleanCats(b.cats);
    if (typeof b.surprise === 'boolean') s.surprise = b.surprise;
    if (['aleatorio', 'anfitriao', 'convidado'].includes(b.first)) s.first = b.first;
    if (room.phase === 'finished') { room.phase = 'lobby'; room.match = null; }
    this.save(room);
  }

  start(room, seat) {
    if (seat !== 0) throw new R.GameError('Só o anfitrião pode começar a partida.');
    if (room.players.length < 2) throw new R.GameError('Espera que o segundo jogador entre.');
    if (room.phase === 'playing') throw new R.GameError('A partida já começou.');
    if (!room.settings.cats.length) throw new R.GameError('Escolhe pelo menos uma categoria de perguntas.');
    R.newMatch(room, this.rnd);
    this.system(room, `🎲 Partida ${room.matchNo} a começar! Boa sorte aos dois.`);
    this.save(room);
  }

  /** Volta à configuração (a partida em curso termina sem vencedor). */
  reset(room, seat) {
    if (seat !== 0) throw new R.GameError('Só o anfitrião pode reiniciar.');
    if (room.phase === 'lobby') return;
    room.phase = 'lobby';
    room.match = null;
    this.system(room, `${room.players[0].name} reiniciou: de volta à configuração.`);
    this.save(room);
  }

  rematch(room, seat) {
    if (seat !== 0) throw new R.GameError('Só o anfitrião pode começar uma nova partida.');
    if (room.phase !== 'finished') throw new R.GameError('A partida ainda não terminou.');
    room.phase = 'lobby';
    this.start(room, seat);
  }

  // ------------------------------------------------------------------ jogo
  act(room, seat, a) {
    const type = String(a && a.type || '');
    const m = room.match;
    if (room.phase !== 'playing' || !m) throw new R.GameError('A partida não está a decorrer.');
    const landerOffline = m.pending ? !this.isOnline(room.code, m.pending.lander) : false;
    let ev = null;
    if (type === 'roll') ev = R.roll(room, seat, this.rnd);
    else if (type === 'choose') R.choose(room, seat, a.value, this.rnd, landerOffline);
    else if (type === 'card') ev = R.cardAction(room, seat, String(a.action || ''), this.rnd, landerOffline);
    else if (type === 'item') R.useItem(room, seat, String(a.item || ''));
    else throw new R.GameError('Ação desconhecida.');
    if (room.phase === 'finished') this.system(room, `👑 ${room.players[room.match.winner].name} venceu a partida ${room.match.no}!`);
    this.save(room);
    return ev;
  }

  // ------------------------------------------------------------------ presença
  attach(code, seat, sid) {
    if (!this.online.has(code)) this.online.set(code, [new Set(), new Set()]);
    this.online.get(code)[seat].add(sid);
  }
  detach(code, seat, sid) { const o = this.online.get(code); if (o) o[seat].delete(sid); }
  isOnline(code, seat) { const o = this.online.get(code); return !!(o && o[seat] && o[seat].size); }

  // ------------------------------------------------------------------ o que cada jogador vê
  view(room, seat) {
    const m = room.match;
    const wins = [0, 0];
    for (const h of room.history || []) wins[h.winner]++;
    return {
      code: room.code, me: seat, host: seat === 0, phase: room.phase,
      players: room.players.map((p, i) => ({ name: p.name, color: p.color, online: this.isOnline(room.code, i) })),
      settings: room.settings,
      match: m ? {
        no: m.no, track: m.track, mode: m.mode, len: m.len, cats: m.cats, surprise: m.surprise,
        pos: m.pos, turn: m.turn, phase: m.phase, pending: m.pending, items: m.items, clover: m.clover,
        seq: m.seq, last: m.last, log: m.log.slice(-14), turns: m.turns, winner: m.winner,
        startedAt: m.startedAt, finishedAt: m.finishedAt, stats: m.stats
      } : null,
      history: (room.history || []).slice(-12).reverse(),
      totals: { matches: (room.history || []).length, wins, questions: room.qCount || 0 },
      catLeft: Object.fromEntries(Q.ORDER.map((c) => [c, Q.remaining(room, c)])),
      chat: room.chat.slice(-60),
      serverTime: Date.now()
    };
  }
}

module.exports = { RoomManager, defaultSettings, cleanText, cleanName };
