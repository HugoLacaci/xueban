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
