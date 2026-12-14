'use strict';
/* Banco de perguntas e desafios: carregamento, escolha sem repetições e histórico por sala. */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data', 'questions');
const ORDER = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
const CATS = ORDER.map((id) => {
  const c = JSON.parse(fs.readFileSync(path.join(DIR, `${id}.json`), 'utf8'));
  return { id: c.id, name: c.name, icon: c.icon, desc: c.desc, questions: c.questions };
});
const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));
const QUESTION = {};
for (const c of CATS) for (const q of c.questions) QUESTION[q.id] = { ...q, cat: c.id };
const TOTAL = Object.keys(QUESTION).length;

const CHALLENGES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'challenges.json'), 'utf8'));

const KEEP_AFTER_RESET = 10; // ao recomeçar uma categoria, estas últimas continuam bloqueadas

function cleanCats(list) {
  const set = new Set((Array.isArray(list) ? list : []).filter((id) => CAT[id]));
  return ORDER.filter((id) => set.has(id));
}

/** Categoria para a carta. surprise=true escolhe ao acaso entre as selecionadas, dando preferência às com mais perguntas por usar. */
function surpriseCat(room, cats, rnd) {
  const used = room.qUsed || {};
  const last = room.lastCat;
  let pool = cats.length > 1 ? cats.filter((c) => c !== last) : cats.slice();
  const weight = (c) => 1 + (CAT[c].questions.length - (used[c] || []).length) / CAT[c].questions.length;
  const total = pool.reduce((s, c) => s + weight(c), 0);
  let x = rnd() * total;
  for (const c of pool) { x -= weight(c); if (x <= 0) return c; }
  return pool[pool.length - 1];
}

/** Tira uma pergunta da categoria, sem repetir as já usadas nesta sala. */
function drawQuestion(room, cat, rnd) {
  room.qUsed = room.qUsed || {};
  const used = room.qUsed[cat] = room.qUsed[cat] || [];
  const all = CAT[cat].questions;
  let reset = false;
  let free = all.filter((q) => !used.includes(q.id));
  if (!free.length) {
    // todas usadas: recomeça a categoria, mas sem repetir as últimas
    const keep = used.slice(-KEEP_AFTER_RESET);
    used.length = 0; used.push(...keep);
    free = all.filter((q) => !used.includes(q.id));
    reset = true;
  }
  const q = free[Math.floor(rnd() * free.length)];
  used.push(q.id);
  room.lastCat = cat;
  room.qCount = (room.qCount || 0) + 1;
  return { id: q.id, text: q.text, cat, reset };
}

function drawChallenge(room, kind, rnd, avoid) {
  room.cUsed = room.cUsed || {};
  const list = CHALLENGES[kind];
  const used = room.cUsed[kind] = room.cUsed[kind] || [];
  let free = list.map((_, i) => i).filter((i) => !used.includes(i) && i !== avoid);
  if (!free.length) { used.length = 0; free = list.map((_, i) => i).filter((i) => i !== avoid); }
  const i = free[Math.floor(rnd() * free.length)];
  used.push(i);
  return { idx: i, text: list[i], kind };
}

function remaining(room, cat) { return CAT[cat].questions.length - ((room.qUsed || {})[cat] || []).length; }

module.exports = { CATS, CAT, ORDER, QUESTION, TOTAL, CHALLENGES, cleanCats, surpriseCat, drawQuestion, drawChallenge, remaining };
