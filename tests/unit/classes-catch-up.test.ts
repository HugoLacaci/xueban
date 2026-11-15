import { describe, expect, it } from "vitest";
import { lastClasses, meaningItems, mergeUnknownRuns, mergeVocab, orderIsRight, orderItems, rng, sayItems, type CatchUpClass } from "@/lib/classes/catch-up";
import { validPackage } from "./fixtures/class-package";

const cls = (classDate: string, over: Parameters<typeof validPackage>[0] = {}): CatchUpClass => ({ noteId: `class-${classDate}`, pkg: validPackage({ classDate, ...over }) });
/** segmentador de juguete: carácter a carácter */
const chars = (zh: string) => [...zh];

describe("ponte al día", () => {
  it("coge las últimas clases de mi grupo, de la más antigua a la más reciente", () => {
    const all = [cls("2026-10-21", { group: "mio" }), cls("2026-10-28", { group: "otro" }), cls("2026-10-07", { group: "mio" }), cls("2026-10-14", { group: "mio" }), cls("2026-10-24", { group: "mio", duplicateOf: "x" })];
    expect(lastClasses(all, 2).map((c) => c.pkg.classDate)).toEqual(["2026-10-14", "2026-10-21"]);
    expect(lastClasses(all, 10)).toHaveLength(3);
  });

  it("si no hay clases de mi grupo, valen las de otros", () => {
    expect(lastClasses([cls("2026-10-28", { group: "otro" })], 3)).toHaveLength(1);
  });

  it("une el vocabulario sin repetir y respeta lo desmarcado al importar", () => {
    const a = cls("2026-10-07");
    const b = { ...cls("2026-10-14"), excluded: new Set(["word:多大"]) };
    const words = mergeVocab([a, b]).flatMap((g) => g.words);
    expect(words.map((w) => w.hanzi).sort()).toEqual(["多大", "岁"].sort());
    expect(words.find((w) => w.hanzi === "岁")?.classDate).toBe("2026-10-14");
    expect(words.find((w) => w.hanzi === "多大")?.classDate).toBe("2026-10-07");
  });

  it("las preguntas de significado llevan la respuesta entre las opciones", () => {
    const vocab = ["一", "二", "三", "四", "五"].map((hanzi, i) => ({ hanzi, es: `número ${i + 1}`, category: "Números" }));
    const words = mergeVocab([cls("2026-10-07", { vocab })]).flatMap((g) => g.words);
    const items = meaningItems(words, rng(7));
    expect(items).toHaveLength(5);
    for (const it of items) {
      expect(it.options).toHaveLength(4);
      expect(new Set(it.options).size).toBe(4);
      expect(it.options[it.answer]).toBe(words.find((w) => w.hanzi === it.hanzi)?.es);
    }
    expect(meaningItems(words.slice(0, 3), rng(7))).toEqual([]);
  });

  it("ordenar la frase: solo frases fiables con una única respuesta, y nunca ya ordenadas", () => {
    const exercises = [
      { es: "Tengo veinte años.", teacherAnswer: ["我二十岁。"], confidence: "alta" as const },
      { es: "Dudosa.", teacherAnswer: ["我哥哥十二岁。"], confidence: "baja" as const, t: 900 },
      { es: "Pregunta y respuesta.", teacherAnswer: ["你多大？", "我二十岁"], confidence: "alta" as const },
      { es: "Con letras latinas.", teacherAnswer: ["Rioja 的酒很好喝。"], confidence: "alta" as const },
    ];
    const items = orderItems([cls("2026-10-07", { exercises })], chars, rng(3));
    expect(items).toHaveLength(1);
    const [it] = items;
    expect(it.tokens.join("")).toBe("我二十岁");
    expect(orderIsRight(it, it.shuffled)).toBe(false);
    expect(orderIsRight(it, [0, 1, 2, 3])).toBe(true);
    expect(orderIsRight(it, [0, 1, 2])).toBe(false);
  });

  it("los nombres propios cortados carácter a carácter vuelven a ser una ficha", () => {
    expect(mergeUnknownRuns(["马", "德", "里", "在", "西", "班", "牙"])).toEqual(["马德里", "在", "西班牙"]);
    expect(mergeUnknownRuns(["我", "要", "跟", "他们", "去", "餐厅"])).toEqual(["我", "要", "跟", "他们", "去", "餐厅"]);
    expect(mergeUnknownRuns(["他", "的", "太太", "回", "台", "湾"])).toEqual(["他", "的", "太太", "回", "台湾"]);
    expect(mergeUnknownRuns(["我", "很", "帅"], new Set(["帅"]))).toEqual(["我", "很", "帅"]);
  });

  it("el mismo barajado da los mismos ejercicios", () => {
    const c = [cls("2026-10-07")];
    expect(orderItems(c, chars, rng(5))).toEqual(orderItems(c, chars, rng(5)));
  });

  it("dilo en chino deja fuera los ejercicios de confianza baja", () => {
    const items = sayItems([cls("2026-10-07")]);
    expect(items.map((i) => i.es)).toEqual(["Tengo veinte años."]);
    expect(items[0].answers).toEqual(["我二十岁。"]);
  });
});
