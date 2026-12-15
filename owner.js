import { Router } from 'express';
import { all, audit, backupNow, get, getSettings, run, setSetting } from '../db.js';
import { ALL_PERMS, effectivePerms, hashPassword, requireOwner } from '../auth.js';
import { config } from '../config.js';
import { fireMail, mails } from '../mailer.js';
import { ah, bad, email, int, nowIso, num, oneOf, sha256, text, token } from '../util.js';

export const owner = Router();
owner.use(requireOwner);

// ---------- Équipe (administrateurs et assistants support) ----------
const viewMember = (u) => ({
  id: u.id, pseudo: u.pseudo, email: u.email, role: u.role, suspendu: !!u.suspended,
  permissions: effectivePerms(u), derniereConnexion: u.last_login, creeLe: u.created_at,
});

owner.get('/equipe', (req, res) => {
  res.json({
    equipe: all("SELECT * FROM users WHERE role IN ('support','admin','owner') ORDER BY role='owner' DESC, id").map(viewMember),
    permissionsDisponibles: ALL_PERMS,
  });
});

function cleanPerms(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((p) => ALL_PERMS.includes(p)))];
}

owner.post('/equipe', ah(async (req, res) => {
  const mail = email(req.body?.email);
  const role = oneOf(req.body?.role, 'Rôle', ['support', 'admin']);
  const perms = role === 'admin' ? cleanPerms(req.body?.permissions) : [];
  let u = get('SELECT * FROM users WHERE email=?', mail);
  let lien = '';
  if (u) {
    if (u.role === 'owner') bad('Ce compte est celui du propriétaire');
    // Le compte a pu être créé par n'importe qui (e-mail non vérifié) : on invalide son mot de passe et ses sessions,
    // et la personne choisit un nouveau mot de passe via le lien d'invitation.
    run('UPDATE users SET role=?, perms=?, pass_hash=? WHERE id=?', role, JSON.stringify(perms), await hashPassword(token(24)), u.id);
    run('DELETE FROM sessions WHERE user_id=?', u.id);
    const t = token(32);
    run('INSERT INTO resets(token_hash,user_id,expires_at) VALUES(?,?,?)', sha256(t), u.id, new Date(Date.now() + 3600_000).toISOString());
    lien = `${config.baseUrl}/#/reinitialiser/${t}`;
    fireMail({ to: u.email, ...mails.invitation(u, lien, role) });
  } else {
    const pseudo = text(req.body?.pseudo, 'Pseudo', { min: 3, max: 24, required: true });
    // Mot de passe aléatoire inconnu de tous : la personne choisit le sien via le lien d'invitation
    const r = run(
      'INSERT INTO users(email,pass_hash,pseudo,role,perms,newsletter,unsub_token,created_at) VALUES(?,?,?,?,?,?,?,?)',
      mail, await hashPassword(token(24)), pseudo, role, JSON.stringify(perms), 0, token(16), nowIso()
    );
    u = get('SELECT * FROM users WHERE id=?', r.lastInsertRowid);
    const t = token(32);
    run('INSERT INTO resets(token_hash,user_id,expires_at) VALUES(?,?,?)', sha256(t), u.id, new Date(Date.now() + 3600_000).toISOString());
    lien = `${config.baseUrl}/#/reinitialiser/${t}`;
    fireMail({ to: u.email, ...mails.invitation(u, lien, role) });
  }
  audit(req.user.id, 'equipe_ajout', `${mail} (${role})`);
  res.status(201).json({ membre: viewMember(get('SELECT * FROM users WHERE id=?', u.id)), lienInvitation: lien });
}));

owner.put('/equipe/:id', (req, res) => {
  const u = get('SELECT * FROM users WHERE id=?', int(req.params.id, 'Membre'));
  if (!u) bad('Membre introuvable', 404);
  if (u.role === 'owner') bad('Le compte propriétaire ne peut pas être modifié ici', 403);
  const role = req.body?.role !== undefined ? oneOf(req.body.role, 'Rôle', ['support', 'admin', 'client']) : u.role;
  const perms = role === 'admin' ? JSON.stringify(cleanPerms(req.body?.permissions ?? JSON.parse(u.perms || '[]'))) : '[]';
  const susp = req.body?.suspendu !== undefined ? (req.body.suspendu ? 1 : 0) : u.suspended;
  run('UPDATE users SET role=?, perms=?, suspended=? WHERE id=?', role, perms, susp, u.id);
  if (susp) run('DELETE FROM sessions WHERE user_id=?', u.id);
  audit(req.user.id, 'equipe_modif', `${u.email} → ${role}${susp ? ' (suspendu)' : ''}`);
  res.json({ membre: viewMember(get('SELECT * FROM users WHERE id=?', u.id)) });
});

// ---------- Réglages de la boutique ----------
const RULES = {
  eur_xaf: (v) => num(v, 'Parité EUR/XAF', { min: 100, max: 2000 }),
  marge_pct: (v) => num(v, 'Marge par défaut', { min: 0, max: 200 }),
  arrondi: (v) => int(v, 'Arrondi', { min: 1, max: 1000 }),
  commande_expire_min: (v) => int(v, 'Délai de paiement', { min: 5, max: 120 }),
  cout_validite_jours: (v) => int(v, 'Validité du coût', { min: 1, max: 60 }),
  bloquer_cout_perime: (v) => (v ? 1 : 0),
  boutique_ouverte: (v) => (v ? 1 : 0),
  bandeau: (v) => text(v, 'Bandeau', { max: 200 }),
  delai_livraison: (v) => text(v, 'Délai de livraison', { max: 200 }),
  campagne_max: (v) => int(v, 'Maximum par campagne', { min: 1, max: 500 }),
};
owner.get('/reglages', (req, res) => res.json({ reglages: getSettings() }));
owner.put('/reglages', (req, res) => {
  const changes = [];
  for (const [k, rule] of Object.entries(RULES)) {
    if (req.body?.[k] === undefined) continue;
    setSetting(k, rule(req.body[k]));
    changes.push(k);
  }
  audit(req.user.id, 'reglages_modifies', changes.join(', '));
  res.json({ reglages: getSettings() });
});

// ---------- Journal et sauvegardes ----------
owner.get('/journal', (req, res) => {
  res.json({
    journal: all('SELECT a.at,a.action,a.detail,u.pseudo FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 200').map((r) => ({
      at: r.at, action: r.action, detail: r.detail, par: r.pseudo || 'système',
    })),
  });
});

owner.get('/sauvegarde', (req, res) => {
  const file = backupNow();
  audit(req.user.id, 'sauvegarde_telechargee');
  res.download(file, 'winnerstore-sauvegarde.db');
});
