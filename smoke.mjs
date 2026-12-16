// Test de bout en bout : démarre un serveur isolé (base temporaire) et vérifie les parcours principaux.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = mkdtempSync(path.join(tmpdir(), 'ws-test-'));
const port = 3300 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${port}`;
const WA = '242064039274';
const OWNER = { email: 'patron@example.com', password: 'Patron-Secret-123' };

let logs = '';
const child = spawn('node', ['--disable-warning=ExperimentalWarning', 'server.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SEED_DEMO: '1', OWNER_EMAIL: OWNER.email, OWNER_PASSWORD: OWNER.password, OWNER_WHATSAPP: WA, BASE_URL: BASE, NODE_ENV: 'test' },
});
child.stdout.on('data', (d) => (logs += d));
child.stderr.on('data', (d) => (logs += d));

let passed = 0;
let failed = 0;
function ok(cond, name, extra = '') {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name} ${extra}`);
  }
}

function client() {
  const jar = {};
  const call = async (method, url, body, headers = {}) => {
    const h = { 'X-Requested-With': 'winnerstore', ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) h.Cookie = cookie;
    const res = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() || []) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const v = pair.slice(i + 1);
      if (!v) delete jar[pair.slice(0, i)];
      else jar[pair.slice(0, i)] = v;
    }
    let json = null;
    const text = await res.text();
    try {
      json = JSON.parse(text);
    } catch {
      /* pas du JSON */
    }
    return { status: res.status, json, text, headers: res.headers };
  };
  return { jar, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), patch: (u, b = {}) => call('PATCH', u, b), del: (u) => call('DELETE', u), raw: call };
}

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/sante`);
      if (r.ok) return;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Le serveur n'a pas démarré :\n${logs}`);
}

// PNG 1x1 valide
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

try {
  await waitReady();
  const anon = client();
  const alice = client();
  const boss = client();

  // ---- Boutique publique ----
  let r = await anon.get('/api/shop/accueil');
  ok(r.status === 200 && r.json.offres.length === 3, 'accueil : 3 offres du jour', r.text.slice(0, 120));
  ok(!/"cout"|"marge|beneficeUnit/.test(r.text), 'aucun coût ni marge exposé aux clients');
  ok(!r.text.includes(WA), 'le numéro WhatsApp n\'apparaît pas sur l\'accueil');
  const cfg = await anon.get('/api/shop/config');
  ok(!cfg.text.includes(WA) && !cfg.text.includes('064039274'), 'le numéro WhatsApp n\'est pas dans la config publique');
  const roblox = r.json.offres.find((p) => p.categorie === 'Roblox');
  ok(roblox.prixNormal === 3550 && roblox.prix === 3025, 'prix : 4,5 EUR x 655,957 x 1,20 arrondi = 3550 ; offre -15 % = 3025', `${roblox.prixNormal}/${roblox.prix}`);

  // ---- Sécurité de base ----
  r = await anon.raw('POST', '/api/auth/connexion', { email: 'a@b.cc', password: 'x' }, { 'X-Requested-With': '' });
  ok(r.status === 403, 'CSRF : requête sans en-tête refusée', r.status);
  r = await anon.raw('POST', '/api/auth/connexion', { email: 'a@b.cc', password: 'x' }, { Origin: 'https://evil.example' });
  ok(r.status === 403, 'CSRF : origine étrangère refusée', r.status);
  r = await anon.get('/api/staff/apercu');
  ok(r.status === 401 || r.status === 403, 'le tableau de bord est fermé aux anonymes');

  // ---- Comptes ----
  r = await alice.post('/api/auth/inscription', { email: 'alice@example.com', password: 'court', pseudo: 'Alice' });
  ok(r.status === 400, 'mot de passe trop court refusé');
  r = await alice.post('/api/auth/inscription', { email: 'alice@example.com', password: 'MotDePasse-1', pseudo: 'Alice', newsletter: true });
  ok(r.status === 201 && r.json.utilisateur.role === 'client', 'inscription');
  ok(!r.text.includes('pass_hash') && !r.text.includes('scrypt'), 'la réponse ne contient aucun hash');
  r = await client().post('/api/auth/inscription', { email: 'ALICE@example.com', password: 'MotDePasse-1', pseudo: 'Alice2' });
  ok(r.status === 400, 'e-mail déjà utilisé (insensible à la casse)');
  r = await client().post('/api/auth/connexion', { email: 'alice@example.com', password: 'mauvais' });
  ok(r.status === 401, 'mauvais mot de passe refusé');
  r = await alice.get('/api/moi');
  ok(r.json.utilisateur?.pseudo === 'Alice', 'session par cookie');
  r = await alice.patch('/api/moi', { pseudo: 'Alice G', avatar: 'or' });
  ok(r.json.utilisateur.pseudo === 'Alice G' && r.json.utilisateur.avatar === 'or', 'profil : pseudo et avatar');
  r = await alice.patch('/api/moi', { avatar: '<script>' });
  ok(r.status === 400, 'avatar hors liste refusé');
  r = await alice.get('/api/staff/commandes');
  ok(r.status === 403, 'un client ne peut pas ouvrir le tableau de bord');

  // ---- Commande avec offre du jour, stock et codes promo ----
  const recharge = r0(await anon.get('/api/shop/produits?categorie=PUBG%20Mobile')).produits;
  function r0(x) {
    return x.json;
  }
  const uc325 = recharge.find((p) => p.nom.includes('325'));
  const uc660 = recharge.find((p) => p.nom.includes('660'));
  const uc60 = recharge.find((p) => p.nom.includes('60 UC'));
  r = await anon.post('/api/commandes', { productId: uc325.id, qty: 1 });
  ok(r.status === 401, 'commander demande un compte');
  r = await alice.post('/api/commandes', { productId: uc325.id, qty: 1 });
  ok(r.status === 400, 'ID joueur obligatoire pour une recharge directe', r.text);
  r = await alice.post('/api/commandes', { productId: uc325.id, qty: 1, idJoueur: '5123456789' });
  ok(r.status === 201 && r.json.commande.statut === 'en_attente', 'commande créée');
  const order1 = r.json.commande;
  ok(order1.total === uc325.prix && order1.manuel?.reference === order1.ref, 'prix de l\'offre appliqué, instructions de paiement manuel');
  ok(order1.whatsapp === null, 'WhatsApp masqué avant paiement');
  ok(!r.text.includes(WA), 'le numéro n\'est pas dans la réponse avant paiement');
  r = await anon.get('/api/shop/accueil');
  ok(r.json.offres.find((p) => p.id === uc325.id).offre.restant === 9, 'stock de l\'offre réservé (10 → 9)');
  r = await alice.post('/api/commandes', { productId: uc325.id, qty: 10, idJoueur: '5123456789' });
  ok(r.status === 400 && /reste/.test(r.json.erreur), 'quantité supérieure au restant de l\'offre refusée', r.text);
  r = await alice.post('/api/commandes', { productId: uc325.id, qty: 1, idJoueur: '5123456789', codePromo: 'BIENVENUE10' });
  ok(r.status === 400, 'code promo non cumulable avec une offre du jour', r.text);
  r = await alice.post('/api/shop-inconnu', {});
  ok(r.status === 404, 'route inconnue : 404 JSON');
  r = await anon.post('/api/shop/promo/verifier', { productId: uc660.id, qty: 2, code: 'bienvenue10' });
  ok(r.status === 200 && r.json.remise === Math.floor((uc660.prix * 2) / 10), 'aperçu du code promo (insensible à la casse)', r.text);
  r = await anon.post('/api/shop/promo/verifier', { productId: uc660.id, qty: 1, code: 'FAUX' });
  ok(r.status === 400, 'code promo invalide');
  r = await alice.post('/api/commandes', { productId: uc660.id, qty: 2, idJoueur: 'abc123', codePromo: 'BIENVENUE10' });
  ok(r.status === 201 && r.json.commande.remise > 0 && r.json.commande.total === uc660.prix * 2 - r.json.commande.remise, 'commande avec code promo');
  const order2 = r.json.commande;
  r = await alice.post('/api/commandes', { productId: uc60.id, qty: 1, idJoueur: 'abc123', prixUnit: 1 });
  ok(r.status === 201 && r.json.commande.prixUnit === uc60.prix, 'le prix vient toujours du serveur');

  // Annulation par le client : le stock de l'offre est rendu
  r = await alice.post(`/api/commandes/${order1.ref}/annuler`);
  ok(r.status === 200 && r.json.commande.statut === 'annule', 'annulation d\'une commande en attente');
  r = await anon.get('/api/shop/accueil');
  ok(r.json.offres.find((p) => p.id === uc325.id).offre.restant === 10, 'stock de l\'offre rendu après annulation');
  r = await alice.post(`/api/commandes/${order1.ref}/annuler`);
  ok(r.status === 400, 'on ne peut pas annuler deux fois');

  // Une autre personne ne voit pas la commande
  const bob = client();
  await bob.post('/api/auth/inscription', { email: 'bob@example.com', password: 'MotDePasse-2', pseudo: 'Bobby' });
  r = await bob.get(`/api/commandes/${order2.ref}`);
  ok(r.status === 404, 'commande d\'un autre client introuvable');

  // ---- Propriétaire : paiement, livraison, WhatsApp après achat ----
  r = await boss.post('/api/auth/connexion', OWNER);
  ok(r.status === 200 && r.json.utilisateur.role === 'owner', 'connexion propriétaire');
  r = await boss.get('/api/staff/commandes?statut=en_attente');
  ok(r.json.commandes.some((c) => c.ref === order2.ref), 'la commande apparaît dans le tableau de bord');
  r = await boss.post(`/api/commandes/${order2.ref}/annuler`);
  ok(r.status === 404, 'le propriétaire n\'annule pas via l\'espace client');
  r = await boss.post(`/api/staff/commandes/${order2.ref}/statut`, { statut: 'livre', livraisonInfo: 'CODE-123' });
  ok(r.status === 400, 'impossible de livrer une commande non payée');
  r = await boss.post(`/api/staff/commandes/${order2.ref}/confirmer-paiement`);
  ok(r.status === 200 && r.json.commande.statut === 'paye', 'confirmation manuelle du paiement');
  ok(r.json.commande.coutUnit > 0 && typeof r.json.commande.benefice === 'number', 'le propriétaire voit coût et bénéfice');
  r = await alice.get(`/api/commandes/${order2.ref}`);
  ok(r.json.commande.whatsapp?.lien === `https://wa.me/${WA}` && r.json.commande.whatsapp.numero === `+${WA}`, 'WhatsApp révélé après un achat réussi');
  ok(!('coutUnit' in r.json.commande), 'le client ne voit jamais le coût');
  r = await boss.post(`/api/staff/commandes/${order2.ref}/statut`, { statut: 'livre' });
  ok(r.status === 400, 'livraison sans détails refusée');
  r = await boss.post(`/api/staff/commandes/${order2.ref}/statut`, { statut: 'livre', livraisonInfo: 'Recharge effectuée sur le compte 5123456789' });
  ok(r.status === 200 && r.json.commande.statut === 'livre', 'livraison enregistrée');
  r = await alice.get(`/api/commandes/${order2.ref}`);
  ok(r.json.commande.livraisonInfo.includes('Recharge effectuée') && r.json.commande.evenements.length >= 3, 'le client voit la livraison et l\'historique');
  r = await alice.get('/api/moi/notifications');
  ok(r.json.notifications.some((n) => /livr/i.test(n.titre)), 'notification dans le site après livraison');

  // ---- Rapports ----
  r = await boss.get('/api/staff/rapports');
  ok(r.status === 200 && r.json.totaux.commandes === 1 && r.json.totaux.ca === order2.total, 'rapport : une vente, chiffre d\'affaires exact', JSON.stringify(r.json.totaux));
  ok(r.json.totaux.benefice === r.json.totaux.ca - r.json.totaux.cout && r.json.totaux.benefice > 0, 'rapport : bénéfice = ventes - coûts');

  // ---- Support chat ----
  r = await alice.post('/api/support/image', { data: Buffer.from('ceci n\'est pas une image').toString('base64') });
  ok(r.status === 400, 'un fichier qui n\'est pas une image est refusé');
  r = await alice.post('/api/support/image', { data: PNG });
  ok(r.status === 201 && /^\/uploads\/chat-/.test(r.json.url), 'image du chat envoyée');
  const imgUrl = r.json.url;
  r = await anon.raw('GET', imgUrl);
  ok(r.status === 200 && r.headers.get('content-type')?.includes('image/png'), 'image servie avec le bon type');
  r = await alice.post('/api/support/messages', { texte: 'Bonjour, ma commande ?', image: imgUrl, commandeRef: order2.ref });
  ok(r.status === 201, 'message envoyé à l\'assistance');
  r = await alice.post('/api/support/messages', { texte: 'x', image: '/uploads/../../etc/passwd' });
  ok(r.status === 400, 'chemin d\'image piégé refusé');
  r = await alice.get('/api/support/etat');
  ok(r.json.conversation.messages.length === 2 && r.json.conversation.messages[0].image === imgUrl && r.json.conversation.messages[1].de === 'systeme', 'le client voit son historique et le message automatique', JSON.stringify(r.json.conversation.messages.map((m) => m.de)));
  ok(r.json.disponible === false, 'agents indisponibles tant que personne n\'est dans la boîte de réception');
  r = await boss.get('/api/staff/support/conversations');
  ok(r.json.conversations.length === 1 && r.json.conversations[0].nonLus === 1, 'boîte de réception de l\'équipe', JSON.stringify(r.json.conversations[0]));
  const convId = r.json.conversations[0].id;
  r = await boss.get(`/api/staff/support/conversations/${convId}`);
  ok(r.json.client.email === 'alice@example.com' && r.json.client.commandes.length >= 2 && !('coutUnit' in r.json.client.commandes[0]), 'fiche client et commandes pour le support, sans coûts');
  r = await boss.post(`/api/staff/support/conversations/${convId}/messages`, { texte: 'Ta commande est livrée !' });
  ok(r.status === 201, 'réponse de l\'équipe');
  r = await boss.post(`/api/staff/support/conversations/${convId}/attribuer`, { agentId: 'moi' });
  ok(r.status === 200, 'attribution de la conversation');
  r = await alice.get('/api/support/etat');
  ok(r.json.disponible === true && r.json.conversation.messages.at(-1).texte === 'Ta commande est livrée !', 'le client reçoit la réponse et voit les agents en ligne');
  r = await boss.post(`/api/staff/support/conversations/${convId}/statut`, { statut: 'fermee' });
  ok(r.status === 200, 'conversation clôturée');
  r = await alice.get('/api/support/etat');
  ok(r.json.conversation === null, 'plus de conversation ouverte après clôture');

  // ---- Équipe et permissions ----
  r = await boss.post('/api/owner/equipe', { email: 'admin@example.com', pseudo: 'Adminou', role: 'admin', permissions: ['commandes', 'promos'] });
  ok(r.status === 201 && /#\/reinitialiser\//.test(r.json.lienInvitation), 'invitation d\'un administrateur');
  const tokenAdmin = r.json.lienInvitation.split('/').pop();
  r = await boss.post('/api/owner/equipe', { email: 'aide@example.com', pseudo: 'Aidant', role: 'support' });
  const tokenSupport = r.json.lienInvitation.split('/').pop();
  const admin = client();
  const aide = client();
  r = await admin.post('/api/auth/reinitialiser', { token: tokenAdmin, password: 'AdminPass-123' });
  ok(r.status === 200, 'l\'administrateur choisit son mot de passe via le lien');
  r = await admin.post('/api/auth/reinitialiser', { token: tokenAdmin, password: 'AutreChose-123' });
  ok(r.status === 400, 'le lien ne marche qu\'une fois');
  await aide.post('/api/auth/reinitialiser', { token: tokenSupport, password: 'AidePass-1234' });
  r = await admin.post('/api/auth/connexion', { email: 'admin@example.com', password: 'AdminPass-123' });
  ok(r.status === 200 && r.json.utilisateur.role === 'admin', 'connexion administrateur');
  r = await admin.get('/api/staff/commandes');
  ok(r.status === 200, 'admin : commandes autorisées');
  r = await admin.get('/api/staff/produits');
  ok(r.status === 403, 'admin sans permission catalogue : refusé');
  r = await admin.get('/api/staff/rapports');
  ok(r.status === 403, 'admin sans permission rapports : refusé');
  r = await admin.get('/api/owner/equipe');
  ok(r.status === 403, 'un administrateur n\'accède pas aux réglages du propriétaire');
  r = await admin.get('/api/staff/offres');
  ok(r.status === 200 && r.json.offres.every((o) => !('sousLeCout' in o)), 'admin sans "coûts" ne voit pas les alertes de marge');
  r = await admin.get('/api/staff/produits-publies');
  ok(r.status === 200 && r.json.produits.length > 0 && r.json.produits.every((p) => !('cout' in p) && !('coutEur' in p)), 'admin promos : liste des produits publiés sans coût');
  r = await aide.post('/api/auth/connexion', { email: 'aide@example.com', password: 'AidePass-1234' });
  r = await aide.get('/api/staff/support/conversations?filtre=fermees');
  ok(r.status === 200 && r.json.conversations.length === 1, 'assistant support : accès à la boîte de réception');
  r = await aide.get('/api/staff/commandes');
  ok(r.status === 403, 'assistant support : aucun accès aux commandes');
  r = await aide.post(`/api/staff/commandes/${order2.ref}/statut`, { statut: 'rembourse' });
  ok(r.status === 403, 'assistant support : ne peut pas modifier une commande');
  r = await aide.get('/api/staff/produits-publies');
  ok(r.status === 403, 'assistant support : pas de liste produits');
  r = await aide.get('/api/staff/codes');
  ok(r.status === 403, 'assistant support : aucun accès aux codes promo');
  r = await aide.get('/api/staff/produits');
  ok(r.status === 403, 'assistant support : aucun accès au catalogue');

  // ---- Catalogue : coûts masqués et publication contrôlée ----
  r = await boss.get('/api/staff/produits');
  ok(r.json.produits.every((p) => 'cout' in p && 'beneficeUnit' in p), 'propriétaire : coûts et bénéfices visibles');
  r = await boss.post('/api/staff/produits', { nom: '1000 Robux', categorie: 'Roblox', statut: 'publie' });
  ok(r.status === 400 && /coût/.test(r.json.erreur), 'impossible de publier un produit sans coût', r.text);
  r = await boss.post('/api/staff/produits', { nom: '2 400 Robux', categorie: 'Roblox', cout: 20, devise: 'EUR', statut: 'publie', stock: 1 });
  ok(r.status === 201 && r.json.produit.prix === 15750, 'nouveau produit : 20 EUR → 13 119,14 x 1,2 = 15 742,97 arrondi à 15 750', String(r.json.produit?.prix));
  const nouveau = r.json.produit;
  r = await boss.post('/api/staff/produits', { nom: 'Piégé', categorie: 'Roblox', image: 'javascript:alert(1)' });
  ok(r.status === 400, 'image avec protocole dangereux refusée');
  r = await alice.post('/api/commandes', { productId: nouveau.id, qty: 2 });
  ok(r.status === 400 && /reste/.test(r.json.erreur), 'stock insuffisant refusé');
  r = await alice.post('/api/commandes', { productId: nouveau.id, qty: 1 });
  ok(r.status === 201, 'dernier exemplaire commandé');
  r = await bob.post('/api/commandes', { productId: nouveau.id, qty: 1 });
  ok(r.status === 400 && /épuisé/.test(r.json.erreur), 'produit épuisé');
  r = await anon.get('/api/shop/produits?q=2%20400');
  ok(r.json.produits[0]?.disponible === false, 'produit épuisé présenté comme indisponible');

  // ---- Offres et codes ----
  r = await boss.post('/api/staff/offres', { productId: nouveau.id, jour: new Date(Date.now() + 3600e3).toISOString().slice(0, 10), reduction: 95, quantite: 3 });
  ok(r.status === 400, 'réduction de 95 % refusée');
  r = await boss.post('/api/staff/codes', { code: 'noel25', type: 'pct', valeur: 25, maxUsages: 1, minCommande: 0 });
  ok(r.status === 201 && r.json.code.code === 'NOEL25', 'création d\'un code promo');
  r = await boss.post('/api/staff/codes', { code: 'NOEL25', type: 'pct', valeur: 25 });
  ok(r.status === 400, 'code en double refusé');
  r = await alice.post('/api/commandes', { productId: uc660.id, qty: 1, idJoueur: 'zzz111', codePromo: 'NOEL25' });
  ok(r.status === 201, 'code NOEL25 utilisé');
  r = await bob.post('/api/commandes', { productId: uc660.id, qty: 1, idJoueur: 'zzz111', codePromo: 'NOEL25' });
  ok(r.status === 400 && /disponible/.test(r.json.erreur), 'code épuisé après le nombre maximal d\'utilisations');

  // ---- Mot de passe oublié ----
  r = await client().post('/api/auth/mot-de-passe-oublie', { email: 'inconnu@example.com' });
  ok(r.status === 200, 'même réponse pour un e-mail inconnu');
  r = await client().post('/api/auth/mot-de-passe-oublie', { email: 'bob@example.com' });
  const m = logs.match(/lien de réinitialisation : \S+\/#\/reinitialiser\/(\S+)/g)?.pop()?.split('/').pop();
  ok(r.status === 200, 'demande de réinitialisation');
  if (m) {
    r = await client().post('/api/auth/reinitialiser', { token: m, password: 'NouveauMdp-9' });
    ok(r.status === 200, 'nouveau mot de passe');
    r = await bob.get('/api/moi');
    ok(r.json.utilisateur === null, 'les anciennes sessions sont fermées après réinitialisation');
    r = await client().post('/api/auth/connexion', { email: 'bob@example.com', password: 'NouveauMdp-9' });
    ok(r.status === 200, 'connexion avec le nouveau mot de passe');
  }

  // ---- Campagnes e-mail ----
  r = await boss.post('/api/staff/campagnes', { sujet: 'Promo de Noël', corps: 'Profite de -20 % sur les recharges ce week-end.' });
  ok(r.status === 400, 'envoi aux abonnés refusé sans confirmation');
  r = await boss.post('/api/staff/campagnes', { sujet: 'Promo de Noël', corps: 'Profite de -20 % sur les recharges ce week-end.', test: true });
  ok(r.status === 200 && r.json.test, 'e-mail de test');
  r = await boss.post('/api/staff/campagnes', { sujet: 'Promo de Noël', corps: 'Profite de -20 % sur les recharges ce week-end.', confirmer: true });
  ok(r.status === 200 && r.json.destinataires === 1, 'campagne envoyée aux abonnés uniquement (opt-in)', r.text);

  // ---- Suspension ----
  r = await boss.get('/api/staff/clients?q=alice');
  const aliceId = r.json.clients[0].id;
  r = await boss.post(`/api/staff/clients/${aliceId}/suspendre`, { suspendu: true });
  ok(r.status === 200, 'suspension d\'un client');
  r = await alice.get('/api/moi');
  ok(r.json.utilisateur === null, 'le client suspendu est déconnecté');
  r = await client().post('/api/auth/connexion', { email: 'alice@example.com', password: 'MotDePasse-1' });
  ok(r.status === 403, 'le client suspendu ne peut plus se connecter');

  // ---- Divers ----
  r = await boss.get('/api/owner/journal');
  ok(r.json.journal.length > 5, 'journal des actions sensibles');
  r = await boss.raw('GET', '/api/owner/sauvegarde');
  ok(r.status === 200 && r.text.startsWith('SQLite format 3'), 'sauvegarde de la base téléchargeable');
  r = await anon.raw('GET', '/retour?ref=WS-ABC234');
  ok(r.status === 302 && r.headers.get('location') === '/#/commande/WS-ABC234', 'retour de paiement vers la commande');
  r = await anon.raw('GET', '/retour?ref=//evil.com');
  ok(r.headers.get('location') === '/', 'redirection ouverte impossible');
  r = await anon.raw('GET', '/uploads/..%2F..%2Fpackage.json');
  ok(r.status === 404, 'pas de traversée de dossier sur /uploads');
  r = await boss.post('/api/owner/reglages'.replace('reglages', 'reglages'), {});
  ok(r.status === 404, 'méthode inconnue : 404');
  r = await boss.put('/api/owner/reglages', { boutique_ouverte: false });
  ok(r.status === 200 && r.json.reglages.boutique_ouverte === false, 'fermeture de la boutique');
  const carol = client();
  await carol.post('/api/auth/inscription', { email: 'carol@example.com', password: 'MotDePasse-3', pseudo: 'Carol' });
  r = await carol.post('/api/commandes', { productId: uc60.id, qty: 1, idJoueur: 'abc123' });
  ok(r.status === 503, 'boutique fermée : commande refusée');

  // ----- Sauvegarde complète puis restauration -----
  r = await boss.raw('GET', '/api/owner/sauvegarde-complete');
  ok(r.status === 200 && r.headers.get('content-disposition').includes('.wsb'), 'sauvegarde complète (.wsb) téléchargeable');
  const bundleRes = await fetch(BASE + '/api/owner/sauvegarde-complete', { headers: { 'X-Requested-With': 'winnerstore', Cookie: Object.entries(boss.jar || {}).map(([k, v]) => `${k}=${v}`).join('; ') } });
  const bundle = Buffer.from(await bundleRes.arrayBuffer());
  r = await boss.put('/api/owner/reglages', { boutique_ouverte: true });
  ok(r.status === 200 && r.json.reglages.boutique_ouverte === true, 'boutique rouverte avant restauration');
  const cookieOf = () => Object.entries(boss.jar || {}).map(([k, v]) => `${k}=${v}`).join('; ');
  const restore = (body, pwd) => fetch(BASE + '/api/owner/restauration', { method: 'POST', headers: { 'X-Requested-With': 'winnerstore', 'X-Confirm-Password': pwd, 'Content-Type': 'application/octet-stream', Cookie: cookieOf() }, body });
  let rr = await restore(bundle, 'mauvais');
  ok(rr.status === 403, 'restauration : mot de passe obligatoire');
  rr = await restore(Buffer.from('ceci nest pas une sauvegarde'.repeat(10)), OWNER.password);
  ok(rr.status === 400, 'restauration : fichier invalide refusé');
  rr = await fetch(BASE + '/api/owner/restauration', { method: 'POST', headers: { 'X-Requested-With': 'winnerstore', 'Content-Type': 'application/octet-stream' }, body: bundle });
  ok(rr.status === 401 || rr.status === 403, 'restauration : réservée au propriétaire connecté');
  rr = await restore(bundle, OWNER.password);
  ok(rr.status === 200, 'restauration acceptée');
  await new Promise((res) => child.once('exit', res));
  // Redémarrage sur le même dossier de données : la base de la sauvegarde doit être en place
  const child2 = spawn('node', ['--disable-warning=ExperimentalWarning', 'server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, OWNER_EMAIL: OWNER.email, OWNER_PASSWORD: OWNER.password, OWNER_WHATSAPP: WA, BASE_URL: BASE, NODE_ENV: 'test' },
  });
  child2.stdout.on('data', (d) => (logs += d));
  child2.stderr.on('data', (d) => (logs += d));
  try {
    await waitReady();
    const boss2 = client();
    r = await boss2.post('/api/auth/connexion', OWNER);
    ok(r.status === 200, 'connexion après restauration');
    r = await boss2.get('/api/owner/reglages');
    ok(r.status === 200 && r.json.reglages.boutique_ouverte === false, 'restauration : les données de la sauvegarde sont revenues');
    r = await boss2.get('/api/staff/commandes');
    ok(r.status === 200 && r.json.commandes.length >= 2, 'restauration : commandes retrouvées');
  } finally {
    child2.kill();
  }
} catch (e) {
  failed++;
  console.log('Erreur dans le test :', e);
} finally {
  child.kill();
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
if (failed) {
  console.log('\n--- logs du serveur ---\n' + logs.slice(-1500));
  process.exit(1);
}
