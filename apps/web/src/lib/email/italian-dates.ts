/**
 * Italian articles and articulated prepositions in front of a date.
 *
 * A date that starts with 8 or 11 is read "otto" / "undici", a vowel, so the
 * article elides: "l'8 dicembre", "dell'11 gennaio", "fino all'8 dicembre".
 * Every other day takes the plain form: "il 3 dicembre", "dal 1º dicembre".
 * The Italian email copy passes every date it prints after one of these four
 * words through here, so no sentence can say "il 8 dicembre".
 */

const startsWithVowelSound = (date: string): boolean => /^(8|11)(\D|$)/.test(date.trim());

/** "il 3 dicembre", "l'8 dicembre". */
export const il = (date: string): string => (startsWithVowelSound(date) ? `l'${date}` : `il ${date}`);
/** "al 3 dicembre", "all'8 dicembre". */
export const al = (date: string): string => (startsWithVowelSound(date) ? `all'${date}` : `al ${date}`);
/** "del 3 dicembre", "dell'8 dicembre". */
export const del = (date: string): string => (startsWithVowelSound(date) ? `dell'${date}` : `del ${date}`);
/** "dal 3 dicembre", "dall'8 dicembre". */
export const dal = (date: string): string => (startsWithVowelSound(date) ? `dall'${date}` : `dal ${date}`);
