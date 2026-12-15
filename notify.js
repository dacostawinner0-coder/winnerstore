import { config } from './config.js';
import { run } from './db.js';
import { fireMail, mails } from './mailer.js';
import { nowIso } from './util.js';

// Alerte le propriétaire : e-mail + Discord (si configurés)
export function notifyOwner(sujet, lignes = []) {
  if (config.ownerNotifyEmail) fireMail({ to: config.ownerNotifyEmail, ...mails.alerteProprietaire(sujet, lignes) });
  if (config.discordWebhook) {
    fetch(config.discordWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowed_mentions: { parse: [] }, content: `**${sujet}**\n${lignes.join('\n')}`.slice(0, 1900) }),
    }).catch((e) => console.error('Discord :', e.message));
  }
}

// Notification dans le site (cloche du client)
export function notifyUser(userId, titre, texte = '', lien = '') {
  run('INSERT INTO notifications(user_id,titre,texte,lien,created_at) VALUES(?,?,?,?,?)', userId, titre, texte, lien, nowIso());
}
