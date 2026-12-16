import { Router } from 'express';
import { config } from '../config.js';
import { all, get, getSettings } from '../db.js';
import { publicProduct } from '../pricing.js';
import { validatePromo } from '../orders.js';
import { AVATARS, FAMILLES } from '../constants.js';
import { bad, int, rateLimit, today } from '../util.js';
import { supportDisponible } from './support.js';

export const shop = Router();

function catalogue() {
  const s = getSettings();
  const deals = new Map(all('SELECT * FROM deals WHERE jour=?', today()).map((d) => [d.product_id, d]));
  return all("SELECT * FROM products WHERE statut='publie' ORDER BY ordre,id").map((p) => publicProduct(p, s, deals.get(p.id) ?? null));
}

shop.get('/config', (req, res) => {
  const s = getSettings();
  res.json({
    nom: 'WinnerStore',
    devise: config.devise,
    bandeau: s.bandeau,
    boutiqueOuverte: s.boutique_ouverte,
    delaiLivraison: s.delai_livraison,
    paiement: { mode: config.paymentMode },
    support: { disponible: supportDisponible() },
    avatars: AVATARS,
    familles: FAMILLES,
  });
});

shop.get('/accueil', (req, res) => {
  const list = catalogue();
  const offres = list.filter((p) => p.offre);
  let populaires = list.filter((p) => p.populaire && p.disponible);
  if (populaires.length < 4) populaires = list.filter((p) => p.disponible).slice(0, 10);
  const nouveautes = [...list].sort((a, b) => b.id - a.id).slice(0, 8);
  const cats = new Map();
  for (const p of list) {
    const c = cats.get(p.categorie) || { nom: p.categorie, famille: p.famille, total: 0 };
    c.total++;
    cats.set(p.categorie, c);
  }
  res.json({ offres, populaires: populaires.slice(0, 12), nouveautes, categories: [...cats.values()], total: list.length });
});

shop.get('/produits', (req, res) => {
  let list = catalogue();
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 60);
  const cat = String(req.query.categorie || '');
  const fam = String(req.query.famille || '');
  if (q) list = list.filter((p) => `${p.nom} ${p.categorie} ${p.plateforme}`.toLowerCase().includes(q));
  if (cat) list = list.filter((p) => p.categorie === cat);
  if (fam) list = list.filter((p) => p.famille === fam);
  const tri = String(req.query.tri || '');
  if (tri === 'prix_asc') list.sort((a, b) => a.prix - b.prix);
  else if (tri === 'prix_desc') list.sort((a, b) => b.prix - a.prix);
  else if (tri === 'recent') list.sort((a, b) => b.id - a.id);
  res.json({ produits: list });
});

shop.get('/produits/:slug', (req, res) => {
  const p = get("SELECT * FROM products WHERE slug=? AND statut='publie'", String(req.params.slug));
  if (!p) bad('Produit introuvable', 404);
  const s = getSettings();
  const similaires = catalogue().filter((x) => x.categorie === p.categorie && x.id !== p.id).slice(0, 6);
  res.json({ produit: publicProduct(p, s), similaires });
});

// Aperçu du prix avec un code promo (avant de commander)
shop.post('/promo/verifier', rateLimit({ max: 30, windowMs: 10 * 60_000 }), (req, res) => {
  const p = get("SELECT * FROM products WHERE id=? AND statut='publie'", int(req.body?.productId, 'Produit'));
  if (!p) bad('Produit introuvable', 404);
  const qty = int(req.body?.qty ?? 1, 'Quantité', { min: 1, max: 10 });
  const pp = publicProduct(p);
  if (pp.offre) bad('Les codes promo ne se cumulent pas avec une offre du jour');
  const sub = pp.prix * qty;
  const v = validatePromo(req.body?.code, sub);
  res.json({ code: v.code, remise: v.remise, total: sub - v.remise });
});
