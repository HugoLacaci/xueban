/**
 * Hojas para imprimir: pinyin de una frase tal como se escribe en un libro de texto (palabra a palabra, no sílaba a
 * sílaba, y con los nombres en letras latinas y la puntuación en su sitio). En papel no hay audio ni diccionario
 * emergente, así que el pinyin tiene que estar bien: manda el del vocabulario de la clase (el que dio el profesor) y
 * el resto sale de pinyin-pro leyendo la frase entera, que es como acierta los caracteres con varias lecturas.
 */
import { lexicalPinyinPerChar } from "@/lib/languages/zh/pinyin/convert";
import { segment, type Lexicon } from "@/lib/segment";
import { defaultLexicon } from "@/lib/correction/lexicon";
import type { CatchUpClass } from "./catch-up";

const HAN = /[㐀-鿿]/;
const HAN_RUN = /[㐀-鿿]+/g;
const PUNCT: Record<string, string> = { "，": ", ", "。": ". ", "？": "? ", "！": "! ", "、": ", ", "：": ": ", "；": "; ", "（": " (", "）": ") ", "“": "«", "”": "»", "／": " / " };
/**
 * Palabras de un carácter con lectura fija a este nivel. pinyin-pro lee la frase entera y a veces las pega a la
 * palabra de al lado (看 + 家人 → «kān», de 看家 «guardar la casa»); sueltas, se leen así.
 */
const SINGLE: Record<string, string> = { 看: "kàn", 教: "jiāo", 好: "hǎo", 要: "yào", 会: "huì", 大: "dà", 都: "dōu", 还: "hái", 没: "méi", 和: "hé", 长: "cháng", 少: "shǎo", 只: "zhǐ", 了: "le", 的: "de", 着: "zhe" };
const VOWEL_START = /^[aeoāáǎàēéěèōóǒò]/i;

/** Sílabas de una palabra pegadas, con apóstrofo donde hace falta (西安 → Xī'ān). */
function joinSyllables(syllables: string[]): string {
  return syllables.filter(Boolean).reduce((word, s) => word + (word && VOWEL_START.test(s) ? "'" : "") + s, "");
}

/** Pinyin que dio el profesor para cada palabra de esas clases (gana la clase más reciente). */
export function classPinyin(classes: readonly CatchUpClass[]): Map<string, string> {
  const known = new Map<string, string>();
  for (const c of classes) for (const v of c.pkg.vocab) if (v.pinyin && !/[^㐀-鿿]/.test(v.hanzi)) known.set(v.hanzi, v.pinyin.trim());
  return known;
}

function runPinyin(run: string, known: ReadonlyMap<string, string>, lexicon: Lexicon): string {
  const chars = Array.from(run);
  const per = lexicalPinyinPerChar(run);
  // «A 不 A(B)»: el primer A se lee como el segundo (漂不漂亮 → piào bù piàoliang)
  for (let i = 0; i + 2 < chars.length; i++) if (chars[i + 1] === "不" && chars[i] === chars[i + 2] && per[i + 2]) per[i] = per[i + 2];
  const lex: Lexicon = { has: (w) => known.has(w) || lexicon.has(w), maxLen: Math.max(lexicon.maxLen, ...[...known.keys()].map((k) => Array.from(k).length), 1) };
  const out: string[] = [];
  let i = 0;
  for (const tok of segment(run, lex)) {
    const n = Array.from(tok.text).length;
    const fromClass = known.get(tok.text);
    // dentro de «A 不 AB» la palabra AB conserva su lectura; fuera de eso, la del profesor
    out.push(fromClass ?? SINGLE[tok.text] ?? joinSyllables(per.slice(i, i + n)));
    i += n;
  }
  return out.filter(Boolean).join(" ");
}

/** «Letizia 漂不漂亮？» → «Letizia piào bù piàoliang?». */
export function linePinyin(zh: string, known: ReadonlyMap<string, string> = new Map(), lexicon: Lexicon = defaultLexicon()): string {
  if (!HAN.test(zh)) return "";
  let out = "";
  let last = 0;
  for (const m of zh.matchAll(HAN_RUN)) {
    const i = m.index ?? 0;
    out += `${zh.slice(last, i)} ${runPinyin(m[0], known, lexicon)} `;
    last = i + m[0].length;
  }
  out += zh.slice(last);
  out = out
    .replace(/[，。？！、：；（）“”／]/g, (p) => PUNCT[p])
    .replace(/\s+/g, " ")
    .replace(/ ([,.?!;:)»])/g, "$1")
    .replace(/([(«]) /g, "$1")
    .trim();
  // mayúscula al empezar y detrás de punto, interrogación o barra
  return out.replace(/(^|[.?!/] )(\p{Ll})/gu, (_, pre: string, ch: string) => pre + ch.toUpperCase());
}

/** «是 在, 朋友 (amigo)…» → las palabras en caracteres, sueltas. Sirve para pegar el vocabulario de otras hojas. */
export function wordSet(text: string): Set<string> {
  return new Set(text.match(HAN_RUN) ?? []);
}

/**
 * Vocabulario que toca imprimir en cada clase: sin lo desmarcado al importar, sin lo que ya se tiene en papel
 * (`owned`) y sin repetir una palabra que ya salió en una clase anterior de la misma tanda.
 */
export function newVocabByClass(classes: readonly CatchUpClass[], owned: ReadonlySet<string> = new Set()): CatchUpClass["pkg"]["vocab"][] {
  const seen = new Set(owned);
  return classes.map((c) =>
    c.pkg.vocab.filter((v) => {
      if (c.excluded?.has(`word:${v.hanzi}`) || seen.has(v.hanzi)) return false;
      seen.add(v.hanzi);
      return true;
    }),
  );
}

export type PrintBlock = { type: "table"; head: string[]; rows: string[][] } | { type: "list"; items: string[] } | { type: "p"; text: string };

const LIST_ITEM = /^(?:[0-9]+[.]|[-*]) +/;
const TABLE_RULE = /^[|][ :|-]+[|]$/;

/** Markdown sencillo de los apuntes vivos (tablas, listas numeradas y párrafos) en bloques para maquetar en papel. */
export function printBlocks(markdown: string): PrintBlock[] {
  const cells = (line: string) => {
    const parts = line.split("|").map((c) => c.trim());
    return parts.slice(1, parts.length - 1);
  };
  const blocks: PrintBlock[] = [];
  for (const raw of markdown.normalize("NFC").split("\n")) {
    const line = raw.trim();
    const last = blocks[blocks.length - 1];
    if (!line) continue;
    if (line.startsWith("|")) {
      if (TABLE_RULE.test(line)) continue; // la fila de guiones
      if (last?.type === "table") last.rows.push(cells(line));
      else blocks.push({ type: "table", head: cells(line), rows: [] });
    } else if (LIST_ITEM.test(line)) {
      const item = line.replace(LIST_ITEM, "");
      if (last?.type === "list") last.items.push(item);
      else blocks.push({ type: "list", items: [item] });
    } else blocks.push({ type: "p", text: line });
  }
  return blocks;
}
