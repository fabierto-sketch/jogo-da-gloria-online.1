'use strict';
/**
 * Armazenamento simples: tudo fica em memória e é gravado
 *  - no PostgreSQL (Neon), se existir DATABASE_URL, na tabela própria "varetas_docs";
 *  - ou num ficheiro JSON (útil para testes; no Render gratuito o ficheiro perde-se ao reiniciar).
 */
const fs = require('fs');
const path = require('path');

const TABLE = 'gloria_docs';

class Store {
  constructor({ databaseUrl = '', file = '' } = {}) {
    this.databaseUrl = databaseUrl;
    this.file = file || path.join(__dirname, '..', 'storage', 'data.json');
    this.kind = databaseUrl ? 'postgres' : 'ficheiro';
    this.cols = new Map();
    this.pool = null;
    this.pending = new Map(); // "col\u0000key" -> valor (ou null para apagar)
    this.flushTimer = null;
    this.flushing = Promise.resolve();
  }

  async init() {
    if (this.databaseUrl) {
      const { Pool } = require('pg');
      const local = /localhost|127\.0\.0\.1|host=\//.test(this.databaseUrl);
      this.pool = new Pool({ connectionString: this.databaseUrl, ssl: local ? false : { rejectUnauthorized: false }, max: 4, idleTimeoutMillis: 30000, connectionTimeoutMillis: 15000 });
      this.pool.on('error', (e) => console.error('PostgreSQL:', e.message));
      await this.pool.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
      const { rows } = await this.pool.query(`SELECT collection, key, data FROM ${TABLE}`);
      for (const r of rows) this.col(r.collection).set(r.key, r.data);
    } else {
      try {
        const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        for (const [c, obj] of Object.entries(raw)) for (const [k, v] of Object.entries(obj)) this.col(c).set(k, v);
      } catch (e) { if (e.code !== 'ENOENT') console.error('Ficheiro de dados ilegível, a começar vazio:', e.message); }
    }
  }

  col(name) { if (!this.cols.has(name)) this.cols.set(name, new Map()); return this.cols.get(name); }
  get(c, k) { return this.col(c).get(k); }
  all(c) { return [...this.col(c).values()]; }
  put(c, k, v) { this.col(c).set(k, v); this.mark(c, k, v); }
  del(c, k) { this.col(c).delete(k); this.mark(c, k, null); }

  mark(c, k, v) {
    this.pending.set(`${c}\u0000${k}`, v);
    if (!this.flushTimer) this.flushTimer = setTimeout(() => { this.flushTimer = null; this.flush(); }, 300);
  }

  flush() {
    this.flushing = this.flushing.then(() => this.doFlush()).catch((e) => console.error('Erro a gravar:', e.message));
    return this.flushing;
  }

  async doFlush() {
    if (!this.pending.size) return;
    const batch = [...this.pending.entries()];
    this.pending.clear();
    if (this.pool) {
      for (const [ck, v] of batch) {
        const [c, k] = ck.split('\u0000');
        try {
          if (v === null) await this.pool.query(`DELETE FROM ${TABLE} WHERE collection = $1 AND key = $2`, [c, k]);
          else await this.pool.query(`INSERT INTO ${TABLE} (collection, key, data, updated_at) VALUES ($1, $2, $3, now()) ON CONFLICT (collection, key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [c, k, JSON.stringify(v)]);
        } catch (e) {
          console.error('Erro a gravar no PostgreSQL:', e.message);
          if (!this.pending.has(ck)) this.pending.set(ck, v); // tenta outra vez mais tarde
          if (!this.flushTimer) this.flushTimer = setTimeout(() => { this.flushTimer = null; this.flush(); }, 5000);
        }
      }
    } else {
      const out = {};
      for (const [c, m] of this.cols) out[c] = Object.fromEntries(m);
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(out));
      fs.renameSync(tmp, this.file);
    }
  }

  async close() {
    clearTimeout(this.flushTimer); this.flushTimer = null;
    await this.flush();
    if (this.pool) await this.pool.end().catch(() => {});
  }
}

module.exports = { Store };
