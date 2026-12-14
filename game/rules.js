'use strict';
/* Regras do Jogo da Glória 2.0 — tudo decidido aqui, no servidor.
   Cada função recebe a sala, o lugar do jogador (0 = anfitrião, 1 = convidado) e um gerador aleatório. */
const T = require('./tracks');
const Q = require('./questions');

const ITEMS = {
  escudo:  { icon: '🛡️', name: 'Escudo', desc: 'Protege-te automaticamente do próximo recuo ou troca.' },
  trevo:   { icon: '🍀', name: 'Trevo da sorte', desc: 'Ativa antes de lançar: lanças dois dados e ficas com o melhor.' },
  estrela: { icon: '⭐', name: 'Estrela', desc: 'Avanças 2 casas de imediato.' }
};
const MAX_ITEMS = 3;
const MAX_REROLLS = 3;
const THEME = { amor: 'amor', memoria: 'memorias', imaginacao: 'imaginacao' };

class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

const blankStats = () => ({ rolls: 0, sum: 0, sixes: 0, questions: 0, challenges: 0, skipped: 0, specials: 0, bonus: 0, penalties: 0 });

function newMatch(room, rnd) {
  const s = room.settings;
  const first = s.first === 'anfitriao' ? 0 : s.first === 'convidado' ? 1 : (rnd() < 0.5 ? 0 : 1);
  room.matchNo = (room.matchNo || 0) + 1;
  room.match = {
    no: room.matchNo, track: s.track, mode: T.TRACKS[s.track].mode, len: T.TRACKS[s.track].len,
    cats: s.cats.slice(), surprise: !!s.surprise,
    pos: [1, 1], turn: first, phase: 'roll', pending: null, extra: false,
    items: [[], []], clover: [false, false],
    seq: 0, last: null, log: [], moves: [], turns: 0,
    startedAt: Date.now(), finishedAt: null, winner: null,
    stats: [blankStats(), blankStats()]
  };
  room.phase = 'playing';
  log(room, null, '🎲', `Partida ${room.matchNo} começou: ${T.TRACKS[s.track].name}. Começa ${room.players[first].name}.`);
  return room.match;
}

function log(room, seat, icon, text) {
  const m = room.match;
  m.log.push({ seq: m.seq, seat, icon, text, ts: Date.now() });
  if (m.log.length > 40) m.log.splice(0, m.log.length - 40);
}

const name = (room, seat) => room.players[seat].name;
const other = (seat) => 1 - seat;

// ------------------------------------------------------------------ lançar o dado
function roll(room, seat, rnd) {
  const m = room.match;
  if (!m || room.phase !== 'playing') fail('A partida ainda não começou.');
  if (m.phase !== 'roll') fail('Ainda há uma carta ou escolha por resolver.');
  if (m.turn !== seat) fail('Não é a tua vez.');
  const d1 = 1 + Math.floor(rnd() * 6);
  const dice = [d1];
  if (m.clover[seat]) { dice.push(1 + Math.floor(rnd() * 6)); m.clover[seat] = false; }
  const value = Math.max(...dice);
  const from = m.pos[seat];
  const to = Math.min(m.len, from + value);
  const path = [];
  for (let p = from + 1; p <= to; p++) path.push(p);
  m.pos[seat] = to;
  const st = m.stats[seat];
  st.rolls++; st.sum += value; if (value === 6) st.sixes++;
  m.seq++;
  const ev = { seq: m.seq, type: 'roll', seat, dice, value, from, to, path, effects: [], landed: null };
  m.last = ev;
  m.moves.push({ seq: m.seq, seat, dice, from, to, ts: Date.now() });
  if (m.moves.length > 300) m.moves.splice(0, m.moves.length - 300);
  log(room, seat, '🎲', `${name(room, seat)} tirou ${value}${dice.length > 1 ? ` (trevo: ${dice.join(' e ')})` : ''} e foi para a casa ${to}.`);
  if (to >= m.len) return win(room, seat, ev);
  land(room, seat, rnd, ev);
  return ev;
}

// ------------------------------------------------------------------ casa onde se caiu
function land(room, seat, rnd, ev) {
  const m = room.match;
  const type = T.tileType(m.track, m.pos[seat]);
  ev.landed = type;
  ev.tile = m.pos[seat];
  if (type !== 'normal' && type !== 'inicio') m.stats[seat].specials++;
  const tile = T.TILES[type];
  switch (type) {
    case 'pergunta': case 'duelo': case 'amor': case 'memoria': case 'imaginacao': {
      const theme = THEME[type];
      if (theme && m.cats.includes(theme)) return questionCard(room, seat, rnd, theme, type);
      if (m.surprise || m.cats.length === 1) return questionCard(room, seat, rnd, m.surprise ? Q.surpriseCat(room, m.cats, rnd) : m.cats[0], type);
      return choice(room, seat, type, 'cat', m.cats.slice());
    }
    case 'beijo': return challengeCard(room, seat, rnd, 'carinho', type);
    case 'diversao': return challengeCard(room, seat, rnd, 'diversao', type);
    case 'cumplicidade': return challengeCard(room, seat, rnd, 'cumplicidade', type, { shared: true });
    case 'escolha': {
      const a = Q.drawChallenge(room, 'carinho', rnd);
      const b = Q.drawChallenge(room, 'diversao', rnd);
      return choice(room, seat, type, 'escolha', [a, b]);
    }
    case 'atalho': {
      const target = Number(T.TRACKS[m.track].shortcuts[m.pos[seat]]);
      return choice(room, seat, type, 'atalho', ['ponte', 'seguir'], { target });
    }
    case 'surpresa': return surprise(room, seat, rnd, ev);
    case 'tesouro': giveItem(room, seat, rnd, ev); return endTurn(room);
    case 'sorte':
      if (rnd() < 0.5) {
        m.extra = true; ev.effects.push({ kind: 'extra', seat });
        m.stats[seat].bonus++;
        log(room, seat, tile.icon, `${name(room, seat)} caiu na Casa da Sorte: joga outra vez!`);
        return endTurn(room);
      }
      log(room, seat, tile.icon, `${name(room, seat)} caiu na Casa da Sorte: avança 3 casas!`);
      m.stats[seat].bonus++;
      if (move(room, seat, 3, ev, 'sorte')) return;
      return endTurn(room);
    case 'recuo': {
      const k = 2 + Math.floor(rnd() * 3);
      if (useShield(room, seat, ev, `o recuo de ${k} casas`)) return endTurn(room);
      log(room, seat, tile.icon, `${name(room, seat)} caiu na Casa do Recuo e volta ${k} casas.`);
      m.stats[seat].penalties++;
      move(room, seat, -k, ev, 'recuo');
      return endTurn(room);
    }
    case 'troca': {
      const o = other(seat);
      if (m.pos[o] <= m.pos[seat]) {
        log(room, seat, tile.icon, `${name(room, seat)} caiu na Casa da Troca, mas já vai à frente: fica tudo igual.`);
        return endTurn(room);
      }
      if (useShield(room, o, ev, 'a troca de lugares')) return endTurn(room);
      const a = m.pos[seat], b = m.pos[o];
      m.pos[seat] = b; m.pos[o] = a;
      ev.effects.push({ kind: 'swap', seat, pos: [m.pos[0], m.pos[1]] });
      m.stats[seat].bonus++; m.stats[o].penalties++;
      log(room, seat, tile.icon, `${name(room, seat)} trocou de lugar com ${name(room, o)}: casa ${a} ↔ ${b}.`);
      return endTurn(room);
    }
    default:
      return endTurn(room);
  }
}

function surprise(room, seat, rnd, ev) {
  const m = room.match;
  const options = [['avanca', 22], ['joga', 14], ['tesouro', 14], ['mensagem', 26], ['pergunta', 24]];
  let x = rnd() * options.reduce((s, o) => s + o[1], 0);
  let pick = options[0][0];
  for (const [k, w] of options) { x -= w; if (x <= 0) { pick = k; break; } }
  ev.surprise = pick;
  const who = name(room, seat);
  if (pick === 'avanca') {
    log(room, seat, '🎁', `Surpresa! ${who} avança 2 casas.`);
    m.stats[seat].bonus++;
    if (move(room, seat, 2, ev, 'surpresa')) return;
    return endTurn(room);
  }
  if (pick === 'joga') {
    m.extra = true; ev.effects.push({ kind: 'extra', seat });
    m.stats[seat].bonus++;
    log(room, seat, '🎁', `Surpresa! ${who} joga outra vez.`);
    return endTurn(room);
  }
  if (pick === 'tesouro') { giveItem(room, seat, rnd, ev); return endTurn(room); }
  if (pick === 'pergunta') {
    log(room, seat, '🎁', `Surpresa! Sai uma pergunta-mistério para ${who}.`);
    return questionCard(room, seat, rnd, Q.surpriseCat(room, m.cats, rnd), 'surpresa');
  }
  log(room, seat, '🎁', `Surpresa! ${who} tem uma missão especial.`);
  return challengeCard(room, seat, rnd, 'surpresa', 'surpresa');
}

function giveItem(room, seat, rnd, ev) {
  const m = room.match;
  const keys = ['escudo', 'trevo', 'estrela'];
  const item = keys[Math.floor(rnd() * keys.length)];
  ev.effects.push({ kind: 'item', seat, item });
  m.stats[seat].bonus++;
  const it = ITEMS[item];
  if (item === 'estrela') {
    log(room, seat, it.icon, `${name(room, seat)} encontrou uma Estrela: avança 2 casas!`);
    move(room, seat, 2, ev, 'estrela');
    return;
  }
  if (m.items[seat].length >= MAX_ITEMS) m.items[seat].shift();
  m.items[seat].push(item);
  log(room, seat, it.icon, `${name(room, seat)} ganhou: ${it.name}.`);
}

function useShield(room, seat, ev, what) {
  const m = room.match;
  const i = m.items[seat].indexOf('escudo');
  if (i < 0) return false;
  m.items[seat].splice(i, 1);
  ev.effects.push({ kind: 'shield', seat });
  log(room, seat, '🛡️', `O escudo de ${name(room, seat)} bloqueou ${what}!`);
  return true;
}

/** Move um jogador por efeito de casa (sem encadear novas casas). Devolve true se a partida terminou. */
function move(room, seat, delta, ev, reason) {
  const m = room.match;
  const from = m.pos[seat];
  const to = Math.max(1, Math.min(m.len, from + delta));
  if (to === from) return false;
  const path = [];
  const step = to > from ? 1 : -1;
  for (let p = from + step; step > 0 ? p <= to : p >= to; p += step) path.push(p);
  m.pos[seat] = to;
  ev.effects.push({ kind: 'move', seat, from, to, path, reason });
  if (to >= m.len) { win(room, seat, ev); return true; }
  return false;
}

function moveTo(room, seat, target, ev, reason) { return move(room, seat, target - room.match.pos[seat], ev, reason); }

// ------------------------------------------------------------------ cartas e escolhas
function questionCard(room, seat, rnd, cat, tile) {
  const m = room.match;
  const q = Q.drawQuestion(room, cat, rnd);
  m.pending = {
    kind: 'card', id: m.seq, lander: seat, tile, rerolls: 0, answered: [false, false], after: null,
    card: { type: 'question', cat, qid: q.id, text: q.text, duel: tile === 'duelo', shared: tile === 'duelo', reset: q.reset }
  };
  m.phase = 'card';
}

function challengeCard(room, seat, rnd, kind, tile, opts) {
  const m = room.match;
  const c = Q.drawChallenge(room, kind, rnd);
  m.pending = {
    kind: 'card', id: m.seq, lander: seat, tile, rerolls: 0, answered: [false, false], after: (opts && opts.after) || null,
    card: { type: 'challenge', kind, idx: c.idx, text: c.text, shared: !!(opts && opts.shared), duel: false }
  };
  m.phase = 'card';
}

function choice(room, seat, tile, what, options, extra) {
  const m = room.match;
  m.pending = Object.assign({ kind: 'choice', id: m.seq, lander: seat, tile, choice: what, options }, extra || {});
  m.phase = 'choice';
}

function choose(room, seat, value, rnd, landerOffline) {
  const m = room.match;
  const p = m && m.pending;
  if (!p || p.kind !== 'choice') fail('Não há nenhuma escolha por fazer.');
  if (p.lander !== seat && !landerOffline) fail('Esta escolha é do outro jogador.');
  seat = p.lander;
  if (p.choice === 'cat') {
    if (!p.options.includes(value)) fail('Categoria inválida.');
    return questionCard(room, seat, rnd, value, p.tile);
  }
  if (p.choice === 'escolha') {
    const i = Number(value);
    if (i !== 0 && i !== 1) fail('Escolha inválida.');
    const c = p.options[i];
    log(room, seat, '🔀', `${name(room, seat)} escolheu um desafio.`);
    m.pending = { kind: 'card', id: m.seq, lander: seat, tile: 'escolha', rerolls: MAX_REROLLS, answered: [false, false], after: null,
      card: { type: 'challenge', kind: c.kind, idx: c.idx, text: c.text, shared: false, duel: false } };
    m.phase = 'card';
    return;
  }
  if (p.choice === 'atalho') {
    if (value === 'seguir') {
      log(room, seat, '🌉', `${name(room, seat)} decidiu seguir pelo caminho normal.`);
      return endTurn(room);
    }
    if (value !== 'ponte') fail('Escolha inválida.');
    log(room, seat, '🌉', `${name(room, seat)} vai tentar atravessar a ponte até à casa ${p.target}!`);
    return challengeCard(room, seat, rnd, rnd() < 0.5 ? 'diversao' : 'cumplicidade', 'atalho', { after: { moveTo: p.target }, shared: false });
  }
  fail('Escolha inválida.');
}

/** Ações sobre a carta aberta: done (feito/respondido), skip (passar), other (outra carta), answered (duelo: já respondi). */
function cardAction(room, seat, action, rnd, landerOffline) {
  const m = room.match;
  const p = m && m.pending;
  if (!p || p.kind !== 'card') fail('Não há nenhuma carta aberta.');
  const isLander = p.lander === seat;
  const may = isLander || landerOffline || (p.card.shared && (action === 'done' || action === 'answered'));
  if (!may) fail('Esta carta é do outro jogador.');
  const c = p.card;
  if (action === 'answered') {
    if (!c.duel) fail('Só no duelo.');
    p.answered[seat] = true;
    if (p.answered[0] && p.answered[1]) return resolveCard(room, seat, 'done');
    return null;
  }
  if (action === 'other') {
    if (!isLander && !landerOffline) fail('Só quem caiu na casa pode pedir outra.');
    if (p.rerolls >= MAX_REROLLS) fail('Já pediste outra carta vezes suficientes.');
    p.rerolls++;
    p.answered = [false, false];
    if (c.type === 'question') {
      const q = Q.drawQuestion(room, c.cat, rnd);
      Object.assign(c, { qid: q.id, text: q.text, reset: q.reset });
    } else {
      const n = Q.drawChallenge(room, c.kind, rnd, c.idx);
      Object.assign(c, { idx: n.idx, text: n.text });
    }
    m.seq++;
    p.id = m.seq;
    return null;
  }
  if (action === 'done' || action === 'skip') return resolveCard(room, seat, action);
  fail('Ação inválida.');
}

function resolveCard(room, seat, action) {
  const m = room.match;
  const p = m.pending;
  const lander = p.lander;
  const c = p.card;
  m.seq++;
  const ev = { seq: m.seq, type: 'resolve', seat: lander, action, effects: [] };
  m.last = ev;
  const who = name(room, lander);
  if (action === 'skip') {
    m.stats[lander].skipped++;
    log(room, lander, '⏭️', `${who} passou ${c.type === 'question' ? 'a pergunta' : 'o desafio'}${p.after ? ' e ficou deste lado da ponte' : ''}.`);
  } else {
    if (c.type === 'question') {
      if (c.duel) { m.stats[0].questions++; m.stats[1].questions++; } else m.stats[lander].questions++;
      log(room, lander, c.duel ? '⚔️' : '💬', c.duel ? 'Os dois responderam ao duelo!' : `${who} respondeu à pergunta.`);
    } else {
      if (c.shared) { m.stats[0].challenges++; m.stats[1].challenges++; } else m.stats[lander].challenges++;
      log(room, lander, '✅', c.shared ? 'Desafio de cumplicidade cumprido pelos dois!' : `${who} cumpriu o desafio.`);
    }
    if (p.after && p.after.moveTo) {
      log(room, lander, '🌉', `${who} atravessou a ponte até à casa ${p.after.moveTo}!`);
      m.stats[lander].bonus++;
      m.pending = null;
      if (moveTo(room, lander, p.after.moveTo, ev, 'atalho')) return ev;
    }
  }
  endTurn(room);
  return ev;
}

function useItem(room, seat, item) {
  const m = room.match;
  if (!m || room.phase !== 'playing' || m.phase !== 'roll' || m.turn !== seat) fail('Só podes usar isso na tua vez, antes de lançar.');
  if (item !== 'trevo') fail('Esse objeto é usado automaticamente.');
  const i = m.items[seat].indexOf('trevo');
  if (i < 0) fail('Não tens nenhum trevo.');
  if (m.clover[seat]) fail('O trevo já está ativo.');
  m.items[seat].splice(i, 1);
  m.clover[seat] = true;
  log(room, seat, '🍀', `${name(room, seat)} ativou o trevo da sorte: vai lançar dois dados!`);
}

function endTurn(room) {
  const m = room.match;
  if (room.phase !== 'playing') return;
  m.pending = null;
  m.phase = 'roll';
  m.turns++;
  if (m.extra) m.extra = false;
  else m.turn = other(m.turn);
}

function win(room, seat, ev) {
  const m = room.match;
  m.pos[seat] = m.len;
  m.pending = null;
  m.phase = 'finished';
  m.winner = seat;
  m.finishedAt = Date.now();
  room.phase = 'finished';
  if (ev) ev.winner = seat;
  log(room, seat, '👑', `${name(room, seat)} chegou à meta! Juntos, sempre! ❤️`);
  room.history = room.history || [];
  room.history.push({
    no: m.no, track: m.track, winner: seat, winnerName: name(room, seat), names: room.players.map((p) => p.name),
    turns: m.turns + 1, startedAt: m.startedAt, finishedAt: m.finishedAt,
    stats: m.stats, cats: m.cats.length, surprise: m.surprise
  });
  if (room.history.length > 200) room.history.splice(0, room.history.length - 200);
  return ev;
}

module.exports = { ITEMS, GameError, newMatch, roll, choose, cardAction, useItem, blankStats, MAX_REROLLS };
