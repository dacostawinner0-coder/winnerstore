import { config } from './config.js';
import { get, run } from './db.js';
import { nowIso, slugify, today } from './util.js';

// Catalogue de départ : ce sont des BROUILLONS à vérifier. Les références, prix et disponibilités
// doivent être relevés directement chez le fournisseur avant publication (cahier des charges, §5).
// Avec SEED_DEMO=1 (tests uniquement), des coûts d'exemple sont ajoutés et les produits sont publiés.
const ITEMS = [
  // famille, catégorie, nom, demande ID, libellé ID, coût démo (EUR), populaire, stock démo
  ['Recharges', 'Roblox', '400 Robux', 0, '', 4.5, 1, null],
  ['Recharges', 'Roblox', '800 Robux', 0, '', 9, 0, null],
  ['Recharges', 'Roblox', '1 700 Robux', 0, '', 18.5, 0, 20],
  ['Recharges', 'PUBG Mobile', '60 UC', 1, 'ID joueur PUBG Mobile', 0.99, 1, null],
  ['Recharges', 'PUBG Mobile', '325 UC', 1, 'ID joueur PUBG Mobile', 4.9, 1, null],
  ['Recharges', 'PUBG Mobile', '660 UC', 1, 'ID joueur PUBG Mobile', 9.8, 1, 12],
  ['Recharges', 'Call of Duty Mobile', '80 CP', 1, 'ID joueur Call of Duty Mobile', 0.99, 0, null],
  ['Recharges', 'Call of Duty Mobile', '400 CP', 1, 'ID joueur Call of Duty Mobile', 4.9, 1, null],
  ['Recharges', 'Call of Duty Mobile', '800 CP', 1, 'ID joueur Call of Duty Mobile', 9.8, 0, null],
  ['Recharges', 'Free Fire', '100 Diamants', 1, 'ID joueur Free Fire', 0.99, 0, null],
  ['Recharges', 'Free Fire', '520 Diamants', 1, 'ID joueur Free Fire', 4.9, 1, 8],
  ['Recharges', 'Mobile Legends', '86 Diamants', 1, 'ID joueur + zone Mobile Legends', 1.5, 0, null],
  ['Recharges', 'Genshin Impact', '330 Cristaux de Genèse', 1, 'UID Genshin Impact', 4.9, 0, null],
];

export function seedCatalogue() {
  if (get('SELECT id FROM products LIMIT 1')) return;
  const demo = config.seedDemo;
  const now = nowIso();
  let ordre = 0;
  for (const [famille, categorie, nom, demande, label, coutDemo, populaire, stock] of ITEMS) {
    run(
      `INSERT INTO products(slug,nom,famille,categorie,plateforme,fournisseur,description,cout,devise,cout_verifie_le,stock,statut,livraison,demande_id,id_label,populaire,ordre,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      slugify(`${categorie} ${nom}`), `${categorie} - ${nom}`, famille, categorie, 'Mobile', 'Instant Gaming',
      demande ? 'Recharge directe sur ton compte joueur. Indique ton ID au moment de la commande.' : 'Code livré après confirmation du paiement.',
      demo ? coutDemo : 0, 'EUR', demo ? now : null, demo ? stock : null, demo ? 'publie' : 'brouillon',
      demande ? 'recharge_directe' : 'code', demande, label, demo ? populaire : 0, ordre++, now, now
    );
  }
  if (demo) {
    const t = today();
    for (const [slug, red, qte] of [['pubg-mobile-325-uc', 20, 10], ['roblox-400-robux', 15, 5], ['free-fire-520-diamants', 25, 3]]) {
      const p = get('SELECT id FROM products WHERE slug=?', slug);
      if (p) run('INSERT OR IGNORE INTO deals(product_id,jour,reduction,quantite) VALUES(?,?,?,?)', p.id, t, red, qte);
    }
    run("INSERT OR IGNORE INTO promo_codes(code,type,valeur,min_commande,actif,created_at) VALUES('BIENVENUE10','pct',10,1000,1,?)", now);
    console.log('[démo] catalogue d\'exemple publié (SEED_DEMO=1)');
  } else {
    console.log('[ok] 13 produits en brouillon créés : renseigne leur coût réel puis publie-les depuis le tableau de bord.');
  }
}
