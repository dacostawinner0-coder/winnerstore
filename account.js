import { Router } from 'express';
import { config } from '../config.js';
import { all, audit, get, run } from '../db.js';
import { checkPasswordRules, endSession, hashPassword, publicUser, startSession, verifyPassword, requireAuth } from '../auth.js';
import { AVATARS } from '../constants.js';
import { fireMail, mails } from '../mailer.js';
import { publicProduct } from '../pricing.js';
import { ah, bad, email, int, nowIso, oneOf, rateLimit, sha256, text, token } from '../util.js';

export const account = Router();

const DUMMY_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

account.post(
  '/auth/inscription',
  rateLimit({ max: 8, windowMs: 3600_000, message: "Trop d'inscriptions depuis cette connexion. Réessaie plus tard." }),
  ah(async (req, res) => {
    const mail = email(req.body?.email);
    const pseudo = text(req.body?.pseudo, 'Pseudo', { min: 3, max: 24, required: true });
    checkPasswordRules(req.body?.password);
    if (get('SELECT id FROM users WHERE email=?', mail)) bad('Un compte existe déjà avec cet e-mail');
    const hash = await hashPassword(req.body.password);
    const r = run(
      `INSERT INTO users(email,pass_hash,pseudo,newsletter,unsub_token,created_at,last_login) VALUES(?,?,?,?,?,?,?)`,
      mail, hash, pseudo, req.body?.newsletter ? 1 : 0, token(16), nowIso(), nowIso()
    );
    const user = get('SELECT * FROM users WHERE id=?', r.lastInsertRowid);
    startSession(res, user.id);
    fireMail({ to: user.email, ...mails.bienvenue(user) });
    res.status(201).json({ utilisateur: publicUser(user) });
  })
);

account.post(
  '/auth/connexion',
  rateLimit({ max: 12, windowMs: 10 * 60_000, message: 'Trop de tentatives de connexion. Réessaie dans quelques minutes.' }),
  rateLimit({ max: 10, windowMs: 3600_000, key: (req) => `e:${String(req.body?.email || '').trim().toLowerCase().slice(0, 120)}`, message: 'Trop de tentatives pour ce compte. Réessaie dans une heure ou réinitialise ton mot de passe.' }),
  ah(async (req, res) => {
    const mail = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const user = get('SELECT * FROM users WHERE email=?', mail);
    // Même temps de calcul que l'e-mail existe ou non
    const ok = await verifyPassword(password, user ? user.pass_hash : DUMMY_HASH);
    if (!user || !ok) bad('E-mail ou mot de passe incorrect', 401);
    if (user.suspended) bad('Ce compte est suspendu. Contacte-nous à la boutique.', 403);
    run('UPDATE users SET last_login=? WHERE id=?', nowIso(), user.id);
    startSession(res, user.id);
    res.json({ utilisateur: publicUser(user) });
  })
);

account.post('/auth/deconnexion', (req, res) => {
  endSession(req, res);
  res.json({ ok: true });
});

account.post(
  '/auth/mot-de-passe-oublie',
  rateLimit({ max: 5, windowMs: 3600_000 }),
  ah(async (req, res) => {
    const mail = email(req.body?.email);
    const user = get('SELECT * FROM users WHERE email=? AND suspended=0', mail);
    if (user) {
      const t = token(32);
      run('DELETE FROM resets WHERE user_id=?', user.id);
      run('INSERT INTO resets(token_hash,user_id,expires_at) VALUES(?,?,?)', sha256(t), user.id, new Date(Date.now() + 3600_000).toISOString());
      const lien = `${config.baseUrl}/#/reinitialiser/${t}`;
      fireMail({ to: user.email, ...mails.reinitialisation(user, lien) });
      if (!config.prod) console.log(`[dev] lien de réinitialisation : ${lien}`);
    }
    // Même réponse dans tous les cas pour ne pas révéler quels e-mails ont un compte
    res.json({ ok: true });
  })
);

account.post(
  '/auth/reinitialiser',
  rateLimit({ max: 10, windowMs: 3600_000 }),
  ah(async (req, res) => {
    checkPasswordRules(req.body?.password);
    const row = get('SELECT * FROM resets WHERE token_hash=? AND expires_at>?', sha256(String(req.body?.token || '')), nowIso());
    if (!row) bad('Ce lien a expiré ou est invalide. Redemande un nouveau lien.');
    run('UPDATE users SET pass_hash=? WHERE id=?', await hashPassword(req.body.password), row.user_id);
    run('DELETE FROM resets WHERE user_id=?', row.user_id);
    run('DELETE FROM sessions WHERE user_id=?', row.user_id);
    audit(row.user_id, 'mot_de_passe_reinitialise');
    res.json({ ok: true });
  })
);

// ---------- Profil ----------
account.get('/moi', (req, res) => {
  if (!req.user) return res.json({ utilisateur: null });
  const nonLues = get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND lu=0', req.user.id).n;
  res.json({ utilisateur: publicUser(req.user), notificationsNonLues: nonLues });
});

account.patch('/moi', requireAuth, (req, res) => {
  const b = req.body || {};
  const pseudo = b.pseudo !== undefined ? text(b.pseudo, 'Pseudo', { min: 3, max: 24, required: true }) : req.user.pseudo;
  const avatar = b.avatar !== undefined ? oneOf(b.avatar, 'Avatar', AVATARS) : req.user.avatar;
  const newsletter = b.newsletter !== undefined ? (b.newsletter ? 1 : 0) : req.user.newsletter;
  run('UPDATE users SET pseudo=?, avatar=?, newsletter=? WHERE id=?', pseudo, avatar, newsletter, req.user.id);
  res.json({ utilisateur: publicUser(get('SELECT * FROM users WHERE id=?', req.user.id)) });
});

account.post(
  '/moi/mot-de-passe',
  requireAuth,
  rateLimit({ max: 8, windowMs: 3600_000 }),
  ah(async (req, res) => {
    if (!(await verifyPassword(String(req.body?.actuel || ''), req.user.pass_hash))) bad('Mot de passe actuel incorrect', 403);
    checkPasswordRules(req.body?.nouveau);
    run('UPDATE users SET pass_hash=? WHERE id=?', await hashPassword(req.body.nouveau), req.user.id);
    run('DELETE FROM sessions WHERE user_id=?', req.user.id);
    startSession(res, req.user.id);
    res.json({ ok: true });
  })
);

// ---------- Favoris ----------
account.get('/moi/favoris', requireAuth, (req, res) => {
  const rows = all(
    "SELECT p.* FROM favorites f JOIN products p ON p.id=f.product_id WHERE f.user_id=? AND p.statut='publie' ORDER BY p.ordre,p.id",
    req.user.id
  );
  res.json({ produits: rows.map((p) => publicProduct(p)), ids: all('SELECT product_id id FROM favorites WHERE user_id=?', req.user.id).map((r) => r.id) });
});
account.put('/moi/favoris/:id', requireAuth, (req, res) => {
  const id = int(req.params.id, 'Produit');
  if (!get("SELECT id FROM products WHERE id=? AND statut='publie'", id)) bad('Produit introuvable', 404);
  run('INSERT OR IGNORE INTO favorites(user_id,product_id) VALUES(?,?)', req.user.id, id);
  res.json({ ok: true });
});
account.delete('/moi/favoris/:id', requireAuth, (req, res) => {
  run('DELETE FROM favorites WHERE user_id=? AND product_id=?', req.user.id, int(req.params.id, 'Produit'));
  res.json({ ok: true });
});

// ---------- Notifications dans le site ----------
account.get('/moi/notifications', requireAuth, (req, res) => {
  const rows = all('SELECT id,titre,texte,lien,lu,created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 30', req.user.id);
  res.json({ notifications: rows.map((n) => ({ id: n.id, titre: n.titre, texte: n.texte, lien: n.lien, lu: !!n.lu, at: n.created_at })) });
});
account.post('/moi/notifications/lues', requireAuth, (req, res) => {
  run('UPDATE notifications SET lu=1 WHERE user_id=?', req.user.id);
  res.json({ ok: true });
});
