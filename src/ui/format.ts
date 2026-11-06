// Mise en forme de valeurs pour l'affichage (pas de DOM : testable).

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const superscript = (n: number) => String(n).replace(/\d/g, (d) => SUPERSCRIPT[Number(d)]).replace('-', '⁻');

/**
 * 10^x lisible : « 3,2 », « 316 », puis en puissance de dix au-delà de 1000 (« 10⁶ », « 4 × 10⁶ »),
 * à un chiffre après la virgule au plus.
 */
export function powerOfTen(log: number, locale: string): string {
  const num = (v: number, digits: number) => v.toLocaleString(locale, { maximumFractionDigits: digits });
  const value = 10 ** log;
  if (value < 1000) return num(value, value < 10 ? 1 : 0);
  let exp = Math.floor(log + 1e-9);
  let mantissa = Math.round(10 ** (log - exp) * 10) / 10;
  if (mantissa >= 10) {
    mantissa = 1;
    exp++;
  }
  return `${mantissa === 1 ? '' : `${num(mantissa, 1)} × `}10${superscript(exp)}`;
}
