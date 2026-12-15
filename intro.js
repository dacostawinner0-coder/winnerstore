// Animation d'introduction : une personne joue à la manette, le logo se révèle, puis transition vers l'accueil.
import { h } from './lib.js';

// Dessin original, statique (aucune donnée extérieure)
const SCENE = `
<svg class="scene" viewBox="0 0 560 420" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Une personne joue à la manette, puis le logo WinnerStore apparaît">
  <ellipse cx="280" cy="292" rx="150" ry="14" fill="#000" opacity=".07"/>
  <circle class="sc-light" cx="280" cy="236" r="104" fill="#c8102e" opacity=".10"/>
  <g class="sc-person">
    <path d="M196 276C196 188 220 142 280 142S364 188 364 276z" fill="#c8102e"/>
    <path d="M254 142c6 14 46 14 52 0" fill="none" stroke="#96091f" stroke-width="6" stroke-linecap="round"/>
    <path d="M214 180c-12 20-6 46 12 62" fill="none" stroke="#a80d27" stroke-width="26" stroke-linecap="round"/>
    <path d="M346 180c12 20 6 46-12 62" fill="none" stroke="#a80d27" stroke-width="26" stroke-linecap="round"/>
    <rect x="266" y="108" width="28" height="30" rx="10" fill="#7a4a30"/>
    <circle cx="280" cy="92" r="38" fill="#8d5a3b"/>
    <path d="M242 88c-2-30 20-48 40-48 24 0 42 18 38 46-10-16-26-24-40-24-14 0-30 8-38 26z" fill="#17171b"/>
    <path d="M240 96c0-34 18-54 42-54s42 20 42 54" fill="none" stroke="#17171b" stroke-width="7" stroke-linecap="round"/>
    <rect x="231" y="88" width="14" height="30" rx="7" fill="#17171b"/>
    <rect x="315" y="88" width="14" height="30" rx="7" fill="#17171b"/>
    <path d="M322 112c0 14-12 22-30 22" fill="none" stroke="#17171b" stroke-width="4" stroke-linecap="round"/>
    <circle cx="268" cy="94" r="4" fill="#17171b"/><circle cx="292" cy="94" r="4" fill="#17171b"/>
    <path d="M268 108c6 8 18 8 24 0" fill="none" stroke="#17171b" stroke-width="4" stroke-linecap="round"/>
  </g>
  <g class="sc-pad">
    <rect x="206" y="216" width="148" height="58" rx="29" fill="#17171b"/>
    <path d="M238 236h14v-8h8v8h14v8h-14v8h-8v-8h-14z" fill="#fff"/>
    <circle class="sc-btn1" cx="318" cy="232" r="6" fill="#c8102e"/>
    <circle class="sc-btn2" cx="332" cy="244" r="6" fill="#fff"/>
    <circle cx="304" cy="246" r="6" fill="#4a4a52"/>
    <circle cx="346" cy="232" r="0" fill="#fff"/>
    <circle cx="228" cy="248" r="13" fill="#8d5a3b"/>
    <circle cx="332" cy="250" r="13" fill="#8d5a3b"/>
  </g>
  <g transform="translate(280 304)">
    <g class="sc-crown">
      <path d="M-22 12l-4-22 14 12 12-18 12 18 14-12-4 22z" fill="#c8102e"/>
    </g>
  </g>
  <g class="sc-word">
    <text x="280" y="372" text-anchor="middle" font-family="Segoe UI, system-ui, sans-serif" font-size="52" font-weight="900" letter-spacing="3">WINNERSTORE</text>
  </g>
  <text class="sc-sub" x="280" y="402" text-anchor="middle" font-family="Segoe UI, system-ui, sans-serif" font-size="16" fill="#6e6e78" letter-spacing="1.5">RECHARGES ET PRODUITS GAMING</text>
</svg>`;

export function shouldPlayIntro() {
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    return !sessionStorage.getItem('ws_intro');
  } catch {
    return true;
  }
}

export function playIntro() {
  return new Promise((resolve) => {
    try {
      sessionStorage.setItem('ws_intro', '1');
    } catch {
      /* stockage indisponible : l'intro se rejouera, ce n'est pas grave */
    }
    const svg = new DOMParser().parseFromString(SCENE, 'image/svg+xml').documentElement;
    const root = h('div', { id: 'intro', role: 'dialog', 'aria-label': 'Introduction WinnerStore' }, h('div', { class: 'burst' }));
    const stage = h('div', { class: 'stage' });
    stage.append(document.importNode(svg, true));
    const skip = h('button', { class: 'skip', type: 'button', text: 'Passer' });
    root.append(stage, skip);
    document.body.append(root);

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      root.classList.add('leave');
      setTimeout(() => {
        root.remove();
        resolve();
      }, 600);
    };
    skip.addEventListener('click', finish);
    setTimeout(finish, 4700);
  });
}
