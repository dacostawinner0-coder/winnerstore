import { createHash, randomBytes, randomInt } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const bad = (message, status = 400) => {
  throw new HttpError(status, message);
};

// Enveloppe les routes async pour que les erreurs partent vers le gestionnaire d'erreurs
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const nowIso = () => new Date().toISOString();
// Le Congo-Brazzaville est en UTC+1 toute l'année, sans heure d'été
export const LOCAL_OFFSET_MS = 3600 * 1000;
export const today = () => new Date(Date.now() + LOCAL_OFFSET_MS).toISOString().slice(0, 10);
export const endOfLocalDayIso = () => {
  const d = new Date(Date.now() + LOCAL_OFFSET_MS);
  d.setUTCHours(23, 59, 59, 999);
  return new Date(d.getTime() - LOCAL_OFFSET_MS).toISOString();
};

export const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newRef() {
  let s = '';
  for (let i = 0; i < 6; i++) s += REF_ALPHABET[randomInt(REF_ALPHABET.length)];
  return `WS-${s}`;
}

export const slugify = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'produit';

// ---- Validation ----
export function text(v, name, { min = 0, max = 500, required = false } = {}) {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (!s) {
    if (required) bad(`${name} est requis`);
    return '';
  }
  if (s.length < min) bad(`${name} : ${min} caractères minimum`);
  if (s.length > max) bad(`${name} : ${max} caractères maximum`);
  return s;
}
export function int(v, name, { min = -Infinity, max = Infinity, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) bad(`${name} est requis`);
    return null;
  }
  const n = Number(v);
  if (!Number.isInteger(n)) bad(`${name} doit être un nombre entier`);
  if (n < min || n > max) bad(`${name} doit être entre ${min} et ${max}`);
  return n;
}
export function num(v, name, { min = -Infinity, max = Infinity, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) bad(`${name} est requis`);
    return null;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) bad(`${name} doit être un nombre`);
  if (n < min || n > max) bad(`${name} doit être entre ${min} et ${max}`);
  return n;
}
export function email(v) {
  const s = text(v, 'E-mail', { required: true, max: 160 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) bad('Adresse e-mail invalide');
  return s;
}
export function oneOf(v, name, list) {
  if (!list.includes(v)) bad(`${name} invalide`);
  return v;
}
export const dateStr = (v, name, required = true) => {
  if (!v) {
    if (required) bad(`${name} est requise`);
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || Number.isNaN(Date.parse(v))) bad(`${name} invalide (AAAA-MM-JJ)`);
  return String(v);
};

// ---- Limiteur de débit en mémoire ----
const buckets = new Map();
export function rateLimit({ max, windowMs, key = (req) => req.ip, message = 'Trop de tentatives, réessaie un peu plus tard.' }) {
  return (req, res, next) => {
    const k = `${req.baseUrl}${req.path}|${key(req)}`;
    const now = Date.now();
    const recent = (buckets.get(k) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) return res.status(429).json({ erreur: message });
    recent.push(now);
    buckets.set(k, recent);
    next();
  };
}
setInterval(() => {
  const now = Date.now();
  for (const [k, list] of buckets) {
    const recent = list.filter((t) => now - t < 3600_000);
    if (recent.length) buckets.set(k, recent);
    else buckets.delete(k);
  }
}, 10 * 60_000).unref();

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const fmtXaf = (n) => `${new Intl.NumberFormat('fr-FR').format(Math.round(n))} XAF`.replace(/ | /g, ' ');
