import { h, clear, icon, GET, POST, PUT, PATCH, DEL, xaf, dt, toast, lightbox, pickImage, art, avatar, statusPill, countdown } from './lib.js';
import { shouldPlayIntro, playIntro } from './intro.js';

const S = { me: null, cfg: null, cats: [], favIds: new Set(), notifCount: 0, orderRef: '' };
const root = document.getElementById('root');
let routeId = 0;
let app;
let actions;
let navCats;
let fab;

// ====================================================================
// Utilitaires d'interface
// ====================================================================
const field = (label, input, hint) => h('label', { class: 'field' }, h('span', { text: label }), input, hint ? h('small', { text: hint }) : null);
const msg = (kind, text) => h('div', { class: `msg ${kind}`, role: kind === 'err' ? 'alert' : 'status', text });
const spinner = () => h('div', { class: 'spin', 'aria-label': 'Chargement' });
const go = (hash) => {
  if (location.hash === hash) route();
  else location.hash = hash;
};
const safeBack = (b) => (typeof b === 'string' && /^\/[A-Za-z0-9\-_/?=&%.]*$/.test(b) && !b.startsWith('//') ? `#${b}` : '#/');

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

function needLogin() {
  const here = (location.hash.replace(/^#/, '') || '/');
  go(`#/connexion?retour=${encodeURIComponent(here)}`);
}

const shortName = (p) => p.nom;

async function refreshMe() {
  const d = await GET('/moi');
  S.me = d.utilisateur;
  S.notifCount = d.notificationsNonLues || 0;
  if (S.me) {
    const f = await GET('/moi/favoris').catch(() => ({ ids: [] }));
    S.favIds = new Set(f.ids);
  } else S.favIds = new Set();
}

// ====================================================================
// Coque : en-tête, navigation, pied de page
// ====================================================================
function buildShell() {
  clear(root);
  const closed = h('div', { class: 'closed', hidden: S.cfg.boutiqueOuverte, text: 'La boutique est fermée pour le moment. Tu peux consulter le catalogue, mais les commandes sont suspendues.' });
  const bandeau = S.cfg.bandeau ? h('div', { class: 'bandeau', text: S.cfg.bandeau }) : null;

  const searchInput = h('input', { type: 'search', placeholder: 'Rechercher Robux, UC, Free Fire...', 'aria-label': 'Rechercher un produit', autocomplete: 'off', maxlength: '60' });
  const searchForm = h('form', { class: 'search', role: 'search', onsubmit: (e) => { e.preventDefault(); go(`#/catalogue?q=${encodeURIComponent(searchInput.value.trim())}`); } }, icon('search'), searchInput);
  actions = h('div', { class: 'top-actions' });

  const header = h('header', { class: 'top' }, h('div', { class: 'wrap' },
    h('a', { class: 'logo', href: '#/', 'aria-label': 'WinnerStore, accueil' }, logoMark(), h('b', { text: 'WINNER' }), h('span', { text: 'STORE' })),
    searchForm, actions));
  navCats = h('nav', { class: 'cats', 'aria-label': 'Catégories' }, h('div', { class: 'wrap' }));

  app = h('main', { id: 'app', tabindex: '-1' });
  const footer = h('footer', { class: 'site' }, h('div', { class: 'wrap' },
    h('div', { class: 'cols' },
      h('div', {}, h('h4', { text: 'WinnerStore' }), h('p', { text: 'Recharges et produits numériques pour joueurs. Paiement par Mobile Money, sans carte bancaire.' })),
      h('div', {}, h('h4', { text: 'Boutique' }), link('#/catalogue', 'Tout le catalogue'), link('#/favoris', 'Mes favoris'), link('#/commandes', 'Mes commandes')),
      h('div', {}, h('h4', { text: 'Informations' }), link('#/page/cgv', 'Conditions de vente'), link('#/page/remboursement', 'Remboursement'), link('#/page/confidentialite', 'Confidentialité'), link('#/page/contact', 'Contact'))),
    h('div', { class: 'copy', text: `© ${new Date().getFullYear()} WinnerStore. Produits numériques livrés après confirmation du paiement.` })));

  fab = h('button', { class: 'help-fab', type: 'button', onclick: () => openChat(), 'aria-label': "Ouvrir l'assistance" }, icon('chat'), h('span', { text: 'Assistance' }));
  for (const node of [closed, bandeau, header, navCats, app, footer, fab]) if (node) root.append(node);
  renderActions();
  renderNav();
}
const link = (href, text) => h('a', { href, text });

function logoMark() {
  const svg = icon('pad');
  svg.setAttribute('class', 'logo-mark');
  return svg;
}

function renderNav(active = '') {
  const box = navCats.firstChild;
  clear(box);
  box.append(h('a', { href: '#/catalogue', class: active === '' ? 'on' : '', text: 'Tout' }));
  for (const c of S.cats) box.append(h('a', { href: `#/catalogue?categorie=${encodeURIComponent(c.nom)}`, class: active === c.nom ? 'on' : '', text: c.nom }));
}

let openMenu = null;
function closeMenus() {
  openMenu = null;
  document.querySelectorAll('.menu').forEach((m) => m.remove());
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.rel')) closeMenus();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeMenus();
    if (chat.panel) closeChat();
  }
});

function renderActions() {
  clear(actions);
  actions.append(h('a', { class: 'icon-btn', href: '#/favoris', 'aria-label': 'Mes favoris', title: 'Favoris' }, icon('heart')));
  if (!S.me) {
    actions.append(h('a', { class: 'login-btn', href: `#/connexion`, text: 'Connexion' }));
    return;
  }
  const bell = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Notifications', title: 'Notifications' }, icon('bell'), S.notifCount ? h('span', { class: 'dot', text: String(Math.min(S.notifCount, 99)) }) : null);
  const bellBox = h('div', { class: 'rel' }, bell);
  bell.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (openMenu === 'notif') return closeMenus();
    closeMenus();
    openMenu = 'notif';
    const panel = h('div', { class: 'menu notif-panel' }, h('div', { class: 'who', text: 'Chargement...' }));
    bellBox.append(panel);
    try {
      const d = await GET('/moi/notifications');
      clear(panel);
      if (!d.notifications.length) panel.append(h('div', { class: 'who', text: 'Aucune notification pour le moment.' }));
      for (const n of d.notifications) {
        panel.append(h('a', { class: `notif-item ${n.lu ? '' : 'new'}`, href: n.lien || '#/', onclick: closeMenus }, h('b', { text: n.titre }), n.texte ? h('div', { text: n.texte }) : null, h('small', { text: dt(n.at) })));
      }
      if (S.notifCount) {
        await POST('/moi/notifications/lues');
        S.notifCount = 0;
        const dot = bell.querySelector('.dot');
        if (dot) dot.remove();
      }
    } catch (err) {
      clear(panel);
      panel.append(h('div', { class: 'who', text: err.message }));
    }
  });

  const accBtn = h('button', { class: 'account-btn', type: 'button', 'aria-haspopup': 'menu' }, avatar(S.me), h('span', { class: 'nm', text: S.me.pseudo }));
  const accBox = h('div', { class: 'rel' }, accBtn);
  accBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (openMenu === 'account') return closeMenus();
    closeMenus();
    openMenu = 'account';
    const staffRole = ['support', 'admin', 'owner'].includes(S.me.role);
    accBox.append(h('div', { class: 'menu', role: 'menu' },
      h('div', { class: 'who', text: S.me.email }),
      link('#/compte', 'Mon profil'), link('#/commandes', 'Mes commandes'), link('#/favoris', 'Mes favoris'),
      staffRole ? h('a', { href: '/admin', text: 'Tableau de bord' }) : null,
      h('hr'),
      h('button', { type: 'button', text: 'Déconnexion', onclick: logout })));
  });
  actions.append(bellBox, accBox);
}

async function logout() {
  closeMenus();
  await POST('/auth/deconnexion').catch(() => {});
  S.me = null;
  S.favIds = new Set();
  S.notifCount = 0;
  closeChat();
  renderActions();
  stopUnreadPoll();
  go('#/');
}

// ====================================================================
// Cartes produit
// ====================================================================
async function toggleFav(p, btn) {
  if (!S.me) return needLogin();
  const on = S.favIds.has(p.id);
  try {
    if (on) await DEL(`/moi/favoris/${p.id}`);
    else await PUT(`/moi/favoris/${p.id}`);
    if (on) S.favIds.delete(p.id);
    else S.favIds.add(p.id);
    btn.classList.toggle('on', !on);
    btn.setAttribute('aria-pressed', String(!on));
  } catch (e) {
    toast(e.message, 'err');
  }
}

function priceBlock(p) {
  return h('div', { class: 'row' }, h('span', { class: 'price', text: xaf(p.prix) }), p.offre ? h('span', { class: 'old', text: xaf(p.prixNormal) }) : null);
}

function card(p) {
  const fav = h('button', { class: `fav ${S.favIds.has(p.id) ? 'on' : ''}`, type: 'button', 'aria-label': 'Ajouter aux favoris', 'aria-pressed': String(S.favIds.has(p.id)) }, icon('heart'));
  fav.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleFav(p, fav);
  });
  const tag = p.offre ? h('span', { class: 'tag', text: `-${p.offre.reduction}%` }) : !p.disponible ? h('span', { class: 'tag gray', text: 'Épuisé' }) : p.nouveau ? h('span', { class: 'tag dark', text: 'Nouveau' }) : null;
  return h('div', { class: `card ${p.disponible ? '' : 'out'}` },
    h('a', { class: 'cardlink', href: `#/produit/${p.slug}`, 'aria-label': `${p.nom}, ${xaf(p.prix)}` },
      art(p),
      h('div', { class: 'body' }, h('h3', { text: shortName(p) }), h('span', { class: 'cat', text: p.livraison === 'recharge_directe' ? 'Recharge directe' : 'Code livré' }), priceBlock(p),
        p.stockRestant !== null && p.disponible ? h('span', { class: 'cat', style: { color: 'var(--warn)', fontWeight: '700' }, text: `Plus que ${p.stockRestant}` }) : null,
        h('span', { class: 'btn small', text: p.disponible ? 'Acheter' : 'Indisponible' }))),
    tag, fav);
}

// ====================================================================
// Pages
// ====================================================================
async function home(ctx) {
  renderNav('');
  const d = await GET('/shop/accueil');
  if (ctx.id !== routeId) return;
  S.cats = d.categories;
  renderNav('');

  const hero = h('section', { class: 'hero' },
    h('h1', { text: 'Recharge tes jeux sans carte bancaire' }),
    h('p', { text: 'Robux, UC, CP, Diamants et plus encore. Tu paies avec ton Mobile Money, ta commande est livrée après confirmation.' }),
    h('div', { class: 'pills' }, h('span', { class: 'pill', text: 'MTN MoMo' }), h('span', { class: 'pill', text: 'Airtel Money' }), h('span', { class: 'pill', text: 'Prix en XAF' })),
    h('div', { class: 'btns' }, h('a', { class: 'btn', href: '#/catalogue', text: 'Voir le catalogue' }), h('a', { class: 'btn ghost', href: '#offres', onclick: (e) => { e.preventDefault(); document.getElementById('offres')?.scrollIntoView({ behavior: 'smooth' }); }, text: 'Offres du jour' })));
  const pad = icon('pad');
  pad.setAttribute('class', 'pad');
  hero.append(pad);

  const track = h('div', { class: 'carousel', tabindex: '0', 'aria-label': 'Produits populaires' }, d.populaires.map(card));
  const scroll = (dir) => track.scrollBy({ left: dir * 420, behavior: 'smooth' });
  const popular = h('section', {},
    h('div', { class: 'sec-head' }, h('h2', { text: 'Les plus demandés' }),
      h('div', { class: 'ctrl' }, h('button', { type: 'button', 'aria-label': 'Précédent', onclick: () => scroll(-1), text: '‹' }), h('button', { type: 'button', 'aria-label': 'Suivant', onclick: () => scroll(1), text: '›' }))),
    track);
  if (!d.populaires.length) popular.append(h('div', { class: 'empty-state', text: 'Le catalogue arrive bientôt.' }));

  const dealsBox = h('aside', { id: 'offres' }, dealsPanel(d.offres));
  const main = h('div', {}, hero, popular);

  const catSection = d.categories.length
    ? h('section', {}, h('div', { class: 'sec-head' }, h('h2', { text: 'Parcourir par jeu' })),
        h('div', { class: 'chips' }, d.categories.map((c) => h('a', { class: 'chip', href: `#/catalogue?categorie=${encodeURIComponent(c.nom)}` }, c.nom, h('small', { text: `${c.total} produit${c.total > 1 ? 's' : ''}` })))))
    : null;
  const news = d.nouveautes.length
    ? h('section', {}, h('div', { class: 'sec-head' }, h('h2', { text: 'Nouveautés' }), h('a', { href: '#/catalogue?tri=recent', text: 'Tout voir' })), h('div', { class: 'grid' }, d.nouveautes.slice(0, 8).map(card)))
    : null;

  const trust = h('section', { class: 'trust' },
    h('div', {}, icon('phone'), h('p', {}, h('b', { text: 'Paiement Mobile Money' }), h('span', { text: 'MTN MoMo et Airtel Money, sans carte.' }))),
    h('div', {}, icon('bolt'), h('p', {}, h('b', { text: 'Livraison rapide' }), h('span', { text: S.cfg.delaiLivraison }))),
    h('div', {}, icon('shield'), h('p', {}, h('b', { text: 'Paiement vérifié' }), h('span', { text: 'Chaque paiement est contrôlé avant la livraison.' }))),
    h('div', {}, icon('chat'), h('p', {}, h('b', { text: 'Assistance intégrée' }), h('span', { text: 'Écris-nous directement depuis le site.' }))));

  clear(app);
  app.append(h('div', { class: 'wrap' }, h('div', { class: 'home-grid' }, main, dealsBox), catSection, news, trust));
}

function dealsPanel(offres) {
  const panel = h('div', { class: 'deals' });
  const timer = h('span', { class: 'timer', 'aria-label': "Temps restant pour les offres" });
  panel.append(h('div', { class: 'deals-head' }, h('h2', { text: 'Offres du jour' }), offres.length ? timer : null));
  if (!offres.length) {
    panel.append(h('div', { class: 'empty', text: "Pas d'offre en ce moment. Reviens demain, elles changent chaque jour !" }));
    return panel;
  }
  countdown(timer, offres[0].offre.finLe);
  for (const p of offres) {
    const pct = Math.max(4, Math.round((p.offre.restant / p.offre.quantite) * 100));
    panel.append(h('a', { class: 'deal', href: `#/produit/${p.slug}` },
      art(p),
      h('div', {}, h('h3', { text: p.nom }), h('div', { class: 'rest', text: `Plus que ${p.offre.restant} sur ${p.offre.quantite}` }), h('div', { class: 'bar' }, h('i', { style: { width: `${pct}%` } }))),
      h('div', { class: 'px' }, h('span', { class: 'off', text: `-${p.offre.reduction}%` }), h('div', { class: 'price', text: xaf(p.prix) }), h('div', { class: 'old', text: xaf(p.prixNormal) }))));
  }
  return panel;
}

async function catalogue(ctx) {
  const q = ctx.query;
  renderNav(q.categorie || '');
  clear(app);
  app.append(h('div', { class: 'wrap page' }, spinner()));
  const qs = new URLSearchParams();
  for (const k of ['q', 'categorie', 'famille', 'tri']) if (q[k]) qs.set(k, q[k]);
  const d = await GET(`/shop/produits?${qs}`);
  if (ctx.id !== routeId) return;

  const apply = (patch) => {
    const n = new URLSearchParams();
    const cur = { ...q, ...patch };
    for (const k of ['q', 'categorie', 'tri']) if (cur[k]) n.set(k, cur[k]);
    go(`#/catalogue${n.toString() ? `?${n}` : ''}`);
  };
  const search = h('input', { type: 'search', placeholder: 'Rechercher...', value: q.q || '', 'aria-label': 'Rechercher' });
  const catSel = h('select', { 'aria-label': 'Jeu', onchange: (e) => apply({ categorie: e.target.value }) }, h('option', { value: '', text: 'Tous les jeux' }), S.cats.map((c) => h('option', { value: c.nom, selected: q.categorie === c.nom, text: c.nom })));
  const triSel = h('select', { 'aria-label': 'Trier', onchange: (e) => apply({ tri: e.target.value }) },
    [['', 'Pertinence'], ['prix_asc', 'Prix croissant'], ['prix_desc', 'Prix décroissant'], ['recent', 'Nouveautés']].map(([v, t]) => h('option', { value: v, selected: (q.tri || '') === v, text: t })));
  const form = h('form', { class: 'filters', onsubmit: (e) => { e.preventDefault(); apply({ q: search.value.trim() }); } }, search, catSel, triSel, h('button', { class: 'btn small', type: 'submit', text: 'Filtrer' }));

  clear(app);
  app.append(h('div', { class: 'wrap page' },
    h('div', { class: 'crumbs' }, h('a', { href: '#/', text: 'Accueil' }), ' › Catalogue', q.categorie ? ` › ${q.categorie}` : ''),
    h('h1', { text: q.categorie || (q.q ? `Résultats pour « ${q.q} »` : 'Catalogue') }),
    form,
    d.produits.length ? h('div', { class: 'grid' }, d.produits.map(card)) : h('div', { class: 'empty-state' }, h('p', { text: 'Aucun produit ne correspond.' }), h('a', { class: 'btn', href: '#/catalogue', text: 'Voir tout le catalogue' }))));
}

async function productPage(ctx) {
  clear(app);
  app.append(h('div', { class: 'wrap page' }, spinner()));
  let d;
  try {
    d = await GET(`/shop/produits/${ctx.m[1]}`);
  } catch (e) {
    if (ctx.id !== routeId) return;
    clear(app);
    return app.append(h('div', { class: 'wrap page empty-state' }, h('p', { text: e.message }), h('a', { class: 'btn', href: '#/catalogue', text: 'Retour au catalogue' })));
  }
  if (ctx.id !== routeId) return;
  const p = d.produit;
  renderNav(p.categorie);
  const st = { qty: 1, promo: null };

  const qty = h('input', { type: 'number', min: '1', max: '10', value: '1', inputmode: 'numeric', 'aria-label': 'Quantité' });
  const idInput = p.demandeId ? h('input', { type: 'text', maxlength: '60', autocomplete: 'off', placeholder: p.idLabel || 'ID joueur' }) : null;
  const codeInput = h('input', { type: 'text', maxlength: '24', autocomplete: 'off', placeholder: 'Code promo (facultatif)', disabled: !!p.offre });
  const promoOut = h('div');
  const sum = h('div', { class: 'sum' });
  const errBox = h('div');
  const buy = h('button', { class: 'btn block', type: 'button', disabled: !p.disponible || !S.cfg.boutiqueOuverte, text: p.disponible ? (S.me ? 'Commander et payer' : 'Se connecter pour commander') : 'Produit épuisé' });

  const redraw = () => {
    clear(sum);
    const sub = p.prix * st.qty;
    sum.append(h('div', {}, h('span', { text: `${st.qty} × ${xaf(p.prix)}` }), h('span', { text: xaf(sub) })));
    if (st.promo) sum.append(h('div', { style: { color: 'var(--ok)' } }, h('span', { text: `Code ${st.promo.code}` }), h('span', { text: `- ${xaf(st.promo.remise)}` })));
    sum.append(h('div', { class: 'total' }, h('span', { text: 'Total' }), h('span', { text: xaf(sub - (st.promo?.remise || 0)) })));
  };
  const setQty = (n) => {
    st.qty = Math.max(1, Math.min(10, n || 1));
    qty.value = String(st.qty);
    st.promo = null;
    clear(promoOut);
    redraw();
  };
  qty.addEventListener('change', () => setQty(parseInt(qty.value, 10)));
  const checkCode = h('button', { class: 'btn ghost small', type: 'button', text: 'Appliquer' });
  checkCode.addEventListener('click', () => guard(checkCode, promoOut, async () => {
    const code = codeInput.value.trim();
    if (!code) throw new Error('Entre un code promo');
    st.promo = await POST('/shop/promo/verifier', { productId: p.id, qty: st.qty, code });
    promoOut.append(msg('ok', `Code appliqué : -${xaf(st.promo.remise)}`));
    redraw();
  }));
  codeInput.addEventListener('input', () => { st.promo = null; clear(promoOut); redraw(); });

  buy.addEventListener('click', () => {
    if (!S.me) return needLogin();
    guard(buy, errBox, async () => {
      buy.textContent = 'Un instant...';
      const r = await POST('/commandes', { productId: p.id, qty: st.qty, idJoueur: idInput?.value || '', codePromo: st.promo ? codeInput.value.trim() : undefined });
      if (r.redirection) window.location.href = r.redirection;
      else go(`#/commande/${r.commande.ref}`);
    });
  });

  const fav = h('button', { class: `fav ${S.favIds.has(p.id) ? 'on' : ''}`, type: 'button', style: { background: 'var(--bg)' }, 'aria-label': 'Favori' }, icon('heart'));
  fav.addEventListener('click', () => toggleFav(p, fav));

  const facts = h('div', { class: 'facts' },
    h('span', { text: p.livraison === 'recharge_directe' ? 'Recharge directe sur ton compte' : 'Code numérique' }),
    p.plateforme ? h('span', { text: p.plateforme }) : null, p.region ? h('span', { text: `Région : ${p.region}` }) : null,
    h('span', { text: 'Paiement MTN MoMo / Airtel Money' }));

  const left = h('div', {}, art(p),
    h('div', { style: { marginTop: '16px' } }, h('h1', { text: p.nom }), facts, p.description ? h('p', { class: 'desc', text: p.description }) : null,
      h('div', { class: 'msg info', text: S.cfg.delaiLivraison })));

  const box = h('div', { class: 'panel buybox' },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: '10px' } },
      h('div', {}, p.offre ? h('span', { class: 'off', text: `Offre du jour -${p.offre.reduction}%` }) : null, h('div', { class: 'big-price', text: xaf(p.prix) }), p.offre ? h('div', { class: 'old', text: xaf(p.prixNormal) }) : null),
      fav),
    p.offre ? h('div', { class: 'msg warn', text: `Plus que ${p.offre.restant} à ce prix, fin de l'offre à minuit.` }) : null,
    p.stockRestant !== null && p.disponible ? h('div', { class: 'msg warn', text: `Plus que ${p.stockRestant} en stock.` }) : null,
    idInput ? field(p.idLabel || 'ID joueur', idInput, 'Vérifie bien ton ID : la recharge est envoyée sur ce compte.') : null,
    h('div', { class: 'field' }, h('span', { text: 'Quantité' }),
      h('div', { class: 'qty' }, h('button', { type: 'button', 'aria-label': 'Moins', text: '−', onclick: () => setQty(st.qty - 1) }), qty, h('button', { type: 'button', 'aria-label': 'Plus', text: '+', onclick: () => setQty(st.qty + 1) }))),
    h('div', { class: 'field' }, h('span', { text: 'Code promo' }), h('div', { style: { display: 'flex', gap: '8px' } }, codeInput, p.offre ? null : checkCode),
      p.offre ? h('small', { text: 'Non cumulable avec une offre du jour.' }) : null),
    promoOut, sum, errBox, h('div', { style: { marginTop: '14px' } }, buy),
    h('p', { class: 'cat', style: { color: 'var(--muted)', fontSize: '.85rem', marginBottom: '0' }, text: "Tu seras redirigé vers le paiement sécurisé. Ta commande est livrée après confirmation." }));
  redraw();

  clear(app);
  app.append(h('div', { class: 'wrap page' },
    h('div', { class: 'crumbs' }, h('a', { href: '#/', text: 'Accueil' }), ' › ', h('a', { href: `#/catalogue?categorie=${encodeURIComponent(p.categorie)}`, text: p.categorie }), ` › ${p.nom}`),
    h('div', { class: 'product-page' }, left, box),
    d.similaires.length ? h('section', {}, h('div', { class: 'sec-head' }, h('h2', { text: 'Dans la même gamme' })), h('div', { class: 'carousel' }, d.similaires.map(card))) : null));
}

// ---------- Connexion / inscription ----------
function authLayout(title, sub, ...content) {
  clear(app);
  app.append(h('div', { class: 'wrap page' }, h('div', { class: 'panel auth' }, h('h1', { text: title }), sub ? h('p', { class: 'sub', text: sub }) : null, ...content)));
}

function loginPage(ctx) {
  if (S.me) return go('#/');
  const email = h('input', { type: 'email', autocomplete: 'email', required: true, inputmode: 'email' });
  const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const err = h('div');
  const btn = h('button', { class: 'btn block', type: 'submit', text: 'Se connecter', style: { marginTop: '16px' } });
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); guard(btn, err, async () => { await POST('/auth/connexion', { email: email.value, password: pass.value }); await afterAuth(ctx.query.retour); }); } },
    field('Adresse e-mail', email), field('Mot de passe', pass), err, btn,
    h('div', { class: 'links' }, h('a', { href: '#/mot-de-passe-oublie', text: 'Mot de passe oublié ?' }), h('a', { href: `#/inscription${ctx.query.retour ? `?retour=${encodeURIComponent(ctx.query.retour)}` : ''}`, text: 'Créer un compte' })));
  authLayout('Connexion', 'Retrouve tes commandes et ton assistance.', form);
  email.focus();
}

function signupPage(ctx) {
  if (S.me) return go('#/');
  const email = h('input', { type: 'email', autocomplete: 'email', required: true, inputmode: 'email' });
  const pseudo = h('input', { type: 'text', autocomplete: 'nickname', required: true, minlength: '3', maxlength: '24' });
  const pass = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '8' });
  const news = h('input', { type: 'checkbox' });
  const err = h('div');
  const btn = h('button', { class: 'btn block', type: 'submit', text: 'Créer mon compte', style: { marginTop: '16px' } });
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); guard(btn, err, async () => { await POST('/auth/inscription', { email: email.value, pseudo: pseudo.value, password: pass.value, newsletter: news.checked }); await afterAuth(ctx.query.retour); }); } },
    field('Adresse e-mail', email, 'Tes confirmations de commande arrivent ici.'), field('Pseudo', pseudo, '3 à 24 caractères, visible par notre équipe.'), field('Mot de passe', pass, '8 caractères minimum.'),
    h('label', { class: 'check' }, news, h('span', { text: 'Je veux recevoir les promotions et offres du jour par e-mail (désabonnement possible à tout moment).' })),
    err, btn, h('div', { class: 'links' }, h('span'), h('a', { href: '#/connexion', text: "J'ai déjà un compte" })));
  authLayout('Créer un compte', 'Gratuit, et nécessaire pour suivre tes commandes.', form);
  email.focus();
}

async function afterAuth(retour) {
  await refreshMe();
  renderActions();
  startUnreadPoll();
  go(safeBack(retour));
}

function forgotPage() {
  const email = h('input', { type: 'email', autocomplete: 'email', required: true });
  const out = h('div');
  const btn = h('button', { class: 'btn block', type: 'submit', text: 'Envoyer le lien', style: { marginTop: '16px' } });
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); guard(btn, out, async () => { await POST('/auth/mot-de-passe-oublie', { email: email.value }); out.append(msg('ok', 'Si un compte existe avec cette adresse, un e-mail avec un lien (valable 1 heure) vient de partir. Pense à regarder les spams.')); }); } },
    field('Adresse e-mail', email), out, btn, h('div', { class: 'links' }, h('a', { href: '#/connexion', text: 'Retour à la connexion' })));
  authLayout('Mot de passe oublié', 'Nous t\'envoyons un lien pour en choisir un nouveau.', form);
}

function resetPage(ctx) {
  const pass = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '8' });
  const out = h('div');
  const btn = h('button', { class: 'btn block', type: 'submit', text: 'Enregistrer', style: { marginTop: '16px' } });
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); guard(btn, out, async () => { await POST('/auth/reinitialiser', { token: ctx.m[1], password: pass.value }); toast('Mot de passe enregistré, connecte-toi.'); go('#/connexion'); }); } },
    field('Nouveau mot de passe', pass, '8 caractères minimum.'), out, btn);
  authLayout('Nouveau mot de passe', null, form);
}

// ---------- Compte ----------
async function accountPage(ctx) {
  if (!S.me) return needLogin();
  const cfg = S.cfg;
  const pseudo = h('input', { type: 'text', value: S.me.pseudo, maxlength: '24', minlength: '3', required: true });
  const news = h('input', { type: 'checkbox', checked: S.me.newsletter });
  let av = S.me.avatar;
  const picks = h('div', { class: 'avatar-pick', role: 'radiogroup', 'aria-label': 'Avatar' });
  const drawPicks = () => {
    clear(picks);
    for (const a of cfg.avatars) {
      picks.append(h('button', { type: 'button', role: 'radio', 'aria-checked': String(a === av), 'aria-label': a, class: a === av ? 'on' : '', onclick: () => { av = a; drawPicks(); } }, avatar({ pseudo: pseudo.value || S.me.pseudo, avatar: a }, 'big')));
    }
  };
  drawPicks();
  pseudo.addEventListener('input', drawPicks);
  const err = h('div');
  const save = h('button', { class: 'btn', type: 'submit', text: 'Enregistrer' });
  const profile = h('form', { class: 'panel', onsubmit: (e) => { e.preventDefault(); guard(save, err, async () => {
    const r = await PATCH('/moi', { pseudo: pseudo.value, avatar: av, newsletter: news.checked });
    S.me = r.utilisateur;
    renderActions();
    err.append(msg('ok', 'Profil enregistré.'));
  }); } },
    h('h2', { text: 'Mon profil' }), field('Pseudo', pseudo), h('div', { class: 'field' }, h('span', { text: 'Avatar' }), picks),
    h('label', { class: 'check' }, news, h('span', { text: 'Recevoir les promotions et offres du jour par e-mail' })),
    err, h('div', { class: 'inline-actions' }, save));

  const cur = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const nw = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '8' });
  const err2 = h('div');
  const btn2 = h('button', { class: 'btn ghost', type: 'submit', text: 'Changer le mot de passe' });
  const pw = h('form', { class: 'panel', onsubmit: (e) => { e.preventDefault(); guard(btn2, err2, async () => { await POST('/moi/mot-de-passe', { actuel: cur.value, nouveau: nw.value }); cur.value = ''; nw.value = ''; err2.append(msg('ok', 'Mot de passe changé.')); }); } },
    h('h2', { text: 'Sécurité' }), field('Mot de passe actuel', cur), field('Nouveau mot de passe', nw), err2, h('div', { class: 'inline-actions' }, btn2));

  clear(app);
  app.append(h('div', { class: 'wrap page' }, h('h1', { text: 'Mon compte' }),
    h('div', { class: 'two' }, h('div', { style: { display: 'grid', gap: '20px' } }, profile, pw),
      h('div', { class: 'panel' }, h('div', { style: { display: 'flex', gap: '14px', alignItems: 'center' } }, avatar(S.me, 'big'), h('div', {}, h('b', { text: S.me.pseudo }), h('div', { class: 'cat', style: { color: 'var(--muted)' }, text: S.me.email }))),
        h('div', { class: 'inline-actions' }, h('a', { class: 'btn ghost small', href: '#/commandes', text: 'Mes commandes' }), h('a', { class: 'btn ghost small', href: '#/favoris', text: 'Mes favoris' }), h('button', { class: 'btn ghost small', type: 'button', text: 'Déconnexion', onclick: logout }))))));
}

async function favPage(ctx) {
  if (!S.me) return needLogin();
  const d = await GET('/moi/favoris');
  if (ctx.id !== routeId) return;
  clear(app);
  app.append(h('div', { class: 'wrap page' }, h('h1', { text: 'Mes favoris' }),
    d.produits.length ? h('div', { class: 'grid' }, d.produits.map(card)) : h('div', { class: 'empty-state' }, h('p', { text: "Tu n'as pas encore de favori. Appuie sur le cœur d'un produit pour le retrouver ici." }), h('a', { class: 'btn', href: '#/catalogue', text: 'Voir le catalogue' }))));
}

// ---------- Commandes ----------
async function ordersPage(ctx) {
  if (!S.me) return needLogin();
  const d = await GET('/commandes');
  if (ctx.id !== routeId) return;
  clear(app);
  const body = d.commandes.length
    ? h('div', { class: 'panel', style: { overflowX: 'auto' } }, h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', { text: 'Commande' }), h('th', { text: 'Produit' }), h('th', { class: 'hide-s', text: 'Date' }), h('th', { text: 'Total' }), h('th', { text: 'Statut' }))),
        h('tbody', {}, d.commandes.map((o) => h('tr', { class: 'click', tabindex: '0', onclick: () => go(`#/commande/${o.ref}`), onkeydown: (e) => { if (e.key === 'Enter') go(`#/commande/${o.ref}`); } },
          h('td', {}, h('b', { text: o.ref })), h('td', { text: `${o.produit}${o.qty > 1 ? ` × ${o.qty}` : ''}` }), h('td', { class: 'hide-s', text: dt(o.creeLe) }), h('td', { text: xaf(o.total) }), h('td', {}, statusPill(o.statut, o.libelle)))))))
    : h('div', { class: 'empty-state' }, h('p', { text: "Tu n'as pas encore passé de commande." }), h('a', { class: 'btn', href: '#/catalogue', text: 'Voir le catalogue' }));
  app.append(h('div', { class: 'wrap page' }, h('h1', { text: 'Mes commandes' }), body));
}

async function orderPage(ctx) {
  if (!S.me) return needLogin();
  const ref = ctx.m[1];
  S.orderRef = ref;
  clear(app);
  app.append(h('div', { class: 'wrap page' }, spinner()));
  const draw = async (first) => {
    let d;
    try {
      d = await GET(`/commandes/${ref}`);
    } catch (e) {
      if (ctx.id !== routeId) return;
      clear(app);
      return app.append(h('div', { class: 'wrap page empty-state' }, h('p', { text: e.message }), h('a', { class: 'btn', href: '#/commandes', text: 'Mes commandes' })));
    }
    if (ctx.id !== routeId) return;
    const o = d.commande;
    const err = h('div');
    const info = h('dl', { class: 'kv' },
      h('dt', { text: 'Produit' }), h('dd', { text: `${o.produit}${o.qty > 1 ? ` × ${o.qty}` : ''}` }),
      o.idJoueur ? [h('dt', { text: 'ID joueur' }), h('dd', { text: o.idJoueur })] : null,
      o.remise ? [h('dt', { text: 'Remise' }), h('dd', { text: `- ${xaf(o.remise)}` })] : null,
      h('dt', { text: 'Total' }), h('dd', { text: xaf(o.total) }),
      h('dt', { text: 'Commandée le' }), h('dd', { text: dt(o.creeLe) }),
      o.payeLe ? [h('dt', { text: 'Payée le' }), h('dd', { text: dt(o.payeLe) })] : null);

    const blocks = [];
    if (o.statut === 'en_attente') {
      const steps = h('div', { class: 'pay-steps' });
      if (o.payUrl) {
        steps.append(h('b', { text: 'Finalise ton paiement' }), h('p', { text: 'Tu choisis MTN MoMo ou Airtel Money sur la page de paiement sécurisée, puis tu valides avec ton code PIN sur ton téléphone.' }),
          h('a', { class: 'btn', href: o.payUrl, text: `Payer ${xaf(o.total)}` }));
      } else if (o.manuel) {
        const nums = [o.manuel.mtn && `MTN MoMo : ${o.manuel.mtn}`, o.manuel.airtel && `Airtel Money : ${o.manuel.airtel}`].filter(Boolean);
        steps.append(h('b', { text: 'Comment payer' }), h('ol', {},
          h('li', { text: `Envoie exactement ${xaf(o.total)} par Mobile Money${nums.length ? ' à :' : '.'}` }),
          nums.map((n) => h('li', { style: { listStyle: 'none', fontWeight: '800' }, text: n })),
          h('li', { text: `Indique la référence ${o.manuel.reference} dans le message du transfert.` }),
          h('li', { text: "Nous vérifions le paiement dans notre application puis nous confirmons : tu reçois un e-mail et une notification." })));
        if (!nums.length) steps.append(msg('warn', "Les numéros de paiement ne sont pas encore affichés. Écris-nous via l'Assistance."));
      }
      if (o.expireLe) {
        const t = h('b');
        countdown(t, o.expireLe);
        steps.append(h('p', { style: { marginBottom: '0' } }, 'Réserve valable encore ', t));
      }
      steps.append(h('p', { class: 'cat', style: { color: 'var(--muted)', fontSize: '.85rem' }, text: 'Ne partage jamais ton code PIN. Une capture d\'écran ne suffit pas : seul le paiement reçu confirme la commande.' }));
      blocks.push(steps);
    }
    if (['paye', 'en_preparation'].includes(o.statut)) blocks.push(msg('ok', 'Paiement reçu. Ta commande est en cours de préparation, tu seras prévenu dès la livraison.'));
    if (o.statut === 'livre') {
      blocks.push(msg('ok', 'Ta commande est livrée.'));
      if (o.livraisonInfo) blocks.push(h('div', {}, h('b', { text: 'Détails de livraison' }), h('div', { class: 'codebox', text: o.livraisonInfo })));
    }
    if (['echoue', 'expire'].includes(o.statut)) blocks.push(msg('err', o.statut === 'echoue' ? "Le paiement n'a pas abouti. Aucun produit n'a été livré." : 'Le délai de paiement est dépassé. Tu peux refaire une commande.'));
    if (o.whatsapp) {
      blocks.push(h('div', { class: 'msg info' }, h('b', { text: 'Contact après achat' }), h('p', { style: { margin: '4px 0 8px' }, text: `Ton achat est confirmé : tu peux désormais nous joindre sur WhatsApp au ${o.whatsapp.numero}.` }), h('a', { class: 'btn wa small', href: o.whatsapp.lien, target: '_blank', rel: 'noopener noreferrer', text: 'Écrire sur WhatsApp' })));
    }

    const acts = h('div', { class: 'inline-actions' });
    if (o.statut === 'en_attente') {
      const cancel = h('button', { class: 'btn ghost small', type: 'button', text: 'Annuler la commande' });
      cancel.addEventListener('click', () => { if (confirm('Annuler cette commande ?')) guard(cancel, err, async () => { await POST(`/commandes/${ref}/annuler`); await draw(false); }); });
      acts.append(cancel);
    }
    acts.append(h('button', { class: 'btn soft small', type: 'button', text: "Contacter l'assistance", onclick: () => openChat() }), h('a', { class: 'btn ghost small', href: '#/commandes', text: 'Toutes mes commandes' }));

    clear(app);
    app.append(h('div', { class: 'wrap page' },
      h('div', { class: 'crumbs' }, h('a', { href: '#/commandes', text: 'Mes commandes' }), ` › ${o.ref}`),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' } }, h('h1', { style: { marginBottom: '0' }, text: `Commande ${o.ref}` }), statusPill(o.statut, o.libelle)),
      h('div', { class: 'two' },
        h('div', { class: 'panel', style: { display: 'grid', gap: '14px' } }, ...blocks, info, err, acts),
        h('div', { class: 'panel' }, h('h2', { style: { fontSize: '1.05rem' }, text: 'Suivi' }),
          h('ul', { class: 'timeline' }, o.evenements.map((ev) => h('li', {}, h('b', { text: ev.libelle }), h('small', { text: `${dt(ev.at)}${ev.note ? ` · ${ev.note}` : ''}` }))))))));

    if (['en_attente'].includes(o.statut) || (first && ['paye', 'en_preparation'].includes(o.statut))) {
      setTimeout(() => { if (ctx.id === routeId) draw(false); }, 6000);
    } else if (['paye', 'en_preparation'].includes(o.statut)) {
      setTimeout(() => { if (ctx.id === routeId) draw(false); }, 20000);
    }
  };
  await draw(true);
}

// ---------- Pages d'information ----------
const LEGAL = {
  cgv: ['Conditions de vente', [
    ['Produits', "WinnerStore vend des produits numériques (recharges de jeux, codes, cartes). Les prix sont affichés en francs CFA (XAF), toutes taxes comprises."],
    ['Commande et paiement', "La commande est enregistrée après validation du formulaire. Elle n'est traitée qu'une fois le paiement confirmé par notre système ou vérifié par notre équipe. Une simple capture d'écran ne constitue pas une preuve de paiement. Une commande non payée dans le délai indiqué est annulée automatiquement."],
    ['Livraison', "La livraison est effectuée manuellement par notre équipe après confirmation du paiement. Tu es informé par e-mail et par notification, et le code ou la confirmation de recharge apparaît dans le détail de ta commande."],
    ['Responsabilité du client', "Pour les recharges directes, le client vérifie l'exactitude de son ID joueur avant de commander : une recharge envoyée sur l'ID indiqué ne peut pas être récupérée."],
    ['Offres et codes promo', "Les offres du jour sont limitées en quantité et valables jusqu'à minuit. Elles ne se cumulent pas avec les codes promo."],
  ]],
  remboursement: ['Politique de remboursement', [
    ['Avant livraison', 'Tant que ta commande n\'est pas livrée, tu peux demander son annulation. Une commande non payée peut être annulée directement depuis ta page de commande.'],
    ['Après livraison', "Un code ou une recharge déjà livré n'est ni repris ni échangé, sauf si le code est invalide ou si la recharge n'a pas été créditée. Dans ce cas, contacte l'assistance avec ton numéro de commande : nous remplaçons le produit ou nous te remboursons."],
    ['Délai', 'Écris-nous le plus tôt possible après la livraison pour que nous puissions vérifier avec le fournisseur.'],
  ]],
  confidentialite: ['Politique de confidentialité', [
    ['Données collectées', "Adresse e-mail, pseudo, historique de commandes et messages envoyés à l'assistance. Nous ne stockons jamais ton code PIN Mobile Money ni de données de carte bancaire."],
    ['Utilisation', "Ces données servent à traiter tes commandes, te prévenir de leur avancement, te répondre et, uniquement si tu l'as accepté, t'envoyer nos promotions. Tu peux te désabonner des promotions à tout moment depuis ton profil ou le lien présent dans chaque e-mail."],
    ['Paiement', 'Les paiements Mobile Money sont traités par un prestataire de paiement. Nous recevons uniquement la confirmation du paiement.'],
    ['Tes droits', "Pour consulter, corriger ou faire supprimer tes données, écris-nous via l'assistance."],
  ]],
  contact: ['Contact', [
    ['Assistance', "Utilise le bouton « Assistance » en bas à droite de l'écran : tu peux écrire et envoyer des images, et retrouver tes conversations."],
    ['WhatsApp', "Notre numéro WhatsApp est communiqué dans le détail de ta commande dès que ton achat est confirmé."],
  ]],
};
function legalPage(ctx) {
  const [title, sections] = LEGAL[ctx.m[1]];
  clear(app);
  app.append(h('div', { class: 'wrap page' }, h('div', { class: 'panel legal' }, h('h1', { text: title }), sections.map(([t, p]) => [h('h2', { text: t }), h('p', { text: p })]))));
}

// ====================================================================
// Assistance (chat intégré)
// ====================================================================
const chat = { panel: null, after: 0, timer: null, image: '', body: null, led: null, ledText: null, busy: false };
let unreadTimer = null;

function startUnreadPoll() {
  stopUnreadPoll();
  if (!S.me) return;
  const tick = async () => {
    if (!S.me || chat.panel || document.hidden) return;
    try {
      const d = await GET('/support/non-lus');
      let dot = fab.querySelector('.dot');
      if (d.nonLus) {
        if (!dot) fab.append((dot = h('span', { class: 'dot' })));
        dot.textContent = String(d.nonLus);
      } else dot?.remove();
    } catch { /* silencieux */ }
  };
  tick();
  unreadTimer = setInterval(tick, 25000);
}
function stopUnreadPoll() {
  clearInterval(unreadTimer);
  fab?.querySelector('.dot')?.remove();
}

function bubble(m) {
  const b = h('div', { class: `bub ${m.de}` });
  if (m.de === 'equipe') b.append(h('div', { class: 'who', text: m.auteur || 'Assistance' }));
  if (m.texte) b.append(m.texte);
  if (m.image) b.append(h('img', { src: m.image, alt: 'Image envoyée', loading: 'lazy', onclick: () => lightbox(m.image) }));
  if (m.de !== 'systeme') b.append(h('small', { text: dt(m.at) }));
  return b;
}

function openChat() {
  if (chat.panel) return chat.panel.querySelector('textarea')?.focus();
  closeMenus();
  fab.hidden = true;
  const led = h('span', { class: 'led' });
  const ledText = h('span', { text: '' });
  const body = h('div', { class: 'chat-body', 'aria-live': 'polite' });
  chat.body = body;
  chat.led = led;
  chat.ledText = ledText;
  chat.after = 0;
  chat.image = '';
  const panel = h('section', { class: 'chat', role: 'dialog', 'aria-label': 'Assistance WinnerStore' },
    h('div', { class: 'chat-head' }, h('div', {}, h('h3', { text: 'Assistance WinnerStore' }), h('small', {}, led, ledText)), h('button', { class: 'x', type: 'button', 'aria-label': 'Fermer', text: '×', onclick: closeChat })), body);
  chat.panel = panel;
  document.body.append(panel);

  if (!S.me) {
    body.append(h('div', { class: 'chat-empty' }, h('p', { text: "Connecte-toi pour discuter avec notre équipe et retrouver tes conversations." }), h('a', { class: 'btn', href: '#/connexion', onclick: closeChat, text: 'Se connecter' })));
    ledText.textContent = 'Connexion requise';
    return;
  }
  const pending = h('div', { class: 'chat-pending', hidden: true });
  const ta = h('textarea', { rows: '1', maxlength: '1500', placeholder: 'Écris ton message...', 'aria-label': 'Message' });
  const send = h('button', { class: 'send', type: 'button', 'aria-label': 'Envoyer' }, icon('send'));
  const attach = h('button', { class: 'icon', type: 'button', 'aria-label': 'Joindre une image', title: 'Joindre une image' }, icon('clip'));
  const foot = h('div', { class: 'chat-foot' }, attach, ta, send);
  panel.append(pending, foot);

  const showPending = () => {
    clear(pending);
    pending.hidden = !chat.image;
    if (chat.image) pending.append(h('span', { text: 'Image jointe' }), h('button', { class: 'btn ghost small', type: 'button', text: 'Retirer', onclick: () => { chat.image = ''; showPending(); } }));
  };
  attach.addEventListener('click', async () => {
    try {
      const data = await pickImage();
      if (!data) return;
      attach.disabled = true;
      const r = await POST('/support/image', { data });
      chat.image = r.url;
      showPending();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      attach.disabled = false;
    }
  });
  const doSend = async () => {
    const texte = ta.value.trim();
    if ((!texte && !chat.image) || chat.busy) return;
    chat.busy = true;
    send.disabled = true;
    try {
      await POST('/support/messages', { texte, image: chat.image || undefined, commandeRef: S.orderRef || undefined });
      ta.value = '';
      chat.image = '';
      showPending();
      await pollChat();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      chat.busy = false;
      send.disabled = false;
      ta.focus();
    }
  };
  send.addEventListener('click', doSend);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      doSend();
    }
  });
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 110)}px`; });

  pollChat(true);
  chat.timer = setInterval(() => pollChat(), 4000);
  ta.focus();
}

async function pollChat(first = false) {
  if (!chat.panel || !S.me) return;
  try {
    const d = await GET(`/support/etat?apres=${chat.after}`);
    if (!chat.panel) return;
    chat.led.classList.toggle('on', d.disponible);
    chat.ledText.textContent = d.disponible ? 'Équipe en ligne' : 'Équipe hors ligne, nous te répondons dès que possible';
    const msgs = d.conversation?.messages || [];
    if (first) clear(chat.body);
    if (first && !msgs.length) {
      chat.body.append(h('div', { class: 'chat-empty', text: 'Bonjour ! Pose ta question ici : suivi de commande, paiement, recharge... Tu peux aussi joindre une image.' }));
    }
    if (msgs.length) {
      chat.body.querySelector('.chat-empty')?.remove();
      const stick = chat.body.scrollHeight - chat.body.scrollTop - chat.body.clientHeight < 80 || first;
      for (const m of msgs) {
        chat.body.append(bubble(m));
        chat.after = Math.max(chat.after, m.id);
      }
      if (stick) chat.body.scrollTop = chat.body.scrollHeight;
    }
  } catch (e) {
    if (e.status === 401) closeChat();
  }
}

function closeChat() {
  clearInterval(chat.timer);
  chat.panel?.remove();
  chat.panel = null;
  if (fab) fab.hidden = false;
  startUnreadPoll();
}

// ====================================================================
// Routeur
// ====================================================================
const routes = [
  [/^\/?$/, home],
  [/^\/catalogue$/, catalogue],
  [/^\/produit\/([\w-]+)$/, productPage],
  [/^\/connexion$/, loginPage],
  [/^\/inscription$/, signupPage],
  [/^\/mot-de-passe-oublie$/, forgotPage],
  [/^\/reinitialiser\/([\w-]+)$/, resetPage],
  [/^\/compte$/, accountPage],
  [/^\/commandes$/, ordersPage],
  [/^\/commande\/(WS-[A-Z0-9]{4,10})$/, orderPage],
  [/^\/favoris$/, favPage],
  [/^\/page\/(cgv|remboursement|confidentialite|contact)$/, legalPage],
  [/^\/assistance$/, () => { openChat(); history.replaceState(null, '', '#/'); route(); }],
];

async function route() {
  const id = ++routeId;
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  closeMenus();
  if (!/^\/commande\//.test(path)) S.orderRef = '';
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (!m) continue;
    try {
      await fn({ m, query, id });
    } catch (e) {
      if (id !== routeId) return;
      if (e.status === 401) { S.me = null; renderActions(); return needLogin(); }
      clear(app);
      app.append(h('div', { class: 'wrap page empty-state' }, h('p', { text: e.message }), h('a', { class: 'btn', href: '#/', text: "Retour à l'accueil" })));
    }
    if (id === routeId) {
      if (path !== '/') window.scrollTo({ top: 0 });
      document.title = 'WinnerStore - Recharges et produits gaming';
    }
    return;
  }
  clear(app);
  app.append(h('div', { class: 'wrap page empty-state' }, h('h1', { text: 'Page introuvable' }), h('a', { class: 'btn', href: '#/', text: "Retour à l'accueil" })));
}
window.addEventListener('hashchange', route);

// ====================================================================
// Démarrage
// ====================================================================
async function boot() {
  const intro = shouldPlayIntro() ? playIntro() : Promise.resolve();
  try {
    const [cfg, , accueil] = await Promise.all([GET('/shop/config'), refreshMe(), GET('/shop/accueil')]);
    S.cfg = cfg;
    S.cats = accueil.categories;
  } catch (e) {
    await intro;
    clear(root);
    root.append(h('div', { class: 'wrap page empty-state' }, h('h1', { text: 'WinnerStore' }), h('p', { text: e.message || 'Le site est momentanément indisponible.' }), h('button', { class: 'btn', type: 'button', text: 'Réessayer', onclick: () => location.reload() })));
    return;
  }
  buildShell();
  startUnreadPoll();
  await route();
  await intro;
}
boot();
