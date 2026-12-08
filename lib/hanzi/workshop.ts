/**
 * Taller de hanzi 写字工坊: lógica pura (sin React) de la práctica de escritura.
 *
 * Método (ver docs/TALLER_HANZI.md):
 *  - Andamiaje que se retira: observar → calcar (con contorno) → copiar (sin contorno, con modelo) → de memoria.
 *  - Recuperación activa espaciada: solo la escritura de memoria se valora y se programa con FSRS.
 *  - Componentes antes que compuestos: si un carácter nuevo contiene a otro carácter nuevo, va primero el componente.
 *  - Recuperación expandida dentro de la sesión: la escritura de memoria de un carácter nuevo llega después
 *    de estudiar el siguiente (hay un hueco entre aprender y recordar).
 *  - Valoración automática por fallos de trazo; la pista o el «no me acuerdo» cuentan como fallo.
 */
import { createEmptyCard, Rating, State, type Card as FCard, type Grade } from "ts-fsrs";
import { makeScheduler } from "@/lib/fsrs/scheduler";

export { Rating, State };
export type { Grade };

/** Estado FSRS de la escritura de un carácter (se guarda en charStates.write). */
import type { WriteSrs } from "@/lib/db/schema";
export type { WriteSrs };

/** Fallos totales a partir de los que la escritura cuenta como no recordada. */
export const AGAIN_MISTAKES = 3;
/** Olvidos a partir de los que el carácter es «rebelde» y conviene una mnemotecnia por componentes. */
export const LEECH_LAPSES = 4;

export interface Performance {
  mistakes: number;
  /** Se mostró la pista de algún trazo (Hanzi Writer la enseña tras varios fallos en el mismo trazo). */
  hinted: boolean;
  /** Pulsó «No me acuerdo». */
  gaveUp: boolean;
}

/** Valoración automática de una escritura de memoria. */
export function gradeWriting(p: Performance): Grade {
  if (p.gaveUp || p.hinted || p.mistakes >= AGAIN_MISTAKES) return Rating.Again;
  if (p.mistakes > 0) return Rating.Hard;
  return Rating.Good;
}

function toF(s: WriteSrs): FCard {
  return {
    due: new Date(s.due),
    stability: s.stability,
    difficulty: s.difficulty,
    elapsed_days: s.elapsed_days,
    scheduled_days: s.scheduled_days,
    learning_steps: s.learning_steps,
    reps: s.reps,
    lapses: s.lapses,
    state: s.state as State,
    last_review: s.last_review ? new Date(s.last_review) : undefined,
  };
}

/** Programa la siguiente escritura con FSRS. */
export function scheduleWrite(prev: WriteSrs | undefined, grade: Grade, now = Date.now(), retention = 0.9): WriteSrs {
  const base = prev ? toF(prev) : createEmptyCard(new Date(now));
  const next = makeScheduler({ retention }).repeat(base, new Date(now))[grade].card;
  return {
    due: next.due.getTime(),
    stability: next.stability,
    difficulty: next.difficulty,
    elapsed_days: next.elapsed_days,
    scheduled_days: next.scheduled_days,
    learning_steps: next.learning_steps,
    reps: next.reps,
    lapses: next.lapses,
    state: next.state,
    last_review: now,
    introduced: prev?.introduced ?? now,
    lastGrade: grade,
  };
}

export const isDue = (s: WriteSrs | undefined, now = Date.now()) => Boolean(s && s.due <= now);
export const isLeech = (s: WriteSrs | undefined) => Boolean(s && s.lapses >= LEECH_LAPSES);
/** «Sé escribirlo»: ya en repaso y la última vez salió bien. */
export const canWriteFrom = (s: WriteSrs | undefined) => Boolean(s && s.state === State.Review && (s.lastGrade ?? 0) >= Rating.Good);

export function startOfDay(now = Date.now()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Caracteres nuevos ya introducidos hoy (para el cupo diario). */
export function introducedToday(states: { write?: WriteSrs }[], now = Date.now()): number {
  const t = startOfDay(now);
  return states.filter((s) => s.write && s.write.introduced >= t).length;
}

/**
 * Ordena los candidatos para que los componentes vayan antes que los caracteres que los contienen
 * (solo cuando el componente también es candidato). Conserva el orden original en lo demás.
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

export interface PickOptions {
  /** Cola explícita (textos pegados, tarjetas rebeldes, enlaces): va primero. */
  queued: string[];
  /** Candidatos de la fuente elegida (mazo o lista HSK), en su orden. */
  pool: string[];
  /** Caracteres que ya tienen estado de escritura (no son nuevos). */
  started: Set<string>;
  limit: number;
  componentsOf: (c: string) => string[];
}

/** Elige los caracteres nuevos de la sesión. */
export function pickNewChars(o: PickOptions): string[] {
  if (o.limit <= 0) return [];
  const seen = new Set<string>();
  const cand: string[] = [];
  for (const c of [...o.queued, ...o.pool]) {
    if (seen.has(c) || o.started.has(c) || !/[㐀-鿿]/.test(c)) continue;
    seen.add(c);
    cand.push(c);
  }
  // Solo se reordena dentro de la ventana que se va a usar (más un margen) para no saltar al final de la lista.
  const window = cand.slice(0, o.limit * 3);
  return orderByComponents(window, o.componentsOf).slice(0, o.limit);
}

export type Step = "observe" | "trace" | "copy" | "recall";
export interface SessionItem {
  char: string;
  step: Step;
  isNew: boolean;
}

/**
 * Plan de sesión. Cada carácter nuevo: observar → calcar → copiar, y su escritura de memoria llega
 * después del bloque del siguiente carácter, con repasos pendientes intercalados.
 */
export function planSession(newChars: string[], dueChars: string[]): SessionItem[] {
  const out: SessionItem[] = [];
  const reviews = dueChars.filter((c) => !newChars.includes(c));
  const pending: string[] = [];
  const recallNew = (c: string) => out.push({ char: c, step: "recall", isNew: true });
  const review = (n: number) => {
    for (const c of reviews.splice(0, n)) out.push({ char: c, step: "recall", isNew: false });
  };
  for (const c of newChars) {
    out.push({ char: c, step: "observe", isNew: true }, { char: c, step: "trace", isNew: true }, { char: c, step: "copy", isNew: true });
    if (pending.length) recallNew(pending.shift()!);
    review(2);
    pending.push(c);
  }
  while (pending.length) {
    review(1);
    recallNew(pending.shift()!);
  }
  review(reviews.length);
  return out;
}

/**
 * Tras un fallo en la escritura de memoria: copiar de nuevo y volver a intentarlo unas tarjetas después
 * (corrección inmediata + nueva recuperación).
 */
export function requeueAfterFail(queue: SessionItem[], idx: number, char: string, gap = 3): SessionItem[] {
  const q = [...queue];
  const at = Math.min(q.length, idx + 1);
  q.splice(at, 0, { char, step: "copy", isNew: false });
  q.splice(Math.min(q.length, at + 1 + gap), 0, { char, step: "recall", isNew: false });
  return q;
}

export interface TextCoverage {
  total: number; // caracteres chinos del texto (con repeticiones)
  known: number;
  unique: { char: string; count: number; known: boolean }[];
}

/** Cobertura de un texto: cuántos de sus caracteres reconoces. */
export function textCoverage(text: string, isKnown: (c: string) => boolean): TextCoverage {
  const counts = new Map<string, number>();
  let total = 0;
  let known = 0;
  for (const c of Array.from(text)) {
    if (!/[㐀-鿿]/.test(c)) continue;
    total++;
    if (isKnown(c)) known++;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const unique = Array.from(counts.entries())
    .map(([char, count]) => ({ char, count, known: isKnown(char) }))
    .sort((a, b) => b.count - a.count);
  return { total, known, unique };
}

/** Contexto de palabra para escribir de memoria: la palabra con el carácter objetivo tapado. */
export function blankInWord(word: string, char: string): string {
  return Array.from(word)
    .map((c) => (c === char ? "＿" : c))
    .join("");
}

/** Mejor palabra del mazo para dar contexto: la más corta que contiene el carácter (y no es él solo). */
export function contextWord<W extends { hanzi: string }>(char: string, words: Iterable<W>): W | undefined {
  let best: W | undefined;
  for (const w of words) {
    if (w.hanzi === char || !w.hanzi.includes(char)) continue;
    if (!best || Array.from(w.hanzi).length < Array.from(best.hanzi).length) best = w;
  }
  return best;
}
