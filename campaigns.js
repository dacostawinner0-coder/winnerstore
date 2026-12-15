import { config } from './config.js';
import { all, audit, getSettings, run } from './db.js';
import { mails, sendBulk } from './mailer.js';
import { nowIso } from './util.js';

export const audience = () => all('SELECT id,email,pseudo,unsub_token FROM users WHERE newsletter=1 AND suspended=0');

// Envoie une promotion à tous les abonnés (opt-in), avec lien de désabonnement dans chaque e-mail
export function sendPromo({ sujet, corps }, userId) {
  const s = getSettings();
  const list = audience().slice(0, s.campagne_max);
  sendBulk(
    list.map((u) => ({ to: u.email, ...mails.promotion({ sujet, corps }, `${config.baseUrl}/desabonnement?t=${u.unsub_token}`) }))
  );
  run('INSERT INTO campaigns(sujet,corps,destinataires,created_by,created_at) VALUES(?,?,?,?,?)', sujet, corps, list.length, userId ?? null, nowIso());
  audit(userId, 'campagne', `${sujet} (${list.length} destinataires)`);
  return list.length;
}
