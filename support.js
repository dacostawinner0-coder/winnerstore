import { Router } from 'express';
import { all, get, run, tx } from '../db.js';
import { can, effectivePerms, requireAuth, requirePerm } from '../auth.js';
import { fireMail, mails } from '../mailer.js';
import { notifyOwner, notifyUser } from '../notify.js';
import { LIBELLES } from '../orders.js';
import { saveImage, UPLOAD_NAME } from '../uploads.js';
import { ah, bad, int, nowIso, oneOf, rateLimit, text } from '../util.js';

const minutesAgo = (iso, n) => !!iso && Date.now() - Date.parse(iso) < n * 60_000;

// Indique au client si quelqu'un de l'équipe est en ligne dans la boîte de réception
export function supportDisponible() {
  return all("SELECT * FROM users WHERE role IN ('support','admin','owner') AND suspended=0 AND support_seen IS NOT NULL").some(
    (u) => effectivePerms(u).includes('support') && minutesAgo(u.support_seen, 2)
  );
}

function checkImage(url) {
  if (!url) return '';
  const name = String(url).replace(/^\/uploads\//, '');
  if (!url.startsWith('/uploads/') || !UPLOAD_NAME.test(name) || !name.startsWith('chat-')) bad('Image invalide');
  return url;
}

function viewMessage(m) {
  const auteur = m.sender_role === 'equipe' ? get('SELECT pseudo FROM users WHERE id=?', m.sender_id)?.pseudo || 'Assistance' : m.sender_role === 'systeme' ? 'WinnerStore' : '';
  return { id: m.id, de: m.sender_role, auteur, texte: m.body, image: m.image, at: m.created_at };
}
const messagesOf = (convId, apres = 0) => all('SELECT * FROM messages WHERE conv_id=? AND id>? ORDER BY id', convId, apres).map(viewMessage);

// =============== Côté client ===============
export const support = Router();

support.post(
  '/support/image',
  requireAuth,
  rateLimit({ max: 10, windowMs: 10 * 60_000, key: (req) => `u${req.user?.id}` }),
  (req, res) => res.status(201).json({ url: saveImage(req.body?.data, 'chat') })
);

support.get('/support/etat', requireAuth, (req, res) => {
  const apres = Number(req.query.apres) || 0;
  const conv = get("SELECT * FROM conversations WHERE user_id=? AND statut='ouverte' ORDER BY id DESC LIMIT 1", req.user.id);
  if (conv && conv.unread_client) run('UPDATE conversations SET unread_client=0 WHERE id=?', conv.id);
  res.json({
    disponible: supportDisponible(),
    conversation: conv ? { id: conv.id, statut: conv.statut, messages: messagesOf(conv.id, apres) } : null,
  });
});

support.get('/support/historique', requireAuth, (req, res) => {
  const convs = all("SELECT * FROM conversations WHERE user_id=? AND statut<>'ouverte' ORDER BY id DESC LIMIT 5", req.user.id);
  res.json({ conversations: convs.map((c) => ({ id: c.id, statut: c.statut, creeLe: c.created_at, messages: messagesOf(c.id) })) });
});

support.get('/support/non-lus', requireAuth, (req, res) => {
  const r = get("SELECT COALESCE(SUM(unread_client),0) n FROM conversations WHERE user_id=? AND statut='ouverte'", req.user.id);
  res.json({ nonLus: r.n });
});

support.post(
  '/support/messages',
  requireAuth,
  rateLimit({ max: 30, windowMs: 5 * 60_000, key: (req) => `u${req.user?.id}`, message: 'Tu écris trop vite, patiente un instant.' }),
  (req, res) => {
    const body = text(req.body?.texte, 'Message', { max: 1500 });
    const image = checkImage(req.body?.image);
    if (!body && !image) bad('Écris un message ou joins une image');
    const commandeRef = text(req.body?.commandeRef, 'Commande', { max: 20 });

    const out = tx(() => {
      let conv = get("SELECT * FROM conversations WHERE user_id=? AND statut='ouverte' ORDER BY id DESC LIMIT 1", req.user.id);
      let created = false;
      const now = nowIso();
      if (!conv) {
        const r = run('INSERT INTO conversations(user_id,commande_ref,created_at,updated_at) VALUES(?,?,?,?)', req.user.id, commandeRef, now, now);
        conv = get('SELECT * FROM conversations WHERE id=?', r.lastInsertRowid);
        created = true;
      }
      run('INSERT INTO messages(conv_id,sender_id,sender_role,body,image,created_at) VALUES(?,?,?,?,?,?)', conv.id, req.user.id, 'client', body, image, now);
      run('UPDATE conversations SET unread_team=unread_team+1, updated_at=? WHERE id=?', now, conv.id);
      if (created) {
        run(
          'INSERT INTO messages(conv_id,sender_id,sender_role,body,created_at) VALUES(?,?,?,?,?)',
          conv.id, null, 'systeme',
          "Merci pour ton message ! Un agent de l'équipe te répond dès que possible. Tu peux préciser ton numéro de commande pour aller plus vite.",
          now
        );
      }
      return { conv, created };
    });

    // Alerte l'équipe : à l'ouverture, puis au plus une fois toutes les 10 minutes
    if (out.created || !minutesAgo(out.conv.last_alert_at, 10)) {
      run('UPDATE conversations SET last_alert_at=? WHERE id=?', nowIso(), out.conv.id);
      notifyOwner(out.created ? 'Nouvelle conversation Assistance' : 'Nouveau message Assistance', [`${req.user.pseudo} : ${body.slice(0, 160) || '[image]'}`]);
    }
    res.status(201).json({ ok: true, conversationId: out.conv.id });
  }
);

// =============== Côté équipe ===============
export const staffSupport = Router();
staffSupport.use('/support', requirePerm('support'));

const touch = (user) => run('UPDATE users SET support_seen=? WHERE id=?', nowIso(), user.id);

staffSupport.post('/support/ping', (req, res) => {
  touch(req.user);
  res.json({ ok: true });
});

staffSupport.get('/support/agents', (req, res) => {
  const rows = all("SELECT id,pseudo,role,perms FROM users WHERE role IN ('support','admin','owner') AND suspended=0");
  res.json({ agents: rows.filter((u) => effectivePerms(u).includes('support')).map((u) => ({ id: u.id, pseudo: u.pseudo, role: u.role })) });
});

staffSupport.get('/support/conversations', (req, res) => {
  touch(req.user);
  const filtre = String(req.query.filtre || 'ouvertes');
  let where = "c.statut='ouverte'";
  const params = [];
  if (filtre === 'miennes') {
    where += ' AND c.agent_id=?';
    params.push(req.user.id);
  } else if (filtre === 'nonassignees') where += ' AND c.agent_id IS NULL';
  else if (filtre === 'fermees') where = "c.statut='fermee'";
  else if (filtre === 'archivees') where = "c.statut='archivee'";
  const rows = all(
    `SELECT c.*, u.pseudo cpseudo, u.avatar cavatar, a.pseudo apseudo FROM conversations c
     JOIN users u ON u.id=c.user_id LEFT JOIN users a ON a.id=c.agent_id
     WHERE ${where} ORDER BY (c.unread_team>0) DESC, c.updated_at DESC LIMIT 100`,
    ...params
  );
  res.json({
    conversations: rows.map((c) => {
      const last = get('SELECT * FROM messages WHERE conv_id=? ORDER BY id DESC LIMIT 1', c.id);
      return {
        id: c.id,
        statut: c.statut,
        client: { id: c.user_id, pseudo: c.cpseudo, avatar: c.cavatar },
        agent: c.agent_id ? { id: c.agent_id, pseudo: c.apseudo } : null,
        commandeRef: c.commande_ref,
        nonLus: c.unread_team,
        misAJourLe: c.updated_at,
        dernier: last ? { de: last.sender_role, texte: last.body ? last.body.slice(0, 90) : '[image]', at: last.created_at } : null,
      };
    }),
  });
});

staffSupport.get('/support/conversations/:id', (req, res) => {
  touch(req.user);
  const c = get('SELECT * FROM conversations WHERE id=?', int(req.params.id, 'Conversation'));
  if (!c) bad('Conversation introuvable', 404);
  run('UPDATE conversations SET unread_team=0 WHERE id=?', c.id);
  const u = get('SELECT id,pseudo,avatar,email,created_at FROM users WHERE id=?', c.user_id);
  const commandes = all('SELECT ref,statut,produit_nom,total,created_at FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 8', c.user_id).map((o) => ({
    ref: o.ref, statut: o.statut, libelle: LIBELLES[o.statut], produit: o.produit_nom, total: o.total, creeLe: o.created_at,
  }));
  res.json({
    conversation: { id: c.id, statut: c.statut, agentId: c.agent_id, commandeRef: c.commande_ref, messages: messagesOf(c.id, Number(req.query.apres) || 0) },
    client: { id: u.id, pseudo: u.pseudo, avatar: u.avatar, email: u.email, creeLe: u.created_at, commandes },
  });
});

staffSupport.post(
  '/support/conversations/:id/messages',
  rateLimit({ max: 60, windowMs: 5 * 60_000, key: (req) => `s${req.user?.id}` }),
  (req, res) => {
    const c = get('SELECT * FROM conversations WHERE id=?', int(req.params.id, 'Conversation'));
    if (!c) bad('Conversation introuvable', 404);
    const body = text(req.body?.texte, 'Message', { max: 1500 });
    const image = checkImage(req.body?.image);
    if (!body && !image) bad('Écris un message ou joins une image');
    const now = nowIso();
    tx(() => {
      run('INSERT INTO messages(conv_id,sender_id,sender_role,body,image,created_at) VALUES(?,?,?,?,?,?)', c.id, req.user.id, 'equipe', body, image, now);
      run("UPDATE conversations SET unread_client=unread_client+1, unread_team=0, updated_at=?, agent_id=COALESCE(agent_id,?), statut=CASE WHEN statut='fermee' THEN 'ouverte' ELSE statut END WHERE id=?", now, req.user.id, c.id);
    });
    touch(req.user);
    const client = get('SELECT * FROM users WHERE id=?', c.user_id);
    notifyUser(client.id, "Réponse de l'assistance", body.slice(0, 120) || '[image]', '#/assistance');
    // E-mail seulement si le client n'est pas sur le site, au plus une fois toutes les 30 minutes
    if (!minutesAgo(client.last_seen, 3) && !minutesAgo(c.last_email_at, 30)) {
      run('UPDATE conversations SET last_email_at=? WHERE id=?', now, c.id);
      fireMail({ to: client.email, ...mails.reponseSupport(client, body || 'Tu as reçu une image.') });
    }
    res.status(201).json({ ok: true });
  }
);

staffSupport.post('/support/conversations/:id/attribuer', (req, res) => {
  const c = get('SELECT * FROM conversations WHERE id=?', int(req.params.id, 'Conversation'));
  if (!c) bad('Conversation introuvable', 404);
  let agentId = req.body?.agentId;
  if (agentId === 'moi') agentId = req.user.id;
  if (agentId !== null && agentId !== req.user.id) {
    // Seuls le propriétaire et les admins peuvent attribuer à quelqu'un d'autre
    if (!['owner', 'admin'].includes(req.user.role)) bad('Tu peux seulement t\'attribuer une conversation', 403);
    const a = get('SELECT * FROM users WHERE id=? AND role IN (\'support\',\'admin\',\'owner\')', int(agentId, 'Agent'));
    if (!a || !can(a, 'support')) bad('Agent invalide');
  }
  run('UPDATE conversations SET agent_id=?, updated_at=? WHERE id=?', agentId ?? null, nowIso(), c.id);
  res.json({ ok: true });
});

staffSupport.post('/support/conversations/:id/statut', (req, res) => {
  const c = get('SELECT * FROM conversations WHERE id=?', int(req.params.id, 'Conversation'));
  if (!c) bad('Conversation introuvable', 404);
  const statut = oneOf(req.body?.statut, 'Statut', ['ouverte', 'fermee', 'archivee']);
  const now = nowIso();
  run('UPDATE conversations SET statut=?, updated_at=? WHERE id=?', statut, now, c.id);
  if (statut === 'fermee') {
    run('INSERT INTO messages(conv_id,sender_id,sender_role,body,created_at) VALUES(?,?,?,?,?)', c.id, null, 'systeme', "Cette conversation est clôturée. Écris-nous à nouveau si tu as besoin d'aide.", now);
    run('UPDATE conversations SET unread_client=unread_client+1 WHERE id=?', c.id);
  }
  res.json({ ok: true });
});
