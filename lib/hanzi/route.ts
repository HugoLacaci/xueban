/**
 * Ruta de caracteres 汉字路线: orden recomendado para aprender hanzi (datos en content/zh/char-route.json,
 * generados por scripts/build-char-route.ts) y cobertura de texto.
 *
 * Método (docs/RUTA_CARACTERES.md): por etapas del HSK 3.0 (lo que pide el examen y la escuela) más los caracteres
 * de muy alta frecuencia que el HSK deja para después; dentro de cada etapa, orden de Loach y Wang (2016):
 * η = frecuencia / coste (1 + 0,1·trazos) y después los componentes antes que los caracteres que los contienen.
 * Sin dependencias de Dexie ni de React: se usa también desde el script de datos.
 */

/**
 * Ordena para que los componentes vayan antes que los caracteres que los contienen (solo cuando el componente
 * también está en la lista). Conserva el orden original en lo demás.
 */
export function orderByComponents(chars: string[], componentsOf: (c: string) => string[]): string[] {
  const set = new Set(chars);
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (c: string, depth: number) => {
    if (seen.has(c) || depth > 6) return;
    for (const p of componentsOf(c)) if (set.has(p) && p !== c) visit(p, depth + 1);
    if (!seen.has(c)) {
      seen.add(c);
      out.push(c);
    }
  };
  for (const c of chars) visit(c, 0);
  return out;
}

export interface RouteChar {
  /** carácter */
  c: string;
  /** etapa 1–6 (≈ nivel HSK 3.0) */
  s: number;
  /** 1 = no está en el HSK de esta etapa: se adelanta por su altísima frecuencia */
  x?: 1;
  /** nivel de escritura del HSK 3.0 (1 elemental, 2 intermedio, 3 avanzado); ausente = solo leer */
  w?: number;
}

export interface RouteData {
  version: number;
  source: string;
  route: RouteChar[];
  /** caracteres por frecuencia descendente (los ~4000 primeros) */
  freqChars: string;
  /** cuota de cada carácter de freqChars sobre el total, en partes por millón */
  freqPpm: number[];
}

let cache: Promise<RouteData> | undefined;
export function loadRoute(): Promise<RouteData> {
  if (!cache)
    cache = import("@/content/zh/char-route.json").then((m) => (m.default ?? m) as unknown as RouteData).catch(() => {
      cache = undefined;
      return { version: 0, source: "", route: [], freqChars: "", freqPpm: [] };
    });
  return cache;
}

/** Cuota de un texto típico (0–1) que cubren los caracteres dados. */
export function coverageOf(known: Iterable<string>, data: Pick<RouteData, "freqChars" | "freqPpm">): number {
  const idx = new Map<string, number>();
  Array.from(data.freqChars).forEach((c, i) => idx.set(c, i));
  let ppm = 0;
  const seen = new Set<string>();
  for (const c of known) {
    if (seen.has(c)) continue;
    seen.add(c);
    const i = idx.get(c);
    if (i !== undefined) ppm += data.freqPpm[i];
  }
  return Math.min(1, ppm / 1_000_000);
}

/** Cobertura acumulada al aprender los n primeros caracteres de una lista. */
export function coverageCurve(list: string[], data: Pick<RouteData, "freqChars" | "freqPpm">, points: number[]): { n: number; cov: number }[] {
  return points.map((n) => ({ n, cov: coverageOf(list.slice(0, n), data) }));
}

/** Siguientes caracteres de la ruta que aún no se han empezado (en orden). */
export function nextInRoute(route: RouteChar[], started: (c: string) => boolean, limit: number, filter?: (r: RouteChar) => boolean): RouteChar[] {
  const out: RouteChar[] = [];
  for (const r of route) {
    if (out.length >= limit) break;
    if (started(r.c) || (filter && !filter(r))) continue;
    out.push(r);
  }
  return out;
}

/** Etapa actual: la primera con caracteres sin empezar, con su progreso. */
export function routeProgress(route: RouteChar[], done: (c: string) => boolean): { stage: number; doneInStage: number; totalInStage: number; done: number; total: number } {
  let stage = 0;
  let doneAll = 0;
  const per = new Map<number, { d: number; t: number }>();
  for (const r of route) {
    const p = per.get(r.s) ?? { d: 0, t: 0 };
    p.t++;
    if (done(r.c)) {
      p.d++;
      doneAll++;
    }
    per.set(r.s, p);
  }
  for (const [s, p] of Array.from(per.entries()).sort((a, b) => a[0] - b[0])) {
    if (p.d < p.t) {
      stage = s;
      break;
    }
  }
  if (!stage) stage = Math.max(0, ...per.keys());
  const p = per.get(stage) ?? { d: 0, t: 0 };
  return { stage, doneInStage: p.d, totalInStage: p.t, done: doneAll, total: route.length };
}
