import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { nowIso } from './util.js';

mkdirSync(config.dataDir, { recursive: true });
mkdirSync(path.join(config.dataDir, 'uploads'), { recursive: true });
mkdirSync(path.join(config.dataDir, 'backups'), { recursive: true });

const DB_FILE = path.join(config.dataDir, 'winnerstore.db');

// Restauration demandée depuis le tableau de bord : appliquée ici, avant l'ouverture de la base.
const PENDING = path.join(config.dataDir, 'restauration-en-attente');
if (existsSync(path.join(PENDING, 'winnerstore.db'))) {
  try {
    if (existsSync(DB_FILE)) copyFileSync(DB_FILE, path.join(config.dataDir, 'backups', `avant-restauration-${Date.now()}.db`));
    for (const ext of ['-wal', '-shm']) rmSync(DB_FILE + ext, { force: true });
    renameSync(path.join(PENDING, 'winnerstore.db'), DB_FILE);
    const up = path.join(PENDING, 'uploads');
    if (existsSync(up)) for (const f of readdirSync(up)) copyFileSync(path.join(up, f), path.join(config.dataDir, 'uploads', f));
    console.log('Restauration de la sauvegarde appliquée.');
  } catch (e) {
    console.error('Restauration impossible :', e.message);
  }
  rmSync(PENDING, { recursive: true, force: true });
}
export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash TEXT NOT NULL,
  pseudo TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT 'rouge',
  role TEXT NOT NULL DEFAULT 'client',
  perms TEXT NOT NULL DEFAULT '[]',
  suspended INTEGER NOT NULL DEFAULT 0,
  newsletter INTEGER NOT NULL DEFAULT 0,
  unsub_token TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_login TEXT,
  last_seen TEXT,
  support_seen TEXT
);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS resets(
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  nom TEXT NOT NULL,
  famille TEXT NOT NULL DEFAULT 'Recharges',
  categorie TEXT NOT NULL,
  plateforme TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  fournisseur TEXT NOT NULL DEFAULT 'Instant Gaming',
  description TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  cout REAL NOT NULL DEFAULT 0,
  devise TEXT NOT NULL DEFAULT 'EUR',
  cout_verifie_le TEXT,
  marge_pct REAL,
  stock INTEGER,
  statut TEXT NOT NULL DEFAULT 'brouillon',
  livraison TEXT NOT NULL DEFAULT 'code',
  demande_id INTEGER NOT NULL DEFAULT 0,
  id_label TEXT NOT NULL DEFAULT '',
  populaire INTEGER NOT NULL DEFAULT 0,
  ordre INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deals(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  jour TEXT NOT NULL,
  reduction INTEGER NOT NULL,
  quantite INTEGER NOT NULL,
  vendus INTEGER NOT NULL DEFAULT 0,
  UNIQUE(product_id, jour)
);
CREATE TABLE IF NOT EXISTS promo_codes(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  type TEXT NOT NULL,
  valeur INTEGER NOT NULL,
  expire_le TEXT,
  max_usages INTEGER,
  min_commande INTEGER NOT NULL DEFAULT 0,
  actif INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  statut TEXT NOT NULL,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  produit_nom TEXT NOT NULL,
  produit_categorie TEXT NOT NULL DEFAULT '',
  livraison TEXT NOT NULL DEFAULT 'code',
  qty INTEGER NOT NULL,
  prix_unit INTEGER NOT NULL,
  cout_unit INTEGER NOT NULL DEFAULT 0,
  remise INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  code_promo_id INTEGER REFERENCES promo_codes(id) ON DELETE SET NULL,
  deal_id INTEGER REFERENCES deals(id) ON DELETE SET NULL,
  id_joueur TEXT NOT NULL DEFAULT '',
  methode TEXT NOT NULL,
  deposit_id TEXT,
  pay_url TEXT NOT NULL DEFAULT '',
  livraison_info TEXT NOT NULL DEFAULT '',
  stock_reserved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expire_at TEXT,
  paid_at TEXT,
  delivered_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_statut ON orders(statut);
CREATE INDEX IF NOT EXISTS idx_orders_deposit ON orders(deposit_id);
CREATE TABLE IF NOT EXISTS order_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  statut TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS favorites(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id, product_id)
);
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  titre TEXT NOT NULL,
  texte TEXT NOT NULL DEFAULT '',
  lien TEXT NOT NULL DEFAULT '',
  lu INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  statut TEXT NOT NULL DEFAULT 'ouverte',
  agent_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  commande_ref TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  unread_client INTEGER NOT NULL DEFAULT 0,
  unread_team INTEGER NOT NULL DEFAULT 0,
  last_email_at TEXT,
  last_alert_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(user_id);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conv_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  sender_role TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conv_id);
CREATE TABLE IF NOT EXISTS campaigns(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sujet TEXT NOT NULL,
  corps TEXT NOT NULL,
  destinataires INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  user_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS settings(
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// ---------- Aides d'accès ----------
const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}
const clean = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
export const get = (sql, ...p) => stmt(sql).get(...clean(p));
export const all = (sql, ...p) => stmt(sql).all(...clean(p));
export const run = (sql, ...p) => stmt(sql).run(...clean(p));

// Transaction synchrone : ne jamais utiliser "await" dans fn
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* déjà annulée */
    }
    throw e;
  }
}

// ---------- Réglages ----------
export const SETTING_DEFAULTS = {
  eur_xaf: '655.957', // parité de référence du cahier des charges
  marge_pct: '20',
  arrondi: '25', // le prix de vente est arrondi au multiple supérieur (XAF)
  commande_expire_min: '15',
  cout_validite_jours: '3',
  bloquer_cout_perime: '0',
  boutique_ouverte: '1',
  bandeau: '',
  delai_livraison: 'Livraison manuelle, en général en moins de 30 minutes en journée.',
  campagne_max: '400',
};
for (const [k, v] of Object.entries(SETTING_DEFAULTS)) {
  run('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)', k, v);
}

export function getSettings() {
  const out = {};
  for (const r of all('SELECT key,value FROM settings')) out[r.key] = r.value;
  return {
    ...out,
    eur_xaf: Number(out.eur_xaf),
    marge_pct: Number(out.marge_pct),
    arrondi: Number(out.arrondi),
    commande_expire_min: Number(out.commande_expire_min),
    cout_validite_jours: Number(out.cout_validite_jours),
    bloquer_cout_perime: out.bloquer_cout_perime === '1',
    boutique_ouverte: out.boutique_ouverte === '1',
    campagne_max: Number(out.campagne_max),
  };
}
export function setSetting(key, value) {
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, String(value));
}

// ---------- Journal des actions sensibles ----------
export function audit(userId, action, detail = '') {
  run('INSERT INTO audit(at,user_id,action,detail) VALUES(?,?,?,?)', nowIso(), userId ?? null, action, String(detail).slice(0, 500));
}

// ---------- Sauvegardes ----------
export function backupNow() {
  const stamp = nowIso().replace(/[:.]/g, '-');
  const file = path.join(config.dataDir, 'backups', `winnerstore-${stamp}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const dir = path.join(config.dataDir, 'backups');
  const files = readdirSync(dir).filter((f) => f.endsWith('.db')).sort();
  for (const old of files.slice(0, Math.max(0, files.length - 7))) rmSync(path.join(dir, old), { force: true });
  return file;
}
