import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';
import { get, run } from './db.js';
import { HttpError, bad, nowIso, sha256, token } from './util.js';

const scrypt = promisify(scryptCb);
const COOKIE = 'ws_sid';
const SESSION_DAYS = 30;

export const ALL_PERMS = ['commandes', 'catalogue', 'couts', 'promos', 'clients', 'campagnes', 'rapports', 'support'];

// ---------- Mots de passe (jamais stockés en clair) ----------
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export async function verifyPassword(password, stored) {
  const [alg, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
export function checkPasswordRules(password) {
  if (typeof password !== 'string' || password.length < 8) bad('Le mot de passe doit faire au moins 8 caractères');
  if (password.length > 200) bad('Mot de passe trop long');
}

// ---------- Sessions par cookie ----------
function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function cookieString(value, maxAgeSec) {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${config.secureCookie ? '; Secure' : ''}`;
}
export function startSession(res, userId) {
  const t = token(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  run('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)', sha256(t), userId, expires, nowIso());
  res.setHeader('Set-Cookie', cookieString(t, SESSION_DAYS * 86400));
}
export function endSession(req, res) {
  const t = parseCookies(req.headers.cookie)[COOKIE];
  if (t) run('DELETE FROM sessions WHERE token_hash=?', sha256(t));
  res.setHeader('Set-Cookie', cookieString('', 0));
}

export function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    pseudo: u.pseudo,
    avatar: u.avatar,
    role: u.role,
    perms: effectivePerms(u),
    newsletter: !!u.newsletter,
    creeLe: u.created_at,
  };
}

export function effectivePerms(u) {
  if (u.role === 'owner') return [...ALL_PERMS];
  if (u.role === 'support') return ['support'];
  if (u.role === 'admin') {
    let list = [];
    try {
      list = JSON.parse(u.perms || '[]');
    } catch {
      list = [];
    }
    return list.filter((p) => ALL_PERMS.includes(p));
  }
  return [];
}
export const can = (user, perm) => !!user && effectivePerms(user).includes(perm);
export const isStaff = (user) => !!user && ['support', 'admin', 'owner'].includes(user.role);

// ---------- Middlewares ----------
export function attachUser(req, res, next) {
  req.user = null;
  const t = parseCookies(req.headers.cookie)[COOKIE];
  if (t) {
    const row = get(
      `SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
       WHERE s.token_hash=? AND s.expires_at>? AND u.suspended=0`,
      sha256(t),
      nowIso()
    );
    if (row) {
      req.user = row;
      if (!row.last_seen || Date.now() - Date.parse(row.last_seen) > 60_000) {
        run('UPDATE users SET last_seen=? WHERE id=?', nowIso(), row.id);
      }
    }
  }
  next();
}

export const requireAuth = (req, res, next) => (req.user ? next() : next(new HttpError(401, 'Connecte-toi pour continuer')));
export const requireStaff = (req, res, next) => (isStaff(req.user) ? next() : next(new HttpError(403, 'Accès réservé à l\'équipe')));
export const requireOwner = (req, res, next) => (req.user?.role === 'owner' ? next() : next(new HttpError(403, 'Réservé au propriétaire')));
export const requirePerm = (perm) => (req, res, next) =>
  can(req.user, perm) ? next() : next(new HttpError(req.user ? 403 : 401, 'Permission insuffisante'));

// Protection CSRF : les requêtes qui modifient des données doivent porter un en-tête
// personnalisé (impossible à envoyer depuis un autre site) et une origine cohérente.
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.path === '/pay/pawapay/callback') return next();
  if (req.get('x-requested-with') !== 'winnerstore') return next(new HttpError(403, 'Requête refusée'));
  const origin = req.get('origin');
  if (origin) {
    let host = '';
    try {
      host = new URL(origin).host;
    } catch {
      /* origine invalide */
    }
    if (host !== req.get('host')) return next(new HttpError(403, 'Origine refusée'));
  }
  next();
}

// Crée le compte propriétaire au premier démarrage
export async function ensureOwner() {
  if (get("SELECT id FROM users WHERE role='owner'")) return;
  let email = config.ownerEmail;
  let password = config.ownerPassword;
  let generated = false;
  if (!email || !password) {
    if (config.prod) {
      console.warn('[!] OWNER_EMAIL et OWNER_PASSWORD manquent : aucun compte propriétaire créé.');
      return;
    }
    email = email || 'proprietaire@winnerstore.local';
    password = password || token(9);
    generated = true;
  }
  const hash = await hashPassword(password);
  run(
    `INSERT INTO users(email,pass_hash,pseudo,role,perms,newsletter,unsub_token,created_at)
     VALUES(?,?,?,?,?,?,?,?)`,
    email, hash, 'Propriétaire', 'owner', '[]', 0, token(16), nowIso()
  );
  console.log(`[ok] Compte propriétaire créé : ${email}`);
  if (generated) console.log(`     Mot de passe de développement : ${password}`);
}
