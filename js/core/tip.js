import { h } from './util.js';
const el = () => document.getElementById('tip');
export const tip = {
  show(e, { big, title, sub, img }) {
    const t = el(), x = e.clientX, y = e.clientY;
    t.replaceChildren(...[img && h('img', { src: img, alt: '', width: 160, height: 160 }), big && h('span', { class: 'big' }, big), title && h('b', {}, title), sub && h('span', { class: 'sub' }, sub)].filter(Boolean));
    t.hidden = false;
    const r = t.getBoundingClientRect();
    t.style.left = `${x + 16 + r.width > innerWidth ? Math.max(6, x - r.width - 12) : x + 16}px`;
    t.style.top = `${y + 18 + r.height > innerHeight ? y - r.height - 12 : y + 18}px`;
  },
  hide() { el().hidden = true; },
};
