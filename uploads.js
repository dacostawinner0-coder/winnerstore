import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { bad } from './util.js';

const MAX_BYTES = 2.5 * 1024 * 1024;
export const UPLOAD_NAME = /^(chat|prod)-[A-Za-z0-9_-]{16,}\.(jpg|png|webp)$/;

function detect(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

// Reçoit une image en base64 (avec ou sans préfixe data:), vérifie son contenu réel et l'enregistre.
export function saveImage(data, prefix) {
  if (typeof data !== 'string' || !data) bad('Image manquante');
  const b64 = data.replace(/^data:[^;]+;base64,/, '');
  if (b64.length > MAX_BYTES * 1.4) bad('Image trop lourde (2,5 Mo maximum)');
  if (!/^[A-Za-z0-9+/=\s]+$/.test(b64)) bad('Image invalide');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > MAX_BYTES) bad('Image trop lourde (2,5 Mo maximum)');
  const ext = detect(buf);
  if (!ext) bad('Format non accepté : utilise une image JPG, PNG ou WebP');
  const name = `${prefix}-${randomBytes(18).toString('base64url')}.${ext}`;
  writeFileSync(path.join(config.dataDir, 'uploads', name), buf);
  return `/uploads/${name}`;
}
