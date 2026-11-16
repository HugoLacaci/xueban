/**
 * De la foto de una hoja de ejercicios al cuaderno: del texto que devuelve el OCR se sacan SOLO las frases que hay
 * que traducir. Fuera los títulos («Frases a traducir 1»), los enunciados, el número de ejercicio, las pistas entre
 * paréntesis, lo escrito a mano y los restos de las rayas. Si debajo de una frase hay «P: ¿Con quién?»…, se guardan
 * como preguntas que hay que formular sobre esa frase.
 * Funciones puras (el OCR está en ocr.ts): se prueban con texto.
 */

export interface OcrLine {
  text: string;
  /** 0-100. La letra impresa suele pasar de 80; lo manuscrito se queda por debajo de 60. */
  confidence: number;
}

export interface PhotoExercise {
  es: string;
  /** «¿Con quién?», «¿Cuándo?»…: preguntas que hay que hacer en chino sobre la frase. */
  questions: string[];
  /** Número impreso delante de la frase, si lo tenía. */
  number?: number;
  /** El OCR dudaba en esta línea: conviene mirarla. */
  doubtful?: boolean;
  /** Confianza del OCR en la línea (0-100). */
  confidence?: number;
}

export interface PhotoExtraction {
  items: PhotoExercise[];
  /** Números que faltan en la serie (el OCR se ha saltado esa frase): para avisar. */
  missing: number[];
}

const LETTERS = "A-Za-zÁÉÍÓÚÜÑáéíóúüñ";
const TERMINATOR = /[.?!]$/;
/** «…junk 12) Frase» → número y frase. La basura de delante (rayas, viñetas) cabe en pocos caracteres. */
const NUMBERED = /^.{0,8}?(\d{1,2})\s*\)\s*(\S.*)$/;
/** «P: ¿Con quién? ___» */
const PROMPT = /^.{0,6}?\bP\s*[:;.,]\s*(¿[^?]{2,60}\?)/;
/** Una pregunta corta suelta (el OCR se comió la «P:»). */
const BARE_QUESTION = new RegExp(`^[^${LETTERS}¿]{0,6}(¿[^?]{2,40}\\?)[^${LETTERS}]*$`);
const SMALL_WORDS = new Set(["a", "y", "o", "de", "la", "el", "en", "mi", "tu", "su", "al", "un", "se", "me", "te", "lo", "no", "es", "ir", "si", "ya", "él", "tú", "mí", "sí", "té", "le", "os", "yo", "va", "da", "he", "ha"]);
const VOWEL = /[aeiouáéíóúü]/i;
/** Nombres propios que sí llevan mayúscula en mitad de la frase; el resto de mayúsculas intermedias son fallos del OCR. */
const PROPER = new Set(
  "China España Madrid Barcelona Francia Italia Alemania Corea Japón Portugal Inglaterra Taiwán Pekín Shanghái Estados Unidos América Europa Asia Rioja Retiro París Roma Londres Berlín Tokio Seúl Lisboa Valencia Sevilla México Argentina".split(" "),
);

const strip = (token: string) => token.replace(new RegExp(`^[^${LETTERS}]+|[^${LETTERS}]+$`, "g"), "");

/** ¿Parece una palabra española? (no un resto de raya ni pinyin manuscrito mal leído) */
function isWord(token: string): boolean {
  if (new RegExp(`[^${LETTERS}.,;:?!¿¡«»()'"-]`).test(token)) return false;
  const t = strip(token);
  if (!t || new RegExp(`[^${LETTERS}]`).test(t)) return false;
  if (t.length <= 2) return SMALL_WORDS.has(t.toLowerCase());
  return VOWEL.test(t) && !/[A-ZÁÉÍÓÚÑ]/.test(t.slice(1));
}
/** Cifras de una fecha («8», «2026») dentro de la frase. */
const isNumber = (token: string) => /^\d{1,4}$/.test(token);

/** Quita la basura del final de una línea impresa: rayas, letras sueltas, restos del reverso. */
function trimTail(s: string): string {
  const tokens = s.trim().split(/\s+/);
  while (tokens.length > 1) {
    const last = tokens[tokens.length - 1];
    const prev = tokens[tokens.length - 2];
    const loneLetter = strip(last).length === 1 && (/[,.;:?!]$/.test(prev) || !isWord(prev) || /[A-ZÁÉÍÓÚÑ]/.test(strip(last)));
    if (isWord(last) && !loneLetter) break;
    tokens.pop();
  }
  return tokens.join(" ");
}

const realWords = (s: string) => s.split(/\s+/).filter(isWord).length;
const wordRatio = (s: string) => {
  const tokens = s.split(/\s+/).filter(Boolean);
  return tokens.length ? tokens.filter((t) => isWord(t) || isNumber(t)).length / tokens.length : 0;
};

/** Arreglos seguros de lo que el OCR suele leer mal en estas hojas. */
function tidy(s: string): string {
  let out = s
    .replace(/\s+/g, " ")
    .replace(/¿\s+/g, "¿")
    .replace(/\s+([?.,!])/g, "$1")
    .replace(/\bira (la|el|los|las|mi|tu|su|un|una|casa)\b/g, "ir a $1")
    .replace(/\batu\b/g, "a tu")
    .replace(/\bami\b/g, "a mi")
    .replace(/^A(ellos|ellas|él|los|las|mi|tu)\b/, "A $1")
    .replace(/\blt(?=[a-z])/g, "It")
    .replace(/¿Adónde\?/g, "¿A dónde?")
    .replace(/¿Conquién\?/g, "¿Con quién?");
  // mayúsculas en mitad de la frase que no son de nombre propio
  out = out.replace(new RegExp(`(?<=[${LETTERS},;] )[A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+`, "g"), (word) => (PROPER.has(word) ? word : word.toLowerCase()));
  return out.trim();
}

/** La frase sola: sin el paréntesis impreso de la pista y sin lo que sobra tras el signo de cierre. */
function cleanSentence(raw: string): string {
  let s = raw.trim().replace(/\s*\([^()]*\)?\s*[^()]*$/, (m, offset: number) => (offset > 8 ? "" : m));
  // tras el último signo de cierre solo puede quedar basura (a no ser que sea otro trozo de frase)
  const end = Math.max(s.lastIndexOf("."), s.lastIndexOf("?"), s.lastIndexOf("!"));
  if (end > 0 && realWords(s.slice(end + 1)) < 3) s = s.slice(0, end + 1);
  s = trimTail(s).replace(/[,;:]$/, "."); // el OCR confunde el punto final con una coma
  return tidy(s);
}

/**
 * Recorre las líneas del OCR de arriba abajo. Una frase empieza con «N)» (o, sin número, si es una línea impresa
 * larga que acaba en punto, como la «Frase súper china»); sigue en la línea de abajo si la de arriba llenaba el
 * renglón y no había terminado; y las «P: ¿…?» se cuelgan de la frase que tienen encima.
 */
export function extractExercises(lines: readonly OcrLine[]): PhotoExtraction {
  type Draft = { raw: string; questions: string[]; number?: number; loose: boolean; open: boolean; cut?: boolean; confidence: number };
  const drafts: Draft[] = [];
  let cur: Draft | undefined;
  /** Última frase «de verdad»: una sin número solo cuenta si ya ha cerrado con su punto. */
  const solid = () => [...drafts].reverse().find((d) => !d.loose || TERMINATOR.test(trimTail(d.raw)));
  const start = (raw: string, number: number | undefined, loose: boolean, confidence: number) => {
    cur = { raw, questions: [], number, loose, confidence, open: raw.length >= 45 && !TERMINATOR.test(trimTail(raw)) };
    drafts.push(cur);
  };

  /** Cierra la frase en curso; si esperaba seguir en otro renglón y no ha seguido, es que falta un trozo. */
  const close = () => {
    if (cur?.open) cur.cut = true;
    if (cur) cur.open = false;
  };

  for (const line of lines) {
    const text = line.text.replace(/[|_]+/g, " ").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const prompt = text.match(PROMPT) ?? (cur && !cur.open && solid()?.questions.length ? text.match(BARE_QUESTION) : null);
    if (prompt) {
      const target = solid();
      const q = tidy(prompt[1]);
      // una pregunta de verdad son solo palabras («¿Ah 2?» es el ejemplo en pinyin mal leído)
      if (target && line.confidence >= 30 && wordRatio(q) === 1 && !/\d/.test(q) && !target.questions.some((x) => questionKey(x) === questionKey(q))) target.questions.push(q);
      close();
      continue;
    }
    const numbered = text.match(NUMBERED);
    if (numbered) {
      close();
      start(numbered[2], Number(numbered[1]), false, line.confidence);
      continue;
    }
    const body = text.replace(new RegExp(`^[^${LETTERS}¿¡(]+`), "").replace(new RegExp(`^(?:[${LETTERS}]\\s+)+(?=[${LETTERS}¿¡]{2})`), "");
    if (body.startsWith("(")) continue; // enunciados entre paréntesis
    const spanish = line.confidence >= 50 && wordRatio(trimTail(body)) >= 0.7;
    if (cur?.open && spanish) {
      // la frase seguía en este renglón
      cur.raw = `${trimTail(cur.raw)} ${body.replace(/^\S+/, (w) => (PROPER.has(w) ? w : w.toLowerCase()))}`;
      cur.confidence = Math.min(cur.confidence, line.confidence);
      cur.open = body.length >= 45 && !TERMINATOR.test(trimTail(body));
      continue;
    }
    close();
    // frase impresa sin número: larga, bien leída y (al acabar) con su punto
    if (spanish && line.confidence >= 75 && realWords(body) >= 6) start(body, undefined, true, line.confidence);
  }

  const items: PhotoExercise[] = [];
  for (const d of drafts) {
    let es = cleanSentence(d.raw);
    if (realWords(es) < 2) continue;
    // frase numerada y bien leída a la que la hoja no le puso punto
    if (!d.loose && !d.cut && !d.open && !TERMINATOR.test(es) && wordRatio(es) === 1 && realWords(es) >= 3) es += ".";
    if (d.loose && !TERMINATOR.test(es)) continue; // era un título o un enunciado
    const doubtful = d.confidence < 70 || wordRatio(es) < 1 || !TERMINATOR.test(es) || /^[a-záéíóúñ]/.test(es);
    items.push({ es, questions: d.questions, number: d.number, confidence: d.confidence, ...(doubtful ? { doubtful } : {}) });
  }
  return finish(items);
}

function missingNumbers(items: readonly PhotoExercise[]): number[] {
  const missing: number[] = [];
  let prev: number | undefined;
  for (const it of items) {
    if (it.number === undefined) continue;
    if (prev !== undefined && it.number > prev + 1 && it.number - prev <= 4) for (let n = prev + 1; n < it.number; n++) missing.push(n);
    prev = it.number;
  }
  return missing;
}

const wordsOf = (s: string) => [...new Set(s.toLowerCase().split(/\s+/).map(strip).filter(Boolean))];
/** Dos palabras son «la misma» si solo cambia una letra (el OCR lee «came» por «carne», «susta» por «gusta»). */
function near(x: string, y: string): boolean {
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 4 || Math.abs(x.length - y.length) > 1) return false;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  let j = 0;
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  return Math.max(x.length, y.length) - i - j <= 2;
}
/** ¿Es la misma frase leída dos veces? Casi todas las palabras de la más corta están en la otra (vale una cortada). */
function sameSentence(x: PhotoExercise, y: PhotoExercise): boolean {
  const letters = (t: string) => t.toLowerCase().replace(new RegExp(`[^${LETTERS}]`, "g"), "");
  if (near(letters(x.es), letters(y.es))) return true; // solo cambia un espacio o una letra
  // con número en las dos lecturas, manda el número («El desayuno está muy bueno» ≠ «El café americano está muy bueno»)
  if (x.number !== undefined && y.number !== undefined && x.number !== y.number) return false;
  const wa = wordsOf(x.es);
  const wb = wordsOf(y.es);
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (short.length < 2) return false;
  const common = short.filter((w) => long.some((v) => near(w, v))).length;
  // con el mismo número impreso basta con que coincida la mitad (una de las dos lecturas salió rota)
  const sameNumber = x.number !== undefined && x.number === y.number;
  return common / short.length >= (sameNumber ? 0.5 : 0.75);
}
/** Cuál de dos lecturas de la misma frase es mejor: la que cierra con su punto, la no dudosa, la más segura. */
function quality(it: PhotoExercise): number {
  return (TERMINATOR.test(it.es) ? 200 : 0) + (it.doubtful ? 0 : 100) + (it.confidence ?? 0) / 2 + Math.min(it.es.length, 60) / 10;
}
const questionKey = (q: string) => q.toLowerCase().replace(/\s+/g, "");

/**
 * Une dos lecturas de la misma foto (hechas con la imagen limpiada de maneras distintas): cada pasada se salta
 * frases distintas. Manda la primera; de la otra se cogen las frases que faltan (colocadas detrás de su vecina), la
 * versión mejor leída de las dudosas y las preguntas que la primera no vio.
 */
export function mergeExtractions(a: PhotoExtraction, b: PhotoExtraction): PhotoExtraction {
  const items = a.items.map((it) => ({ ...it, questions: [...it.questions] }));
  let anchor = -1; // posición en `items` de la última frase de b ya colocada
  for (const other of b.items) {
    // la misma frase puede repetirse en la hoja: se busca primero de la última colocada en adelante
    let at = items.findIndex((it, i) => i > anchor && sameSentence(it, other));
    if (at < 0) at = items.findIndex((it) => sameSentence(it, other));
    if (at >= 0) {
      const mine = items[at];
      // una lectura claramente más completa (dos palabras más) gana aunque la otra «suene» igual de segura
      const longer = !other.doubtful && wordsOf(other.es).length >= wordsOf(mine.es).length + (mine.doubtful ? 1 : 2);
      const better = longer || quality(other) > quality(mine) + 4;
      const seen = new Set(mine.questions.map(questionKey));
      const questions = [...mine.questions, ...other.questions.filter((q) => !seen.has(questionKey(q)))];
      items[at] = better ? { ...other, number: other.number ?? mine.number, questions } : { ...mine, number: mine.number ?? other.number, questions };
      anchor = at;
    } else {
      // frase que la primera lectura se saltó: detrás de la última colocada y de las de número menor
      let at2 = anchor + 1;
      while (at2 < items.length && other.number !== undefined && (items[at2].number ?? Infinity) < other.number) at2++;
      items.splice(at2, 0, { ...other, questions: [...other.questions] });
      anchor = at2;
    }
  }
  return finish(items);
}

/** Al formato de texto del cuaderno (una frase por línea; «P:» debajo para las preguntas). */
export function exercisesToText(items: readonly PhotoExercise[]): string {
  return items.flatMap((it) => [it.es, ...it.questions.map((q) => `P: ${q}`)]).join("\n");
}

/** Quita las lecturas rotas que tienen al lado la misma frase (mismo número) bien leída y calcula los números que faltan. */
function finish(all: PhotoExercise[]): PhotoExtraction {
  const items = all.filter((it, i) => {
    if (it.questions.length) return true;
    const around = [all[i - 1], all[i + 1]].filter((n): n is PhotoExercise => Boolean(n));
    if (it.number === undefined) {
      // trozo suelto de la frase de al lado (el OCR partió el renglón en dos)
      const mine = wordsOf(it.es);
      return !around.some((n) => { const theirs = wordsOf(n.es); return theirs.length > mine.length && mine.filter((w) => theirs.some((v) => near(w, v))).length / mine.length >= 0.75; });
    }
    return !(it.doubtful && around.some((n) => !n.doubtful && n.number === it.number));
  });
  return { items, missing: missingNumbers(items) };
}
