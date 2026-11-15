/**
 * «Ponte al día»: repaso de las últimas clases importadas. Todo sale de los paquetes de clase que ya están en el
 * navegador (temario, estructuras, vocabulario y ejercicios corregidos); aquí solo se ordena y se convierte en
 * ejercicios (elegir el significado, ordenar la frase, decirlo en chino). Funciones puras: la página las pinta.
 */
import type { ClassPackage } from "./package-schema";

export interface CatchUpClass {
  noteId: string;
  pkg: ClassPackage;
  /** Claves desmarcadas al importar (`word:汉字`, `grammar:3`…). */
  excluded?: ReadonlySet<string>;
}

export interface CatchUpWord {
  hanzi: string;
  pinyin?: string;
  es: string;
  category: string;
  noteId: string;
  classDate: string;
  clip?: string;
}

export interface MeaningItem {
  hanzi: string;
  pinyin?: string;
  options: string[];
  answer: number;
}

export interface OrderItem {
  es: string;
  tokens: string[];
  /** Fichas barajadas (índices de `tokens`). */
  shuffled: number[];
  noteId: string;
  clip?: string;
}

export interface SayItem {
  es: string;
  answers: string[];
  explanationEs?: string;
  noteId: string;
  classDate: string;
  clip?: string;
  t?: number;
}

const HAN_ONLY = /^[㐀-鿿]+$/;
const PUNCT = /[\s，。！？、；：,.!?;:…—·「」『』“”"'()（）]/g;

/** Generador determinista (mulberry32): el mismo «barajado» da siempre los mismos ejercicios. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(list: readonly T[], rand: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Las `n` últimas clases, de la más antigua a la más reciente. Si hay clases de mi grupo solo cuentan esas
 * (las de otros grupos repiten temario y sus alumnos no soy yo); sin ninguna marcada, valen todas.
 */
export function lastClasses(classes: readonly CatchUpClass[], n: number): CatchUpClass[] {
  const mine = classes.filter((c) => c.pkg.group !== "otro" && !c.pkg.duplicateOf);
  const pool = mine.length ? mine : [...classes];
  return [...pool]
    .sort((a, b) => a.pkg.classDate.localeCompare(b.pkg.classDate) || (a.pkg.syllabusOrder ?? 0) - (b.pkg.syllabusOrder ?? 0))
    .slice(-Math.max(1, n));
}

/** Vocabulario de esas clases sin repetir (gana la clase más reciente), agrupado por categoría. */
export function mergeVocab(classes: readonly CatchUpClass[]): { category: string; words: CatchUpWord[] }[] {
  const by = new Map<string, CatchUpWord>();
  for (const c of classes)
    for (const v of c.pkg.vocab) {
      if (c.excluded?.has(`word:${v.hanzi}`)) continue;
      by.set(v.hanzi, { hanzi: v.hanzi, pinyin: v.pinyin, es: v.es, category: v.category, noteId: c.noteId, classDate: c.pkg.classDate, clip: v.clip });
    }
  const groups = new Map<string, CatchUpWord[]>();
  for (const w of by.values()) groups.set(w.category, [...(groups.get(w.category) ?? []), w]);
  return [...groups.entries()].map(([category, words]) => ({ category, words })).sort((a, b) => b.words.length - a.words.length);
}

/** «¿Qué significa?»: cada palabra con tres significados de otras palabras de las mismas clases como distractores. */
export function meaningItems(words: readonly CatchUpWord[], rand: () => number, limit = 12): MeaningItem[] {
  const distinct = [...new Set(words.map((w) => w.es))];
  if (distinct.length < 4) return [];
  return shuffled(words, rand)
    .slice(0, limit)
    .map((w) => {
      const others = shuffled(distinct.filter((e) => e !== w.es), rand).slice(0, 3);
      const options = shuffled([w.es, ...others], rand);
      return { hanzi: w.hanzi, pinyin: w.pinyin, options, answer: options.indexOf(w.es) };
    });
}

/** Ejercicios fiables: el profesor dio la respuesta y el audio se oía (no «confianza baja»). */
function reliable(c: CatchUpClass) {
  return c.pkg.exercises.filter((e) => e.confidence !== "baja");
}

/** Palabras de un solo carácter que un principiante ya maneja: nunca se funden con las de al lado. */
const COMMON_SINGLE = new Set("我你您他她它们的地得是在有不没很也都和跟对去来回到要想会能可吗呢吧了过着个这那哪谁几两一二三四五六七八九十百千吃喝看听说读写买卖做叫给送用玩住教学笑哭好大小高矮美多少家人书水茶饭钱课笔车");

/**
 * Los nombres propios que no están en el diccionario salen cortados carácter a carácter (马 / 德 / 里): dos o más
 * caracteres sueltos seguidos que no son palabras conocidas se vuelven a juntar en una sola ficha.
 */
export function mergeUnknownRuns(tokens: readonly string[], known: ReadonlySet<string> = COMMON_SINGLE): string[] {
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length >= 2) out.push(run.join(""));
    else out.push(...run);
    run = [];
  };
  for (const t of tokens) {
    if ([...t].length === 1 && !known.has(t) && !COMMON_SINGLE.has(t)) run.push(t);
    else {
      flush();
      out.push(t);
    }
  }
  flush();
  return out;
}

/**
 * «Ordena la frase»: frases corregidas en clase escritas solo en hanzi, cortadas en palabras con `segment`
 * (el segmentador del motor de corrección). Se quedan las de 3 a 8 fichas y nunca salen ya ordenadas.
 */
export function orderItems(classes: readonly CatchUpClass[], segment: (zh: string) => string[], rand: () => number, limit = 10): OrderItem[] {
  const out: OrderItem[] = [];
  const seen = new Set<string>();
  const known = new Set(classes.flatMap((c) => c.pkg.vocab.map((v) => v.hanzi)));
  for (const c of classes)
    for (const e of reliable(c)) {
      // con varias respuestas (pregunta y respuesta, frase corta y larga) no se sabe cuál corresponde al enunciado
      if (e.teacherAnswer.length !== 1) continue;
      const zh = e.teacherAnswer[0].replace(PUNCT, "");
      if (!HAN_ONLY.test(zh) || seen.has(zh)) continue;
      const tokens = mergeUnknownRuns(segment(zh), known);
      if (tokens.length < 3 || tokens.length > 8 || tokens.join("") !== zh) continue;
      seen.add(zh);
      let order = tokens.map((_, i) => i);
      for (let tries = 0; tries < 6; tries++) {
        order = shuffled(order, rand);
        if (order.map((i) => tokens[i]).join("") !== zh) break;
      }
      if (order.map((i) => tokens[i]).join("") === zh) continue; // todas las fichas iguales: no hay nada que ordenar
      out.push({ es: e.es, tokens, shuffled: order, noteId: c.noteId, clip: e.clip });
    }
  return shuffled(out, rand).slice(0, limit);
}

/** ¿Están las fichas elegidas en un orden correcto? (compara el texto: dos fichas iguales son intercambiables) */
export function orderIsRight(item: Pick<OrderItem, "tokens">, picked: readonly number[]): boolean {
  return picked.length === item.tokens.length && picked.map((i) => item.tokens[i]).join("") === item.tokens.join("");
}

/** «Dilo en chino»: los ejercicios corregidos en clase, de la clase más antigua a la más reciente. */
export function sayItems(classes: readonly CatchUpClass[]): SayItem[] {
  return classes.flatMap((c) =>
    reliable(c).map((e) => ({ es: e.es, answers: e.teacherAnswer, explanationEs: e.explanationEs, noteId: c.noteId, classDate: c.pkg.classDate, clip: e.clip, t: e.t })),
  );
}
