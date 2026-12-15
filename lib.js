// Outils partagés par la boutique et le tableau de bord. Aucun innerHTML : tout passe par textContent.
export const NS = 'http://www.w3.org/2000/svg';

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') el[k] = !!v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const clear = (el) => el.replaceChildren();

// Icônes SVG (dessinées ici, aucune dépendance externe)
const ICONS = {
  search: 'M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  heart: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
  bell: 'M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z',
  chat: 'M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z',
  clip: 'M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V5c0-2.21-1.79-4-4-4S7 2.79 7 5v12.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z',
  send: 'M2.01 21L23 12 2.01 3 2 10l15 2-15 2z',
  shield: 'M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z',
  bolt: 'M7 2v11h3v9l7-12h-4l4-8z',
  phone: 'M17 1.01L7 1c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-1.99-2-1.99zM17 19H7V5h10v14z',
  pad: 'M21 6H3c-1.1 0-2 .9-2 2v8c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-10 7H8v3H6v-3H3v-2h3V8h2v3h3v2zm4.5 2c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm4-3c-.83 0-1.5-.67-1.5-1.5S18.67 9 19.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z',
};
export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICONS[name] || '');
  svg.append(p);
  return svg;
}

// ---------- API ----------
export async function api(method, url, body) {
  const opts = { method, headers: { 'X-Requested-With': 'winnerstore' }, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${url}`, opts);
  } catch {
    throw new Error('Connexion impossible. Vérifie ton réseau et réessaie.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* réponse vide */
  }
  if (!res.ok) {
    const err = new Error(data?.erreur || 'Une erreur est survenue');
    err.status = res.status;
    throw err;
  }
  return data;
}
export const GET = (u) => api('GET', u);
export const POST = (u, b = {}) => api('POST', u, b);
export const PUT = (u, b = {}) => api('PUT', u, b);
export const PATCH = (u, b = {}) => api('PATCH', u, b);
export const DEL = (u) => api('DELETE', u);

// ---------- Formats ----------
export const xaf = (n) => `${new Intl.NumberFormat('fr-FR').format(Math.round(Number(n) || 0)).replace(/[  ]/g, ' ')} XAF`;
export const dt = (iso) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Brazzaville', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
export const day = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Africa/Brazzaville', day: '2-digit', month: 'short', year: 'numeric' }) : '');

export function toast(text, kind = '') {
  let box = document.querySelector('.toast-box');
  if (!box) {
    box = h('div', { class: 'toast-box', role: 'status', 'aria-live': 'polite' });
    document.body.append(box);
  }
  const t = h('div', { class: `toast ${kind}`, text });
  box.append(t);
  setTimeout(() => t.remove(), kind === 'err' ? 6000 : 3500);
}

export function lightbox(src) {
  const box = h('div', { class: 'lightbox', onclick: () => box.remove() }, h('img', { src, alt: 'Image agrandie' }));
  document.body.append(box);
}

// Image choisie -> base64 (réduite si grande) pour l'envoi au serveur
export function pickImage(maxSide = 1400) {
  return new Promise((resolve, reject) => {
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return reject(new Error('Choisis une image JPG, PNG ou WebP'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Lecture du fichier impossible'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Image illisible'));
        img.onload = () => {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          if (scale === 1 && file.size < 1.5 * 1024 * 1024) return resolve(reader.result);
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', 0.85));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
    input.click();
  });
}

// ---------- Visuel de produit (quand il n'y a pas d'image) ----------
const PALETTES = [
  ['#d8142f', '#7a0719'], ['#1f2a44', '#0a1020'], ['#b3261e', '#5a0f0b'], ['#7a1fa2', '#3b0d52'],
  ['#0b6e4f', '#053b2a'], ['#c25e00', '#6b3000'], ['#1769aa', '#0a2f52'], ['#ad1457', '#560a2b'],
];
function hash(s) {
  let x = 0;
  for (const ch of String(s)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  return x;
}
export function art(p, className = '') {
  const [a, b] = PALETTES[hash(p.categorie || p.nom) % PALETTES.length];
  const box = h('div', { class: `art ${className}`, style: { background: `linear-gradient(135deg, ${a}, ${b})` } });
  if (p.image) {
    box.append(h('img', { src: p.image, alt: p.nom, loading: 'lazy', referrerpolicy: 'no-referrer' }));
    return box;
  }
  const label = (p.nom || '').replace(`${p.categorie} - `, '');
  box.append(h('span', { class: 'big', text: label }), h('span', { class: 'sm', text: p.categorie }));
  return box;
}

export function avatar(u, size = '') {
  const letter = (u?.pseudo || '?').trim().charAt(0) || '?';
  return h('span', { class: `avatar ${size} av-${u?.avatar || 'rouge'}`, text: letter, 'aria-hidden': 'true' });
}

export const STATUT_LABEL = {
  en_attente: 'En attente de paiement', paye: 'Payée', en_preparation: 'En préparation', livre: 'Livrée',
  annule: 'Annulée', expire: 'Expirée', echoue: 'Paiement échoué', rembourse: 'Remboursée',
};
export const statusPill = (statut, libelle) => h('span', { class: `st ${statut}`, text: libelle || STATUT_LABEL[statut] || statut });

export function countdown(el, finIso) {
  let seen = false;
  const tick = () => {
    // L'élément est créé avant d'être inséré dans la page : on n'arrête qu'une fois qu'il en a été retiré
    if (el.isConnected) seen = true;
    else if (seen) return clearInterval(id);
    const ms = Date.parse(finIso) - Date.now();
    if (ms <= 0) {
      el.textContent = 'Terminé';
      return clearInterval(id);
    }
    const s = Math.floor(ms / 1000);
    el.textContent = `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  const id = setInterval(tick, 1000);
  tick();
}
