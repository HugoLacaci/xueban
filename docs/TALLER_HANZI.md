# Taller de hanzi 写字工坊 y método de las tarjetas

Diciembre de 2026. Qué hace el taller, por qué, y dónde está el código.

> **Actualización (8-dic-2026):** el taller tiene ahora dos pistas, **Leer** (muchos caracteres, en el orden de la ruta recomendada) y **Escribir** (solo la lista de escritura del HSK, cuando ya los reconoces). Orden, cobertura, cupos y freno en [RUTA_CARACTERES.md](RUTA_CARACTERES.md); investigación completa en [INVESTIGACION_HANZI.md](INVESTIGACION_HANZI.md). Lo que sigue describe la pista Escribir.

## Qué dice la investigación (resumen)

| Idea | Fuente | Cómo se aplica |
|---|---|---|
| Escribir a mano mejora el reconocimiento del carácter y su relación con el significado (no tanto con el sonido). | Guan, Liu, Chan, Ye y Perfetti (2011), *Writing strengthens orthography and alphabetic-coding strengthens phonology in learning to read Chinese*, J. Educ. Psychol. | El taller existe; la escritura cuenta también como «reconocido». El sonido se refuerza aparte, con el audio de cada paso. |
| Pasar de trazos guiados a mano alzada y después a escribir de memoria, con repaso espaciado. | Esquema de Skritter (App Store; reseña de Hacking Chinese). | Cuatro pasos: observar → calcar (con contorno, pista al 1.er fallo) → copiar (sin contorno, con el modelo al lado) → de memoria (sin modelo, pista al 3.er fallo). |
| Recuperar de memoria fija más que releer o copiar (efecto del test). | Literatura sobre la práctica de recuperación; regla 4 de Woźniak (información mínima). | Solo la escritura de memoria se valora y se programa. Copiar no puntúa. |
| FSRS predice el olvido mejor que SM-2 en la gran mayoría de colecciones. | Benchmark open-spaced-repetition (expertium.github.io/Benchmark.html); docs de Anki. | Cada carácter tiene su propio estado FSRS (`charStates.write`), con la retención objetivo de Ajustes. |
| Los caracteres se construyen con componentes; aprender primero los componentes facilita los compuestos. Las mnemotecnias, solo para los que cuestan y basadas en componentes. | Hacking Chinese (artículos sobre componentes y mnemotecnia). | `orderByComponents`: si 女 y 好 son nuevos a la vez, 女 va antes. Mnemotecnia sugerida y editable al observar, y obligatoria (aviso) en los rebeldes (4 olvidos). |
| En los textos, los caracteres aparecen dentro de palabras. | — | Al escribir de memoria se muestra la palabra más corta del mazo con el hueco del carácter. |
| No memorices lo que no entiendes; aprende el contexto antes que los detalles. | Woźniak, *20 reglas para formular el conocimiento*, reglas 1–2. | «Leer un texto de clase»: lee el texto con el diccionario emergente y manda al taller los caracteres que no reconoces. |

## Flujo de una sesión

`planSession(nuevos, pendientes)` en `lib/hanzi/workshop.ts`:

1. Para cada carácter nuevo: observar, calcar, copiar.
2. La escritura de memoria de ese carácter llega **después del bloque del siguiente** (hueco entre aprender y recordar), con hasta dos repasos pendientes intercalados.
3. Valoración automática (`gradeWriting`): 0 fallos → Bien; 1–2 → Difícil; 3 o más, pista o «No me acuerdo» → Otra vez. El usuario puede cambiarla.
4. Si sale «Otra vez»: copiarlo enseguida y volver a escribirlo de memoria 3 tarjetas después (`requeueAfterFail`), como mucho 2 veces por sesión.
5. Si un carácter llega a 4 olvidos (`LEECH_LAPSES`), se detiene la sesión un momento para escribir una mnemotecnia.

Cupo diario de nuevos: 3/5/8/10 (localStorage `xueban:taller:nuevos`). Fuente: «mis tarjetas» (caracteres de las palabras del mazo, en orden de alta) o «lista HSK» (nivel elegido en la pestaña Caracteres HSK). La cola explícita (`charStates.queuedAt`: textos, enlaces `?tab=taller&c=字`, tarjetas rebeldes) va siempre primero.

## Tarjetas (flashcards)

- **Hermanas separadas** (`buildQueue({ separateSiblings: true })`, Ajustes → «Tarjetas: separar…», activado por defecto): como mucho una tarjeta por palabra en cada sesión; de una palabra nueva solo entra el reconocimiento, y sus hermanas (producción, escucha, frase, escritura) entran otro día. Hay dos cupos diarios de `newPerDay`: palabras nuevas y hermanas. No se aplica al filtrar por tipo o por palabras ni en «solo nuevas».
- **Tarjetas rebeldes**: con 5 olvidos o más, al mostrar la respuesta aparece un aviso con enlaces a la ficha y al Taller de hanzi.
- **Guía del método** plegable en la página de Tarjetas (`components/flashcards/method-guide.tsx`).

## Código

- `lib/hanzi/workshop.ts`: lógica pura (valoración, FSRS, orden por componentes, plan de sesión, cobertura de texto). Tests en `tests/unit/hanzi-workshop.test.ts`.
- `lib/hanzi/workshop-db.ts`: escritura en `charStates` (`patchChar`, `queueForWorkshop`).
- `components/characters/workshop.tsx` (panel, sesión, pasos, mnemotecnia) y `workshop-text.tsx` (leer un texto).
- `components/target/stroke-order.tsx`: nueva prop `hintAfterMisses`.
- `CharacterState.write` / `queuedAt` (sin índice: no cambia el esquema de Dexie). Sustituye a la antigua «Practicar escritura» y a la pestaña Memorizar → Escritura (intervalos fijos 1/3/7/14/30).
