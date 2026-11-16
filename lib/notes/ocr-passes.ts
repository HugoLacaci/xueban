/**
 * Las lecturas que se hacen de cada foto de ejercicios (ancho al que se reescala y cómo se limpia, ver
 * ocr-clean.ts). Con una sola el OCR se salta alguna frase; con estas tres, que fallan en sitios distintos, y
 * `mergeExtractions` se recuperan casi todas (unos 8 s por foto en un portátil). Elegidas probando con hojas reales fotografiadas con el móvil.
 */
export const PHOTO_PASSES: readonly { width: number; paper: number; ink: number }[] = [
  { width: 2000, paper: 0.88, ink: 0.55 },
  { width: 1600, paper: 0.85, ink: 0.5 },
  { width: 2400, paper: 0.9, ink: 0.5 },
];
