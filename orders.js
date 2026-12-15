import { Router } from 'express';
import { all, get } from '../db.js';
import { requireAuth } from '../auth.js';
import { LIBELLES, cancelPending, createOrder, startPayment, syncPayment, viewOrder } from '../orders.js';
import { ah, bad, rateLimit } from '../util.js';

export const orders = Router();

orders.post(
  '/commandes',
  requireAuth,
  rateLimit({ max: 20, windowMs: 3600_000, key: (req) => `u${req.user?.id}`, message: 'Trop de commandes en peu de temps. Réessaie plus tard.' }),
  ah(async (req, res) => {
    const order = createOrder(req.user, req.body || {});
    const ready = await startPayment(order, req.user);
    res.status(201).json({ commande: viewOrder(ready), redirection: ready.pay_url || '' });
  })
);

orders.get('/commandes', requireAuth, (req, res) => {
  const rows = all('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 100', req.user.id);
  res.json({
    commandes: rows.map((o) => ({
      ref: o.ref,
      statut: o.statut,
      libelle: LIBELLES[o.statut],
      produit: o.produit_nom,
      qty: o.qty,
      total: o.total,
      creeLe: o.created_at,
    })),
  });
});

orders.get(
  '/commandes/:ref',
  requireAuth,
  ah(async (req, res) => {
    let o = get('SELECT * FROM orders WHERE ref=? AND user_id=?', String(req.params.ref), req.user.id);
    if (!o) bad('Commande introuvable', 404);
    // Si le paiement est en attente, on vérifie l'état réel chez PawaPay
    if (o.statut === 'en_attente' || o.statut === 'expire') o = await syncPayment(o.ref);
    res.json({ commande: viewOrder(o) });
  })
);

orders.post('/commandes/:ref/annuler', requireAuth, ah(async (req, res) => {
  // Si le client a déjà payé chez PawaPay, on relit d'abord le statut pour ne pas annuler une commande payée
  await syncPayment(String(req.params.ref)).catch(() => {});
  res.json({ commande: viewOrder(cancelPending(req.user, String(req.params.ref))) });
}));

// Callback PawaPay. Le contenu n'est jamais cru : le statut est relu chez PawaPay.
export const payCallback = Router();
payCallback.post(
  '/pay/pawapay/callback',
  ah(async (req, res) => {
    res.sendStatus(200);
    const depositId = req.body?.depositId;
    if (typeof depositId !== 'string' || depositId.length > 64) return;
    const o = get('SELECT ref FROM orders WHERE deposit_id=?', depositId);
    if (o) await syncPayment(o.ref).catch((e) => console.error('[callback]', e.message));
  })
);
