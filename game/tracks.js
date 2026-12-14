/* Percursos e casas especiais do Jogo da Glória.
   Ficheiro partilhado: usado pelo servidor (regras) e pelo navegador (desenho do tabuleiro). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GloriaTracks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TILES = {
    inicio:       { icon: '▶️', name: 'Partida', short: 'Partida', desc: 'Aqui começa a vossa aventura.' },
    meta:         { icon: '👑', name: 'Chegada', short: 'Meta', desc: 'Quem chegar aqui primeiro vence a partida.' },
    normal:       { icon: '',   name: 'Casa', short: '', desc: 'Uma casa tranquila do percurso.' },
    pergunta:     { icon: '❓', name: 'Casa da Pergunta', short: 'Pergunta', desc: 'Sai uma carta com uma pergunta das categorias escolhidas.' },
    amor:         { icon: '❤️', name: 'Casa do Amor', short: 'Amor', desc: 'Uma pergunta romântica para responder com o coração.' },
    beijo:        { icon: '💋', name: 'Casa do Beijo', short: 'Beijo', desc: 'Um desafio de carinho (pode ser feito pela câmara).' },
    memoria:      { icon: '💌', name: 'Casa da Memória', short: 'Memória', desc: 'Recordem uma experiência ou uma história.' },
    diversao:     { icon: '😄', name: 'Casa da Diversão', short: 'Diversão', desc: 'Um desafio engraçado para rirem os dois.' },
    surpresa:     { icon: '🎁', name: 'Casa Surpresa', short: 'Surpresa', desc: 'Acontece algo inesperado: pode ser bom… ou divertido.' },
    tesouro:      { icon: '💎', name: 'Casa do Tesouro', short: 'Tesouro', desc: 'Ganhas uma vantagem: escudo, trevo da sorte ou estrela.' },
    sorte:        { icon: '🍀', name: 'Casa da Sorte', short: 'Sorte', desc: 'Jogas outra vez ou avanças 3 casas.' },
    recuo:        { icon: '↩️', name: 'Casa do Recuo', short: 'Recuo', desc: 'Voltas algumas casas para trás (o escudo protege-te).' },
    troca:        { icon: '🔄', name: 'Casa da Troca', short: 'Troca', desc: 'Se o outro jogador estiver à frente, trocam de lugar.' },
    escolha:      { icon: '🔀', name: 'Casa da Escolha', short: 'Escolha', desc: 'Escolhes um de dois desafios.' },
    duelo:        { icon: '⚔️', name: 'Casa do Duelo', short: 'Duelo', desc: 'Os dois respondem à mesma pergunta.' },
    imaginacao:   { icon: '🦄', name: 'Casa da Imaginação', short: 'Imaginação', desc: 'Inventa uma situação, uma história ou um mundo.' },
    cumplicidade: { icon: '🤝', name: 'Casa da Cumplicidade', short: 'Cumplicidade', desc: 'Um desafio para fazerem os dois juntos.' },
    atalho:       { icon: '🌉', name: 'Casa do Atalho', short: 'Atalho', desc: 'Uma ponte para mais à frente: atravessa se cumprires um desafio.' }
  };

  // Clássico: as casas especiais do jogo original mantêm o lugar (5, 7, 10, 13, 16, 20, 23, 26, 30, 33, 37, 40, 45).
  const CLASSIC = {
    3: 'pergunta', 5: 'beijo', 7: 'memoria', 9: 'tesouro', 10: 'diversao', 12: 'pergunta', 13: 'amor',
    16: 'surpresa', 18: 'escolha', 20: 'diversao', 21: 'recuo', 23: 'memoria', 25: 'duelo', 26: 'amor', 28: 'troca',
    30: 'sorte', 31: 'imaginacao', 33: 'amor', 35: 'pergunta', 36: 'recuo', 37: 'diversao', 39: 'cumplicidade',
    40: 'surpresa', 42: 'tesouro', 43: 'pergunta', 45: 'memoria', 47: 'duelo'
  };

  // Aventura: sequência rica, repetida ao longo do percurso, com atalhos (pontes) e mais acontecimentos.
  const ADV_CYCLE = ['pergunta', 'beijo', 'normal', 'memoria', 'diversao', 'tesouro', 'amor', 'normal', 'surpresa',
    'escolha', 'pergunta', 'recuo', 'duelo', 'normal', 'imaginacao', 'cumplicidade', 'sorte', 'pergunta', 'normal',
    'troca', 'amor', 'diversao', 'surpresa', 'normal', 'memoria', 'pergunta', 'beijo', 'recuo'];

  function adventure(len, shortcuts) {
    const t = {};
    for (let i = 2; i < len; i++) t[i] = ADV_CYCLE[(i - 2) % ADV_CYCLE.length];
    // sem recuos nem trocas logo no início, e nada de recuos nas últimas casas
    for (let i = 2; i <= 6; i++) if (t[i] === 'recuo' || t[i] === 'troca') t[i] = 'pergunta';
    for (let i = len - 4; i < len; i++) if (t[i] === 'recuo') t[i] = 'amor';
    for (const [from, to] of Object.entries(shortcuts)) { t[from] = 'atalho'; t[to] = 'normal'; }
    for (const k of Object.keys(t)) if (t[k] === 'normal') delete t[k];
    return t;
  }

  const TRACKS = {
    c50: { id: 'c50', mode: 'classico', len: 50, name: 'Clássico · 50 casas', grid: [15, 12], shortcuts: {}, special: CLASSIC },
    a70: { id: 'a70', mode: 'aventura', len: 70, name: 'Aventura · 70 casas', grid: [12, 10], shortcuts: { 14: 23, 41: 50 }, special: null },
    a90: { id: 'a90', mode: 'aventura', len: 90, name: 'Aventura · 90 casas', grid: [15, 12], shortcuts: { 12: 21, 37: 47, 63: 72 }, special: null }
  };
  TRACKS.a70.special = adventure(70, TRACKS.a70.shortcuts);
  TRACKS.a90.special = adventure(90, TRACKS.a90.shortcuts);

  function tileType(track, n) {
    const t = TRACKS[track];
    if (n === 1) return 'inicio';
    if (n === t.len) return 'meta';
    return t.special[n] || 'normal';
  }

  /* Geometria em espiral: casas em anéis retangulares, de fora para dentro, a acabar junto à fotografia.
     Devolve [{col,row}] (0-based) para as casas 1..len, e a área interior livre para a fotografia. */
  function layout(track) {
    const t = TRACKS[track];
    const [W, H] = t.grid;
    const cells = [];
    let ring = 0;
    while (cells.length < t.len) {
      const c0 = ring, r0 = ring, c1 = W - 1 - ring, r1 = H - 1 - ring;
      if (c0 > c1 || r0 > r1) break;
      const ringCells = [];
      for (let c = c0; c <= c1; c++) ringCells.push({ col: c, row: r1 });            // baixo, esquerda → direita
      for (let r = r1 - 1; r >= r0; r--) ringCells.push({ col: c1, row: r });        // direita, baixo → cima
      for (let c = c1 - 1; c >= c0; c--) ringCells.push({ col: c, row: r0 });        // cima, direita → esquerda
      for (let r = r0 + 1; r < r1; r++) ringCells.push({ col: c0, row: r });         // esquerda, cima → baixo
      for (const cell of ringCells) { if (cells.length < t.len) cells.push(cell); }
      ring++;
    }
    const inner = { col: ring, row: ring, cols: W - 2 * ring, rows: H - 2 * ring };
    return { cols: W, rows: H, cells, inner };
  }

  return { TILES, TRACKS, tileType, layout };
});
