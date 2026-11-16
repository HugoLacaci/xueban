import { describe, expect, it } from "vitest";
import { exercisesToText, extractExercises, mergeExtractions, type OcrLine } from "@/lib/notes/workbook-photo";
import { flattenLighting, toGray } from "@/lib/notes/ocr-clean";
import { groupItems, itemPrompt, parseWorkbookText, questionOf } from "@/lib/notes/workbook";

/** Líneas como las devuelve el OCR de una hoja fotografiada (frases inventadas). */
const L = (text: string, confidence = 88): OcrLine => ({ text, confidence });

describe("foto de la hoja → solo las frases", () => {
  it("quita título, enunciado, número, basura de las rayas y lo escrito a mano", () => {
    const r = extractExercises([
      L(": Frases a traducir 4", 80),
      L("(Traduce con cuidado estas frases)", 85),
      L("; 1) Me gusta el té verde por la tarde."),
      L("> ws hy ya Tine ym we 2 Shan", 61),
      L(", 2) ¿Quieres venir a mi casa? ——— mile", 72),
      L("—=3) Hoy no quiero ir a trabajar. a — |", 90),
      L("12", 40),
    ]);
    expect(r.items.map((i) => i.es)).toEqual(["Me gusta el té verde por la tarde.", "¿Quieres venir a mi casa?", "Hoy no quiero ir a trabajar."]);
    expect(r.items.map((i) => i.number)).toEqual([1, 2, 3]);
    expect(r.missing).toEqual([]);
  });

  it("une la frase que sigue en el renglón de abajo y no se lleva la pista entre paréntesis", () => {
    const r = extractExercises([
      L("2) El domingo por la mañana ella quiere ir a la biblioteca a leer libros e ñ", 86),
      L("con sus primos. « r", 64),
      L("—- 3) No tengo mucho tiempo. (Verbo+ hén dud+ Objeto)", 79),
    ]);
    expect(r.items.map((i) => i.es)).toEqual(["El domingo por la mañana ella quiere ir a la biblioteca a leer libros con sus primos.", "No tengo mucho tiempo."]);
  });

  it("cuelga las «P:» de su frase y descarta el ejemplo en pinyin mal leído", () => {
    const r = extractExercises([
      L("| | Traduce las frases y haz las siguientes preguntas a", 92),
      L("“a 1) Hoy por la Noche voy al Cine con mi hermana, 4 1", 84),
      L("A P: ¿Con quién? — Jin tián wán shang ni gen shei qu? _", 63),
      L("P:¿Ah 2? £a", 7),
      L("E P: ¿ A dónde? _ Ne,", 67),
      L("* ¿A hacer qué?", 71),
      L("3) La tienda de mi tío está en Sevilla. a —", 83),
      L("P: ¿Dónde? [Qu] —", 71),
    ]);
    expect(r.items).toHaveLength(2);
    expect(r.items[0].es).toBe("Hoy por la noche voy al cine con mi hermana.");
    expect(r.items[0].questions).toEqual(["¿Con quién?", "¿A dónde?", "¿A hacer qué?"]);
    expect(r.items[1]).toMatchObject({ es: "La tienda de mi tío está en Sevilla.", questions: ["¿Dónde?"] });
    expect(r.missing).toEqual([2]);
    expect(exercisesToText(r.items)).toBe(["Hoy por la noche voy al cine con mi hermana.", "P: ¿Con quién?", "P: ¿A dónde?", "P: ¿A hacer qué?", "La tienda de mi tío está en Sevilla.", "P: ¿Dónde?"].join("\n"));
  });

  it("acepta una frase larga sin número si acaba en punto, pero no un título", () => {
    const r = extractExercises([
      L("* | Frase súper larga N 7", 73),
      L("| | El Martes Por la tarde no quiero ir a la tienda del amigo de — | 1", 84),
      L("Mi primo a comprar pan con mi abuela, C", 86),
      L("Ir a un sitio a hacer algo con alguien en algún momento", 90),
    ]);
    expect(r.items.map((i) => i.es)).toEqual(["El martes por la tarde no quiero ir a la tienda del amigo de mi primo a comprar pan con mi abuela."]);
  });

  it("dos lecturas de la misma foto: recupera lo que una se saltó y no duplica", () => {
    const a = extractExercises([L("1) El desayuno está muy bueno."), L("2) El miércoles beb te", 55), L("3) No me gusta comer came.", 74), L("4) ¿Vivesen Alemania?", 66)]);
    const b = extractExercises([L("2) El miércoles bebo café con amigos por la mañana."), L("3) No me gusta comer carne.", 95), L("4) ¿Vives en Alemania?"), L("5) El café americano está muy bueno.")]);
    expect(mergeExtractions(a, b).items.map((i) => i.es)).toEqual([
      "El desayuno está muy bueno.",
      "El miércoles bebo café con amigos por la mañana.",
      "No me gusta comer carne.",
      "¿Vives en Alemania?",
      "El café americano está muy bueno.",
    ]);
  });
});

describe("limpieza de la foto", () => {
  it("iguala la iluminación: el papel en sombra queda blanco y la tinta, negra", () => {
    const width = 60;
    const height = 20;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const paper = 220 - x * 2; // sombra que crece hacia la derecha
        const ink = x % 20 === 10 && y > 5 && y < 15;
        const v = ink ? paper * 0.3 : paper;
        rgba.set([v, v, v, 255], (y * width + x) * 4);
      }
    const flat = flattenLighting(toGray(rgba), width, height, { radius: 8 });
    expect(flat[10 * width + 3]).toBe(255);
    expect(flat[10 * width + 55]).toBe(255);
    expect(flat[10 * width + 10]).toBe(0);
    expect(flat[10 * width + 50]).toBe(0);
  });
});

describe("cuaderno: preguntas que hay que formular (P:)", () => {
  it("una línea P: es una pregunta sobre la frase de arriba", () => {
    const rows = parseWorkbookText("1) Hoy voy al cine con mi hermana.\nP: ¿Con quién? | 今天你跟谁去电影院？\nP: ¿Cuándo?\nMañana trabajo.");
    expect(rows.map((r) => [r.kind ?? "frase", r.es, r.context ?? ""])).toEqual([
      ["frase", "Hoy voy al cine con mi hermana.", ""],
      ["question", "¿Con quién?", "Hoy voy al cine con mi hermana."],
      ["question", "¿Cuándo?", "Hoy voy al cine con mi hermana."],
      ["frase", "Mañana trabajo.", ""],
    ]);
    expect(rows[1].answers).toEqual(["今天你跟谁去电影院？"]);
    expect(itemPrompt({ es: rows[1].es, kind: rows[1].kind, context: rows[1].context })).toBe("Haz la pregunta «¿Con quién?» sobre: Hoy voy al cine con mi hermana.");
  });

  it("una P: sin frase encima se avisa", () => {
    expect(parseWorkbookText("P: ¿Con quién?")[0].error).toMatch(/no tiene encima/);
  });
});

describe("cuaderno: cada frase con sus preguntas en una tarjeta", () => {
  const S = "Hoy voy al cine con mi hermana.";
  const items = [
    { es: "Mi casa es grande." },
    { es: S },
    { es: "¿Con quién?", kind: "question" as const, context: S },
    { es: `Haz la pregunta «¿Cuándo?» sobre: ${S}` }, // formato anterior a kind: "question"
    { es: "¿Dónde?", kind: "question" as const, context: "Una frase que ya no está." },
  ];

  it("reconoce las preguntas en los dos formatos", () => {
    expect(questionOf(items[2])).toEqual({ q: "¿Con quién?", context: S });
    expect(questionOf(items[3])).toEqual({ q: "¿Cuándo?", context: S });
    expect(questionOf(items[1])).toBeNull();
  });

  it("agrupa cada frase con las preguntas que tiene debajo", () => {
    const groups = groupItems(items);
    expect(groups.map((g) => [g.base?.es ?? "—", g.questions.length])).toEqual([
      ["Mi casa es grande.", 0],
      [S, 2],
      ["—", 1],
    ]);
  });
});
