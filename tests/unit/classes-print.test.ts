import { describe, expect, it } from "vitest";
import { classPinyin, linePinyin, newVocabByClass, printBlocks, wordSet } from "@/lib/classes/print";
import { validPackage } from "./fixtures/class-package";

const known = new Map([
  ["漂亮", "piàoliang"],
  ["太太", "tàitai"],
  ["家人", "jiārén"],
  ["台湾", "Táiwān"],
]);

describe("hojas para imprimir: pinyin de una frase", () => {
  it("junta las sílabas de cada palabra y usa el pinyin de la clase", () => {
    expect(linePinyin("他的太太回台湾看家人。", known)).toBe("Tā de tàitai huí Táiwān kàn jiārén.");
  });

  it("en «A 不 A» el primer carácter se lee como el segundo", () => {
    expect(linePinyin("意大利漂不漂亮？", known)).toMatch(/piào bù piàoliang\?$/);
  });

  it("deja los nombres en letras latinas y la puntuación en su sitio", () => {
    expect(linePinyin("Rosalía 很漂亮。", known)).toBe("Rosalía hěn piàoliang.");
    expect(linePinyin("我要回家。 / 很美。", known)).toBe("Wǒ yào huí jiā. / Hěn měi.");
  });

  it("sin hanzi no hay pinyin", () => {
    expect(linePinyin("Shakira")).toBe("");
  });

  it("el pinyin de la clase sale del vocabulario que lo trae", () => {
    const map = classPinyin([{ noteId: "a", pkg: validPackage() }]);
    expect(map.get("岁")).toBe("suì");
    expect(map.has("多大")).toBe(false);
  });
});

describe("hojas para imprimir: vocabulario nuevo", () => {
  const a = { noteId: "a", pkg: validPackage({ classDate: "2026-10-07" }) };
  const b = { noteId: "b", pkg: validPackage({ classDate: "2026-10-14", vocab: [{ hanzi: "岁", es: "años", category: "Números" }, { hanzi: "今年", es: "este año", category: "Tiempo" }] }) };

  it("no repite una palabra que ya salió en una clase anterior", () => {
    expect(newVocabByClass([a, b]).map((v) => v.map((w) => w.hanzi))).toEqual([["岁", "多大"], ["今年"]]);
  });

  it("quita las palabras que ya se tienen en papel y las desmarcadas al importar", () => {
    const owned = wordSet("1- Suì 岁 (años), 今年");
    expect([...owned]).toEqual(["岁", "今年"]);
    expect(newVocabByClass([{ ...a, excluded: new Set(["word:多大"]) }, b], owned).flat()).toEqual([]);
  });
});

describe("hojas para imprimir: markdown de los apuntes vivos", () => {
  it("separa tablas (sin la fila de guiones) y listas numeradas", () => {
    const md = ["| Palabra | Pinyin |", "|---|---|", "| **谁** | shéi |", "| 哪儿 / 哪里 | nǎr |", "", "1. Primera regla", "2. Segunda", "", "Más en Preguntas."].join(String.fromCharCode(10));
    expect(printBlocks(md)).toEqual([
      { type: "table", head: ["Palabra", "Pinyin"], rows: [["**谁**", "shéi"], ["哪儿 / 哪里", "nǎr"]] },
      { type: "list", items: ["Primera regla", "Segunda"] },
      { type: "p", text: "Más en Preguntas." },
    ]);
  });
});
