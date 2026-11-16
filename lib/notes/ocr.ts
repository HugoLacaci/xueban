"use client";
/**
 * OCR de fotos del cuaderno con Tesseract.js (gratis, en el navegador). Modelos chi_sim + spa (ja: jpn; ko: kor).
 * Carga diferida: el paquete y los modelos (~15 MB la primera vez, luego en caché del navegador) solo se descargan al usarlo.
 */
import type { Lang } from "@/lib/languages/types";
import type { PhotoExtraction } from "./workbook-photo";

const LANGS: Record<Lang, string> = { zh: "chi_sim+spa", ja: "jpn+spa", ko: "kor+spa" };

export interface OcrResult {
  text: string;
  confidence: number;
  lines: { text: string; confidence: number }[];
}

let workerPromise: Promise<import("tesseract.js").Worker> | undefined;
let workerLang = "";
/** A quién avisar del avance: el registro del worker se fija al crearlo, así que el destinatario va aparte. */
let progressListener: ((p: number) => void) | undefined;

async function workerFor(langs: string) {
  if (workerPromise && workerLang === langs) return workerPromise;
  const previous = workerPromise;
  const { createWorker } = await import("tesseract.js");
  workerLang = langs;
  workerPromise = createWorker(langs, 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === "recognizing text") progressListener?.(m.progress);
    },
  });
  void previous?.then((w) => w.terminate()).catch(() => undefined);
  return workerPromise;
}

/** Reconoce el texto de una imagen. Devuelve líneas para poder corregirlas antes de guardar. */
export async function ocrImage(file: Blob, lang: Lang = "zh", onProgress?: (p: number) => void): Promise<OcrResult> {
  const worker = await workerFor(LANGS[lang]);
  progressListener = onProgress;
  const { data } = await worker.recognize(file, {}, { blocks: true });
  const lines = (data.blocks ?? [])
    .flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
    .map((l) => ({ text: cleanLine(l.text, lang), confidence: l.confidence }))
    .filter((l) => l.text);
  const text = lines.length ? lines.map((l) => l.text).join("\n") : cleanLine(data.text, lang);
  return { text, confidence: data.confidence, lines };
}

/**
 * Foto de una hoja de ejercicios (impresa en español) → solo las frases que hay que traducir y las preguntas «P:».
 * La foto se limpia en un lienzo (ocr-clean.ts) y se lee varias veces con ajustes distintos (ocr-passes.ts), solo con
 * el modelo de español: mezclado con el de chino lee peor la letra latina. `onProgress` va de 0 a 1.
 */
export async function ocrWorkbookPhoto(file: Blob, onProgress?: (p: number) => void): Promise<PhotoExtraction> {
  const [{ flattenLighting, toGray }, { PHOTO_PASSES }, { extractExercises, mergeExtractions }] = await Promise.all([import("./ocr-clean"), import("./ocr-passes"), import("./workbook-photo")]);
  const worker = await workerFor("spa");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  let result: PhotoExtraction | undefined;
  try {
    for (const [i, pass] of PHOTO_PASSES.entries()) {
      progressListener = (p) => onProgress?.((i + p) / PHOTO_PASSES.length);
      const width = pass.width;
      const height = Math.round((bitmap.height * width) / bitmap.width);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Este navegador no deja preparar la foto.");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, width, height);
      const image = ctx.getImageData(0, 0, width, height);
      const flat = flattenLighting(toGray(image.data), width, height, pass);
      for (let k = 0, p = 0; k < flat.length; k++, p += 4) {
        image.data[p] = image.data[p + 1] = image.data[p + 2] = flat[k];
        image.data[p + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      const { data } = await worker.recognize(canvas, {}, { blocks: true });
      const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).map((l) => ({ text: l.text.trim(), confidence: l.confidence }));
      const one = extractExercises(lines);
      result = result ? mergeExtractions(result, one) : one;
    }
  } finally {
    bitmap.close();
    progressListener = undefined;
  }
  return result ?? { items: [], missing: [] };
}

/** Tesseract separa los hanzi con espacios: se quitan los espacios entre caracteres CJK. */
export function cleanLine(s: string, lang: Lang = "zh"): string {
  let t = s.replace(/\s+/g, " ").trim();
  if (lang !== "ko") t = t.replace(/(?<=[　-鿿＀-￯])\s+(?=[　-鿿＀-￯])/g, "");
  return t;
}

export async function terminateOcr() {
  if (workerPromise) {
    const w = await workerPromise;
    await w.terminate();
    workerPromise = undefined;
  }
}
