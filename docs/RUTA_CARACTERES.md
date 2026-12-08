# Ruta de caracteres 汉字路线

Diciembre de 2026. Orden recomendado para aprender los hanzi en el Taller. Investigación completa, con fuentes: [INVESTIGACION_HANZI.md](INVESTIGACION_HANZI.md).

## Cómo se construye (`npm run chars:route` → `content/zh/char-route.json`)

Script: `scripts/build-char-route.ts`. Lógica compartida con la app: `lib/hanzi/route.ts`.

1. **Conjunto por etapas = HSK 3.0 de la app** (`public/data/zh/hsk.json`, `chars["3.0"]`, niveles 1–6). Es lo que piden el examen y la escuela.
2. **Más los muy frecuentes que el HSK deja para después**: a cada etapa se suman los caracteres del top 100 / 300 / 500 / 800 / 1100 / 1400 por frecuencia que aún no estén en la ruta. En la etapa 1 son unos 25 (为 地 过 于 自 发 之 用 成 就 行 长 方 心…), en línea con la recomendación de añadir pronto 20–30 del top 100.
3. **Orden dentro de cada etapa: Loach y Wang (2016)**: η = frecuencia / (1 + 0,1·trazos), y después una ordenación topológica para que cada componente que también está en la etapa vaya justo antes del primer carácter que lo usa (`orderByComponents`). Descomposición de Make Me a Hanzi.
4. **Frecuencia**: mezcla al 50 % de texto escrito (frecuencias de palabra de jieba repartidas entre sus caracteres) y lengua cotidiana (frases de Tatoeba convertidas a simplificado, sin los nombres propios típicos 汤姆/玛丽…). Así el arranque se parece a SUBTLEX-CH (subtítulos) y no solo a la prensa. Comprobación: los 100 primeros por frecuencia cubren el 43 % y los 300 el 65 %, frente al 41,8 % y el 64,6 % de la lista de Jun Da.
5. **Nivel de escritura** del HSK 3.0 (ivankra/hsk30, MIT; `.cache/data/hsk30/hsk30-chars.csv`): marca qué caracteres entran en la pista «Escribir».

Resultado (diciembre de 2026): 2007 caracteres; con la etapa 1 (272 caracteres) se reconoce ≈ 56 % de los caracteres de un texto típico (el HSK 1 solo: 50 %); etapa 2 ≈ 72 % (HSK solo: 59 %); etapa 3 ≈ 82 %; etapa 4 ≈ 90 %.

## Cómo se usa en la app

- **Taller de hanzi → Leer 读**: caracteres nuevos de la ruta (o de tus tarjetas / la lista HSK). Se saltan los que ya reconoces por otra vía (marcados como conocidos o de palabras que ya dominas en las tarjetas). Paso «Conoce»: el carácter quieto y grande dentro de sus palabras (tus tarjetas primero, luego HSK), audio al tocar, «no lo confundas con…», y las piezas, el radical y la familia fonética solo si los pides. Paso «Reconoce» (después del siguiente carácter, y en los repasos): el carácter en una palabra, sin pinyin; dilo en voz alta, comprueba y valora. FSRS en `charStates.read`.
- **Taller de hanzi → Escribir 写**: solo caracteres con nivel de escritura del HSK (en la ruta) que ya reconoces desde un día anterior. Observar → calcar → copiar → de memoria; FSRS en `charStates.write`.
- **Cupos**: Leer 5/8/12/15 (8 por defecto), Escribir 2/3/5 (3). Se muestra la carga prevista (≈ 10× nuevos en repasos diarios). **Freno**: con más de 15× el cupo en repasos pendientes, como mucho 2 nuevos.
- **Cobertura**: el panel dice qué porcentaje de los caracteres de un texto típico reconoces (caracteres con estado de lectura o escritura, marcados como conocidos o de palabras conocidas) y cuánto tendrás al completar la etapa.
- **Tarjetas (i+1 de caracteres)**: separando hermanas, las palabras nuevas con 0–1 caracteres desconocidos pasan delante; dentro de cada grupo se respeta el orden de alta (el de tus clases). Mismo freno de repasos.

## Límites

- Ningún orden «óptimo» se ha probado con estudiantes reales: son simulaciones con una función de coste supuesta.
- Las cifras del temario HSK de 2026 (246 caracteres de lectura en HSK 1, 0 de escritura) vienen de fuentes secundarias.
- La frecuencia es una aproximación propia (jieba + Tatoeba), no SUBTLEX-CH ni Jun Da, que no tienen licencia abierta clara para redistribuirlos.
