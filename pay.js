import { config } from './config.js';

const headers = () => ({ Authorization: `Bearer ${config.pawapayToken}`, 'Content-Type': 'application/json' });

// Page de paiement hébergée par PawaPay : le client y choisit MTN MoMo ou Airtel Money
export async function createPaymentPage(order) {
  const res = await fetch(`${config.pawapayApi}/v2/paymentpage`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      depositId: order.deposit_id,
      // Page serveur intermédiaire : PawaPay ajoute ?depositId=... à cette adresse
      returnUrl: `${config.baseUrl}/retour?ref=${encodeURIComponent(order.ref)}`,
      amount: String(order.total),
      country: config.country,
      reason: `Commande ${order.ref}`,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.redirectUrl) {
    console.error('[PawaPay] page de paiement refusée :', res.status, JSON.stringify(data).slice(0, 400));
    throw new Error('Le paiement est indisponible pour le moment. Réessaie dans quelques minutes.');
  }
  return data.redirectUrl;
}

// On ne fait jamais confiance au contenu d'un callback ni à une capture d'écran :
// le statut est toujours relu directement chez PawaPay.
export async function checkDeposit(depositId) {
  try {
    const res = await fetch(`${config.pawapayApi}/v2/deposits/${encodeURIComponent(depositId)}`, { headers: headers() });
    if (!res.ok) return null;
    const json = await res.json();
    if (json.status && json.status !== 'FOUND') return null;
    const d = json.data ?? json;
    return { statut: d.status, montant: Number(d.depositedAmount ?? d.requestedAmount) };
  } catch (e) {
    console.error('[PawaPay] vérification impossible :', e.message);
    return null;
  }
}
