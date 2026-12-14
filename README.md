# Jogo da Glória Online 2.0 ❤️🎲

Jogo da Glória para jogar em casal, à distância ou lado a lado. Tem um tabuleiro em 3D com moldura de madeira, casas em relevo e a vossa fotografia no centro. Há dois modos de jogo, 1500 perguntas, desafios, salas privadas, conversa, câmara e microfone. O progresso fica guardado.

## O que há de novo na 2.0

- **Tabuleiro 3D** em nogueira com cantos de latão e casas como azulejos esmaltados. Os peões estão em pé e andam casa a casa, e o dado é um cubo que rola. As cartas viram-se com animação. O botão «Vista de cima» deixa o tabuleiro plano, que é mais fácil de ler. No telemóvel, o tabuleiro roda sozinho para ficar na vertical.
- **Dois modos de jogo:**
  - **Clássico:** o percurso original de 50 casas. As casas especiais do jogo antigo continuam nos mesmos sítios.
  - **Aventura:** percursos de 70 ou 90 casas, com mais acontecimentos e **atalhos**. Os atalhos são pontes para mais à frente, mas só passa quem cumprir um desafio.
- **1500 perguntas originais:** 15 categorias com 100 perguntas cada. Estão em `data/questions/`, um ficheiro por categoria.
- **Categorias escolhidas pelo anfitrião:** pode selecionar uma a uma, todas ou nenhuma. Com o **modo Surpresa**, cada pergunta sai de uma das categorias escolhidas, ao acaso. Sem ele, quem cai na casa escolhe a categoria.
- **Sem repetições:** as perguntas já usadas ficam guardadas por sala. Quando uma categoria se esgota, recomeça, mas sem repetir as últimas que saíram.
- **13 tipos de casas especiais:** Amor, Beijo, Memória, Diversão, Surpresa, Tesouro, Sorte, Recuo, Troca, Escolha, Duelo, Imaginação e Cumplicidade, mais o Atalho no modo Aventura. Os objetos do Tesouro são:
  - 🛡️ **Escudo:** protege do próximo recuo ou troca.
  - 🍀 **Trevo:** lança dois dados e fica o melhor.
  - ⭐ **Estrela:** avança 2 casas.
- **Desafios sempre opcionais:** em cada carta podem pedir outra pergunta ou outro desafio, ou passar.
- **O anfitrião controla tudo:** o modo, o percurso, as categorias, o modo Surpresa e quem começa. O segundo jogador vê a configuração e não precisa de aprovar. Durante a partida, a configuração fica bloqueada.
- **O servidor decide tudo:** o dado, as posições, a vez de cada um e as casas. Nenhum jogador consegue mexer no próprio peão.
- **Progresso guardado** em base de dados (PostgreSQL, por exemplo Neon):
  - salas, jogadores e posições;
  - de quem é a vez, o modo, o percurso e as categorias;
  - as perguntas já usadas;
  - o histórico de jogadas e de partidas, e os resultados.
- **Recuperação automática:** se atualizarem a página, perderem a ligação ou o servidor reiniciar, voltam ao mesmo ponto da partida.
- **Segurança:**
  - só se cria uma sala com a palavra-passe de administrador;
  - depois de 5 tentativas erradas, há um bloqueio temporário de 10 minutos;
  - cada sala aceita no máximo 2 jogadores, e um terceiro é recusado;
  - há limites contra mensagens e cliques em excesso;
  - todos os dados recebidos são validados.
- **Câmara e microfone** mais fiáveis: a ligação reconecta-se sozinha e aceita um servidor TURN opcional para redes difíceis.
- **Ainda:** ecrã de vitória com estatísticas dos dois, histórico de partidas, reações com emojis na conversa e sons (com botão para os desligar).

## Publicar (GitHub + Render + Neon)

1. **GitHub:** descomprime o ZIP e envia **todo o conteúdo da pasta** para a raiz do repositório `jogo-da-gloria-online`. Usa **Add file → Upload files**, arrasta tudo, incluindo as pastas, e carrega em **Commit changes**. Confirma que ficaram as pastas `data`, `db`, `game`, `lib`, `public` e `test`.
2. **Neon** (recomendado): cria um projeto, por exemplo `gloria`, e copia a *connection string* (começa por `postgresql://`). A tabela `gloria_docs` é criada sozinha no primeiro arranque.
3. **Render:** no serviço, abre **Environment → Environment Variables** e cria:
   - `ADMIN_PASSWORD`: a tua palavra-passe privada. Não a escrevas no código.
   - `DATABASE_URL`: a connection string do Neon.
   - (opcional) `TURN_URLS`, `TURN_USERNAME` e `TURN_CREDENTIAL`, se a câmara não ligar em certas redes.
4. Ainda no Render, confirma o **Build Command** `npm install` e o **Start Command** `npm start`.
5. Faz **Manual Deploy → Clear build cache & deploy**.
6. Abre `https://<o-teu-serviço>.onrender.com/health`. Deve mostrar `"questions":1500` e `"storage":"postgres"`.

> Sem `DATABASE_URL`, o jogo funciona na mesma, mas guarda as salas num ficheiro. No plano gratuito do Render esse ficheiro perde-se quando o serviço reinicia.

## Executar no computador

```bash
npm install
ADMIN_PASSWORD=uma-palavra-passe npm start      # abre http://localhost:10000
npm test                                        # testes automáticos
```

## Como jogar

1. O anfitrião abre o site, escreve o nome e a palavra-passe e carrega em **Criar sala privada**.
2. Carrega em **💬 WhatsApp** ou **🔗 Copiar convite** e envia o link.
3. O segundo jogador abre o link, escreve o nome e carrega em **Entrar na sala**.
4. O anfitrião escolhe o percurso, as categorias, o modo Surpresa e quem começa, e carrega em **Começar partida**.
5. À vez, cada um carrega em **🎲 Lançar o dado**. Nas casas especiais aparece uma carta ou uma escolha.
6. Ganha quem chegar primeiro à meta. No fim, o anfitrião pode começar **Nova partida** ou **Mudar configuração**.

Para ver o que faz uma casa, toquem nela ou abram **✨ Casas**. A câmara e o microfone estão no separador **🎥 Câmara** e precisam de autorização do navegador e de HTTPS (o Render já fornece HTTPS).

## Estrutura

```
server.js              servidor Express + Socket.IO, limites anti-abuso, sinalização da câmara
game/tracks.js         percursos de 50, 70 e 90 casas e casas especiais (partilhado com o navegador)
game/rules.js          regras: dado, movimento, casas especiais, cartas, vitória
game/questions.js      banco de perguntas e desafios, sem repetições
game/rooms.js          salas, jogadores, configuração, estado enviado a cada jogador
lib/store.js           armazenamento (PostgreSQL ou ficheiro)
db/schema.sql          tabela gloria_docs
data/questions/*.json  1500 perguntas (15 categorias × 100)
data/challenges.json   desafios de carinho, diversão, cumplicidade e surpresa
public/                página, estilos, tabuleiro 3D, dado, sons e câmara
test/run-tests.js      testes automáticos
```

## Personalizar

- **Fotografia:** substitui `public/foto-casal.jpg`, mantendo o mesmo nome.
- **Perguntas:** edita os ficheiros em `data/questions/`. Cada categoria deve continuar com 100 perguntas, e os testes confirmam isso.
- **Desafios:** edita `data/challenges.json`.
