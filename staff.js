import { Router } from 'express';
import { all, audit, get, getSettings, run } from '../db.js';
import { can, requirePerm, requireStaff } from '../auth.js';
import { audience, sendPromo } from '../campaigns.js';
import { FAMILLES, LIVRAISONS, PRODUCT_STATUTS } from '../constants.js';
import { config } from '../config.js';
import { fireMail, mails } from '../mailer.js';
import { LIBELLES, markPaid, staffTransition, syncPayment, viewOrder } from '../orders.js';
import { coutPerime, coutXaf, prixOffre, prixVente } from '../pricing.js';
import { saveImage } from '../uploads.js';
import { ah, bad, dateStr, fmtXaf, int, nowIso, num, oneOf, slugify, text, today } from '../util.js';
import { staffSupport } from './support.js';

export const staff = Router();
staff.use(requireStaff);
staff.use(staffSupport);

const PAID = "('paye','en_preparation','livre')";
const localDay = (col) => `substr(datetime(${col},'+1 hour'),1,10)`;

// =============== Aperçu ===============
staff.get('/apercu', (req, res) => {
  const u = req.user;
  const out = {};
  if (can(u, 'commandes')) {
    out.commandesAujourdhui = get(`SELECT COUNT(*) n FROM orders WHERE ${localDay('created_at')}=?`, today()).n;
    out.enAttentePaiement = get("SELECT COUNT(*) n FROM orders WHERE statut='en_attente'").n;
    out.aLivrer = get("SELECT COUNT(*) n FROM orders WHERE statut IN ('paye','en_preparation')").n;
    out.caAujourdhui = get(`SELECT COALESCE(SUM(total),0) n FROM orders WHERE statut IN ${PAID} AND ${localDay('paid_at')}=?`, today()).n;
  }
  if (can(u, 'rapports')) {
    const r = get(`SELECT COALESCE(SUM(total - cout_unit*qty),0) n FROM orders WHERE statut IN ${PAID} AND ${localDay('paid_at')}=?`, today());
    out.beneficeAujourdhui = r.n;
  }
  if (can(u, 'support')) out.conversationsOuvertes = get("SELECT COUNT(*) n FROM conversations WHERE statut='ouverte'").n;
  if (can(u, 'clients')) out.clients = get("SELECT COUNT(*) n FROM users WHERE role='client'").n;
  if (can(u, 'catalogue')) {
    out.stockBas = all("SELECT id,nom,stock FROM products WHERE statut='publie' AND stock IS NOT NULL AND stock<=3 ORDER BY stock LIMIT 10");
    out.brouillons = get("SELECT COUNT(*) n FROM products WHERE statut='brouillon'").n;
  }
  if (can(u, 'couts')) {
    const s = getSettings();
    out.coutsPerimes = all("SELECT * FROM products WHERE statut='publie'").filter((p) => coutPerime(p, s)).length;
  }
  res.json({ apercu: out, modePaiement: config.paymentMode });
});

// =============== Commandes ===============
staff.get('/commandes', requirePerm('commandes'), (req, res) => {
  const statut = String(req.query.statut || '');
  const q = String(req.query.q || '').trim().replace(/[%_]/g, '').slice(0, 60);
  const where = [];
  const params = [];
  if (statut === 'a_livrer') where.push("o.statut IN ('paye','en_preparation')");
  else if (statut) {
    where.push('o.statut=?');
    params.push(statut);
  }
  if (q) {
    where.push('(o.ref LIKE ? OR u.email LIKE ? OR u.pseudo LIKE ? OR o.produit_nom LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const rows = all(
    `SELECT o.*, u.pseudo upseudo, u.email uemail FROM orders o JOIN users u ON u.id=o.user_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.id DESC LIMIT 200`,
    ...params
  );
  res.json({
    commandes: rows.map((o) => ({
      ref: o.ref, statut: o.statut, libelle: LIBELLES[o.statut], produit: o.produit_nom, qty: o.qty, total: o.total,
      methode: o.methode, idJoueur: o.id_joueur, creeLe: o.created_at, client: { pseudo: o.upseudo, email: o.uemail },
    })),
  });
});

staff.get('/commandes/:ref', requirePerm('commandes'), ah(async (req, res) => {
  let o = get('SELECT * FROM orders WHERE ref=?', String(req.params.ref));
  if (!o) bad('Commande introuvable', 404);
  if (['en_attente', 'expire'].includes(o.statut)) o = await syncPayment(o.ref);
  res.json({ commande: viewOrder(o, { staff: true, couts: can(req.user, 'couts') }) });
}));

// Confirmation du paiement : par vérification chez PawaPay, ou à la main en mode manuel
staff.post('/commandes/:ref/confirmer-paiement', requirePerm('commandes'), ah(async (req, res) => {
  const o = get('SELECT * FROM orders WHERE ref=?', String(req.params.ref));
  if (!o) bad('Commande introuvable', 404);
  if (!['en_attente', 'expire', 'echoue'].includes(o.statut)) bad('Cette commande est déjà payée ou clôturée');
  let fresh;
  if (o.methode === 'pawapay') {
    fresh = await syncPayment(o.ref);
    if (fresh.statut !== 'paye') bad("PawaPay ne confirme pas ce paiement pour l'instant");
  } else {
    fresh = markPaid(o.ref, 'confirmation manuelle', req.user.pseudo);
  }
  audit(req.user.id, 'paiement_confirme', o.ref);
  res.json({ commande: viewOrder(fresh, { staff: true, couts: can(req.user, 'couts') }) });
}));

staff.post('/commandes/:ref/statut', requirePerm('commandes'), (req, res) => {
  const statut = oneOf(req.body?.statut, 'Statut', ['en_preparation', 'livre', 'rembourse', 'annule']);
  if (statut === 'rembourse' && !['owner', 'admin'].includes(req.user.role)) bad('Réservé aux administrateurs', 403);
  const fresh = staffTransition(String(req.params.ref), statut, { note: req.body?.note, livraisonInfo: req.body?.livraisonInfo, actor: req.user.pseudo });
  audit(req.user.id, `commande_${statut}`, fresh.ref);
  res.json({ commande: viewOrder(fresh, { staff: true, couts: can(req.user, 'couts') }) });
});

// =============== Catalogue ===============
function staffProduct(p, s, couts) {
  const prix = prixVente(p, s);
  const v = {
    id: p.id, slug: p.slug, nom: p.nom, famille: p.famille, categorie: p.categorie, plateforme: p.plateforme, region: p.region,
    fournisseur: p.fournisseur, description: p.description, image: p.image, livraison: p.livraison, demandeId: !!p.demande_id,
    idLabel: p.id_label, populaire: !!p.populaire, ordre: p.ordre, stock: p.stock, statut: p.statut, prix, majLe: p.updated_at,
  };
  if (couts) {
    const cx = Math.round(coutXaf(p, s));
    Object.assign(v, {
      cout: p.cout, devise: p.devise, margePct: p.marge_pct, margeEffective: p.marge_pct ?? s.marge_pct,
      coutXaf: cx, beneficeUnit: prix - cx, coutVerifieLe: p.cout_verifie_le, coutPerime: coutPerime(p, s),
    });
  }
  return v;
}

const IMAGE_OK = /^(\/uploads\/prod-[A-Za-z0-9_-]{16,}\.(jpg|png|webp)|https:\/\/[^\s"'<>]{4,290})$/;

function uniqueSlug(base) {
  let slug = slugify(base);
  let i = 2;
  while (get('SELECT id FROM products WHERE slug=?', slug)) slug = `${slugify(base)}-${i++}`;
  return slug;
}

function parseProduct(b, cur, couts) {
  const pick = (k, curVal) => (b[k] !== undefined ? b[k] : curVal);
  const image = text(pick('image', cur?.image), 'Image', { max: 320 });
  if (image && !IMAGE_OK.test(image)) bad("Image invalide : envoie un fichier ou un lien https");
  const stockRaw = pick('stock', cur ? cur.stock : null);
  const v = {
    nom: text(pick('nom', cur?.nom), 'Nom', { required: true, max: 120 }),
    famille: oneOf(pick('famille', cur?.famille ?? 'Recharges'), 'Famille', FAMILLES),
    categorie: text(pick('categorie', cur?.categorie), 'Catégorie', { required: true, max: 60 }),
    plateforme: text(pick('plateforme', cur?.plateforme), 'Plateforme', { max: 60 }),
    region: text(pick('region', cur?.region), 'Région', { max: 60 }),
    fournisseur: text(pick('fournisseur', cur?.fournisseur ?? 'Instant Gaming'), 'Fournisseur', { max: 60 }),
    description: text(pick('description', cur?.description), 'Description', { max: 1500 }),
    image,
    livraison: oneOf(pick('livraison', cur?.livraison ?? 'code'), 'Mode de livraison', LIVRAISONS),
    demande_id: pick('demandeId', cur ? !!cur.demande_id : false) ? 1 : 0,
    id_label: text(pick('idLabel', cur?.id_label), "Libellé de l'ID", { max: 80 }),
    populaire: pick('populaire', cur ? !!cur.populaire : false) ? 1 : 0,
    ordre: int(pick('ordre', cur?.ordre ?? 0), 'Ordre', { min: 0, max: 9999 }),
    stock: stockRaw === null || stockRaw === '' ? null : int(stockRaw, 'Stock', { min: 0, max: 100000 }),
    statut: oneOf(pick('statut', cur?.statut ?? 'brouillon'), 'Statut', PRODUCT_STATUTS),
    cout: cur?.cout ?? 0,
    devise: cur?.devise ?? 'EUR',
    marge_pct: cur?.marge_pct ?? null,
    cout_verifie_le: cur?.cout_verifie_le ?? null,
  };
  if (v.demande_id && !v.id_label) v.id_label = 'ID joueur';
  if (couts) {
    v.cout = num(pick('cout', cur?.cout ?? 0), 'Coût', { min: 0, max: 100_000_000 });
    v.devise = oneOf(pick('devise', cur?.devise ?? 'EUR'), 'Devise', ['EUR', 'XAF']);
    const m = pick('margePct', cur?.marge_pct ?? null);
    v.marge_pct = m === null || m === '' ? null : num(m, 'Marge', { min: 0, max: 300 });
    const changed = !cur || v.cout !== cur.cout || v.devise !== cur.devise;
    if (changed || b.coutVerifie === true) v.cout_verifie_le = nowIso();
  }
  if (v.statut === 'publie' && prixVente(v) <= 0) bad('Renseigne le coût du produit avant de le publier');
  return v;
}

staff.get('/produits', requirePerm('catalogue'), (req, res) => {
  const s = getSettings();
  const couts = can(req.user, 'couts');
  res.json({
    produits: all('SELECT * FROM products ORDER BY ordre,id').map((p) => staffProduct(p, s, couts)),
    reglages: couts ? { eurXaf: s.eur_xaf, margePct: s.marge_pct, arrondi: s.arrondi } : null,
  });
});

staff.post('/produits', requirePerm('catalogue'), (req, res) => {
  const v = parseProduct(req.body || {}, null, can(req.user, 'couts'));
  const now = nowIso();
  const r = run(
    `INSERT INTO products(slug,nom,famille,categorie,plateforme,region,fournisseur,description,image,cout,devise,cout_verifie_le,marge_pct,stock,statut,livraison,demande_id,id_label,populaire,ordre,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    uniqueSlug(`${v.categorie} ${v.nom}`), v.nom, v.famille, v.categorie, v.plateforme, v.region, v.fournisseur, v.description, v.image,
    v.cout, v.devise, v.cout_verifie_le, v.marge_pct, v.stock, v.statut, v.livraison, v.demande_id, v.id_label, v.populaire, v.ordre, now, now
  );
  audit(req.user.id, 'produit_cree', v.nom);
  res.status(201).json({ produit: staffProduct(get('SELECT * FROM products WHERE id=?', r.lastInsertRowid), getSettings(), can(req.user, 'couts')) });
});

staff.put('/produits/:id', requirePerm('catalogue'), (req, res) => {
  const cur = get('SELECT * FROM products WHERE id=?', int(req.params.id, 'Produit'));
  if (!cur) bad('Produit introuvable', 404);
  const v = parseProduct(req.body || {}, cur, can(req.user, 'couts'));
  run(
    `UPDATE products SET nom=?,famille=?,categorie=?,plateforme=?,region=?,fournisseur=?,description=?,image=?,cout=?,devise=?,cout_verifie_le=?,
       marge_pct=?,stock=?,statut=?,livraison=?,demande_id=?,id_label=?,populaire=?,ordre=?,updated_at=? WHERE id=?`,
    v.nom, v.famille, v.categorie, v.plateforme, v.region, v.fournisseur, v.description, v.image, v.cout, v.devise, v.cout_verifie_le,
    v.marge_pct, v.stock, v.statut, v.livraison, v.demande_id, v.id_label, v.populaire, v.ordre, nowIso(), cur.id
  );
  audit(req.user.id, 'produit_modifie', `${cur.nom} (${cur.statut} → ${v.statut})`);
  res.json({ produit: staffProduct(get('SELECT * FROM products WHERE id=?', cur.id), getSettings(), can(req.user, 'couts')) });
});

staff.delete('/produits/:id', requirePerm('catalogue'), (req, res) => {
  const cur = get('SELECT * FROM products WHERE id=?', int(req.params.id, 'Produit'));
  if (!cur) bad('Produit introuvable', 404);
  run('DELETE FROM products WHERE id=?', cur.id); // les commandes gardent le nom du produit
  audit(req.user.id, 'produit_supprime', cur.nom);
  res.json({ ok: true });
});

staff.post('/images', requirePerm('catalogue'), (req, res) => res.status(201).json({ url: saveImage(req.body?.data, 'prod') }));

// =============== Offres du jour ===============
function viewDeal(d, s, couts) {
  const p = get('SELECT * FROM products WHERE id=?', d.product_id);
  const prix = prixVente(p, s);
  const po = prixOffre(prix, d.reduction, s);
  const v = {
    id: d.id, jour: d.jour, productId: d.product_id, produit: p.nom, reduction: d.reduction, quantite: d.quantite, vendus: d.vendus,
    restant: Math.max(0, d.quantite - d.vendus), prixNormal: prix, prixOffre: po,
  };
  if (couts) v.sousLeCout = po < Math.round(coutXaf(p, s));
  return v;
}

// Liste légère des produits publiés, pour choisir un produit en créant une offre (sans coûts)
staff.get('/produits-publies', requirePerm('promos'), (req, res) => {
  const s = getSettings();
  res.json({
    produits: all("SELECT * FROM products WHERE statut='publie' ORDER BY categorie,ordre,id").map((p) => ({ id: p.id, nom: p.nom, prix: prixVente(p, s), stock: p.stock })),
  });
});

staff.get('/offres', requirePerm('promos'), (req, res) => {
  const s = getSettings();
  const rows = all("SELECT * FROM deals WHERE jour>=date(?, '-7 days') ORDER BY jour DESC, id", today());
  res.json({ offres: rows.map((d) => viewDeal(d, s, can(req.user, 'couts'))), aujourdhui: today() });
});

staff.post('/offres', requirePerm('promos'), (req, res) => {
  const b = req.body || {};
  const p = get("SELECT * FROM products WHERE id=? AND statut='publie'", int(b.productId, 'Produit'));
  if (!p) bad('Choisis un produit publié');
  const jour = dateStr(b.jour, 'Jour');
  if (jour < today()) bad('Choisis aujourd\'hui ou une date à venir');
  const reduction = int(b.reduction, 'Réduction', { min: 1, max: 90 });
  const quantite = int(b.quantite, 'Quantité', { min: 1, max: 1000 });
  if (get('SELECT id FROM deals WHERE product_id=? AND jour=?', p.id, jour)) bad('Ce produit a déjà une offre ce jour-là');
  const r = run('INSERT INTO deals(product_id,jour,reduction,quantite) VALUES(?,?,?,?)', p.id, jour, reduction, quantite);
  const s = getSettings();
  const d = get('SELECT * FROM deals WHERE id=?', r.lastInsertRowid);
  audit(req.user.id, 'offre_creee', `${p.nom} -${reduction}% x${quantite} le ${jour}`);
  let envoyes = 0;
  if (b.notifier === true && jour === today() && can(req.user, 'campagnes')) {
    const v = viewDeal(d, s, false);
    envoyes = sendPromo(
      { sujet: `Offre du jour : ${p.nom} à -${reduction}%`, corps: `${p.nom} à ${fmtXaf(v.prixOffre)} au lieu de ${fmtXaf(v.prixNormal)} (-${reduction}%).\n\nSeulement ${quantite} disponibles aujourd'hui : quand le stock est épuisé, l'offre disparaît.` },
      req.user.id
    );
  }
  res.status(201).json({ offre: viewDeal(d, s, can(req.user, 'couts')), emailsProgrammes: envoyes });
});

staff.put('/offres/:id', requirePerm('promos'), (req, res) => {
  const d = get('SELECT * FROM deals WHERE id=?', int(req.params.id, 'Offre'));
  if (!d) bad('Offre introuvable', 404);
  const reduction = int(req.body?.reduction ?? d.reduction, 'Réduction', { min: 1, max: 90 });
  const quantite = int(req.body?.quantite ?? d.quantite, 'Quantité', { min: 1, max: 1000 });
  if (quantite < d.vendus) bad(`${d.vendus} déjà vendus : la quantité ne peut pas être plus basse`);
  run('UPDATE deals SET reduction=?, quantite=? WHERE id=?', reduction, quantite, d.id);
  audit(req.user.id, 'offre_modifiee', `#${d.id} -${reduction}% x${quantite}`);
  res.json({ offre: viewDeal(get('SELECT * FROM deals WHERE id=?', d.id), getSettings(), can(req.user, 'couts')) });
});

staff.delete('/offres/:id', requirePerm('promos'), (req, res) => {
  const d = get('SELECT * FROM deals WHERE id=?', int(req.params.id, 'Offre'));
  if (!d) bad('Offre introuvable', 404);
  run('DELETE FROM deals WHERE id=?', d.id);
  audit(req.user.id, 'offre_supprimee', `#${d.id}`);
  res.json({ ok: true });
});

// =============== Codes promo ===============
const viewCode = (c) => ({
  id: c.id, code: c.code, type: c.type, valeur: c.valeur, expireLe: c.expire_le, maxUsages: c.max_usages, minCommande: c.min_commande, actif: !!c.actif,
  utilisations: get("SELECT COUNT(*) n FROM orders WHERE code_promo_id=? AND statut NOT IN ('annule','expire','echoue')", c.id).n,
});
function parseCode(b, cur) {
  const type = oneOf(b.type ?? cur?.type, 'Type', ['pct', 'fixe']);
  const valeur = int(b.valeur ?? cur?.valeur, 'Valeur', type === 'pct' ? { min: 1, max: 90 } : { min: 1, max: 1_000_000 });
  const expire = b.expireLe !== undefined ? dateStr(b.expireLe || null, 'Date d\'expiration', false) : cur?.expire_le ?? null;
  const max = b.maxUsages !== undefined ? int(b.maxUsages === '' ? null : b.maxUsages, 'Utilisations max', { min: 1, max: 1_000_000, required: false }) : cur?.max_usages ?? null;
  const min = int(b.minCommande ?? cur?.min_commande ?? 0, 'Commande minimum', { min: 0, max: 10_000_000 });
  const actif = b.actif !== undefined ? (b.actif ? 1 : 0) : cur?.actif ?? 1;
  return { type, valeur, expire, max, min, actif };
}
staff.get('/codes', requirePerm('promos'), (req, res) => res.json({ codes: all('SELECT * FROM promo_codes ORDER BY id DESC').map(viewCode) }));
staff.post('/codes', requirePerm('promos'), (req, res) => {
  const code = text(req.body?.code, 'Code', { required: true, min: 3, max: 24 }).toUpperCase();
  if (!/^[A-Z0-9_-]+$/.test(code)) bad('Le code ne peut contenir que des lettres, chiffres, - et _');
  if (get('SELECT id FROM promo_codes WHERE code=?', code)) bad('Ce code existe déjà');
  const v = parseCode(req.body || {}, null);
  const r = run('INSERT INTO promo_codes(code,type,valeur,expire_le,max_usages,min_commande,actif,created_at) VALUES(?,?,?,?,?,?,?,?)', code, v.type, v.valeur, v.expire, v.max, v.min, v.actif, nowIso());
  audit(req.user.id, 'code_cree', code);
  res.status(201).json({ code: viewCode(get('SELECT * FROM promo_codes WHERE id=?', r.lastInsertRowid)) });
});
staff.put('/codes/:id', requirePerm('promos'), (req, res) => {
  const cur = get('SELECT * FROM promo_codes WHERE id=?', int(req.params.id, 'Code'));
  if (!cur) bad('Code introuvable', 404);
  const v = parseCode(req.body || {}, cur);
  run('UPDATE promo_codes SET type=?,valeur=?,expire_le=?,max_usages=?,min_commande=?,actif=? WHERE id=?', v.type, v.valeur, v.expire, v.max, v.min, v.actif, cur.id);
  audit(req.user.id, 'code_modifie', `${cur.code} actif=${v.actif}`);
  res.json({ code: viewCode(get('SELECT * FROM promo_codes WHERE id=?', cur.id)) });
});

// =============== Clients ===============
staff.get('/clients', requirePerm('clients'), (req, res) => {
  const q = String(req.query.q || '').trim().replace(/[%_]/g, '').slice(0, 60);
  const rows = all(
    `SELECT u.id,u.pseudo,u.email,u.role,u.suspended,u.newsletter,u.created_at,u.last_login,
       (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id AND o.statut IN ${PAID}) commandes,
       (SELECT COALESCE(SUM(total),0) FROM orders o WHERE o.user_id=u.id AND o.statut IN ${PAID}) depense
     FROM users u WHERE (?='' OR u.email LIKE ? OR u.pseudo LIKE ?) ORDER BY u.id DESC LIMIT 200`,
    q, `%${q}%`, `%${q}%`
  );
  res.json({
    clients: rows.map((u) => ({
      id: u.id, pseudo: u.pseudo, email: u.email, role: u.role, suspendu: !!u.suspended, abonne: !!u.newsletter,
      creeLe: u.created_at, derniereConnexion: u.last_login, commandes: u.commandes, depense: u.depense,
    })),
  });
});

staff.get('/clients/:id', requirePerm('clients'), (req, res) => {
  const u = get('SELECT id,pseudo,email,role,suspended,newsletter,created_at,last_login FROM users WHERE id=?', int(req.params.id, 'Client'));
  if (!u) bad('Client introuvable', 404);
  const cmds = all('SELECT ref,statut,produit_nom,qty,total,created_at FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 30', u.id);
  res.json({
    client: { id: u.id, pseudo: u.pseudo, email: u.email, role: u.role, suspendu: !!u.suspended, abonne: !!u.newsletter, creeLe: u.created_at, derniereConnexion: u.last_login },
    commandes: cmds.map((o) => ({ ref: o.ref, statut: o.statut, libelle: LIBELLES[o.statut], produit: o.produit_nom, qty: o.qty, total: o.total, creeLe: o.created_at })),
  });
});

staff.post('/clients/:id/suspendre', requirePerm('clients'), (req, res) => {
  const u = get('SELECT * FROM users WHERE id=?', int(req.params.id, 'Client'));
  if (!u) bad('Client introuvable', 404);
  if (u.id === req.user.id) bad('Tu ne peux pas suspendre ton propre compte');
  if (u.role !== 'client' && req.user.role !== 'owner') bad('Seul le propriétaire gère les comptes de l\'équipe', 403);
  if (u.role === 'owner') bad('Le compte propriétaire ne peut pas être suspendu', 403);
  const susp = req.body?.suspendu ? 1 : 0;
  run('UPDATE users SET suspended=? WHERE id=?', susp, u.id);
  if (susp) run('DELETE FROM sessions WHERE user_id=?', u.id);
  audit(req.user.id, susp ? 'compte_suspendu' : 'compte_reactive', u.email);
  res.json({ ok: true, suspendu: !!susp });
});

// =============== Campagnes e-mail ===============
staff.get('/campagnes', requirePerm('campagnes'), (req, res) => {
  const s = getSettings();
  res.json({
    abonnes: audience().length,
    maxParEnvoi: s.campagne_max,
    smtpConfigure: !!(config.smtp.host && config.smtp.user && config.smtp.pass),
    campagnes: all('SELECT id,sujet,destinataires,created_at FROM campaigns ORDER BY id DESC LIMIT 30').map((c) => ({ id: c.id, sujet: c.sujet, destinataires: c.destinataires, creeLe: c.created_at })),
  });
});
staff.post('/campagnes', requirePerm('campagnes'), (req, res) => {
  const sujet = text(req.body?.sujet, 'Sujet', { required: true, min: 4, max: 120 });
  const corps = text(req.body?.corps, 'Message', { required: true, min: 10, max: 4000 });
  if (req.body?.test) {
    fireMail({ to: req.user.email, ...mails.promotion({ sujet, corps }, `${config.baseUrl}/desabonnement?t=test`) });
    return res.json({ ok: true, test: true });
  }
  if (req.body?.confirmer !== true) bad('Confirme l\'envoi aux abonnés');
  const n = sendPromo({ sujet, corps }, req.user.id);
  res.json({ ok: true, destinataires: n });
});

// =============== Rapports (ventes, coûts, marges, bénéfices) ===============
staff.get('/rapports', requirePerm('rapports'), (req, res) => {
  const au = req.query.au ? dateStr(req.query.au, 'Date de fin') : today();
  const du = req.query.du ? dateStr(req.query.du, 'Date de début') : new Date(Date.parse(au) - 29 * 86400_000).toISOString().slice(0, 10);
  const parJour = all(
    `SELECT ${localDay('paid_at')} jour, COUNT(*) commandes, SUM(total) ca, SUM(cout_unit*qty) cout, SUM(remise) remises
     FROM orders WHERE statut IN ${PAID} AND ${localDay('paid_at')} BETWEEN ? AND ? GROUP BY jour ORDER BY jour`,
    du, au
  ).map((r) => ({ ...r, benefice: r.ca - r.cout }));
  const parProduit = all(
    `SELECT produit_nom produit, SUM(qty) quantite, SUM(total) ca, SUM(cout_unit*qty) cout FROM orders
     WHERE statut IN ${PAID} AND ${localDay('paid_at')} BETWEEN ? AND ? GROUP BY produit_nom ORDER BY ca DESC LIMIT 30`,
    du, au
  ).map((r) => ({ ...r, benefice: r.ca - r.cout }));
  const tot = parJour.reduce((a, r) => ({ commandes: a.commandes + r.commandes, ca: a.ca + r.ca, cout: a.cout + r.cout, remises: a.remises + r.remises }), { commandes: 0, ca: 0, cout: 0, remises: 0 });
  const remb = get(`SELECT COUNT(*) n, COALESCE(SUM(total),0) montant FROM orders WHERE statut='rembourse' AND ${localDay('paid_at')} BETWEEN ? AND ?`, du, au);
  res.json({
    periode: { du, au },
    totaux: { ...tot, benefice: tot.ca - tot.cout, margePct: tot.ca ? Math.round(((tot.ca - tot.cout) / tot.ca) * 1000) / 10 : 0, rembourses: remb.n, montantRembourse: remb.montant },
    parJour,
    parProduit,
  });
});
