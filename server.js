import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { attachUser, csrfGuard, ensureOwner } from './src/auth.js';
import { config } from './src/config.js';
import { backupNow, get, run } from './src/db.js';
import { expirePending } from './src/orders.js';
import { account } from './src/routes/account.js';
import { orders, payCallback } from './src/routes/orders.js';
import { owner } from './src/routes/owner.js';
import { shop } from './src/routes/shop.js';
import { staff } from './src/routes/staff.js';
import { support } from './src/routes/support.js';
import { seedCatalogue } from './src/seed.js';
import { UPLOAD_NAME } from './src/uploads.js';
import { HttpError, esc } from './src/util.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  });
  if (config.secureCookie) res.set('Strict-Transport-Security', 'max-age=15552000');
  next();
});

app.get('/sante', (req, res) => res.json({ ok: true }));

// Fichiers envoyés (images du chat et des produits) : nom aléatoire vérifié, jamais exécutés
app.get('/uploads/:name', (req, res) => {
  const name = String(req.params.name);
  const file = path.join(config.dataDir, 'uploads', name);
  if (!UPLOAD_NAME.test(name) || !existsSync(file)) return res.status(404).end();
  res.set({ 'Cache-Control': 'public, max-age=86400', 'Content-Security-Policy': "default-src 'none'" });
  res.sendFile(file);
});

// ---------- API ----------
// Les envois d'images acceptent un corps plus gros ; le reste reste limité.
app.use(['/api/support/image', '/api/staff/images'], express.json({ limit: '4mb' }));
app.use('/api/owner/restauration', express.raw({ type: () => true, limit: '80mb' }));
app.use(express.json({ limit: '50kb' }));

const api = express.Router();
api.use(attachUser, csrfGuard);
api.use('/shop', shop);
api.use('/', account);
api.use('/', orders);
api.use('/', payCallback);
api.use('/', support);
api.use('/staff', staff);
api.use('/owner', owner);
api.use((req, res) => res.status(404).json({ erreur: 'Introuvable' }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use('/api', api);

// Retour depuis la page de paiement PawaPay
app.get('/retour', (req, res) => {
  const ref = String(req.query.ref || '');
  res.redirect(/^WS-[A-Z0-9]{6,8}$/.test(ref) ? `/#/commande/${ref}` : '/');
});

// Désabonnement des promotions (confirmation par bouton pour éviter les clics automatiques)
const page = (titre, corps) => `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titre)}</title>
<body style="font-family:Arial,sans-serif;background:#f4f4f5;display:grid;place-items:center;min-height:100vh;margin:0"><div style="background:#fff;border-radius:12px;padding:28px;max-width:420px;text-align:center">
<h2 style="color:#c8102e;margin-top:0">${esc(titre)}</h2>${corps}<p><a href="/" style="color:#c8102e">Retour à la boutique</a></p></div></body></html>`;
app.get('/desabonnement', (req, res) => {
  const t = esc(String(req.query.t || ''));
  res.send(page('Se désabonner', `<p>Tu ne recevras plus nos e-mails de promotions. Les e-mails liés à tes commandes continueront d'arriver.</p><form method="post" action="/desabonnement"><input type="hidden" name="t" value="${t}"><button style="background:#c8102e;color:#fff;border:0;border-radius:8px;padding:12px 20px;font-weight:700;cursor:pointer">Confirmer le désabonnement</button></form>`));
});
app.post('/desabonnement', express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
  const t = String(req.body?.t || '');
  const u = t ? get('SELECT id FROM users WHERE unsub_token=?', t) : null;
  if (u) run('UPDATE users SET newsletter=0 WHERE id=?', u.id);
  res.send(page('Désabonnement confirmé', '<p>C\'est fait : plus de promotions par e-mail.</p>'));
});

// ---------- Pages ----------
const pub = path.join(config.root, 'public');
app.get('/admin', (req, res) => res.sendFile(path.join(pub, 'admin.html')));
app.use(express.static(pub, { index: 'index.html', extensions: ['html'] }));

// ---------- Erreurs ----------
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) return res.status(err.status).json({ erreur: err.message });
  if (err?.type === 'entity.too.large') return res.status(413).json({ erreur: 'Envoi trop volumineux' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ erreur: 'Requête invalide' });
  console.error('[erreur]', req.method, req.originalUrl, err);
  res.status(500).json({ erreur: 'Une erreur est survenue. Réessaie dans un instant.' });
});

// ---------- Démarrage ----------
await ensureOwner();
seedCatalogue();
setInterval(() => {
  try {
    expirePending();
  } catch (e) {
    console.error('[expiration]', e);
  }
}, 60_000).unref();
const dayMs = 24 * 3600_000;
setTimeout(() => {
  const run1 = () => {
    try {
      backupNow();
    } catch (e) {
      console.error('[sauvegarde]', e);
    }
  };
  run1();
  setInterval(run1, dayMs).unref();
}, 30_000).unref();

app.listen(config.port, () => {
  console.log(`WinnerStore démarré sur ${config.baseUrl} (paiement : ${config.paymentMode})`);
  if (config.prod) {
    if (!config.secureCookie) console.warn('⚠ BASE_URL n\'est pas en https : cookies non sécurisés et liens d\'e-mail incorrects.');
    if (config.pawapayToken && /sandbox/i.test(config.pawapayApi)) console.warn('⚠ PawaPay est en mode SANDBOX : les paiements sont fictifs. Mets PAWAPAY_API=https://api.pawapay.io en production.');
    if (!config.smtp.host) console.warn('⚠ SMTP non configuré : aucun e-mail réel n\'est envoyé (ni confirmations, ni promotions).');
    if (!config.ownerWhatsapp) console.warn('⚠ OWNER_WHATSAPP absent : le client ne verra pas ton numéro après achat.');
  }
});
