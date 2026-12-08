# 学伴 Xuébàn — chino, japonés y coreano (中文 · 日本語 · 한국어)

Aplicación web **local-first, gratuita y de código abierto** para aprender chino mandarín (simplificado) desde cero hasta el HSK 1 (y más adelante HSK 2–3), pensada para hispanohablantes que estudian en una escuela de idiomas y preparan el examen HSK. Combina curso estructurado, motor de ejercicios con corrección explicada, flashcards con FSRS sincronizadas con Anki, diccionario nivel Pleco, caracteres por componentes, lecturas graduadas, vídeos con subtítulos interactivos y un Study Hall.

Todo funciona en tu navegador (los datos viven en IndexedDB) y se puede instalar como PWA. No hay cuentas ni APIs de pago.

## Multiidioma: 中文 · 日本語 · 한국어

Desde el 29-oct-2026 la misma app enseña **japonés (JLPT N5)** y **coreano (TOPIK I)** con paridad total con el chino: curso con Unidad 0 de escritura (kana / hangul), 14 unidades temáticas, 40 puntos de gramática, conjugación, 20+ tipos de ejercicio, flashcards FSRS + Anki, diccionario, módulo de caracteres con trazos, pronunciación, vídeos con subtítulos interactivos, lecturas graduadas, Study Hall, simulacro oficial y estadísticas. La interfaz está siempre en español.

- **Rutas**: `/zh/…`, `/ja/…`, `/ko/…`. La raíz `/` abre el último idioma; `/?elegir=1` muestra el selector. El panel `/me` resume todos los idiomas. El selector de la cabecera cambia de idioma conservando la sección.
- **Ayuda de lectura (P)**: pinyin · furigana (+ rōmaji y acento tonal opcionales) · romanización revisada (+ «pronunciación real»: 한국어 → [한구거]). El botón de escritura alternativa muestra 繁 / solo kana / hanja.
- **Temas**: cada idioma tiene su piel (宣纸与墨 · 和紙と藍 · 한지와 오방색). Guía viva en `/design?lang=zh|ja|ko`.
- **Datos**: `npm run data:build` genera los tres idiomas (o `-- --lang=ja`). Fuentes, versiones y licencias en `docs/SOURCES.md` y en la página **Créditos y licencias**.
- **Coreano con español en todo el diccionario (opcional)**: pide una clave gratuita de la API de 한국어기초사전 (krdict.korean.go.kr → Open API) y guárdala en `.env.local` como `KRDICT_API_KEY=…` (nunca en el repositorio); después `npm run data:build -- --lang=ko`.
- **Anki**: un tipo de nota por idioma. Mazos listos en `C:\CHINA\IDIOMA\Japones_N5_Hugo.apkg` y `Coreano_TOPIK1_Hugo.apkg` (se regeneran con `npm run anki:build -- --lang=ja|ko`); la sincronización por idioma se activa en **Ajustes → Anki**. Guía: `C:\CHINA\IDIOMA\GUIA_ANKI.md`.
- **Voces en Windows**: Configuración → Hora e idioma → Voz → Agregar voces → Japonés / Coreano.
- **Arquitectura**: núcleo + paquetes en `lib/languages/{zh,ja,ko}` (carga diferida), documentada en `docs/MULTILANG_PLAN.md`. Paridad comprobada por `tests/unit/parity.test.ts` → `docs/PARITY.md`.

---

## 1. Instalación en Windows (paso a paso)

Requisitos: **Node.js LTS** (20 o superior; probado con 24). Python no es necesario.

1. Instala Node.js desde <https://nodejs.org> (versión LTS). Comprueba en PowerShell:
   ```powershell
   node --version
   npm --version
   ```
2. Abre PowerShell en la carpeta del proyecto:
   ```powershell
   cd C:\CHINA\IDIOMA\xueban
   ```
3. Instala las dependencias:
   ```powershell
   npm install
   ```
4. Descarga y procesa los datos abiertos (diccionario, HSK, caracteres, trazos, Tatoeba). Tarda unos minutos y necesita internet solo la primera vez (se cachea en `.cache/data/`):
   ```powershell
   npm run data:build
   ```
5. Arranca la app:
   ```powershell
   npm run dev
   ```
   Abre <http://localhost:3000>. La primera vez verás un onboarding de 4 pasos (nivel, objetivo, fecha de examen, Anki).

Para usarla como aplicación instalada (PWA): en Chrome/Edge, menú → «Instalar Xuébàn». Funciona offline una vez cargada (diccionario, trazos y audios se guardan en caché).

### Opcional: audio pregenerado de calidad (recomendado)

Por defecto la app usa la voz del navegador (Web Speech, zh-CN). Para una voz neuronal mucho mejor, pregenera MP3 con la voz gratuita de Microsoft Edge (sin clave, sin Python):

```powershell
npm run audio:build            # todo: vocabulario, curso, gramática, lecturas (≈3 000 frases, unos minutos)
npm run audio:build -- --words # solo el vocabulario semilla
```

Los archivos van a `public/audio/<hash>.mp3`; se usan automáticamente si existen. Cambia la voz con `$env:XUEBAN_VOICE="zh-CN-YunxiNeural"` (masculina) antes de ejecutar.

Si no instalas voces: en Windows, **Configuración → Hora e idioma → Voz → Agregar voces → Chino (simplificado, China)** mejora la voz del navegador en Edge.

### Opcional: vídeos de YouTube (transcripciones)

La app incluye 16 vídeos curados con transcripción. Para añadir cualquier otro vídeo por URL se usa **yt-dlp** (gratuito). El binario ya está en `.cache/bin/yt-dlp.exe` (se descargó al preparar el proyecto); si falta, instálalo con `winget install yt-dlp.yt-dlp` o descárgalo de <https://github.com/yt-dlp/yt-dlp/releases> y ponlo en `.cache/bin/` (o define `$env:XUEBAN_YTDLP` con su ruta). Solo funcionan vídeos con subtítulos en chino (manuales o automáticos si el vídeo es en chino); los tradicionales se convierten a simplificado.

Transcripción local con faster-whisper para vídeos sin subtítulos: requiere Python y no está integrada (ver «Limitaciones»).

---

## 2. Conectar con Anki (en este PC)

Tu mazo **中文 Chino** (importado de `Chino_HSK1_Hugo.apkg`) y el tipo de nota **中文 · Vocabulario (Hugo)** se sincronizan en ambos sentidos usando el campo `WebID` como clave.

1. Abre Anki → **Herramientas → Complementos → Obtener complementos** → código `2055492159` (AnkiConnect) → reinicia Anki.
2. **Herramientas → Complementos → AnkiConnect → Configuración** y añade los orígenes de la web:
   ```json
   "webCorsOriginList": ["http://localhost", "http://localhost:3000", "http://127.0.0.1:3000"]
   ```
   (Si publicas la web, añade también su URL pública.)
3. Con Anki abierto, en la app verás **«Anki»** en verde en la barra superior. En **Ajustes → Anki** puedes:
   - **Sincronizar palabras…**: analiza diferencias (nuevas en Anki, nuevas en la web, conflictos → último modificado gana) y las aplica.
   - **Web → Anki (todo)**: crea/actualiza todas las notas (crea el tipo de nota y los mazos si no existen).
   - **Leer estado de Anki**: importa intervalos/estado de las tarjetas para marcar palabras como conocidas.
   - **Fuente de verdad del SRS**: «Anki» (la web no repasa las tarjetas que gestiona Anki) o «web» (FSRS propio).
   - **Sincronizar con AnkiWeb**.
4. Al guardar una palabra nueva en la web (diccionario, vídeo, lectura, cuaderno de clase) se crea en Anki automáticamente en `中文 Chino::Mis palabras (clase)` (o en su categoría HSK 1).

Sin Anki también funciona todo: la web tiene su propio repaso espaciado (FSRS-6 con `ts-fsrs`) y exporta `.apkg` (mismo modelo) y CSV desde Ajustes o Flashcards.

> AnkiConnect solo funciona en el ordenador donde corre Anki. En el móvil usa el SRS de la web o AnkiDroid/AnkiWeb sincronizados desde el PC.

---

## 3. Mapa de la aplicación

| Sección | Qué hay |
|---|---|
| **Hoy** | Plan del día (repasos → lección → práctica → input), racha, minutos, palabras y caracteres conocidos, mapa de calor, cuenta atrás al HSK, acceso rápido «Vocabulario de clase». |
| **Aprender** | Unidad 0 (pronunciación: tonos, tabla de pinyin con audio, pares de tonos, sandhi, errores de hispanohablantes; caracteres: trazos, reglas, ~50 radicales) + 14 unidades HSK 1 por temas (71 lecciones de 10–12 min: vocabulario → diálogo → gramática → ejercicios → repaso; lectura y checkpoint por unidad). 30 puntos de gramática en español con fórmula, ejemplos, errores comunes y ejercicios. |
| **Apuntes 笔记** | Cuaderno digital con editor por bloques (texto chino con pinyin, fórmula con roles de color, ejemplo «minable», tabla de comparación, avisos, ejercicio incrustado, ficha de palabra/carácter, `[[enlaces]]` con retroenlaces, #etiquetas, dibujo, imagen, audio, preguntas Cornell). Escribe pinyin con números y Tab lo convierte en hanzi. 15 plantillas, bandeja de entrada (tecla **N** o «+ apunte» desde cualquier pantalla, dictado y foto con OCR), búsqueda, vistas, grafo de enlaces. **Apuntes del profesor**: 144 compendios (gramática, preguntas, partículas, clasificadores, contrastes, números, errores típicos, frases). **Cuaderno de ejercicios 练习本**: pega las frases de clase y practícalas con corrección por capas. **错题本**: cada error con su regla y repaso SRS. Repaso Cornell con FSRS, exportación a Anki (CSV) y PDF con 田字格. Guía «Cómo tomar apuntes» con tour. |
| **Tutor 老师** | Funciona sin IA: 42 role-plays ramificados escritos a mano (3 por unidad, con voz y objetivos) y el corrector por reglas. Con IA opcional (Ollama local o claves gratuitas de Gemini/Groq/OpenRouter, o Claude/OpenAI): escenarios con misión, chat libre, corrector, explicador que cita tus apuntes y la gramática de la app, generador de ejercicios validados, planificador y modo voz. El pinyin siempre lo calcula la app, nunca el modelo. |
| **Practicar** | Motor de 20 tipos de ejercicio con corrección explicada: aleatorio intercalado, mis errores, por tema, por punto gramatical, por destreza; **simulacro HSK 1** con el formato oficial del nuevo HSK (40 preguntas, 40 min) e informe por parte. **Bancos de ejercicios**: 45 bancos y 3 486 ítems (≥ 150 por unidad, ≥ 25 por punto gramatical, 31 tipos: dictado, transformación, encontrar el error, cloze, traducción libre, velocidad…), con audio pregenerado en tres voces y sesiones adaptativas por nivel. **Speaking**: shadowing con comparación de tono sílaba a sílaba, lectura en voz alta y respuestas orales (Whisper local opcional). |
| **Flashcards** | Mazo con las 302 palabras HSK 1, categorías con color e icono, filtros, añadir en < 10 s (autocompleta pinyin, significado y ejemplo), importación masiva, 5 tipos de tarjeta (reconocimiento, producción, escucha, frase cloze, escritura), FSRS con 4 botones y atajos, ficha por palabra con historial. Hermanas separadas (una tarjeta por palabra y sesión; producción y escritura otro día, desactivable en Ajustes), aviso de tarjetas rebeldes (5 olvidos) y guía «Cómo estudiar con las tarjetas». |
| **Diccionario** | CC-CEDICT + HSK + tus palabras. Búsqueda por hanzi, pinyin (con/sin tonos, números), español/inglés, **radical + trazos** y **escritura a mano** (reconocedor offline de caracteres HSK 1–4). Ficha de palabra y de carácter (trazos animados, descomposición, componente semántico/fonético, etimología, mnemotecnia editable, palabras y caracteres relacionados). |
| **Caracteres** | **Taller de hanzi 汉字工坊** (pestaña por defecto) con **ruta de caracteres** recomendada (HSK 3.0 + alta frecuencia, orden frecuencia ÷ dificultad con las piezas primero; cobertura de texto en vivo; [docs/RUTA_CARACTERES.md](docs/RUTA_CARACTERES.md), investigación en [docs/INVESTIGACION_HANZI.md](docs/INVESTIGACION_HANZI.md)) y dos pistas: **Leer** (conocer en palabras → reconocer sin pinyin, FSRS) y **Escribir**, donde cada carácter pasa por observar → calcar → copiar → escribir de memoria; solo la escritura de memoria se valora (fallos, pista o «no me acuerdo») y se programa con FSRS; componentes antes que compuestos, contexto de palabra con hueco, mnemotecnia para los rebeldes y «Leer un texto de clase» (cobertura de caracteres y cola del taller). Método en [docs/TALLER_HANZI.md](docs/TALLER_HANZI.md). 214 radicales (por frecuencia/trazos), caracteres HSK por nivel con progreso, hoja de caligrafía imprimible (PDF desde el navegador). **Origen y evolución**: serie de 6 artículos, línea del tiempo, 100 pictogramas animados con dibujos propios y formas antiguas reales de Wikimedia Commons. **Memorizar**: 267 palabras clave de componentes (editables), mnemotecnia sugerida + tu historia y dibujo guardados como apunte, método de la «película» para pinyin y tono, comparador de caracteres parecidos con minitest, tonos con color, gesto y palabra ancla. La ficha de cada carácter muestra su tira de evolución, cómo se formó y sus familias. |
| **Escuchar y leer 听读** | Reúne Lectura y Vídeos en pestañas (las rutas antiguas redirigen). |
| **Lectura** | 33 textos graduados (diálogos, WeChat, menús, carteles, horarios, relatos de Hugo en Shanghái) con audio, pinyin conmutable, % de palabras conocidas, glosario y preguntas. Importa cualquier texto propio. |
| **Vídeos** | 16 vídeos curados + cualquier URL de YouTube: subtítulos interactivos (ruby de pinyin, traducción), repetir línea, bucle, auto-pausa, shadowing, velocidad, bucle A-B, vocabulario nuevo detectado, puntos de gramática detectados, minar frases a flashcards. |
| **Study Hall** | 14 artículos (tonos, pinyin, radicales, clasificadores, 了/过/着, cómo preparar el HSK, estudiar con la escuela, cultura: saludos, comida, números, WeChat Pay/Alipay, vida universitaria), 37 recursos verificados, Pomodoro con ruido ambiente, notas Markdown vinculadas a palabras, **cuaderno de clase** (vocabulario → flashcards y Anki con un clic). |
| **Progreso** | Conocido por nivel HSK (palabras y caracteres), precisión por destreza y tipo, puntos débiles (palabras y tonos), tiempo por actividad, previsión de repasos a 30 días, logros. |
| **Ajustes** | Lista HSK (2.0/3.0/ambas), fecha de examen, objetivo diario, retención FSRS, pinyin por defecto, tipografía (Noto Sans/Serif, Kai), tamaño, tema, colores de tono, voz TTS, Anki, proveedor LLM opcional (traducción de subtítulos), copia de seguridad JSON, reiniciar. |

Atajos globales: **N** captura rápida de un apunte · **P** pinyin (ver / solo desconocidas / ocultar) · **T** traducción · **Ctrl+K** búsqueda · en ejercicios **1–4** opciones, **Enter** comprobar/continuar, **Espacio** audio.

### Diseño «宣纸与墨» (papel y tinta)

La interfaz sigue una dirección de arte propia (estudio de caligrafía contemporáneo, nada de «chino de restaurante»): papel 宣纸 con grano sutil, tinta 墨, sellos 印章 bermellón solo para acciones principales y logros, celosías 窗棂 y paisajes 山水 procedurales que cambian con la hora del día.

- `design/DIRECTION.md`: paleta, tipografía, motivos, movimiento y las tres decisiones de diseño.
- `/design` (enlace al pie de la barra lateral): guía de estilo viva con colores, escala tipográfica, todos los componentes y ornamentos en claro y oscuro.
- `styles/tokens.css`: tokens de color como tripletas RGB (claro y 夜墨 oscuro), esquemas de color de tono (学伴, Pleco clásico, sin colores, personalizado, en Ajustes) y sombras cálidas.
- `components/ornament/`: Seal, InkDivider, Enso, Lattice, MoonGate, CloudBorder, FretBorder, ShanShui, PlumBranch, TianZiGe, PetalRain, 小墨.
- `design/screenshots/before|after/`: capturas de cada pantalla (escritorio y móvil, claro y oscuro) antes y después del rediseño; `design/REPORT.md` resume el proceso.

Fuentes (todas OFL, servidas en local): Inter y Fraunces para el latín; Noto Sans SC y Noto Serif SC (variables) y LXGW WenKai Lite (caligrafía, sellos y fuente de estudio) para el chino. `prefers-reduced-motion` desactiva partículas, parallax y animaciones de celebración.

---

## 4. Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo en <http://localhost:3000> |
| `npm run build` / `npm start` | Compilación de producción y servidor |
| `npm run data:build` | Descarga y procesa CC-CEDICT, HSK, Make Me a Hanzi, trazos, Tatoeba → `public/data/` |
| `npm run audio:build -- --banks --notes --course --words --readings` | Pregenera MP3 (voces Edge: mujer, hombre y niña) en `public/audio/`; si falla la red, vuelve a ejecutarlo y solo genera lo que falta |
| `npm run glyphs:fetch [-- --force --chars=人水]` | Descarga de Wikimedia Commons las formas antiguas (甲骨文, 金文, 篆…) con licencia libre verificada → `public/data/zh/glyphs/` |
| `npm run videos:fetch -- --lang=zh\|ja\|ko <url\|id>` | Transcribe un vídeo a `public/videos/<lang>/` (también `--search "consulta"`, `--check <id>`) |
| `npm run content:check -- --lang=zh\|ja\|ko\|all` | Valida el contenido de cada idioma (JSON, ids, gramática, lecturas, vocabulario controlado; en chino también el pinyin) |
| `npm run anki:build -- --lang=ja\|ko` | Genera los mazos .apkg de japonés y coreano en `C:\CHINA\IDIOMA\` |
| `npm run screenshots` | Recorrido Playwright en los tres idiomas (escritorio/móvil, claro/oscuro) + auditoría del atributo `lang` |
| `npm test` | Tests unitarios (Vitest): motor de corrección (normalización, alineación, 18 reglas), migración de apuntes v5, shadowing, tutor con respuestas simuladas (JSON y zod), reconocimiento de cada opción de los role-plays, paridad de idiomas, pinyin y sandhi, segmentación, FSRS, motor de ejercicios, importación, diccionario, escritura a mano, sincronización Anki simulada |
| `npm run test:e2e` | Tests Playwright: completar lección, añadir palabra, repasar, vídeo con subtítulos, diccionario, popup, captura rápida → bandeja, cuaderno de ejercicios con corrección, apuntes del profesor, tutor sin IA. Con `PW_BASE=http://localhost:3100` usa un servidor ya arrancado (`npx next start -p 3100`) |
| `npm run lint` / `npm run typecheck` | ESLint y TypeScript estricto |

Para actualizar los datos (nueva versión de CC-CEDICT, etc.) borra `.cache/data/` y vuelve a ejecutar `npm run data:build`.

---

## 5. Repositorio y publicación

**Web publicada (GitHub Pages)**: <https://hugolacaci.github.io/xueban/>. Se abre en cualquier móvil u ordenador sin instalar nada; cada persona guarda sus datos en su propio navegador. Se vuelve a publicar sola con cada push a `main` (workflow `.github/workflows/pages.yml`: genera los datos, exporta la app en estático bajo `/xueban` y la sube). En Pages no existe «Añadir vídeo por URL» (necesita yt-dlp en un servidor); los vídeos curados sí funcionan, y Anki solo sincroniza en el PC donde está abierto.

**Repositorio (público)**: <https://github.com/HugoLacaci/xueban>. Para trabajar en el código, quien lo reciba solo necesita:

```bash
git clone https://github.com/HugoLacaci/xueban.git
cd xueban
npm install
npm run data:build   # descarga y genera los datos (CC-CEDICT, HSK, Make Me a Hanzi…), ~50 MB, no van en el repo
npm run dev
```

Las capturas del rediseño (`design/screenshots/`, 121 MB) tampoco van en el repo; el informe `design/REPORT.md` sí.

**Clases grabadas (solo chino)**: los paquetes de clase (`clases\paquetes\*.json`, esquema en `lib/classes/package-schema.ts`) y sus recortes de audio (`clases\recortes\…\*.opus`) viven fuera del repo y se importan en **Apuntes → Clases → Importar** (arrastrando los archivos). Crean el apunte de la clase (`class-AAAA-MM-DD`), las palabras nuevas, un conjunto «Clase DD/MM» en el cuaderno 练习本 (pestaña «Corregidos en clase»), los errores en el 错题本 y las aportaciones a los apuntes vivos; los recortes se guardan solo en IndexedDB. Reimportar no duplica y no pisa lo que hayas editado (si cambiaron las dos versiones, deja elegir). Con `npm run dev`, la ruta local `app/api/clases` (lee `..\clases` o `XUEBAN_CLASES_DIR`) muestra además «Paquetes encontrados en tu PC»; en Pages no existe (el workflow borra `app/api`). Un test (`tests/unit/clases-privacidad.test.ts`) falla si aparece audio o un paquete de clase en `public/` o en git.

### Otras formas de publicarla

**Vercel** (si se quiere la ruta API de vídeos, que necesita servidor):
1. Sube el proyecto a GitHub (ya tiene `.gitignore`; `public/data/` y `public/audio/` están ignorados por tamaño → ejecuta `npm run data:build` en el build o súbelos con Git LFS; los vídeos curados en `public/videos/` sí se suben).
2. En <https://vercel.com> importa el repo. Build command: `npm run data:build && npm run build`.
3. En Anki, añade la URL pública a `webCorsOriginList`.

**GitHub Pages / estático**: la app funciona casi entera sin servidor, excepto «Añadir vídeo por URL» (necesita yt-dlp en el servidor). Los vídeos curados sí funcionan.

Recuerda: **AnkiConnect solo responde en el PC donde Anki está abierto**. En el móvil, usa el SRS propio de la web; tus datos locales se pueden llevar con **Ajustes → Exportar/Importar copia de seguridad**.

---

## 6. Estructura del proyecto

```
app/            rutas (App Router) y rutas API (api/youtube/transcript)
components/     ui/ (primitivas), zh/ (ChineseText, Pinyin, StrokeOrder, popup, audio, escritura a mano),
                exercises/, learn/, flashcards/, dictionary/, characters/, reading/, videos/, study-hall/, progress/
lib/            pinyin/ (tonos, sandhi), segment/, dictionary/, fsrs/, exercises/ (tipos, generadores, corrección),
                anki/ (AnkiConnect, modelo, sync, .apkg), course/, readings/, videos/, exam/, db/ (Dexie + repositorio)
content/        seed/hsk1_vocab.json, course/*.json (16 unidades), grammar.json, readings/, articles.json, resources.json, radicals.json
scripts/        build-data.ts, build-audio.ts, fetch-video.ts, check-content.ts
public/data     datos generados (diccionario, hanzi, trazos, HSK, Tatoeba, medianas)
public/videos   transcripciones de vídeos curados
tests/          unit/ (Vitest) y e2e/ (Playwright)
```

Modelo de datos (Dexie): `words, cards, reviewLogs, categories, characters, lessonProgress, exerciseAttempts, videos, readings, notes, studySessions, settings, syncState, dictHistory, dictFavorites, dailyStats`. La capa `lib/db/repo.ts` abstrae el acceso para una futura sincronización.

---

## 7. Qué revisar con tu profesor

Todo el contenido generado está marcado con `reviewed: false` en los JSON:

- `content/course/*.json`: 71 lecciones (diálogos, vocabulario, lecturas). Avisos de `npm run content:check`: algunas lecciones usan 1–3 palabras «de adelanto» (p. ej. 了, 吧, 度, 但是) antes de enseñarlas; están anotadas en `notes`.
- `content/grammar.json`: 30 puntos (explicaciones, ejemplos, errores comunes).
- `content/readings/readings.json`: 33 lecturas.
- `public/videos/*.json`: transcripciones tomadas de los subtítulos de YouTube (pueden tener erratas).
- Pinyin: la semilla usa sandhi escrito (bú kèqi, yí ge); la app marca el sandhi automáticamente en el resto.

Contenido nuevo de chino, también con `reviewed: false`:

- `content/zh/notes/*.json`: 144 apuntes del profesor.
- `content/zh/exercises/*.json`: 45 bancos de ejercicios (3 486 ítems).
- `content/zh/roleplays/*.json`: 42 role-plays.
- `content/zh/articles-origen.json`, `pictograms.json`, `components-keywords.json`: serie sobre el origen, 100 pictogramas y 267 palabras clave. Las historias dicen cuándo una etimología es dudosa.

Dudas concretas para el profesor:

- 因为…所以: ¿se presenta ya en HSK 1 o se deja para HSK 2?
- 几岁 frente a 多大: a partir de qué edad se usa cada uno.
- «不在家» en registro coloquial frente a «没在家».
- 斤, 支 y 节 se usan en los bancos pero no tienen pista de clasificador.
- Convención para agrupar el pinyin por palabras (wǒmen frente a wǒ men).
- En la unidad 0, la opción de escucha «知 zhī».
- El ítem g-price-age-004 acepta «(nada)» como respuesta.
- En «encontrar el error», algunos tokens incluyen la coma «，».

Datos a confirmar externamente: formato y fechas del HSK 1 (2.0 → 3.0) en <https://www.chinesetest.cn>.

---

## 7 bis. Activar el tutor IA (opcional y gratis)

El tutor está en **Ajustes → Tutor IA**. Pulsa «Probar conexión» después de elegir el proveedor.

1. **Ollama (local, gratis, sin clave)**: instala Ollama y ejecuta `ollama pull qwen3.5:9b` (6,6 GB; va bien con una gráfica de 8 GB; en equipos modestos, `qwen3.5:4b`). Para que la web publicada pueda llamarlo, arráncalo con la variable `OLLAMA_ORIGINS=*`. La app detecta los modelos instalados.
2. **Gemini (gratis con clave)**: crea una clave en Google AI Studio y pégala en Ajustes.
3. **Groq u OpenRouter (gratis con clave)**: igual que Gemini; en OpenRouter elige un modelo marcado «free».
4. **Claude u OpenAI (de pago)**: pega tu clave si ya tienes una.
5. **Servidor propio compatible con OpenAI**: LM Studio, llama.cpp o vLLM, con su URL.

Sin tutor, la sección sigue ofreciendo los role-plays escritos a mano y el corrector por reglas.

---

## 8. Limitaciones y alternativas gratuitas

- **Imágenes**: las partes del HSK con dibujos se adaptan a texto en el simulacro.
- **Vídeos sin subtítulos**: no se transcriben. Alternativa gratuita: instalar Python + `faster-whisper` y generar un `.vtt` manualmente; la app puede leer subtítulos si los subes como vídeo propio (pendiente de integrar en la interfaz).
- **Traducción automática de subtítulos**: opcional con tu propia clave (OpenAI/Anthropic) u Ollama local; por defecto se usan los subtítulos en español del vídeo (si existen), Tatoeba y el diccionario.
- **Reconocimiento de voz**: Web Speech API (Chrome/Edge). En Firefox se puede grabar, comparar la curva de tono y autoevaluar.
- **Formas antiguas de los caracteres**: solo 30 caracteres tienen SVG en Wikimedia Commons con el nombre estándar y licencia libre (todas de dominio público). El resto muestra el pictograma propio y la descomposición. Alternativa gratuita: añadir más nombres de archivo de Commons en `scripts/fetch-glyph-evolution.ts`. No se copia nada de Outlier, YellowBridge ni chineseetymology.org.
- **Corrección**: las reglas cubren HSK 1–2. Sin solución del profesor y sin tutor, el veredicto es «parcial» y no se inventa una respuesta.
- **Speaking**: la comparación de tono usa el micrófono y un análisis de la curva en el navegador. Orienta, pero no sustituye a un profesor. Whisper local descarga entre 40 y 80 MB la primera vez.
- **Tutor IA**: en GitHub Pages no hay servidor, así que la app llama al proveedor directamente desde el navegador. Ollama necesita `OLLAMA_ORIGINS`. Las claves se guardan solo en este navegador.
- **Japonés y coreano**: apuntes y cuaderno funcionan. Bancos, compendios, corrección por reglas, role-plays y origen de los caracteres quedan «pendiente» en `docs/PARITY.md`.
- **Etimologías** (Make Me a Hanzi) y definiciones CC-CEDICT están en inglés cuando no hay español.

- **Japonés**: no existen listas oficiales de vocabulario del JLPT desde 2010; se usan listas comunitarias (elzup, basadas en Jonathan Waller), y la app lo indica. Los niveles de kanji siguen el sistema antiguo de 4 niveles de KANJIDIC2. 65 palabras de la semilla no tienen acento tonal en Kanjium.
- **Coreano**: KRDict bloquea las descargas automáticas; sin clave de API el diccionario general está en inglés (Wiktionary) y el español se limita a la semilla (861 palabras). El análisis morfológico es propio (Kiwi necesitaría un modelo de 88 MB). Tatoeba tiene pocas frases coreano–español (1 098). Los trazos de jamo son propios.
- **Vídeos**: 4 vídeos japoneses y 2 coreanos no tienen aún traducción al español (YouTube devolvió 429 al pedir la traducción automática); se completan con `npm run videos:fetch -- --lang=ja --force <id>` más adelante.
- **Contenido nuevo** de japonés y coreano (curso, gramática, lecturas, artículos, simulacros, semillas) está marcado `reviewed:false` hasta que lo revise un profesor.

Licencias de datos y librerías: página **Créditos y licencias** dentro de la app (`/creditos`).
