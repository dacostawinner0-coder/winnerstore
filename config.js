import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const flag = (v) => /^(1|true|oui|yes)$/i.test(String(v || ''));
const port = Number(env.PORT || 3000);
const baseUrl = (env.BASE_URL || `http://localhost:${port}`).replace(/\/$/, '');

export const config = {
  root,
  port,
  baseUrl,
  prod: env.NODE_ENV === 'production',
  secureCookie: baseUrl.startsWith('https://'),
  dataDir: env.DATA_DIR || path.join(root, 'data'),

  // Compte propriétaire créé au premier démarrage
  ownerEmail: (env.OWNER_EMAIL || '').trim().toLowerCase(),
  ownerPassword: env.OWNER_PASSWORD || '',

  // Numéro WhatsApp : affiché au client UNIQUEMENT après un achat réussi
  ownerWhatsapp: (env.OWNER_WHATSAPP || '').replace(/\D/g, ''),

  // Notifications vers le propriétaire
  ownerNotifyEmail: (env.OWNER_NOTIFY_EMAIL || env.OWNER_EMAIL || '').trim(),
  discordWebhook: env.DISCORD_WEBHOOK_URL || '',

  // Envoi d'e-mails (SMTP). Sans configuration, les e-mails sont seulement écrits dans les logs.
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 465),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || '',
  },

  // Agrégateur de paiement PawaPay (Mobile Money). Sans jeton : paiement manuel.
  pawapayToken: env.PAWAPAY_TOKEN || '',
  pawapayApi: (env.PAWAPAY_API || 'https://api.sandbox.pawapay.io').replace(/\/$/, ''),
  country: 'COG',
  devise: 'XAF',

  // Paiement manuel (mode de secours)
  manualMtn: env.MANUAL_MTN_NUMBER || '',
  manualAirtel: env.MANUAL_AIRTEL_NUMBER || '',

  seedDemo: flag(env.SEED_DEMO),
};

config.paymentMode = config.pawapayToken ? 'pawapay' : 'manuel';
