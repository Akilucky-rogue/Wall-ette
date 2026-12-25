/**
 * The fonts a saved statement carries inside, so it looks the same on any
 * computer, prints right with no connection and asks nothing of anyone:
 * Inter 400 to 700 (its second part has the rupee sign) and Manrope 700, cut
 * down by scripts/icon-font.py. Loaded only when someone saves a statement.
 */
import inter from '../assets/fonts/statement-inter-latin.woff2?inline';
import interMore from '../assets/fonts/statement-inter-latin-ext.woff2?inline';
import manrope from '../assets/fonts/statement-manrope-latin.woff2?inline';

const face = (family: string, weight: string, src: string, range?: string): string =>
  `@font-face{font-family:${family};font-style:normal;font-weight:${weight};font-display:block;src:url(${src}) format('woff2')${range ? `;unicode-range:${range}` : ''}}`;

export const statementFonts: string = [
  face('Inter', '400 700', inter),
  face('Inter', '400 700', interMore, 'U+100-17F,U+20A8,U+20B9'),
  face('Manrope', '700', manrope),
].join('');
