/**
 * Repaso espaciado con ts-fsrs (FSRS-6). Convierte entre nuestras tarjetas (Dexie) y las de ts-fsrs,
 * programa repasos, registra logs y construye la cola de sesión (pendientes + nuevas del día).
 */
import { wordCategories } from "@/lib/db/word-categories";
import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card as FCard, type Grade, type RecordLogItem } from "ts-fsrs";
import { getActiveLang } from "@/lib/languages/registry";
import { db, type Card, type CardType, type ReviewLog, bumpDaily, todayKey } from "@/lib/db";

export type { Grade };
export { Rating, State };

export interface SchedulerOptions {
  retention?: number; // 0.7–0.97
  maxInterval?: number; // días
}

export function makeScheduler(opts: SchedulerOptions = {}) {
  const params = generatorParameters({
    request_retention: opts.retention ?? 0.9,
    maximum_interval: opts.maxInterval ?? 365,
    enable_fuzz: true,
    enable_short_term: true,
  });
  return fsrs(params);
}

export function toFsrs(c: Card): FCard {
  return {
    due: new Date(c.due),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: c.elapsed_days,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state as State,
    last_review: c.last_review ? new Date(c.last_review) : undefined,
  };
}

export function fromFsrs(base: Card, f: FCard, now: number): Card {
  return {
    ...base,
    due: f.due.getTime(),
    stability: f.stability,
    difficulty: f.difficulty,
    elapsed_days: f.elapsed_days,
    scheduled_days: f.scheduled_days,
    learning_steps: f.learning_steps,
    reps: f.reps,
    lapses: f.lapses,
    state: f.state as Card["state"],
    last_review: f.last_review?.getTime(),
    updatedAt: now,
  };
}

export interface Preview {
  rating: Grade;
  label: string;
  interval: string; // "10 min", "3 d"
  due: number;
}

const LABELS: Record<Grade, string> = { [Rating.Again]: "Otra vez", [Rating.Hard]: "Difícil", [Rating.Good]: "Bien", [Rating.Easy]: "Fácil" };

export function formatInterval(ms: number): string {
  const min = ms / 60000;
  if (min < 1) return "<1 min";
  if (min < 60) return `${Math.round(min)} min`;
  const h = min / 60;
  if (h < 24) return `${Math.round(h)} h`;
  const d = h / 24;
  if (d < 30) return `${Math.round(d)} d`;
  const mo = d / 30;
  if (mo < 12) return `${mo.toFixed(mo < 3 ? 1 : 0)} mes${mo >= 2 ? "es" : ""}`;
  return `${(d / 365).toFixed(1)} a`;
}

/** Previsualiza los cuatro botones para una tarjeta. */
export function previewRatings(card: Card, opts: SchedulerOptions, now = Date.now()): Preview[] {
  const f = makeScheduler(opts);
  const rec = f.repeat(toFsrs(card), new Date(now));
  return ([Rating.Again, Rating.Hard, Rating.Good, Rating.Easy] as Grade[]).map((g) => {
    const item: RecordLogItem = rec[g];
    return { rating: g, label: LABELS[g], interval: formatInterval(item.card.due.getTime() - now), due: item.card.due.getTime() };
  });
}

/** Aplica una valoración: devuelve la tarjeta actualizada y el log (puro; no escribe en la BD). */
export function schedule(card: Card, rating: Grade, opts: SchedulerOptions, now = Date.now()): { card: Card; log: Omit<ReviewLog, "id"> } {
  const f = makeScheduler(opts);
  const rec = f.repeat(toFsrs(card), new Date(now));
  const item = rec[rating];
  const next = fromFsrs(card, item.card, now);
  const log: Omit<ReviewLog, "id"> = {
    lang: card.lang,
    cardId: card.id,
    wordId: card.wordId,
    rating,
    state: item.log.state as Card["state"],
    due: item.log.due.getTime(),
    stability: item.log.stability,
    difficulty: item.log.difficulty,
    elapsed_days: item.log.elapsed_days,
    last_elapsed_days: item.log.last_elapsed_days,
    scheduled_days: item.log.scheduled_days,
    review: item.log.review.getTime(),
  };
  return { card: next, log };
}

/** Aplica y persiste una valoración. */
export async function reviewCard(card: Card, rating: Grade, opts: SchedulerOptions, durationMs?: number): Promise<Card> {
  const now = Date.now();
  const { card: next, log } = schedule(card, rating, opts, now);
  await db.transaction("rw", db.cards, db.reviewLogs, db.daily, async () => {
    await db.cards.put(next);
    await db.reviewLogs.add({ ...log, durationMs });
    await bumpDaily({ reviews: 1, correct: rating >= Rating.Good ? 1 : 0, exercises: 0 }, card.lang);
  });
  return next;
}

/** Deshace la última valoración de una tarjeta (restaura desde el log anterior). */
export async function undoReview(prev: Card, logId?: number): Promise<void> {
  await db.transaction("rw", db.cards, db.reviewLogs, async () => {
    await db.cards.put(prev);
    if (logId !== undefined) await db.reviewLogs.delete(logId);
    else {
      const last = await db.reviewLogs.where("cardId").equals(prev.id).reverse().sortBy("review");
      if (last[0]?.id !== undefined) await db.reviewLogs.delete(last[0].id);
    }
  });
}

export interface QueueOptions {
  newPerDay: number;
  types?: CardType[];
  categories?: string[];
  wordIds?: string[];
  ankiIsSource?: boolean; // si Anki es la fuente de verdad, se excluyen tarjetas con estado en Anki
  limit?: number;
  includeNew?: boolean;
  /**
   * Separar hermanas (tarjetas de la misma palabra): en una sesión sale como mucho una tarjeta por palabra
   * (las demás pendientes esperan, como «enterrar hermanas» en Anki) y de una palabra nueva solo se introduce
   * primero el reconocimiento; producción, escritura, etc. entran otro día, cuando ya se ha repasado.
   * Evita que una tarjeta «chive» la respuesta de su hermana y que el repaso mida memoria a cortísimo plazo.
   */
  separateSiblings?: boolean;
}

/** Construye la cola de repaso: pendientes (ordenadas por due) + nuevas (hasta el cupo diario restante). */
export async function buildQueue(opts: QueueOptions, now = Date.now()): Promise<{ due: Card[]; fresh: Card[]; newToday: number }> {
  const all = await db.cards.where("lang").equals(getActiveLang()).toArray();
  const wordFilter = opts.wordIds ? new Set(opts.wordIds) : undefined;
  let words: Map<string, string[]> | undefined;
  if (opts.categories?.length) {
    const ws = await db.words.where("lang").equals(getActiveLang()).toArray();
    words = new Map(ws.map((w) => [w.id, wordCategories(w)]));
  }
  const ok = (c: Card) => {
    if (c.suspended) return false;
    if (opts.types && !opts.types.includes(c.type)) return false;
    if (wordFilter && !wordFilter.has(c.wordId)) return false;
    if (opts.categories?.length && words && !(words.get(c.wordId) ?? []).some((x) => opts.categories!.includes(x))) return false;
    if (opts.ankiIsSource && c.ankiState && c.ankiState !== "new") return false;
    return true;
  };
  let due = all.filter((c) => ok(c) && c.state !== 0 && c.due <= now).sort((a, b) => a.due - b.due);
  const sep = opts.separateSiblings && !opts.types?.length && !opts.wordIds?.length;
  const dueWords = new Set<string>();
  if (sep) {
    due = due.filter((c) => {
      if (dueWords.has(c.wordId)) return false;
      dueWords.add(c.wordId);
      return true;
    });
  }
  const today = await db.daily.get(`${getActiveLang()}:${todayKey()}`);
  const newToday = today?.newWords ?? 0;
  // nuevas introducidas hoy = tarjetas con first review hoy; aproximamos con reviewLogs de hoy en estado New
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const logsToday = await db.reviewLogs.where("[lang+review]").between([getActiveLang(), startOfDay.getTime()], [getActiveLang(), Infinity]).toArray();
  // Separando hermanas hay dos cupos diarios de newPerDay: palabras nuevas (su primera tarjeta) y hermanas
  // de palabras empezadas otro día. Sin separar, el cupo es de palabras y entran todas sus tarjetas a la vez.
  const introducedTodayCards = new Set(logsToday.filter((l) => l.state === 0).map((l) => l.cardId));
  const seenBefore = new Set<string>();
  if (sep) for (const c of all) if (c.state !== 0 && !introducedTodayCards.has(c.id)) seenBefore.add(c.wordId);
  const introducedWords = new Set(logsToday.filter((l) => l.state === 0).map((l) => l.wordId));
  const newWordsToday = sep ? Array.from(introducedWords).filter((w) => !seenBefore.has(w)).length : introducedWords.size;
  const siblingsToday = sep ? logsToday.filter((l) => l.state === 0 && seenBefore.has(l.wordId)).length : 0;
  // Freno (separando hermanas): con más de 15× el cupo en repasos pendientes, como mucho 2 palabras nuevas.
  const quota = sep && due.length > opts.newPerDay * 15 ? Math.min(2, opts.newPerDay) : opts.newPerDay;
  const remainingNew = Math.max(0, quota - newWordsToday);
  const remainingSiblings = Math.max(0, quota - siblingsToday);
  let fresh: Card[] = [];
  if (opts.includeNew !== false && (remainingNew > 0 || remainingSiblings > 0)) {
    // agrupar por palabra, en orden de creación
    const byWord = new Map<string, Card[]>();
    for (const c of all) {
      if (!ok(c) || c.state !== 0) continue;
      byWord.set(c.wordId, [...(byWord.get(c.wordId) ?? []), c]);
    }
    let wordsOrdered = Array.from(byWord.entries()).sort((a, b) => a[1][0].createdAt - b[1][0].createdAt || a[0].localeCompare(b[0]));
    if (sep && getActiveLang() === "zh") {
      // i+1 de caracteres: primero las palabras nuevas con 0–1 caracteres desconocidos (reutilizan lo que ya sabes);
      // dentro de cada grupo se respeta el orden de alta (el de tus clases).
      const ws = await db.words.where("lang").equals("zh").toArray();
      const hanziOf = new Map(ws.map((w) => [w.id, w.hanzi]));
      const knownChars = new Set<string>();
      const startedWords = new Set(all.filter((c) => c.state !== 0).map((c) => c.wordId));
      for (const id of startedWords) for (const ch of Array.from(hanziOf.get(id) ?? "")) knownChars.add(ch);
      for (const s of await db.charStates.where("lang").equals("zh").toArray()) if (s.known || s.read || s.write) knownChars.add(s.hanzi);
      const unknown = (wordId: string) => Array.from(hanziOf.get(wordId) ?? "").filter((ch) => /[㐀-鿿]/.test(ch) && !knownChars.has(ch)).length;
      const bucket = new Map(wordsOrdered.map(([id]) => [id, unknown(id) <= 1 ? 0 : 1]));
      wordsOrdered = [...wordsOrdered].sort((a, b) => bucket.get(a[0])! - bucket.get(b[0])!); // sort estable
    }
    if (sep) {
      const started = new Set(all.filter((c) => c.state !== 0).map((c) => c.wordId));
      let words = 0;
      let siblings = 0;
      for (const [wordId, cards] of wordsOrdered) {
        if (dueWords.has(wordId)) continue; // ya sale una hermana en esta sesión
        const first = cards.sort((a, b) => typeOrder(a.type) - typeOrder(b.type))[0];
        if (!started.has(wordId)) {
          if (words >= remainingNew) continue;
          words++;
          fresh.push(first);
        } else if (seenBefore.has(wordId)) {
          if (siblings >= remainingSiblings) continue;
          siblings++;
          fresh.push(first);
        } // empezada hoy: sus hermanas entran otro día
      }
    } else if (remainingNew > 0) {
      for (const [, cards] of wordsOrdered.slice(0, remainingNew)) fresh.push(...cards.sort((a, b) => typeOrder(a.type) - typeOrder(b.type)));
    }
  }
  if (opts.limit) {
    due.splice(opts.limit);
    fresh = fresh.slice(0, Math.max(0, opts.limit - due.length));
  }
  return { due, fresh, newToday };
}

function typeOrder(t: CardType): number {
  return ["recognition", "listening", "sentence", "production", "writing"].indexOf(t);
}

/** Intercala tarjetas pendientes y nuevas para la sesión (nueva cada ~3 repasos). */
export function interleave(due: Card[], fresh: Card[]): Card[] {
  const out: Card[] = [];
  let i = 0;
  let j = 0;
  while (i < due.length || j < fresh.length) {
    for (let k = 0; k < 3 && i < due.length; k++) out.push(due[i++]);
    if (j < fresh.length) out.push(fresh[j++]);
  }
  return out;
}

export function emptyFsrsCard(now = Date.now()): FCard {
  return createEmptyCard(new Date(now));
}
