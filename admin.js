import { h, clear, icon, GET, POST, PUT, PATCH, DEL, xaf, dt, day, toast, lightbox, pickImage, avatar, statusPill } from './lib.js';

const root = document.getElementById('root');
const S = { me: null, view: null, cleanup: null, badges: {} };
let viewEl;
let navEl;
let routeId = 0;

const PERM_LABEL = {
  commandes: 'Commandes', catalogue: 'Catalogue et stock', couts: 'Coûts, marges et bénéfices', promos: 'Offres du jour et codes promo',
  clients: 'Clients', campagnes: 'Promotions par e-mail', rapports: 'Rapports financiers', support: 'Assistance (chat)',
};
const ROLE_LABEL = { owner: 'Propriétaire', admin: 'Administrateur', support: 'Assistant support' };

const can = (p) => !!S.me?.perms.includes(p);
const isOwner = () => S.me?.role === 'owner';
const field = (label, input, hint) => h('label', { class: 'field' }, h('span', { text: label }), input, hint ? h('small', { text: hint }) : null);
const msg = (kind, text) => h('div', { class: `msg ${kind}`, role: kind === 'err' ? 'alert' : 'status', text });
const spinner = () => h('div', { class: 'spin', 'aria-label': 'Chargement' });
const check = (label, checked) => {
  const input = h('input', { type: 'checkbox', checked: !!checked, style: { width: '20px', height: '20px', accentColor: 'var(--red)' } });
  return { input, el: h('label', { class: 'check' }, input, h('span', { text: label })) };
};
const go = (hash) => {
  if (location.hash === hash) route();
  else location.hash = hash;
};

async function guard(btn, errBox, fn) {
  const label = btn.textContent;
  btn.disabled = true;
  if (errBox) clear(errBox);
  try {
    await fn();
  } catch (e) {
    if (errBox) errBox.append(msg('err', e.message));
    else toast(e.message, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

// ---------- Fenêtre (feuille) ----------
function sheet(title, build) {
  const body = h('div');
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const overlay = h('div', { class: 'overlay', onclick: (e) => { if (e.target === overlay) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': title }, h('div', { class: 'sheet-head' }, h('h2', { text: title }), h('button', { class: 'x', type: 'button', 'aria-label': 'Fermer', text: '×', onclick: close })), body));
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  build(body, close);
  return { close, body };
}

function copyBtn(text, label = 'Copier') {
  return h('button', { class: 'btn ghost small', type: 'button', text: label, onclick: async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copié');
    } catch {
      toast('Copie impossible : sélectionne le texte', 'err');
    }
  } });
}

// ====================================================================
// Connexion
// ====================================================================
function loginScreen(denied) {
  clear(root);
  const email = h('input', { type: 'email', autocomplete: 'email', required: true });
  const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const err = h('div');
  const btn = h('button', { class: 'btn block', type: 'submit', text: 'Se connecter', style: { marginTop: '16px' } });
  root.append(h('div', { class: 'wrap page' }, h('form', { class: 'panel auth', onsubmit: (e) => {
    e.preventDefault();
    guard(btn, err, async () => {
      await POST('/auth/connexion', { email: email.value, password: pass.value });
      await boot();
    });
  } }, h('h1', { text: 'Tableau de bord' }), h('p', { class: 'sub', text: "Réservé à l'équipe WinnerStore." }),
  denied ? msg('err', "Ce compte n'a pas accès au tableau de bord.") : null,
  field('Adresse e-mail', email), field('Mot de passe', pass), err, btn,
  h('div', { class: 'links' }, h('a', { href: '/', text: 'Retour à la boutique' }), h('a', { href: '/#/mot-de-passe-oublie', text: 'Mot de passe oublié ?' })))));
  email.focus();
}

// ====================================================================
// Coque et navigation
// ====================================================================
const TABS = [
  ['apercu', 'Aperçu', () => true, viewApercu],
  ['commandes', 'Commandes', () => can('commandes'), viewCommandes],
  ['support', 'Assistance', () => can('support'), viewSupport],
  ['catalogue', 'Catalogue', () => can('catalogue'), viewCatalogue],
  ['offres', 'Offres du jour', () => can('promos'), viewOffres],
  ['codes', 'Codes promo', () => can('promos'), viewCodes],
  ['clients', 'Clients', () => can('clients'), viewClients],
  ['campagnes', 'Promotions e-mail', () => can('campagnes'), viewCampagnes],
  ['rapports', 'Rapports', () => can('rapports'), viewRapports],
  ['equipe', 'Équipe', isOwner, viewEquipe],
  ['reglages', 'Réglages', isOwner, viewReglages],
];

function buildShell() {
  clear(root);
  viewEl = h('div', { class: 'adm-view', tabindex: '-1' });
  navEl = h('nav', { class: 'adm-nav', 'aria-label': 'Sections' });
  root.append(
    h('header', { class: 'adm-top' }, h('div', { class: 'wrap' },
      h('a', { class: 'logo', href: '#/apercu' }, h('b', { text: 'WINNER' }), h('span', { text: 'STORE' })),
      h('div', { class: 'who' }, h('span', { class: 'role', text: ROLE_LABEL[S.me.role] }), h('span', { class: 'nm', text: S.me.pseudo }),
        h('a', { href: '/', text: 'Boutique' }), h('button', { type: 'button', text: 'Déconnexion', onclick: async () => { await POST('/auth/deconnexion').catch(() => {}); location.hash = ''; await boot(); } })))),
    h('div', { class: 'adm' }, navEl, viewEl));
  renderNav();
}

function renderNav() {
  clear(navEl);
  const cur = (location.hash.replace(/^#\//, '') || 'apercu').split('?')[0];
  for (const [id, label, ok] of TABS) {
    if (!ok()) continue;
    const n = S.badges[id];
    navEl.append(h('a', { href: `#/${id}`, class: cur === id ? 'on' : '' }, h('span', { text: label }), n ? h('span', { class: 'n', text: String(n) }) : null));
  }
}

async function refreshBadges() {
  try {
    const d = await GET('/staff/apercu');
    S.badges = { commandes: d.apercu.aLivrer || 0, support: d.apercu.conversationsOuvertes || 0 };
    const todo = (d.apercu.aLivrer || 0) + (d.apercu.enAttentePaiement || 0 ? 0 : 0);
    document.title = `${todo ? `(${todo}) ` : ''}WinnerStore - Tableau de bord`;
    renderNav();
    if (can('support')) POST('/staff/support/ping').catch(() => {});
  } catch (e) {
    if (e.status === 401) boot();
  }
}

async function route() {
  const id = ++routeId;
  document.querySelectorAll('.overlay').forEach((o) => o.remove());
  if (S.cleanup) {
    S.cleanup();
    S.cleanup = null;
  }
  const raw = location.hash.replace(/^#\//, '') || 'apercu';
  const [name, qs] = raw.split('?');
  const tab = TABS.find((t) => t[0] === name && t[2]());
  renderNav();
  clear(viewEl);
  if (!tab) return go('#/apercu');
  viewEl.append(spinner());
  try {
    const out = await tab[3](viewEl, { id, query: Object.fromEntries(new URLSearchParams(qs || '')), alive: () => id === routeId });
    if (id === routeId && typeof out === 'function') S.cleanup = out;
    else if (typeof out === 'function') out();
  } catch (e) {
    if (id !== routeId) return;
    if (e.status === 401) return boot();
    clear(viewEl);
    viewEl.append(msg('err', e.message));
  }
}
window.addEventListener('hashchange', route);

// Petit outil : relance une fonction toutes les N ms tant que la vue est active
function every(ms, fn, alive) {
  const t = setInterval(() => {
    if (!alive() || document.hidden) return;
    fn().catch(() => {});
  }, ms);
  return () => clearInterval(t);
}

// ====================================================================
// Aperçu
// ====================================================================
async function viewApercu(el, ctx) {
  const d = await GET('/staff/apercu');
  if (!ctx.alive()) return;
  const a = d.apercu;
  const stat = (label, value, href, cls = '') => h(href ? 'a' : 'div', { class: `stat ${cls}`, href }, h('small', { text: label }), h('b', { text: value }));
  clear(el);
  el.append(h('h1', { text: `Bonjour ${S.me.pseudo}` }));
  if (d.modePaiement === 'manuel' && can('commandes')) {
    el.append(msg('info', "Paiement en mode manuel : quand un client dit avoir payé, vérifie la réception dans ton appli MoMo ou Airtel (jamais sur une capture d'écran), puis confirme le paiement dans la commande."));
  }
  const grid = h('div', { class: 'stats' });
  if (a.aLivrer !== undefined) {
    grid.append(stat('À livrer', a.aLivrer, '#/commandes', a.aLivrer ? 'warn' : ''), stat('En attente de paiement', a.enAttentePaiement, '#/commandes'), stat('Commandes aujourd\'hui', a.commandesAujourdhui), stat("Ventes d'aujourd'hui", xaf(a.caAujourdhui), null, 'ok'));
  }
  if (a.beneficeAujourdhui !== undefined) grid.append(stat("Bénéfice d'aujourd'hui", xaf(a.beneficeAujourdhui), '#/rapports', 'ok'));
  if (a.conversationsOuvertes !== undefined) grid.append(stat('Conversations ouvertes', a.conversationsOuvertes, '#/support', a.conversationsOuvertes ? 'warn' : ''));
  if (a.clients !== undefined) grid.append(stat('Clients', a.clients, '#/clients'));
  el.append(grid);
  if (a.brouillons) el.append(msg('warn', `${a.brouillons} produit${a.brouillons > 1 ? 's' : ''} en brouillon : renseigne le coût réel puis publie-les depuis le catalogue.`));
  if (a.coutsPerimes) el.append(msg('warn', `${a.coutsPerimes} produit${a.coutsPerimes > 1 ? 's' : ''} dont le coût fournisseur n'a pas été revérifié récemment. Les prix fournisseur évoluent : vérifie-les avant d'acheter.`));
  if (a.stockBas?.length) {
    el.append(h('div', { class: 'panel', style: { marginTop: '12px' } }, h('h2', { text: 'Stock bas' }), h('ul', { style: { margin: 0, paddingLeft: '20px' } }, a.stockBas.map((p) => h('li', { text: `${p.nom} : ${p.stock} restant${p.stock > 1 ? 's' : ''}` })))));
  }
  return every(30000, async () => { await refreshBadges(); }, ctx.alive);
}

// ====================================================================
// Commandes
// ====================================================================
const ORDER_FILTERS = [['a_livrer', 'À livrer'], ['en_attente', 'En attente de paiement'], ['', 'Toutes'], ['livre', 'Livrées'], ['rembourse', 'Remboursées'], ['annule', 'Annulées']];

async function viewCommandes(el, ctx) {
  let statut = ctx.query.statut ?? 'a_livrer';
  let q = '';
  const list = h('div', { class: 'list' });
  const seg = h('div', { class: 'seg', role: 'tablist' });
  const search = h('input', { type: 'search', placeholder: 'Référence, e-mail, pseudo, produit...', class: 'grow', 'aria-label': 'Rechercher' });
  const draw = async () => {
    clear(seg);
    for (const [v, l] of ORDER_FILTERS) seg.append(h('button', { type: 'button', class: v === statut ? 'on' : '', text: l, onclick: () => { statut = v; draw(); } }));
    try {
      const d = await GET(`/staff/commandes?statut=${encodeURIComponent(statut)}&q=${encodeURIComponent(q)}`);
      if (!ctx.alive()) return;
      clear(list);
      if (!d.commandes.length) list.append(h('div', { class: 'empty-state', text: 'Aucune commande ici.' }));
      for (const o of d.commandes) {
        list.append(h('button', { class: 'row-card', type: 'button', onclick: () => openOrder(o.ref, draw) },
          h('div', { class: 'top' }, h('b', { text: o.ref }), statusPill(o.statut, o.libelle)),
          h('div', { text: `${o.produit}${o.qty > 1 ? ` × ${o.qty}` : ''} · ${xaf(o.total)}` }),
          h('div', { class: 'sub', text: `${o.client.pseudo} · ${dt(o.creeLe)}${o.idJoueur ? ` · ID ${o.idJoueur}` : ''}` }),
          h('div', { class: 'pillrow' }, h('span', { class: `sm-pill ${o.methode === 'pawapay' ? 'green' : 'amber'}`, text: o.methode === 'pawapay' ? 'Paiement automatique' : 'Paiement manuel' }))));
      }
    } catch (e) {
      clear(list);
      list.append(msg('err', e.message));
    }
  };
  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { q = search.value.trim(); draw(); }, 300); });
  clear(el);
  el.append(h('h1', { text: 'Commandes' }), h('div', { class: 'toolbar' }, search), seg, h('div', { style: { height: '10px' } }), list);
  await draw();
  return every(15000, draw, ctx.alive);
}

async function openOrder(ref, onChange) {
  sheet(`Commande ${ref}`, async (body, close) => {
    body.append(spinner());
    let o;
    const load = async () => {
      const d = await GET(`/staff/commandes/${ref}`);
      o = d.commande;
      draw();
    };
    const act = async (path, payload, ok) => {
      const r = await POST(path, payload);
      o = r.commande;
      toast(ok);
      draw();
      onChange?.();
    };
    const draw = () => {
      clear(body);
      const err = h('div');
      const dl = h('dl', { class: 'kv' },
        h('dt', { text: 'Statut' }), h('dd', {}, statusPill(o.statut, o.libelle)),
        h('dt', { text: 'Client' }), h('dd', { text: `${o.client?.pseudo || ''} (${o.client?.email || ''})` }),
        h('dt', { text: 'Produit' }), h('dd', { text: `${o.produit} × ${o.qty}` }),
        o.idJoueur ? [h('dt', { text: 'ID joueur' }), h('dd', {}, h('span', { text: o.idJoueur + ' ' }), copyBtn(o.idJoueur))] : null,
        h('dt', { text: 'Total payé' }), h('dd', { text: xaf(o.total) }),
        o.remise ? [h('dt', { text: 'Remise' }), h('dd', { text: `${xaf(o.remise)}${o.codePromo ? ` (code ${o.codePromo})` : ''}` })] : null,
        o.offre ? [h('dt', { text: 'Offre du jour' }), h('dd', { text: 'Oui' })] : null,
        h('dt', { text: 'Paiement' }), h('dd', { text: o.methode === 'pawapay' ? 'Automatique (PawaPay)' : 'Manuel' }),
        o.coutUnit !== undefined ? [h('dt', { text: 'Coût fournisseur' }), h('dd', { text: xaf(o.coutUnit * o.qty) }), h('dt', { text: 'Bénéfice' }), h('dd', { text: xaf(o.benefice), style: { color: o.benefice < 0 ? 'var(--red)' : 'var(--ok)' } })] : null);
      body.append(dl);

      if (o.livraisonInfo) body.append(h('div', {}, h('b', { text: 'Détails de livraison enregistrés' }), h('div', { class: 'codebox', text: o.livraisonInfo })));

      const actions = h('div', { class: 'inline-actions' });
      if (['en_attente', 'expire', 'echoue'].includes(o.statut)) {
        const b = h('button', { class: 'btn', type: 'button', text: o.methode === 'pawapay' ? 'Vérifier le paiement chez PawaPay' : 'Confirmer le paiement reçu' });
        b.addEventListener('click', () => {
          if (o.methode !== 'pawapay' && !confirm(`Confirme que tu as bien reçu ${xaf(o.total)} dans ton appli MoMo/Airtel pour la référence ${o.ref}.`)) return;
          guard(b, err, () => act(`/staff/commandes/${ref}/confirmer-paiement`, {}, 'Paiement confirmé'));
        });
        actions.append(b);
        if (o.statut === 'en_attente') {
          const c = h('button', { class: 'btn ghost', type: 'button', text: 'Annuler' });
          c.addEventListener('click', () => { if (confirm('Annuler cette commande ?')) guard(c, err, () => act(`/staff/commandes/${ref}/statut`, { statut: 'annule' }, 'Commande annulée')); });
          actions.append(c);
        }
      }
      if (['paye', 'en_preparation'].includes(o.statut)) {
        if (o.statut === 'paye') {
          const b = h('button', { class: 'btn ghost', type: 'button', text: 'Mettre en préparation' });
          b.addEventListener('click', () => guard(b, err, () => act(`/staff/commandes/${ref}/statut`, { statut: 'en_preparation' }, 'En préparation')));
          actions.append(b);
        }
        const info = h('textarea', { rows: '3', maxlength: '2000', placeholder: o.livraison === 'recharge_directe' ? `Ex : Recharge effectuée sur le compte ${o.idJoueur || ''}` : 'Colle ici le code à envoyer au client' });
        const liv = h('button', { class: 'btn', type: 'button', text: 'Marquer comme livrée' });
        liv.addEventListener('click', () => guard(liv, err, () => act(`/staff/commandes/${ref}/statut`, { statut: 'livre', livraisonInfo: info.value }, 'Commande livrée, le client est prévenu')));
        body.append(h('div', { class: 'panel', style: { background: 'var(--bg)', boxShadow: 'none', marginTop: '10px' } },
          field(o.livraison === 'recharge_directe' ? 'Confirmation de recharge' : 'Code à livrer', info, 'Le client le voit dans sa commande et le reçoit par e-mail.'), h('div', { class: 'inline-actions' }, liv)));
      }
      if (['paye', 'en_preparation', 'livre'].includes(o.statut) && ['owner', 'admin'].includes(S.me.role)) {
        const r = h('button', { class: 'btn ghost', type: 'button', text: 'Rembourser' });
        r.addEventListener('click', () => { if (confirm('Marquer cette commande comme remboursée ? Le remboursement lui-même est à faire hors du site.')) guard(r, err, () => act(`/staff/commandes/${ref}/statut`, { statut: 'rembourse' }, 'Commande marquée remboursée')); });
        actions.append(r);
      }
      body.append(err, actions);
      body.append(h('h2', { style: { marginTop: '18px' }, text: 'Historique' }), h('ul', { class: 'timeline' }, o.evenements.map((ev) => h('li', {}, h('b', { text: ev.libelle }), h('small', { text: `${dt(ev.at)}${ev.acteur ? ` · ${ev.acteur}` : ''}${ev.note ? ` · ${ev.note}` : ''}` })))));
    };
    try {
      await load();
    } catch (e) {
      clear(body);
      body.append(msg('err', e.message));
    }
  });
}

// ====================================================================
// Catalogue
// ====================================================================
const roundUp = (x, step) => {
  const s = step > 1 ? step : 1;
  return Math.ceil(x / s - 1e-9) * s;
};

async function viewCatalogue(el, ctx) {
  let filtre = '';
  const list = h('div', { class: 'list' });
  let data = null;
  const load = async () => {
    data = await GET('/staff/produits');
    if (ctx.alive()) draw();
  };
  const draw = () => {
    clear(list);
    const items = data.produits.filter((p) => !filtre || p.statut === filtre);
    if (!items.length) list.append(h('div', { class: 'empty-state', text: 'Aucun produit.' }));
    for (const p of items) {
      list.append(h('button', { class: 'row-card', type: 'button', onclick: () => editProduct(p, data.reglages, load) },
        h('div', { class: 'top' }, h('b', { text: p.nom }), h('span', { class: `sm-pill ${p.statut === 'publie' ? 'green' : p.statut === 'brouillon' ? 'amber' : ''}`, text: p.statut === 'publie' ? 'Publié' : p.statut === 'brouillon' ? 'Brouillon' : 'Masqué' })),
        h('div', { class: 'pillrow' }, h('span', { class: 'sm-pill', text: p.categorie }), h('span', { class: 'sm-pill', text: p.stock === null ? 'Stock illimité' : `Stock : ${p.stock}` }),
          p.coutPerime && p.statut === 'publie' ? h('span', { class: 'sm-pill red', text: 'Coût à revérifier' }) : null),
        h('div', {}, h('b', { text: p.prix > 0 ? xaf(p.prix) : 'Prix à définir' }),
          p.beneficeUnit !== undefined && p.prix > 0 ? h('span', { class: 'sub', style: { marginLeft: '8px' }, text: `coût ${xaf(p.coutXaf)} · bénéfice ${xaf(p.beneficeUnit)}` }) : null)));
    }
  };
  const seg = h('div', { class: 'seg' });
  for (const [v, l] of [['', 'Tous'], ['publie', 'Publiés'], ['brouillon', 'Brouillons'], ['masque', 'Masqués']]) {
    seg.append(h('button', { type: 'button', class: v === filtre ? 'on' : '', text: l, onclick: () => { filtre = v; [...seg.children].forEach((b) => b.classList.toggle('on', b.textContent === l)); draw(); } }));
  }
  clear(el);
  el.append(h('h1', { text: 'Catalogue' }), h('div', { class: 'toolbar' }, seg, h('button', { class: 'btn', type: 'button', style: { marginLeft: 'auto' }, text: '+ Nouveau produit', onclick: () => editProduct(null, null, load) })),
    msg('info', "Avant de publier : vérifie sur Instant Gaming la disponibilité, la région et les conditions de revente de chaque produit, et saisis le coût du jour. Le prix de vente est calculé automatiquement (coût converti en XAF + marge)."), h('div', { style: { height: '10px' } }), list);
  await load();
}

function editProduct(p, reglages, onSaved) {
  const isNew = !p;
  const showCosts = can('couts');
  sheet(isNew ? 'Nouveau produit' : p.nom, (body, close) => {
    const f = {
      nom: h('input', { type: 'text', value: p?.nom || '', maxlength: '120', required: true, placeholder: 'Ex : PUBG Mobile - 325 UC' }),
      categorie: h('input', { type: 'text', value: p?.categorie || '', maxlength: '60', required: true, placeholder: 'Ex : PUBG Mobile' }),
      famille: h('select', {}, ['Recharges', 'Jeux', 'Cartes cadeaux', 'DLC', 'Abonnements'].map((x) => h('option', { value: x, selected: (p?.famille || 'Recharges') === x, text: x }))),
      plateforme: h('input', { type: 'text', value: p?.plateforme || '', maxlength: '60', placeholder: 'Mobile, PC, PS5...' }),
      region: h('input', { type: 'text', value: p?.region || '', maxlength: '60', placeholder: 'Ex : Global, Afrique' }),
      fournisseur: h('input', { type: 'text', value: p?.fournisseur || 'Instant Gaming', maxlength: '60' }),
      description: h('textarea', { rows: '3', maxlength: '1500', text: p?.description || '' }),
      image: h('input', { type: 'text', value: p?.image || '', maxlength: '320', placeholder: 'https://... ou envoie un fichier' }),
      livraison: h('select', {}, [['code', 'Code livré au client'], ['recharge_directe', 'Recharge directe sur le compte']].map(([v, t]) => h('option', { value: v, selected: (p?.livraison || 'code') === v, text: t }))),
      idLabel: h('input', { type: 'text', value: p?.idLabel || '', maxlength: '80', placeholder: 'Ex : ID joueur PUBG Mobile' }),
      ordre: h('input', { type: 'number', min: '0', max: '9999', value: String(p?.ordre ?? 0) }),
      stock: h('input', { type: 'number', min: '0', max: '100000', value: p?.stock ?? '', placeholder: 'Vide = illimité' }),
      statut: h('select', {}, [['brouillon', 'Brouillon (invisible)'], ['publie', 'Publié'], ['masque', 'Masqué']].map(([v, t]) => h('option', { value: v, selected: (p?.statut || 'brouillon') === v, text: t }))),
    };
    const demande = check("Le client doit saisir un ID joueur", p?.demandeId);
    const populaire = check('Mettre dans « Les plus demandés »', p?.populaire);
    let cost;
    if (showCosts) {
      cost = {
        cout: h('input', { type: 'number', min: '0', step: '0.01', value: p?.cout ?? '', inputmode: 'decimal', required: true }),
        devise: h('select', {}, ['EUR', 'XAF'].map((x) => h('option', { value: x, selected: (p?.devise || 'EUR') === x, text: x === 'EUR' ? 'Euros (EUR)' : 'Francs CFA (XAF)' }))),
        marge: h('input', { type: 'number', min: '0', max: '300', step: '0.1', value: p?.margePct ?? '', placeholder: `Défaut : ${reglages?.margePct ?? 20} %` }),
      };
    }
    const verif = showCosts ? check("J'ai vérifié ce coût aujourd'hui chez le fournisseur", isNew) : null;
    const preview = h('div', { class: 'preview' });
    const redraw = () => {
      if (!showCosts || !reglages) return;
      const c = parseFloat(cost.cout.value) || 0;
      const eur = cost.devise.value === 'EUR';
      const cx = eur ? c * reglages.eurXaf : c;
      const marge = cost.marge.value === '' ? reglages.margePct : parseFloat(cost.marge.value) || 0;
      const prix = c > 0 ? roundUp(cx * (1 + marge / 100), reglages.arrondi) : 0;
      clear(preview);
      preview.append(h('div', { text: `Coût converti : ${xaf(cx)}` }), h('div', {}, 'Prix de vente affiché : ', h('b', { text: prix ? xaf(prix) : 'à définir' })),
        h('div', {}, 'Bénéfice par vente : ', h('b', { class: prix - cx < 0 ? 'neg' : '', text: prix ? xaf(prix - cx) : '-' })));
    };
    if (showCosts) for (const k of Object.values(cost)) { k.addEventListener('input', redraw); k.addEventListener('change', redraw); }

    const thumb = h('img', { class: 'thumb', alt: '', hidden: !p?.image, src: p?.image || '', referrerpolicy: 'no-referrer' });
    f.image.addEventListener('input', () => { thumb.hidden = !f.image.value; thumb.src = f.image.value; });
    const upload = h('button', { class: 'btn ghost small', type: 'button', text: 'Envoyer une image' });
    upload.addEventListener('click', async () => {
      try {
        const data = await pickImage(1000);
        if (!data) return;
        const r = await POST('/staff/images', { data });
        f.image.value = r.url;
        f.image.dispatchEvent(new Event('input'));
      } catch (e) {
        toast(e.message, 'err');
      }
    });

    const err = h('div');
    const save = h('button', { class: 'btn', type: 'submit', text: 'Enregistrer' });
    const form = h('form', { onsubmit: (e) => {
      e.preventDefault();
      guard(save, err, async () => {
        const payload = {
          nom: f.nom.value, categorie: f.categorie.value, famille: f.famille.value, plateforme: f.plateforme.value, region: f.region.value,
          fournisseur: f.fournisseur.value, description: f.description.value, image: f.image.value, livraison: f.livraison.value,
          demandeId: demande.input.checked, idLabel: f.idLabel.value, populaire: populaire.input.checked, ordre: Number(f.ordre.value || 0),
          stock: f.stock.value === '' ? null : Number(f.stock.value), statut: f.statut.value,
        };
        if (showCosts) Object.assign(payload, { cout: Number(cost.cout.value), devise: cost.devise.value, margePct: cost.marge.value === '' ? null : Number(cost.marge.value), coutVerifie: verif.input.checked });
        if (isNew) await POST('/staff/produits', payload);
        else await PUT(`/staff/produits/${p.id}`, payload);
        toast('Produit enregistré');
        close();
        onSaved();
      });
    } },
      h('div', { class: 'form-grid' },
        h('div', { class: 'full' }, field('Nom affiché', f.nom)), field('Jeu / catégorie', f.categorie), field('Famille', f.famille),
        field('Plateforme', f.plateforme), field('Région', f.region), h('div', { class: 'full' }, field('Fournisseur', f.fournisseur)),
        h('div', { class: 'full' }, field('Description', f.description)),
        h('div', { class: 'full' }, field('Image', f.image), h('div', { class: 'inline-actions', style: { marginTop: '6px', alignItems: 'center' } }, thumb, upload)),
        field('Mode de livraison', f.livraison), field("Libellé de l'ID demandé", f.idLabel),
        h('div', { class: 'full' }, demande.el), h('div', { class: 'full' }, populaire.el),
        field('Stock', f.stock, 'Vide = illimité. Baisse à chaque commande, remonte si elle est annulée.'), field('Ordre d\'affichage', f.ordre), field('Statut', f.statut)),
      showCosts ? h('div', {}, h('h2', { style: { marginTop: '16px' }, text: 'Coût et prix' }),
        h('div', { class: 'form-grid' }, field('Coût fournisseur', cost.cout), field('Devise du coût', cost.devise), h('div', { class: 'full' }, field('Marge de ce produit (%)', cost.marge, `Laisse vide pour la marge par défaut de ${reglages?.margePct ?? 20} %.`))),
        verif.el, preview) : msg('info', "Les coûts et marges sont réservés au propriétaire (ou aux administrateurs autorisés)."),
      err, h('div', { class: 'inline-actions' }, save,
        !isNew ? h('button', { class: 'btn ghost', type: 'button', text: 'Supprimer', onclick: async () => { if (confirm(`Supprimer « ${p.nom} » ? Les commandes passées sont conservées.`)) { try { await DEL(`/staff/produits/${p.id}`); toast('Produit supprimé'); close(); onSaved(); } catch (e2) { toast(e2.message, 'err'); } } } }) : null));
    body.append(form);
    redraw();
  });
}

// ====================================================================
// Offres du jour
// ====================================================================
async function viewOffres(el, ctx) {
  const list = h('div', { class: 'list' });
  const load = async () => {
    const d = await GET('/staff/offres');
    if (!ctx.alive()) return;
    clear(list);
    if (!d.offres.length) list.append(h('div', { class: 'empty-state', text: "Aucune offre programmée. Crée-en une pour aujourd'hui ou les jours à venir." }));
    for (const o of d.offres) {
      const del = h('button', { class: 'btn ghost small', type: 'button', text: 'Supprimer', onclick: async () => { if (confirm('Supprimer cette offre ?')) { await DEL(`/staff/offres/${o.id}`).catch((e) => toast(e.message, 'err')); load(); } } });
      list.append(h('div', { class: 'row-card' },
        h('div', { class: 'top' }, h('b', { text: o.produit }), h('span', { class: `sm-pill ${o.jour === d.aujourdhui ? 'green' : ''}`, text: o.jour === d.aujourdhui ? "Aujourd'hui" : day(o.jour) })),
        h('div', {}, h('b', { text: `-${o.reduction} %` }), ` : ${xaf(o.prixNormal)} → `, h('b', { text: xaf(o.prixOffre) })),
        h('div', { class: 'pillrow' }, h('span', { class: 'sm-pill amber', text: `${o.vendus} vendu${o.vendus > 1 ? 's' : ''} sur ${o.quantite}` }), o.restant === 0 ? h('span', { class: 'sm-pill red', text: 'Épuisée' }) : null, o.sousLeCout ? h('span', { class: 'sm-pill red', text: 'Prix sous le coût !' }) : null),
        h('div', { class: 'inline-actions', style: { marginTop: '0' } }, del)));
    }
  };
  clear(el);
  el.append(h('h1', { text: 'Offres du jour' }), h('div', { class: 'toolbar' }, h('button', { class: 'btn', type: 'button', text: '+ Nouvelle offre', onclick: () => newOffer(load) })),
    msg('info', "Les offres sont à stock limité : quand la quantité est épuisée, elles disparaissent de la boutique automatiquement. Elles changent chaque jour selon ce que tu programmes."), h('div', { style: { height: '10px' } }), list);
  await load();
}

function newOffer(onSaved) {
  sheet('Nouvelle offre du jour', async (body, close) => {
    body.append(spinner());
    let prods;
    try {
      prods = (await GET('/staff/produits-publies')).produits;
    } catch (e) {
      clear(body);
      return body.append(msg('err', e.message));
    }
    clear(body);
    if (!prods.length) return body.append(msg('warn', "Publie d'abord au moins un produit dans le catalogue."));
    const sel = h('select', {}, prods.map((p) => h('option', { value: p.id, text: `${p.nom} (${xaf(p.prix)})` })));
    const jour = h('input', { type: 'date', value: new Date(Date.now() + 3600e3).toISOString().slice(0, 10), required: true });
    const red = h('input', { type: 'number', min: '1', max: '90', value: '15', required: true });
    const qte = h('input', { type: 'number', min: '1', max: '1000', value: '5', required: true });
    const notif = can('campagnes') ? check('Prévenir les abonnés par e-mail (si l\'offre est pour aujourd\'hui)', false) : null;
    const err = h('div');
    const btn = h('button', { class: 'btn', type: 'submit', text: "Créer l'offre" });
    body.append(h('form', { onsubmit: (e) => {
      e.preventDefault();
      guard(btn, err, async () => {
        const r = await POST('/staff/offres', { productId: Number(sel.value), jour: jour.value, reduction: Number(red.value), quantite: Number(qte.value), notifier: notif?.input.checked || false });
        toast(r.emailsProgrammes ? `Offre créée, e-mail programmé pour ${r.emailsProgrammes} abonné(s)` : 'Offre créée');
        close();
        onSaved();
      });
    } }, field('Produit', sel), h('div', { class: 'form-grid' }, field('Jour', jour), field('Réduction (%)', red), field('Quantité disponible', qte)), notif?.el, err, h('div', { class: 'inline-actions' }, btn)));
  });
}

// ====================================================================
// Codes promo
// ====================================================================
async function viewCodes(el, ctx) {
  const list = h('div', { class: 'list' });
  const load = async () => {
    const d = await GET('/staff/codes');
    if (!ctx.alive()) return;
    clear(list);
    if (!d.codes.length) list.append(h('div', { class: 'empty-state', text: 'Aucun code promo.' }));
    for (const c of d.codes) {
      const tog = h('button', { class: 'btn ghost small', type: 'button', text: c.actif ? 'Désactiver' : 'Activer', onclick: async () => { try { await PUT(`/staff/codes/${c.id}`, { actif: !c.actif }); load(); } catch (e) { toast(e.message, 'err'); } } });
      list.append(h('div', { class: 'row-card' },
        h('div', { class: 'top' }, h('b', { text: c.code }), h('span', { class: `sm-pill ${c.actif ? 'green' : ''}`, text: c.actif ? 'Actif' : 'Désactivé' })),
        h('div', { text: c.type === 'pct' ? `-${c.valeur} %` : `-${xaf(c.valeur)}` }),
        h('div', { class: 'sub', text: `${c.utilisations}${c.maxUsages ? ` / ${c.maxUsages}` : ''} utilisation${c.utilisations > 1 ? 's' : ''}${c.expireLe ? ` · expire le ${day(c.expireLe)}` : ''}${c.minCommande ? ` · minimum ${xaf(c.minCommande)}` : ''}` }),
        h('div', { class: 'inline-actions', style: { marginTop: '0' } }, tog)));
    }
  };
  clear(el);
  el.append(h('h1', { text: 'Codes promo' }), h('div', { class: 'toolbar' }, h('button', { class: 'btn', type: 'button', text: '+ Nouveau code', onclick: () => newCode(load) })), list);
  await load();
}

function newCode(onSaved) {
  sheet('Nouveau code promo', (body, close) => {
    const code = h('input', { type: 'text', maxlength: '24', required: true, placeholder: 'Ex : NOEL25', style: { textTransform: 'uppercase' } });
    const type = h('select', {}, [['pct', 'Pourcentage (%)'], ['fixe', 'Montant fixe (XAF)']].map(([v, t]) => h('option', { value: v, text: t })));
    const val = h('input', { type: 'number', min: '1', required: true, value: '10' });
    const exp = h('input', { type: 'date' });
    const max = h('input', { type: 'number', min: '1', placeholder: 'Illimité' });
    const min = h('input', { type: 'number', min: '0', value: '0' });
    const err = h('div');
    const btn = h('button', { class: 'btn', type: 'submit', text: 'Créer le code' });
    body.append(h('form', { onsubmit: (e) => {
      e.preventDefault();
      guard(btn, err, async () => {
        await POST('/staff/codes', { code: code.value, type: type.value, valeur: Number(val.value), expireLe: exp.value || null, maxUsages: max.value === '' ? null : Number(max.value), minCommande: Number(min.value || 0) });
        toast('Code créé');
        close();
        onSaved();
      });
    } }, field('Code', code, 'Lettres, chiffres, - et _'), h('div', { class: 'form-grid' }, field('Type', type), field('Valeur', val), field("Date d'expiration", exp), field("Nombre max d'utilisations", max), field('Commande minimum (XAF)', min)), err, h('div', { class: 'inline-actions' }, btn)));
  });
}

// ====================================================================
// Clients
// ====================================================================
async function viewClients(el, ctx) {
  const list = h('div', { class: 'list' });
  let q = '';
  const draw = async () => {
    const d = await GET(`/staff/clients?q=${encodeURIComponent(q)}`);
    if (!ctx.alive()) return;
    clear(list);
    if (!d.clients.length) list.append(h('div', { class: 'empty-state', text: 'Aucun client.' }));
    for (const c of d.clients) {
      list.append(h('button', { class: 'row-card', type: 'button', onclick: () => openClient(c.id, draw) },
        h('div', { class: 'top' }, h('b', { text: c.pseudo }), h('div', { class: 'pillrow' }, c.role !== 'client' ? h('span', { class: 'sm-pill', text: ROLE_LABEL[c.role] }) : null, c.suspendu ? h('span', { class: 'sm-pill red', text: 'Suspendu' }) : null, c.abonne ? h('span', { class: 'sm-pill green', text: 'Abonné promos' }) : null)),
        h('div', { class: 'sub', text: c.email }),
        h('div', { text: `${c.commandes} commande${c.commandes > 1 ? 's' : ''} · ${xaf(c.depense)} · inscrit le ${day(c.creeLe)}` })));
    }
  };
  const search = h('input', { type: 'search', class: 'grow', placeholder: 'Rechercher un client...', 'aria-label': 'Rechercher' });
  let t;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = search.value.trim(); draw(); }, 300); });
  clear(el);
  el.append(h('h1', { text: 'Clients' }), h('div', { class: 'toolbar' }, search), list);
  await draw();
}

function openClient(id, onChange) {
  sheet('Client', async (body, close) => {
    body.append(spinner());
    try {
      const d = await GET(`/staff/clients/${id}`);
      const c = d.client;
      clear(body);
      const err = h('div');
      const tog = h('button', { class: 'btn ghost', type: 'button', text: c.suspendu ? 'Réactiver le compte' : 'Suspendre le compte' });
      tog.addEventListener('click', () => {
        if (!c.suspendu && !confirm('Suspendre ce compte ? Le client sera déconnecté et ne pourra plus commander.')) return;
        guard(tog, err, async () => { await POST(`/staff/clients/${id}/suspendre`, { suspendu: !c.suspendu }); toast(c.suspendu ? 'Compte réactivé' : 'Compte suspendu'); close(); onChange?.(); });
      });
      body.append(h('dl', { class: 'kv' }, h('dt', { text: 'Pseudo' }), h('dd', { text: c.pseudo }), h('dt', { text: 'E-mail' }), h('dd', { text: c.email }), h('dt', { text: 'Inscrit le' }), h('dd', { text: day(c.creeLe) }),
        h('dt', { text: 'Dernière connexion' }), h('dd', { text: c.derniereConnexion ? dt(c.derniereConnexion) : 'Jamais' }), h('dt', { text: 'Promotions' }), h('dd', { text: c.abonne ? 'Abonné' : 'Non abonné' })),
      h('h2', { text: 'Commandes' }),
      d.commandes.length ? h('div', { class: 'list' }, d.commandes.map((o) => h('div', { class: 'row-card' }, h('div', { class: 'top' }, h('b', { text: o.ref }), statusPill(o.statut, o.libelle)), h('div', { text: `${o.produit} × ${o.qty} · ${xaf(o.total)}` }), h('div', { class: 'sub', text: dt(o.creeLe) })))) : h('p', { class: 'sub', text: 'Aucune commande.' }),
      err, c.role === 'client' || isOwner() ? h('div', { class: 'inline-actions' }, tog) : null);
    } catch (e) {
      clear(body);
      body.append(msg('err', e.message));
    }
  });
}

// ====================================================================
// Assistance : boîte de réception
// ====================================================================
async function viewSupport(el, ctx) {
  let filtre = 'ouvertes';
  let current = null;
  let after = 0;
  let agents = [];
  try {
    agents = (await GET('/staff/support/agents')).agents;
  } catch { /* liste facultative */ }

  const listBox = h('div', { class: 'inbox-list' });
  const convBox = h('div', { class: 'inbox-conv' });
  const wrap = h('div', { class: 'inbox' }, listBox, convBox);
  const sel = h('select', { 'aria-label': 'Filtre', onchange: () => { filtre = sel.value; loadList(); } }, [['ouvertes', 'Ouvertes'], ['nonassignees', 'Non attribuées'], ['miennes', 'Les miennes'], ['fermees', 'Fermées'], ['archivees', 'Archivées']].map(([v, t]) => h('option', { value: v, text: t })));
  const listItems = h('div');
  listBox.append(h('div', { class: 'toolbar' }, sel), listItems);

  const emptyPane = () => { clear(convBox); convBox.append(h('div', { class: 'empty-pane', text: 'Choisis une conversation pour répondre.' })); };
  emptyPane();

  const loadList = async () => {
    const d = await GET(`/staff/support/conversations?filtre=${filtre}`);
    if (!ctx.alive()) return;
    clear(listItems);
    if (!d.conversations.length) listItems.append(h('div', { class: 'empty-pane', text: 'Aucune conversation.' }));
    for (const c of d.conversations) {
      listItems.append(h('button', { class: `conv ${current === c.id ? 'on' : ''}`, type: 'button', onclick: () => openConv(c.id) },
        avatar(c.client), h('div', { class: 'meta' }, h('b', { text: c.client.pseudo }), h('span', { text: c.dernier ? `${c.dernier.de === 'equipe' ? 'Toi : ' : ''}${c.dernier.texte}` : '' }), h('span', { text: `${c.agent ? `Attribuée à ${c.agent.pseudo} · ` : 'Non attribuée · '}${dt(c.misAJourLe)}` })),
        c.nonLus ? h('span', { class: 'badge', text: String(c.nonLus) }) : null));
    }
  };

  const msgsEl = h('div', { class: 'msgs' });
  let infoEl;
  const renderMsgs = (list) => {
    const stick = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 90 || after === 0;
    for (const m of list) {
      const b = h('div', { class: `bub ${m.de}` });
      if (m.de === 'equipe') b.append(h('div', { class: 'who', text: m.auteur || 'Équipe' }));
      if (m.texte) b.append(m.texte);
      if (m.image) b.append(h('img', { src: m.image, alt: 'Image', loading: 'lazy', onclick: () => lightbox(m.image) }));
      if (m.de !== 'systeme') b.append(h('small', { text: dt(m.at) }));
      msgsEl.append(b);
      after = Math.max(after, m.id);
    }
    if (stick) msgsEl.scrollTop = msgsEl.scrollHeight;
  };

  const openConv = async (id) => {
    current = id;
    after = 0;
    wrap.classList.add('has-conv');
    const d = await GET(`/staff/support/conversations/${id}?apres=0`);
    if (!ctx.alive()) return;
    const c = d.conversation;
    const cl = d.client;
    clear(convBox);
    clear(msgsEl);
    const mine = c.agentId === S.me.id;
    const err = h('div');
    const ta = h('textarea', { rows: '1', maxlength: '1500', placeholder: 'Ta réponse...', 'aria-label': 'Réponse' });
    let pendingImg = '';
    const pending = h('div', { class: 'chat-pending', hidden: true });
    const showPending = () => { clear(pending); pending.hidden = !pendingImg; if (pendingImg) pending.append('Image jointe', h('button', { class: 'btn ghost small', type: 'button', text: 'Retirer', onclick: () => { pendingImg = ''; showPending(); } })); };
    const attach = h('button', { class: 'chat-foot icon', type: 'button', style: { width: '42px', height: '42px', border: '1px solid var(--line)', borderRadius: '12px', background: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }, 'aria-label': 'Joindre une image' }, icon('clip'));
    attach.firstChild.style.width = '20px';
    attach.addEventListener('click', async () => {
      try {
        const data = await pickImage();
        if (!data) return;
        pendingImg = (await POST('/support/image', { data })).url;
        showPending();
      } catch (e) { toast(e.message, 'err'); }
    });
    const send = h('button', { class: 'btn', type: 'button', text: 'Envoyer' });
    const doSend = () => guard(send, null, async () => {
      if (!ta.value.trim() && !pendingImg) return;
      await POST(`/staff/support/conversations/${id}/messages`, { texte: ta.value, image: pendingImg || undefined });
      ta.value = '';
      pendingImg = '';
      showPending();
      const nd = await GET(`/staff/support/conversations/${id}?apres=${after}`);
      renderMsgs(nd.conversation.messages);
      loadList();
    });
    send.addEventListener('click', doSend);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(); } });

    const assignSel = ['owner', 'admin'].includes(S.me.role)
      ? h('select', { 'aria-label': 'Attribuer à', onchange: async () => { try { await POST(`/staff/support/conversations/${id}/attribuer`, { agentId: assignSel.value === '' ? null : Number(assignSel.value) }); toast('Attribuée'); loadList(); } catch (e) { toast(e.message, 'err'); } } },
          h('option', { value: '', text: 'Non attribuée' }), agents.map((a) => h('option', { value: a.id, selected: c.agentId === a.id, text: a.pseudo })))
      : null;
    const statutBtn = (label, statut) => h('button', { class: 'btn ghost small', type: 'button', text: label, onclick: async () => { try { await POST(`/staff/support/conversations/${id}/statut`, { statut }); toast('Conversation mise à jour'); if (statut !== 'ouverte') { current = null; wrap.classList.remove('has-conv'); emptyPane(); } else openConv(id); loadList(); } catch (e) { toast(e.message, 'err'); } } });

    infoEl = h('div', { class: 'cust' }, `${cl.email} · inscrit le ${day(cl.creeLe)}`,
      cl.commandes.length ? h('div', { style: { marginTop: '4px' } }, 'Commandes : ', cl.commandes.slice(0, 5).map((o) => [h(can('commandes') ? 'a' : 'span', can('commandes') ? { href: '#/commandes', onclick: (e) => { e.preventDefault(); openOrder(o.ref); } } : {}, `${o.ref} (${o.libelle.toLowerCase()})`), ' · '])) : null,
      c.commandeRef ? h('div', { text: `Commande indiquée par le client : ${c.commandeRef}` }) : null);

    convBox.append(
      h('div', { class: 'head' }, h('button', { class: 'btn ghost small back-btn', type: 'button', text: '‹ Retour', onclick: () => { current = null; wrap.classList.remove('has-conv'); loadList(); } }), avatar(cl), h('div', { class: 'grow' }, h('b', { text: cl.pseudo }), h('div', { class: 'sub', text: c.statut === 'ouverte' ? 'Conversation ouverte' : c.statut === 'fermee' ? 'Conversation fermée' : 'Archivée' })),
        !mine ? h('button', { class: 'btn soft small', type: 'button', text: "M'attribuer", onclick: async () => { try { await POST(`/staff/support/conversations/${id}/attribuer`, { agentId: 'moi' }); openConv(id); loadList(); } catch (e) { toast(e.message, 'err'); } } }) : h('span', { class: 'sm-pill green', text: 'Attribuée à toi' }),
        assignSel, c.statut === 'ouverte' ? statutBtn('Clôturer', 'fermee') : statutBtn('Rouvrir', 'ouverte'), c.statut !== 'archivee' ? statutBtn('Archiver', 'archivee') : null),
      infoEl, msgsEl, pending, h('div', { class: 'compose' }, attach, ta, send), err);
    renderMsgs(c.messages);
    loadList();
  };

  clear(el);
  el.append(h('h1', { text: 'Assistance' }), wrap);
  await loadList();
  const stopList = every(5000, loadList, ctx.alive);
  const stopConv = every(3000, async () => {
    if (!current) return;
    const d = await GET(`/staff/support/conversations/${current}?apres=${after}`);
    if (d.conversation.messages.length) renderMsgs(d.conversation.messages);
  }, ctx.alive);
  return () => { stopList(); stopConv(); };
}

// ====================================================================
// Promotions e-mail
// ====================================================================
async function viewCampagnes(el, ctx) {
  const d = await GET('/staff/campagnes');
  if (!ctx.alive()) return;
  const sujet = h('input', { type: 'text', maxlength: '120', placeholder: "Ex : -20 % sur les UC ce week-end" });
  const corps = h('textarea', { rows: '6', maxlength: '4000', placeholder: "Écris ton message. Une ligne vide sépare les paragraphes. Un bouton « Voir les offres » est ajouté automatiquement." });
  const err = h('div');
  const test = h('button', { class: 'btn ghost', type: 'button', text: 'M\'envoyer un test' });
  const envoi = h('button', { class: 'btn', type: 'button', text: `Envoyer à ${d.abonnes} abonné${d.abonnes > 1 ? 's' : ''}` });
  test.addEventListener('click', () => guard(test, err, async () => { await POST('/staff/campagnes', { sujet: sujet.value, corps: corps.value, test: true }); err.append(msg('ok', `Test envoyé à ${S.me.email}.`)); }));
  envoi.addEventListener('click', () => {
    if (!confirm(`Envoyer cette promotion à ${d.abonnes} abonné(s) ? Cette action est définitive.`)) return;
    guard(envoi, err, async () => { const r = await POST('/staff/campagnes', { sujet: sujet.value, corps: corps.value, confirmer: true }); err.append(msg('ok', `Envoi lancé vers ${r.destinataires} abonné(s). Les e-mails partent progressivement.`)); sujet.value = ''; corps.value = ''; });
  });
  clear(el);
  el.append(h('h1', { text: 'Promotions par e-mail' }),
    !d.smtpConfigure ? msg('warn', "L'envoi d'e-mails n'est pas encore configuré (variables SMTP_*). Tant que ce n'est pas fait, les e-mails (confirmations comme promotions) sont seulement écrits dans les journaux du serveur et ne partent pas.") : null,
    msg('info', `Seuls les clients qui ont accepté de recevoir des promotions reçoivent ce message (${d.abonnes} abonné${d.abonnes > 1 ? 's' : ''}). Chaque e-mail contient un lien de désabonnement. Maximum ${d.maxParEnvoi} destinataires par envoi.`),
    h('div', { class: 'panel', style: { marginTop: '12px' } }, field('Sujet', sujet), field('Message', corps), err, h('div', { class: 'inline-actions' }, test, envoi)),
    h('h2', { style: { margin: '20px 0 8px' }, text: 'Derniers envois' }),
    d.campagnes.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', { text: 'Date' }), h('th', { text: 'Sujet' }), h('th', { class: 'num', text: 'Destinataires' }))), h('tbody', {}, d.campagnes.map((c) => h('tr', {}, h('td', { text: dt(c.creeLe) }), h('td', { text: c.sujet }), h('td', { class: 'num', text: String(c.destinataires) })))))) : h('p', { class: 'sub', text: 'Aucun envoi pour le moment.' }));
}

// ====================================================================
// Rapports
// ====================================================================
async function viewRapports(el, ctx) {
  const au0 = new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
  const du0 = new Date(Date.now() + 3600e3 - 29 * 86400e3).toISOString().slice(0, 10);
  const du = h('input', { type: 'date', value: ctx.query.du || du0 });
  const au = h('input', { type: 'date', value: ctx.query.au || au0 });
  const out = h('div');
  const load = async () => {
    const d = await GET(`/staff/rapports?du=${du.value}&au=${au.value}`);
    if (!ctx.alive()) return;
    const t = d.totaux;
    clear(out);
    const st = (l, v, c = '') => h('div', { class: `stat ${c}` }, h('small', { text: l }), h('b', { text: v }));
    out.append(h('div', { class: 'stats' }, st('Ventes (commandes payées)', String(t.commandes)), st("Chiffre d'affaires", xaf(t.ca)), st('Coûts fournisseur', xaf(t.cout)), st('Bénéfice', xaf(t.benefice), t.benefice >= 0 ? 'ok' : 'warn'), st('Marge', `${t.margePct} %`), st('Remises accordées', xaf(t.remises)), st('Remboursements', `${t.rembourses} (${xaf(t.montantRembourse)})`)));
    const maxCa = Math.max(1, ...d.parJour.map((r) => r.ca));
    out.append(h('h2', { text: 'Par jour' }), d.parJour.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['Jour', 'Ventes', "Chiffre d'affaires", 'Coûts', 'Bénéfice'].map((x, i) => h('th', { class: i ? 'num' : '', text: x })))),
      h('tbody', {}, d.parJour.map((r) => h('tr', {}, h('td', { text: day(r.jour) }), h('td', { class: 'num', text: String(r.commandes) }), h('td', {}, h('div', { class: 'bar-cell' }, h('span', { class: 'num', text: xaf(r.ca) }), h('i', { style: { width: `${Math.max(3, (r.ca / maxCa) * 100)}%` } }))), h('td', { class: 'num', text: xaf(r.cout) }), h('td', { class: 'num', text: xaf(r.benefice), style: { color: r.benefice < 0 ? 'var(--red)' : 'var(--ok)', fontWeight: '700' } })))))) : h('p', { class: 'sub', text: 'Aucune vente sur la période.' }));
    out.append(h('h2', { style: { marginTop: '20px' }, text: 'Par produit' }), d.parProduit.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['Produit', 'Qté', "Chiffre d'affaires", 'Bénéfice'].map((x, i) => h('th', { class: i ? 'num' : '', text: x })))),
      h('tbody', {}, d.parProduit.map((r) => h('tr', {}, h('td', { text: r.produit }), h('td', { class: 'num', text: String(r.quantite) }), h('td', { class: 'num', text: xaf(r.ca) }), h('td', { class: 'num', text: xaf(r.benefice) })))))) : h('p', { class: 'sub', text: 'Rien à afficher.' }));
  };
  const go2 = h('button', { class: 'btn', type: 'button', text: 'Afficher', onclick: () => load().catch((e) => toast(e.message, 'err')) });
  clear(el);
  el.append(h('h1', { text: 'Rapports' }), h('div', { class: 'toolbar' }, field('Du', du), field('Au', au), go2), out);
  await load();
}

// ====================================================================
// Équipe (propriétaire)
// ====================================================================
async function viewEquipe(el, ctx) {
  const list = h('div', { class: 'list' });
  let perms = [];
  const load = async () => {
    const d = await GET('/owner/equipe');
    if (!ctx.alive()) return;
    perms = d.permissionsDisponibles;
    clear(list);
    for (const m of d.equipe) {
      list.append(h('button', { class: 'row-card', type: 'button', disabled: m.role === 'owner', onclick: () => m.role !== 'owner' && editMember(m, perms, load) },
        h('div', { class: 'top' }, h('b', { text: m.pseudo }), h('div', { class: 'pillrow' }, h('span', { class: 'sm-pill red', text: ROLE_LABEL[m.role] }), m.suspendu ? h('span', { class: 'sm-pill amber', text: 'Suspendu' }) : null)),
        h('div', { class: 'sub', text: m.email }),
        m.role !== 'owner' ? h('div', { class: 'pillrow' }, m.permissions.length ? m.permissions.map((p) => h('span', { class: 'sm-pill', text: PERM_LABEL[p] })) : h('span', { class: 'sm-pill', text: 'Aucune permission' })) : h('div', { class: 'sub', text: 'Tous les droits' })));
    }
  };
  clear(el);
  el.append(h('h1', { text: 'Équipe' }),
    msg('info', "Le propriétaire a tous les droits. Un administrateur n'a que les permissions que tu lui donnes. Un assistant support peut seulement répondre aux clients : il ne peut ni confirmer, ni modifier, ni livrer les commandes, ni voir les finances."),
    h('div', { class: 'toolbar', style: { marginTop: '12px' } }, h('button', { class: 'btn', type: 'button', text: '+ Ajouter un membre', onclick: () => addMember(() => perms, load) })), list);
  await load();
}

function permBoxes(all, selected) {
  const boxes = all.map((p) => ({ p, c: check(PERM_LABEL[p] || p, selected.includes(p)) }));
  return { el: h('div', { class: 'perm-grid' }, boxes.map((b) => b.c.el)), value: () => boxes.filter((b) => b.c.input.checked).map((b) => b.p) };
}

function addMember(getPerms, onSaved) {
  sheet('Ajouter un membre', (body, close) => {
    const email = h('input', { type: 'email', required: true });
    const pseudo = h('input', { type: 'text', minlength: '3', maxlength: '24', placeholder: 'Obligatoire pour un nouveau compte' });
    const role = h('select', {}, [['support', 'Assistant support (répond aux clients)'], ['admin', 'Administrateur (permissions au choix)']].map(([v, t]) => h('option', { value: v, text: t })));
    const pb = permBoxes(getPerms().filter((p) => p !== 'support'), []);
    const permWrap = h('div', { hidden: true }, h('b', { text: 'Permissions' }), pb.el);
    role.addEventListener('change', () => { permWrap.hidden = role.value !== 'admin'; });
    const err = h('div');
    const btn = h('button', { class: 'btn', type: 'submit', text: 'Créer et inviter' });
    body.append(h('form', { onsubmit: (e) => {
      e.preventDefault();
      guard(btn, err, async () => {
        const r = await POST('/owner/equipe', { email: email.value, pseudo: pseudo.value, role: role.value, permissions: role.value === 'admin' ? [...pb.value(), 'support'] : [] });
        clear(body);
        body.append(msg('ok', `${r.membre.pseudo} a été ajouté.`));
        if (r.lienInvitation) body.append(h('p', { text: "Un e-mail d'invitation est envoyé (si l'envoi d'e-mails est configuré). Sinon, transmets-lui ce lien, valable 1 heure :" }), h('div', { class: 'copyline' }, h('input', { type: 'text', readonly: true, value: r.lienInvitation, onclick: (ev) => ev.target.select() }), copyBtn(r.lienInvitation)));
        onSaved();
      });
    } }, field('Adresse e-mail', email, 'Si la personne a déjà un compte client, il devient membre de l\'équipe.'), field('Pseudo', pseudo), field('Rôle', role), permWrap, err, h('div', { class: 'inline-actions' }, btn)));
  });
}

function editMember(m, perms, onSaved) {
  sheet(m.pseudo, (body, close) => {
    const role = h('select', {}, [['support', 'Assistant support'], ['admin', 'Administrateur'], ['client', 'Simple client (retirer de l\'équipe)']].map(([v, t]) => h('option', { value: v, selected: m.role === v, text: t })));
    const pb = permBoxes(perms.filter((p) => p !== 'support'), m.permissions);
    const permWrap = h('div', { hidden: m.role !== 'admin' }, h('b', { text: 'Permissions' }), pb.el);
    role.addEventListener('change', () => { permWrap.hidden = role.value !== 'admin'; });
    const susp = check('Compte suspendu (accès bloqué)', m.suspendu);
    const err = h('div');
    const btn = h('button', { class: 'btn', type: 'submit', text: 'Enregistrer' });
    body.append(h('p', { class: 'sub', text: m.email }), h('form', { onsubmit: (e) => {
      e.preventDefault();
      guard(btn, err, async () => { await PUT(`/owner/equipe/${m.id}`, { role: role.value, permissions: role.value === 'admin' ? [...pb.value(), 'support'] : [], suspendu: susp.input.checked }); toast('Membre mis à jour'); close(); onSaved(); });
    } }, field('Rôle', role), permWrap, susp.el, err, h('div', { class: 'inline-actions' }, btn)));
  });
}

// ====================================================================
// Réglages (propriétaire)
// ====================================================================
async function viewReglages(el, ctx) {
  const [rg, jr] = await Promise.all([GET('/owner/reglages'), GET('/owner/journal')]);
  if (!ctx.alive()) return;
  const r = rg.reglages;
  const num = (v, attrs = {}) => h('input', { type: 'number', value: String(v), step: 'any', ...attrs });
  const f = {
    eur_xaf: num(r.eur_xaf, { min: '100', max: '2000' }), marge_pct: num(r.marge_pct, { min: '0', max: '200' }), arrondi: num(r.arrondi, { min: '1', max: '1000', step: '1' }),
    commande_expire_min: num(r.commande_expire_min, { min: '5', max: '120', step: '1' }), cout_validite_jours: num(r.cout_validite_jours, { min: '1', max: '60', step: '1' }), campagne_max: num(r.campagne_max, { min: '1', max: '500', step: '1' }),
    bandeau: h('input', { type: 'text', maxlength: '200', value: r.bandeau, placeholder: 'Ex : Promo de fin d\'année : -10 % avec le code NOEL10' }), delai_livraison: h('input', { type: 'text', maxlength: '200', value: r.delai_livraison }),
  };
  const ouverte = check('Boutique ouverte aux commandes', r.boutique_ouverte);
  const bloquer = check('Bloquer la vente des produits dont le coût n\'a pas été revérifié récemment', r.bloquer_cout_perime);
  const err = h('div');
  const btn = h('button', { class: 'btn', type: 'submit', text: 'Enregistrer les réglages' });
  const form = h('form', { class: 'panel', onsubmit: (e) => {
    e.preventDefault();
    guard(btn, err, async () => {
      await PUT('/owner/reglages', { eur_xaf: Number(f.eur_xaf.value), marge_pct: Number(f.marge_pct.value), arrondi: Number(f.arrondi.value), commande_expire_min: Number(f.commande_expire_min.value), cout_validite_jours: Number(f.cout_validite_jours.value), campagne_max: Number(f.campagne_max.value), bandeau: f.bandeau.value, delai_livraison: f.delai_livraison.value, boutique_ouverte: ouverte.input.checked, bloquer_cout_perime: bloquer.input.checked });
      err.append(msg('ok', 'Réglages enregistrés. Les nouveaux prix s\'appliquent immédiatement.'));
    });
  } }, h('h2', { text: 'Prix et marge' }),
    h('div', { class: 'form-grid' }, field('1 EUR = ... XAF', f.eur_xaf, 'Parité de référence : 655,957. Les frais de change ou de paiement réels sont à ajouter via la marge.'), field('Marge par défaut (%)', f.marge_pct, 'Prix de vente = coût converti × (1 + marge).'), field('Arrondi du prix (XAF)', f.arrondi, 'Le prix est arrondi au multiple supérieur.'), field('Délai de paiement (minutes)', f.commande_expire_min, 'Passé ce délai, une commande non payée expire et le stock est libéré.'), field('Validité du coût (jours)', f.cout_validite_jours), field('Max destinataires par promotion', f.campagne_max)),
    bloquer.el, h('h2', { style: { marginTop: '16px' }, text: 'Boutique' }), ouverte.el,
    h('div', { class: 'form-grid' }, h('div', { class: 'full' }, field('Bandeau en haut du site', f.bandeau)), h('div', { class: 'full' }, field('Texte du délai de livraison', f.delai_livraison))), err, h('div', { class: 'inline-actions' }, btn));

  clear(el);
  el.append(h('h1', { text: 'Réglages' }), form,
    backupPanel(),
    h('h2', { style: { margin: '20px 0 8px' }, text: 'Journal des actions sensibles' }),
    h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', { text: 'Quand' }), h('th', { text: 'Qui' }), h('th', { text: 'Action' }), h('th', { class: 'hide-s', text: 'Détail' }))),
      h('tbody', {}, jr.journal.slice(0, 80).map((x) => h('tr', {}, h('td', { text: dt(x.at) }), h('td', { text: x.par }), h('td', { text: x.action.replace(/_/g, ' ') }), h('td', { class: 'hide-s', text: x.detail })))))));
}

// ====================================================================
// Démarrage
// ====================================================================
async function boot() {
  const d = await GET('/moi').catch(() => ({ utilisateur: null }));
  S.me = d.utilisateur;
  if (!S.me) return loginScreen(false);
  if (!['support', 'admin', 'owner'].includes(S.me.role)) {
    await POST('/auth/deconnexion').catch(() => {});
    return loginScreen(true);
  }
  buildShell();
  refreshBadges();
  clearInterval(S.badgeTimer);
  S.badgeTimer = setInterval(() => { if (!document.hidden) refreshBadges(); }, 45000);
  await route();
}
boot();


// ---------- Sauvegarde / restauration ----------
function backupPanel() {
  const msgBox = h('div', {});
  const note = (kind, t) => { clear(msgBox); msgBox.append(h('p', { class: kind === 'err' ? 'error' : 'sub', style: kind === 'ok' ? { color: 'var(--ok, #15803d)' } : {}, text: t })); };
  const file = h('input', { type: 'file', accept: '.wsb', style: { display: 'none' } });
  const pwd = h('input', { type: 'password', placeholder: 'Ton mot de passe propriétaire', autocomplete: 'current-password' });
  const restoreBtn = h('button', { class: 'btn danger', type: 'button', text: 'Restaurer cette sauvegarde' });
  const chosen = h('span', { class: 'sub', text: 'Aucun fichier choisi' });
  const pick = h('button', { class: 'btn ghost', type: 'button', text: 'Choisir un fichier .wsb', onclick: () => file.click() });
  file.addEventListener('change', () => { chosen.textContent = file.files[0] ? file.files[0].name : 'Aucun fichier choisi'; });
  restoreBtn.addEventListener('click', async () => {
    const f = file.files[0];
    if (!f) return note('err', 'Choisis d\'abord un fichier de sauvegarde (.wsb).');
    if (!pwd.value) return note('err', 'Saisis ton mot de passe pour confirmer.');
    if (!confirm('Cette action REMPLACE toutes les données actuelles (clients, commandes, produits) par celles de la sauvegarde. Continuer ?')) return;
    restoreBtn.disabled = true;
    note('', 'Envoi en cours...');
    try {
      const res = await fetch('/api/owner/restauration', { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'winnerstore', 'X-Confirm-Password': pwd.value, 'Content-Type': 'application/octet-stream' }, body: f });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.erreur || 'Restauration refusée');
      note('ok', data.message);
      setTimeout(() => { location.href = '/admin'; }, 45000);
    } catch (e) {
      restoreBtn.disabled = false;
      note('err', e.message);
    }
  });
  return h('div', { class: 'panel', style: { marginTop: '16px' } },
    h('h2', { text: 'Sauvegarde et restauration' }),
    h('p', { class: 'sub', text: "Télécharge une sauvegarde complète (clients, commandes, catalogue, images, conversations). Fais-le AVANT chaque redéploiement, puis restaure-la après si les données ont disparu. Garde ce fichier en lieu sûr : il contient des données personnelles. Une copie automatique est aussi faite chaque jour sur le serveur." }),
    h('a', { class: 'btn', href: '/api/owner/sauvegarde-complete', text: 'Télécharger la sauvegarde complète' }),
    h('h3', { style: { margin: '18px 0 6px' }, text: 'Restaurer' }),
    h('p', { class: 'sub', text: 'Remplace toutes les données actuelles par celles du fichier. Le site redémarre ensuite tout seul.' }),
    h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px' } }, pick, chosen, file),
    h('div', { class: 'field' }, pwd),
    restoreBtn, msgBox);
}
