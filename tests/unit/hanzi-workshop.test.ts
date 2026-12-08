import { beforeEach, describe, expect, it } from "vitest";
import { db, ensureSeeded } from "@/lib/db";
import { buildQueue, Rating as R, reviewCard } from "@/lib/fsrs/scheduler";
import {
  blankInWord,
  contextWord,
  gradeWriting,
  isLeech,
  LEECH_LAPSES,
  orderByComponents,
  pickNewChars,
  planReadSession,
  planSession,
  Rating,
  requeueAfterFail,
  scheduleWrite,
  textCoverage,
} from "@/lib/hanzi/workshop";

const COMPS: Record<string, string[]> = { 好: ["女", "子"], 妈: ["女", "马"], 吗: ["口", "马"], 字: ["宀", "子"] };
const comps = (c: string) => COMPS[c] ?? [];

describe("Taller de hanzi · lógica", () => {
  it("valora la escritura de memoria por fallos, pista y «no me acuerdo»", () => {
    expect(gradeWriting({ mistakes: 0, hinted: false, gaveUp: false })).toBe(Rating.Good);
    expect(gradeWriting({ mistakes: 2, hinted: false, gaveUp: false })).toBe(Rating.Hard);
    expect(gradeWriting({ mistakes: 3, hinted: false, gaveUp: false })).toBe(Rating.Again);
    expect(gradeWriting({ mistakes: 0, hinted: true, gaveUp: false })).toBe(Rating.Again);
    expect(gradeWriting({ mistakes: 0, hinted: false, gaveUp: true })).toBe(Rating.Again);
  });

  it("programa con FSRS: Bien aleja el repaso, Otra vez lo acerca y cuenta olvidos", () => {
    const t0 = Date.UTC(2026, 0, 1, 10);
    let s = scheduleWrite(undefined, Rating.Good, t0);
    expect(s.introduced).toBe(t0);
    let t = t0;
    for (let i = 0; i < 3; i++) {
      t = s.due;
      s = scheduleWrite(s, Rating.Good, t);
    }
    expect(s.due - t).toBeGreaterThan(86400000);
    expect(s.introduced).toBe(t0);
    let lapses = s;
    for (let i = 0; i < LEECH_LAPSES; i++) {
      const fail = scheduleWrite(lapses, Rating.Again, lapses.due);
      lapses = scheduleWrite(fail, Rating.Good, fail.due);
      lapses = scheduleWrite(lapses, Rating.Good, lapses.due);
    }
    expect(lapses.lapses).toBeGreaterThanOrEqual(LEECH_LAPSES);
    expect(isLeech(lapses)).toBe(true);
  });

  it("pone los componentes antes que los caracteres que los contienen", () => {
    expect(orderByComponents(["好", "妈", "女", "马"], comps)).toEqual(["女", "好", "马", "妈"]);
    // la cola explícita va primero y los ya empezados no se repiten
    const picked = pickNewChars({ queued: ["吗"], pool: ["好", "女", "子", "口", "马"], started: new Set(["子"]), limit: 3, componentsOf: comps });
    expect(picked).toEqual(["口", "马", "吗"]);
  });

  it("planifica observar → calcar → copiar y la escritura de memoria tras el siguiente bloque", () => {
    const plan = planSession(["女", "好"], ["口"]);
    const steps = plan.map((i) => `${i.char}:${i.step}`);
    expect(steps.slice(0, 3)).toEqual(["女:observe", "女:trace", "女:copy"]);
    // la memoria de 女 llega después del bloque de 好
    expect(steps.indexOf("女:recall")).toBeGreaterThan(steps.indexOf("好:copy"));
    expect(steps).toContain("口:recall");
    expect(steps.filter((s) => s.endsWith(":recall"))).toHaveLength(3);
    // solo repasos
    expect(planSession([], ["口", "马"]).map((i) => i.step)).toEqual(["recall", "recall"]);
  });

  it("tras un fallo, vuelve a copiar y a recordar más adelante", () => {
    const plan = planSession([], ["口", "马", "女", "子", "好"]);
    const q = requeueAfterFail(plan, 0, "口");
    expect(q[1]).toMatchObject({ char: "口", step: "copy" });
    expect(q.slice(2).findIndex((i) => i.char === "口" && i.step === "recall")).toBeGreaterThanOrEqual(3);
  });

  it("calcula la cobertura de un texto y el contexto de palabra", () => {
    const cov = textCoverage("我是学生。我叫雨果。", (c) => "我是叫".includes(c));
    expect(cov.total).toBe(8);
    expect(cov.known).toBe(4);
    expect(cov.unique[0]).toEqual({ char: "我", count: 2, known: true });
    expect(blankInWord("学生", "学")).toBe("＿生");
    const w = contextWord("学", [{ hanzi: "学" }, { hanzi: "学生们" }, { hanzi: "学生" }]);
    expect(w?.hanzi).toBe("学生");
  });
});

describe("Tarjetas · separar hermanas", () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it("de una palabra nueva solo introduce la primera tarjeta y nunca dos hermanas en la misma sesión", async () => {
    await ensureSeeded();
    const q = await buildQueue({ newPerDay: 3, separateSiblings: true });
    expect(q.fresh).toHaveLength(3);
    expect(new Set(q.fresh.map((c) => c.wordId)).size).toBe(3);
    expect(q.fresh.every((c) => c.type === "recognition")).toBe(true);
    // repasada hoy: sus hermanas no entran hasta otro día
    await reviewCard(q.fresh[0], R.Good, { retention: 0.9 });
    const q2 = await buildQueue({ newPerDay: 3, separateSiblings: true });
    expect(q2.fresh.find((c) => c.wordId === q.fresh[0].wordId)).toBeUndefined();
    expect(new Set(q2.fresh.map((c) => c.wordId)).size).toBe(2);
  });

  it("las hermanas de una palabra empezada otro día entran con su propio cupo", async () => {
    await ensureSeeded();
    const q = await buildQueue({ newPerDay: 1, separateSiblings: true });
    const first = q.fresh[0];
    // simular que se introdujo ayer
    await reviewCard(first, R.Good, { retention: 0.9 });
    const yesterday = Date.now() - 86400000 * 1.5;
    await db.reviewLogs.toCollection().modify({ review: yesterday });
    await db.cards.update(first.id, { last_review: yesterday, due: Date.now() + 86400000 * 3 });
    const q2 = await buildQueue({ newPerDay: 1, separateSiblings: true });
    const sibling = q2.fresh.find((c) => c.wordId === first.wordId);
    expect(sibling).toBeDefined();
    expect(sibling!.type).not.toBe("recognition");
    // y además una palabra nueva (cupos independientes)
    expect(q2.fresh.some((c) => c.wordId !== first.wordId)).toBe(true);
  });
});

describe("Ruta de caracteres", () => {
  it("cobertura, progreso por etapa y siguientes", async () => {
    const { coverageOf, routeProgress, nextInRoute } = await import("@/lib/hanzi/route");
    const data = { freqChars: "的一是不", freqPpm: [400000, 300000, 200000, 100000] };
    expect(coverageOf(["的", "是", "的"], data)).toBeCloseTo(0.6);
    expect(coverageOf(["龘"], data)).toBe(0);
    const route = [
      { c: "的", s: 1 },
      { c: "一", s: 1 },
      { c: "是", s: 2 },
    ];
    expect(routeProgress(route, (c) => c === "的")).toMatchObject({ stage: 1, doneInStage: 1, totalInStage: 2 });
    expect(routeProgress(route, (c) => c !== "是")).toMatchObject({ stage: 2, doneInStage: 0 });
    expect(nextInRoute(route, (c) => c === "的", 5).map((r) => r.c)).toEqual(["一", "是"]);
  });

  it("los datos generados: etapas crecientes, sin repetidos y piezas antes que los caracteres que las usan", async () => {
    const { readFileSync } = await import("node:fs");
    const data = JSON.parse(readFileSync("content/zh/char-route.json", "utf8")) as import("@/lib/hanzi/route").RouteData;
    const chars = data.route.map((r) => r.c);
    expect(new Set(chars).size).toBe(chars.length);
    expect(data.route.length).toBeGreaterThan(1500);
    for (let i = 1; i < data.route.length; i++) expect(data.route[i].s).toBeGreaterThanOrEqual(data.route[i - 1].s);
    // ejemplos: 女 antes que 好 y 妈; 口 antes que 吗
    const pos = (c: string) => chars.indexOf(c);
    expect(pos("女")).toBeLessThan(pos("好"));
    expect(pos("口")).toBeLessThan(pos("吗"));
    // la etapa 1 adelanta pocos caracteres de alta frecuencia (20–40)
    const extra1 = data.route.filter((r) => r.s === 1 && r.x).length;
    expect(extra1).toBeGreaterThan(10);
    expect(extra1).toBeLessThan(45);
    expect(data.freqPpm.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1_000_000);
  });

  it("leer: presentar y reconocer tras el siguiente carácter", () => {
    const steps = planReadSession(["人", "大"], ["口"]).map((i) => `${i.char}:${i.step}`);
    expect(steps[0]).toBe("人:present");
    expect(steps.indexOf("人:recognize")).toBeGreaterThan(steps.indexOf("大:present"));
    expect(steps).toContain("口:recognize");
    const q = requeueAfterFail(planReadSession([], ["口", "马", "女", "子"]), 0, "口", 3, "read");
    expect(q[1]).toMatchObject({ char: "口", step: "present" });
  });
});

describe("Tarjetas · i+1 de caracteres", () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it("adelanta las palabras nuevas que solo tienen 0–1 caracteres desconocidos", async () => {
    await ensureSeeded();
    const words = await db.words.where("lang").equals("zh").toArray();
    // marcar como conocidos los caracteres de una palabra de dos caracteres que no sea la primera
    const late = words.filter((w) => Array.from(w.hanzi).length >= 2).sort((a, b) => b.createdAt - a.createdAt)[0];
    for (const ch of Array.from(late.hanzi)) await db.charStates.put({ id: `zh:${ch}`, lang: "zh", hanzi: ch, known: true, canWrite: false, writingAttempts: 0, writingMistakes: 0, updatedAt: Date.now() });
    const q = await buildQueue({ newPerDay: 400, separateSiblings: true });
    const order = q.fresh.map((c) => c.wordId);
    const multi = words.filter((w) => Array.from(w.hanzi).filter((ch) => !late.hanzi.includes(ch)).length >= 2);
    const firstHard = Math.min(...multi.map((w) => order.indexOf(w.id)).filter((i) => i >= 0));
    expect(order.indexOf(late.id)).toBeLessThan(firstHard);
  });
});
