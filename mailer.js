import nodemailer from 'nodemailer';
import { config } from './config.js';
import { esc, fmtXaf } from './util.js';

let transport; // undefined = pas encore créé, null = non configuré
function getTransport() {
  if (transport !== undefined) return transport;
  const { host, port, user, pass } = config.smtp;
  transport =
    host && user && pass
      ? nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } })
      : null;
  return transport;
}
export const mailEnabled = () => !!getTransport();

const FROM = config.smtp.from || (config.smtp.user ? `WinnerStore <${config.smtp.user}>` : 'WinnerStore <no-reply@winnerstore.local>');
const oneLine = (s) => String(s).replace(/[\r\n]+/g, ' ').slice(0, 200);

export async function sendMail({ to, subject, html, text }) {
  const t = getTransport();
  if (!to) return false;
  if (!t) {
    console.log(`[mail simulé] à ${to} — ${oneLine(subject)}`);
    return true;
  }
  try {
    await t.sendMail({ from: FROM, to, subject: oneLine(subject), html, text: text || undefined });
    return true;
  } catch (e) {
    console.error(`[mail échec] ${to} : ${e.message}`);
    return false;
  }
}
// Envoi sans attendre le résultat (e-mails transactionnels)
export const fireMail = (msg) => {
  sendMail(msg).catch(() => {});
};

// Envoi en série avec une pause, pour respecter les limites des fournisseurs (Gmail : ~500/jour)
export function sendBulk(messages, delayMs = 800) {
  (async () => {
    let ok = 0;
    for (const m of messages) {
      if (await sendMail(m)) ok++;
      await new Promise((r) => setTimeout(r, delayMs));
    }
    console.log(`[campagne] ${ok}/${messages.length} e-mails envoyés`);
  })().catch((e) => console.error('[campagne]', e));
}

// ---------- Gabarits ----------
const RED = '#c8102e';
function layout(titre, contenuHtml) {
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#1c1c1f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:${RED};padding:18px 24px;color:#fff;font-size:20px;font-weight:700;letter-spacing:.5px">WINNERSTORE</td></tr>
<tr><td style="padding:24px"><h1 style="margin:0 0 14px;font-size:20px">${esc(titre)}</h1>${contenuHtml}</td></tr>
<tr><td style="padding:16px 24px;background:#fafafa;color:#777;font-size:12px">WinnerStore, boutique de produits numériques. Besoin d'aide ? Ouvre l'Assistance sur le site.</td></tr>
</table></td></tr></table></body></html>`;
}
const p = (s) => `<p style="margin:0 0 12px;line-height:1.5">${s}</p>`;
const button = (href, label) =>
  `<p style="margin:18px 0"><a href="${esc(href)}" style="background:${RED};color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:700;display:inline-block">${esc(label)}</a></p>`;
const orderLink = (o) => `${config.baseUrl}/#/commande/${o.ref}`;
const recap = (o) =>
  `<table role="presentation" cellpadding="6" style="background:#fafafa;border-radius:8px;width:100%;margin:8px 0 14px">
<tr><td>Commande</td><td align="right"><b>${esc(o.ref)}</b></td></tr>
<tr><td>Produit</td><td align="right">${esc(o.produit_nom)} × ${o.qty}</td></tr>
<tr><td>Total</td><td align="right"><b>${esc(fmtXaf(o.total))}</b></td></tr></table>`;

export const mails = {
  bienvenue(user) {
    return {
      subject: 'Bienvenue sur WinnerStore',
      html: layout(
        `Bienvenue ${user.pseudo} !`,
        p('Ton compte est créé. Tu peux maintenant commander tes recharges et suivre tes commandes.') + button(config.baseUrl, 'Voir la boutique')
      ),
    };
  },
  commandeCreee(o, user, instructions) {
    return {
      subject: `Commande ${o.ref} enregistrée`,
      html: layout(
        'Commande enregistrée',
        p(`Merci ${esc(user.pseudo)}, ta commande est bien enregistrée. Elle sera traitée dès que le paiement sera confirmé.`) +
          recap(o) +
          (instructions ? p(instructions) : '') +
          button(orderLink(o), 'Suivre ma commande')
      ),
    };
  },
  paiementRecu(o, user) {
    return {
      subject: `Paiement confirmé - commande ${o.ref}`,
      html: layout(
        'Paiement confirmé',
        p(`Bonne nouvelle ${esc(user.pseudo)}, ton paiement est bien reçu. Nous préparons ta livraison.`) +
          recap(o) +
          button(orderLink(o), 'Suivre ma commande')
      ),
    };
  },
  commandeLivree(o, user) {
    return {
      subject: `Commande ${o.ref} livrée`,
      html: layout(
        'Ta commande est livrée',
        p(`Voici les détails de ta livraison, ${esc(user.pseudo)} :`) +
          `<div style="background:#fff5f6;border:1px solid #f3c1c9;border-radius:8px;padding:12px;margin:8px 0 14px;white-space:pre-wrap;word-break:break-word;font-family:monospace">${esc(o.livraison_info)}</div>` +
          recap(o) +
          p('Garde ce message. Un code déjà livré ne peut pas être échangé.') +
          button(orderLink(o), 'Voir ma commande')
      ),
    };
  },
  statutCommande(o, user, libelle, note) {
    return {
      subject: `Commande ${o.ref} : ${libelle}`,
      html: layout(`Commande ${libelle}`, p(`Bonjour ${esc(user.pseudo)}, le statut de ta commande a changé : <b>${esc(libelle)}</b>.`) + (note ? p(esc(note)) : '') + recap(o) + button(orderLink(o), 'Voir ma commande')),
    };
  },
  reinitialisation(user, lien) {
    return {
      subject: 'Réinitialisation de ton mot de passe',
      html: layout(
        'Nouveau mot de passe',
        p(`Bonjour ${esc(user.pseudo)}, clique sur le bouton pour choisir un nouveau mot de passe. Ce lien est valable 1 heure.`) +
          button(lien, 'Choisir un mot de passe') +
          p("Si tu n'as rien demandé, ignore simplement ce message.")
      ),
    };
  },
  invitation(user, lien, role) {
    return {
      subject: 'Invitation à rejoindre l\'équipe WinnerStore',
      html: layout(
        'Tu rejoins l\'équipe',
        p(`Bonjour ${esc(user.pseudo)}, un accès <b>${esc(role)}</b> a été créé pour toi. Choisis ton mot de passe (lien valable 1 heure) :`) + button(lien, 'Créer mon mot de passe')
      ),
    };
  },
  promotion({ sujet, corps }, lienDesabo) {
    const paras = String(corps)
      .split(/\n{2,}/)
      .map((b) => p(esc(b).replace(/\n/g, '<br>')))
      .join('');
    return {
      subject: sujet,
      html: layout(sujet, paras + button(config.baseUrl, 'Voir les offres')).replace(
        'Besoin d\'aide ?',
        `<a href="${esc(lienDesabo)}" style="color:#777">Se désabonner des promotions</a> · Besoin d'aide ?`
      ),
    };
  },
  reponseSupport(user, extrait) {
    return {
      subject: 'Une réponse de l\'assistance WinnerStore',
      html: layout('L\'équipe t\'a répondu', p(esc(extrait)) + button(`${config.baseUrl}/#/assistance`, 'Ouvrir la conversation')),
    };
  },
  alerteProprietaire(sujet, lignes) {
    return { subject: `[WinnerStore] ${sujet}`, html: layout(sujet, lignes.map((l) => p(esc(l))).join('') + button(`${config.baseUrl}/admin`, 'Ouvrir le tableau de bord')) };
  },
};
