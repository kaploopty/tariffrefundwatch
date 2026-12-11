// Flat two-part SVG status badge (label | value). Pure function; used for /badge/*.svg and inline previews.
import { esc } from './format.js';
const NARROW = 'ijlI.,:;\'|!()[]ft ';
const WIDE = 'mwMW@%';
function textWidth(s, bold) {
  let w = 0;
  for (const ch of s) w += NARROW.includes(ch) ? 3.9 : WIDE.includes(ch) ? 10.6 : ch >= 'A' && ch <= 'Z' ? 8 : ch >= '0' && ch <= '9' ? 7.2 : 6.9;
  return w * (bold ? 1.08 : 1);
}
export const BADGE_COLORS = { good: '#17694a', mid: '#8a5a00', none: '#565b63' };
export function badgeSvg(label, value, kind = 'none') {
  const lw = Math.round(textWidth(label, false) + 18);
  const vw = Math.round(textWidth(value, true) + 18);
  const w = lw + vw;
  const title = esc(`${label}: ${value}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="28" viewBox="0 0 ${w} 28" role="img" aria-label="${title}"><title>${title}</title><rect width="${w}" height="28" rx="5" fill="#1b1d21"/><path d="M${lw} 0h${vw - 5}a5 5 0 0 1 5 5v18a5 5 0 0 1-5 5h-${vw - 5}z" fill="${BADGE_COLORS[kind] || BADGE_COLORS.none}"/><g fill="#fff" font-family="Verdana,DejaVu Sans,Arial,sans-serif" font-size="11.5"><text x="9" y="18.5">${esc(label)}</text><text x="${lw + 9}" y="18.5" font-weight="bold">${esc(value)}</text></g></svg>`;
}
export const dataUri = (svg) => 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
