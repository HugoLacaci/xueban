/**
 * npm run chars:route → content/zh/char-route.json
 *
 * Ruta de caracteres recomendada (ver docs/RUTA_CARACTERES.md):
 *  1. Etapas = niveles del HSK 3.0 de la app (public/data/zh/hsk.json, chars["3.0"], niveles 1–6).
 *  2. A cada etapa se suman los caracteres de altísima frecuencia que el HSK deja para más tarde
 *     (top 120 / 300 / 500 / 800 / 1100 / 1400 por frecuencia que aún no estén en la ruta).
 *  3. Dentro de cada etapa: η = frecuencia / (1 + 0,1·trazos) (Loach y Wang, 2016) y, después, los componentes
 *     que también están en la etapa antes que los caracteres que los contienen.
 *  4. Nivel de escritura del HSK 3.0 (ivankra/hsk30, MIT: .cache/data/hsk30/hsk30-chars.csv).
 *
 * Frecuencia de caracteres: mezcla al 50 % de texto escrito (frecuencias de palabra del diccionario de jieba,
 * .cache/data/jieba-dict.txt, MIT) y lengua cotidiana (frases de Tatoeba, .cache/data/cmn_sentences.tsv, CC BY 2.0 FR).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { orderByComponents, type RouteChar, type RouteData } from "../lib/hanzi/route";

const ROOT = path.resolve(import.meta.dirname, "..");
const HAN = /[㐀-鿿]/;

// 1) frecuencia: mitad texto escrito (jieba), mitad frases cotidianas (Tatoeba, más cerca de los subtítulos de SUBTLEX-CH)
const written = new Map<string, number>();
for (const line of readFileSync(path.join(ROOT, ".cache/data/jieba-dict.txt"), "utf8").split("\n")) {
  const [w, n] = line.split(" ");
  const k = Number(n);
  if (!w || !k) continue;
  for (const c of Array.from(w)) if (HAN.test(c)) written.set(c, (written.get(c) ?? 0) + k);
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const OpenCC = require("opencc-js") as typeof import("opencc-js");
const t2s = OpenCC.Converter({ from: "tw", to: "cn" });
const spoken = new Map<string, number>();
for (const line of readFileSync(path.join(ROOT, ".cache/data/cmn_sentences.tsv"), "utf8").split("\n")) {
  const text = line.split("\t")[2];
  if (!text) continue;
  for (const c of Array.from(t2s(text).replace(/汤姆|玛丽|约翰|杰克|比尔/g, ""))) if (HAN.test(c)) spoken.set(c, (spoken.get(c) ?? 0) + 1);
}
const sumOf = (m: Map<string, number>) => Array.from(m.values()).reduce((a, b) => a + b, 0);
const tw = sumOf(written);
const ts = sumOf(spoken);
const freq = new Map<string, number>();
for (const c of new Set([...written.keys(), ...spoken.keys()])) freq.set(c, 0.5 * ((written.get(c) ?? 0) / tw) + 0.5 * ((spoken.get(c) ?? 0) / ts));
const total = Array.from(freq.values()).reduce((a, b) => a + b, 0);
const byFreq = Array.from(freq.entries()).sort((a, b) => b[1] - a[1]);
const rank = new Map(byFreq.map(([c], i) => [c, i]));

// 2) descomposición y trazos (Make Me a Hanzi)
const comps = new Map<string, string[]>();
const strokes = new Map<string, number>();
for (const line of readFileSync(path.join(ROOT, ".cache/data/mmah-dictionary.txt"), "utf8").split("\n")) {
  if (!line.trim()) continue;
  const d = JSON.parse(line) as { character: string; decomposition: string };
  comps.set(d.character, Array.from(d.decomposition ?? "").filter((x) => HAN.test(x) && x !== d.character));
}
const hanziJson = JSON.parse(readFileSync(path.join(ROOT, "public/data/zh/hanzi.json"), "utf8")) as Record<string, { strokes?: number; s?: number }> | { character: string; strokes: number }[];
if (Array.isArray(hanziJson)) for (const h of hanziJson) strokes.set(h.character, h.strokes);
else for (const [c, h] of Object.entries(hanziJson)) strokes.set(c, h.strokes ?? h.s ?? 8);

// 3) niveles de escritura
const writing = new Map<string, number>();
const csv = path.join(ROOT, ".cache/data/hsk30/hsk30-chars.csv");
if (existsSync(csv)) {
  for (const line of readFileSync(csv, "utf8").split("\n").slice(1)) {
    const [c, , wl] = line.split(",");
    if (c && Number(wl)) writing.set(c, Number(wl));
  }
} else console.warn("Sin .cache/data/hsk30/hsk30-chars.csv: la ruta no tendrá niveles de escritura.");

// 4) etapas
const hsk = JSON.parse(readFileSync(path.join(ROOT, "public/data/zh/hsk.json"), "utf8")) as { chars: Record<string, Record<string, string[]>> };
const TOPS = [100, 300, 500, 800, 1100, 1400];
const placed = new Set<string>();
const route: RouteChar[] = [];
const eta = (c: string) => (freq.get(c) ?? 0) / (1 + 0.1 * (strokes.get(c) ?? 8));
for (let s = 1; s <= 6; s++) {
  const level = (hsk.chars["3.0"][String(s)] ?? []).filter((c) => HAN.test(c) && !placed.has(c));
  const inLevel = new Set(level);
  const extras = byFreq
    .slice(0, TOPS[s - 1])
    .map(([c]) => c)
    .filter((c) => !placed.has(c) && !inLevel.has(c) && comps.has(c));
  const stage = [...level, ...extras].sort((a, b) => eta(b) - eta(a));
  const ordered = orderByComponents(stage, (c) => comps.get(c) ?? []);
  const extraSet = new Set(extras);
  for (const c of ordered) {
    placed.add(c);
    const r: RouteChar = { c, s };
    if (extraSet.has(c)) r.x = 1;
    const w = writing.get(c);
    if (w) r.w = w;
    route.push(r);
  }
}

const TOP_N = 4000;
const data: RouteData = {
  version: 1,
  source: "HSK 3.0 (hsk.json) + alta frecuencia (½ jieba, ½ frases de Tatoeba) · orden η = f/(1+0,1·trazos) con componentes primero (Loach y Wang, 2016) · escritura: ivankra/hsk30",
  route,
  freqChars: byFreq.slice(0, TOP_N).map(([c]) => c).join(""),
  freqPpm: byFreq.slice(0, TOP_N).map(([, n]) => Math.round((n / total) * 1_000_000)),
};
writeFileSync(path.join(ROOT, "content/zh/char-route.json"), JSON.stringify(data));

// informe
const cov = (list: string[]) => list.reduce((a, c) => a + (freq.get(c) ?? 0), 0) / total;
const pct = (x: number) => `${(x * 100).toFixed(1)} %`;
const routeChars = route.map((r) => r.c);
console.log(`Ruta: ${route.length} caracteres (${route.filter((r) => r.x).length} adelantados por frecuencia, ${route.filter((r) => r.w).length} con nivel de escritura)`);
for (const n of [100, 300, 500, 1000, 1500]) {
  console.log(`  primeros ${n}: ruta ${pct(cov(routeChars.slice(0, n)))} · solo frecuencia ${pct(cov(byFreq.slice(0, n).map(([c]) => c)))}`);
}
for (let s = 1; s <= 6; s++) {
  const upTo = route.filter((r) => r.s <= s).map((r) => r.c);
  const hskOnly = Object.entries(hsk.chars["3.0"]).filter(([l]) => Number(l) <= s).flatMap(([, v]) => v);
  console.log(`  etapa ${s}: ${upTo.length} car. → ${pct(cov(upTo))} (solo HSK: ${hskOnly.length} → ${pct(cov(hskOnly))})`);
}
console.log("  primeros 40:", routeChars.slice(0, 40).join(""));
console.log("  adelantados etapa 1:", route.filter((r) => r.s === 1 && r.x).map((r) => r.c).join(""));
void rank;
