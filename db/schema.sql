-- Jogo da Glória 2.0: tabela própria (criada automaticamente no arranque; pode partilhar a base de dados com outros jogos).
CREATE TABLE IF NOT EXISTS gloria_docs (
  collection TEXT NOT NULL,
  key        TEXT NOT NULL,
  data       JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (collection, key)
);
