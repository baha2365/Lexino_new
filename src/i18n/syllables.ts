import { getLang } from './index';

/**
 * Copy Lexi and the syllable train use the same sounds in every language (ma, pa, ta …).
 * Their ids – and the recordings in public/audio/phonemes/ – are Latin; Kazakh and Russian
 * screens show them in Cyrillic.
 */
const TO_CYR: Record<string, string> = { a: 'а', o: 'о', u: 'у', i: 'и', e: 'э', m: 'м', p: 'п', b: 'б', t: 'т', d: 'д', n: 'н' };
const TO_LAT: Record<string, string> = Object.fromEntries(Object.entries(TO_CYR).map(([l, c]) => [c, l]));

/** "ma-ma" -> "ма-ма" on Kazakh / Russian screens. */
export function showSyllable(s: string): string {
  if (getLang() === 'en') return s;
  return s.replace(/[a-z]/g, (ch) => TO_CYR[ch] ?? ch);
}

/** Audio key for a shown syllable: "ма" plays phonemes/ma; a syllable with other letters keeps its own name. */
export function phonemeKey(s: string): string {
  const lower = s.toLowerCase();
  const lat = [...lower].map((ch) => TO_LAT[ch] ?? (/[a-z-]/.test(ch) ? ch : null));
  return `phonemes/${lat.every((x) => x !== null) ? lat.join('') : lower}`;
}
