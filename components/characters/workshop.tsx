"use client";
/**
 * Taller de hanzi 写字工坊: escritura con andamiaje que se retira (observar → calcar → copiar → de memoria),
 * repaso espaciado FSRS de la escritura de memoria, componentes antes que compuestos, contexto de palabra
 * y mnemotecnia solo para los caracteres rebeldes. Lógica en lib/hanzi/workshop.ts; método en docs/TALLER_HANZI.md.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowRight, Brain, Check, Eye, Flame, HelpCircle, Lightbulb, PenLine, Save, Sparkles, X } from "lucide-react";
import { db, type Word } from "@/lib/db";
import { patchChar, queueForWorkshop } from "@/lib/hanzi/workshop-db";
import { componentsOf, getCharInfo, loadCharInfo, lookupFirst, radicalInfo, useDictionary } from "@/lib/languages/zh/dictionary";
import { wordPinyin } from "@/lib/languages/zh/pinyin/convert";
import { loadComponentKeywords, suggestMnemonic, userKeywords } from "@/lib/hanzi/origin";
import {
  blankInWord,
  contextWord,
  gradeWriting,
  introducedToday,
  isLeech,
  pickNewChars,
  planSession,
  Rating,
  requeueAfterFail,
  scheduleWrite,
  type Grade,
  type Performance,
  type SessionItem,
} from "@/lib/hanzi/workshop";
import { useKnowledge } from "@/lib/knowledge";
import { useSettings } from "@/lib/settings";
import { Button } from "@/components/ui/button";
import { Badge, Card, Progress, Textarea } from "@/components/ui/primitives";
import { toast } from "@/components/ui/toast";
import { Pinyin } from "@/components/target/reading";
import { AudioButton } from "@/components/target/audio-button";
import { StrokeOrder } from "@/components/target/stroke-order";
import { Mixed } from "@/components/target/mixed";
import { BrushCheck } from "@/components/ornament/ink-divider";
import { cn } from "@/lib/utils";
import { WorkshopText } from "./workshop-text";

const chip = (on: boolean) => cn("min-h-9 rounded-[8px] border px-3 text-sm transition-colors", on ? "border-ink/60 bg-ink text-paper" : "border-line bg-paper-raised text-ink-soft hover:border-ink/30 hover:text-ink");
const NEW_KEY = "xueban:taller:nuevos";
const SRC_KEY = "xueban:taller:fuente";
const MAX_REVIEWS = 30;
const RECALL_HINT = 3;

const STEP_LABEL: Record<SessionItem["step"], string> = {
  observe: "1 · Observa",
  trace: "2 · Calca",
  copy: "3 · Copia",
  recall: "4 · De memoria",
};
const GRADE_LABEL: Record<number, string> = { 1: "Otra vez", 2: "Difícil", 3: "Bien", 4: "Fácil" };
const GRADE_STYLE: Record<number, string> = {
  1: "border-danger/60 text-danger hover:bg-danger/8",
  2: "border-gold/70 text-gold-ink hover:bg-gold/10",
  3: "border-celadon/70 text-celadon-ink hover:bg-celadon/10",
  4: "border-indigo/60 text-indigo hover:bg-indigo/10",
};

const meaningOf = (c: string) => lookupFirst(c)?.es?.split(/[;(]/)[0].trim() || getCharInfo(c)?.definition || "";
const pinyinOf = (c: string) => lookupFirst(c)?.p ?? wordPinyin(c);

export function HanziWorkshop({ hskPool, focus }: { hskPool: string[]; focus?: string[] }) {
  const deck = useKnowledge((s) => s.deck);
  const dictStatus = useDictionary((s) => s.status);
  const loadDict = useDictionary((s) => s.load);
  const statesLive = useLiveQuery(() => db.charStates.where("lang").equals("zh").toArray(), []);
  const states = useMemo(() => statesLive ?? [], [statesLive]);
  const [ready, setReady] = useState(false);
  const [newPerDay, setNewPerDay] = useState(5);
  const [source, setSource] = useState<"deck" | "hsk">("deck");
  const [session, setSession] = useState<SessionItem[] | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    void loadCharInfo().then(() => setReady(true));
    if (dictStatus === "idle") void loadDict();
    // lectura única de preferencias guardadas al montar (localStorage no existe en el render estático)
    /* eslint-disable react-hooks/set-state-in-effect */
    const n = Number(localStorage.getItem(NEW_KEY));
    if (n > 0) setNewPerDay(n);
    const s = localStorage.getItem(SRC_KEY);
    if (s === "deck" || s === "hsk") setSource(s);
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (focus?.length) void queueForWorkshop(focus).then((n) => n && toast.success(`${n} carácter${n > 1 ? "es" : ""} en la cola del taller`));
  }, [focus]);

  const deckChars = useMemo(() => {
    const words = Array.from(deck.values()).sort((a, b) => a.createdAt - b.createdAt);
    return Array.from(new Set(words.flatMap((w) => Array.from(w.hanzi)).filter((c) => /[㐀-鿿]/.test(c))));
  }, [deck]);

  const byChar = useMemo(() => new Map(states.map((s) => [s.hanzi, s])), [states]);
  const started = useMemo(() => new Set(states.filter((s) => s.write).map((s) => s.hanzi)), [states]);
  const queued = useMemo(
    () => states.filter((s) => s.queuedAt && !s.write).sort((a, b) => (a.queuedAt ?? 0) - (b.queuedAt ?? 0)).map((s) => s.hanzi),
    [states],
  );
  const due = useMemo(() => states.filter((s) => s.write && s.write.due <= now).sort((a, b) => a.write!.due - b.write!.due).map((s) => s.hanzi), [states, now]);
  const leeches = useMemo(() => states.filter((s) => isLeech(s.write)), [states]);
  const learnedCount = started.size;
  const newLeft = Math.max(0, newPerDay - introducedToday(states, now));
  const pool = source === "deck" ? deckChars : hskPool;
  const nextNew = useMemo(
    () => (ready ? pickNewChars({ queued, pool, started, limit: newLeft, componentsOf }) : []),
    [ready, queued, pool, started, newLeft],
  );

  const start = (opts: { reviewsOnly?: boolean } = {}) => {
    const plan = planSession(opts.reviewsOnly ? [] : nextNew, due.slice(0, MAX_REVIEWS));
    if (!plan.length) return;
    setSession(plan);
  };

  if (session) {
    return (
      <Session
        queue0={session}
        deck={deck}
        onExit={() => {
          setSession(null);
          setNow(Date.now());
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-serif-es text-xl font-semibold text-ink">
              Taller de hanzi <span lang="zh-CN" className="zh-serif text-cinnabar">写字工坊</span>
            </h2>
            <p className="mt-1 max-w-xl text-sm text-ink-soft">
              Cada carácter nuevo pasa por cuatro pasos —observar, calcar, copiar y escribir de memoria— y después vuelve justo antes de que lo olvides. Solo cuenta lo que escribes de memoria.
            </p>
          </div>
          <div className="flex gap-5 text-center tabular-nums">
            <Stat n={due.length} label="por repasar" tone="text-cinnabar" />
            <Stat n={nextNew.length} label="nuevos hoy" tone="text-celadon-ink" />
            <Stat n={learnedCount} label="en el taller" tone="text-ink" />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Caracteres nuevos de">
            <span className="mr-1 text-ink-faint">Nuevos de</span>
            {(["deck", "hsk"] as const).map((s) => (
              <button
                key={s}
                onClick={() => {
                  setSource(s);
                  localStorage.setItem(SRC_KEY, s);
                }}
                className={chip(source === s)}
                aria-pressed={source === s}
              >
                {s === "deck" ? `mis tarjetas (${deckChars.filter((c) => !started.has(c)).length})` : "lista HSK"}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Caracteres nuevos al día">
            <span className="mr-1 text-ink-faint">Al día</span>
            {[3, 5, 8, 10].map((n) => (
              <button
                key={n}
                onClick={() => {
                  setNewPerDay(n);
                  localStorage.setItem(NEW_KEY, String(n));
                }}
                className={chip(newPerDay === n)}
                aria-pressed={newPerDay === n}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        {nextNew.length ? (
          <div className="mt-4">
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-ink-faint">Hoy aprenderás (componentes primero)</p>
            <div className="flex flex-wrap gap-1.5">
              {nextNew.map((c) => (
                <span key={c} className="flex flex-col items-center rounded-[8px] border border-line bg-paper-raised px-2 py-1" title={meaningOf(c)}>
                  <span lang="zh-CN" className="zh-serif text-2xl leading-none text-ink">
                    {c}
                  </span>
                  <span className="mt-0.5 max-w-16 truncate text-[10px] text-ink-faint">{queued.includes(c) ? "de tu cola" : meaningOf(c)}</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="ink" size="lg" onClick={() => start()} disabled={!ready || (!due.length && !nextNew.length)}>
            <PenLine /> Empezar sesión
            <span className="ml-1 text-xs opacity-80">
              ({Math.min(due.length, MAX_REVIEWS)} repasos + {nextNew.length} nuevos)
            </span>
          </Button>
          {due.length && nextNew.length ? (
            <Button variant="secondary" size="lg" onClick={() => start({ reviewsOnly: true })}>
              Solo repasos
            </Button>
          ) : null}
        </div>
        {ready && !due.length && !nextNew.length ? (
          <p className="mt-2 text-sm text-ink-faint">
            {newLeft === 0 ? "Ya has aprendido los caracteres nuevos de hoy y no hay repasos pendientes. ¡Vuelve mañana! (O sube el cupo diario.)" : "No quedan caracteres nuevos en esta fuente: cambia a la otra o añade caracteres desde un texto."}
          </p>
        ) : null}
      </Card>

      {leeches.length ? (
        <Card className="border-gold/50">
          <p className="flex items-center gap-2 font-medium text-ink">
            <Flame className="size-4 text-gold-ink" /> Caracteres rebeldes ({leeches.length})
          </p>
          <p className="mt-1 text-sm text-ink-soft">Se te han olvidado 4 veces o más. Aquí no sirve repetir más: inventa una historia con sus componentes (la verás al escribirlos).</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {leeches.map((s) => (
              <span key={s.hanzi} lang="zh-CN" className={cn("zh-serif flex size-10 items-center justify-center rounded-[8px] border text-xl", s.mnemonic ? "border-celadon/50 bg-celadon/10" : "border-gold/60 bg-gold/10")} title={s.mnemonic ? `Mnemotecnia: ${s.mnemonic}` : "sin mnemotecnia"}>
                {s.hanzi}
              </span>
            ))}
          </div>
        </Card>
      ) : null}

      <WorkshopText byChar={byChar} />

      <MethodNote />
    </div>
  );
}

function Stat({ n, label, tone }: { n: number; label: string; tone: string }) {
  return (
    <div>
      <p className={cn("font-serif-es text-3xl font-semibold leading-none", tone)}>{n}</p>
      <p className="mt-1 text-[11px] text-ink-faint">{label}</p>
    </div>
  );
}

function MethodNote() {
  return (
    <details className="card-paper group p-4 text-sm text-ink-soft">
      <summary className="flex cursor-pointer items-center gap-2 font-medium text-ink">
        <HelpCircle className="size-4" /> Por qué el taller funciona así
      </summary>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        <li>
          <strong>Escribir ayuda a leer.</strong> Practicar la escritura a mano mejora el reconocimiento del carácter y su relación con el significado, más que solo leerlo (Guan, Liu, Chan, Ye y Perfetti, 2011).
        </li>
        <li>
          <strong>Quitar la ayuda poco a poco.</strong> Calcar con contorno, copiar sin él y por último escribir de memoria: es el mismo esquema que usa Skritter (trazos guiados → a mano alzada → de memoria).
        </li>
        <li>
          <strong>Recordar, no copiar.</strong> Solo la escritura de memoria se valora y se programa; copiar sirve para aprender, pero lo que fija el carácter es el esfuerzo de recuperarlo.
        </li>
        <li>
          <strong>Repaso espaciado con FSRS.</strong> Cada carácter vuelve cuando la probabilidad de recordarlo baja a tu retención objetivo (Ajustes). Es el mismo algoritmo que usan tus tarjetas.
        </li>
        <li>
          <strong>Componentes primero.</strong> Si vas a aprender 好 y 女 a la vez, 女 va antes: así 好 se construye con algo que ya conoces.
        </li>
        <li>
          <strong>En palabras.</strong> Al escribir de memoria verás la palabra de tus tarjetas con el hueco del carácter (＿字), porque en los textos los caracteres aparecen en palabras.
        </li>
        <li>
          <strong>Mnemotecnia solo cuando hace falta.</strong> Muchos caracteres se quedan solos; para los rebeldes, una historia con sus componentes (no con la forma suelta) funciona mejor a largo plazo.
        </li>
      </ul>
    </details>
  );
}

/* ---------------------------------------------------------------- sesión */

function Session({ queue0, deck, onExit }: { queue0: SessionItem[]; deck: Map<string, Word>; onExit: () => void }) {
  const retention = useSettings((s) => s.settings.fsrs.retention);
  const [queue, setQueue] = useState(queue0);
  const [idx, setIdx] = useState(0);
  const [stats, setStats] = useState({ good: 0, again: 0 });
  const [leech, setLeech] = useState<string | null>(null);
  const fails = useRef(new Map<string, number>());
  const item = queue[idx];

  const next = () => {
    setLeech(null);
    setIdx((i) => i + 1);
  };

  const commit = async (perf: Performance, grade: Grade) => {
    if (!item) return;
    const c = item.char;
    const cur = await db.charStates.get(`zh:${c}`);
    const write = scheduleWrite(cur?.write, grade, Date.now(), retention);
    await patchChar(c, {
      known: true,
      write,
      queuedAt: undefined,
      canWrite: grade >= Rating.Good ? true : grade === Rating.Again ? false : (cur?.canWrite ?? false),
      writingAttempts: (cur?.writingAttempts ?? 0) + 1,
      writingMistakes: (cur?.writingMistakes ?? 0) + perf.mistakes,
      lastPracticed: Date.now(),
    });
    await db.exerciseAttempts.add({ lang: "zh", exerciseType: "writing", itemId: c, itemKind: "character", skill: "writing", correct: grade >= Rating.Hard, at: Date.now(), context: "practice" });
    setStats((s) => (grade === Rating.Again ? { ...s, again: s.again + 1 } : { ...s, good: s.good + 1 }));
    if (grade === Rating.Again && (fails.current.get(c) ?? 0) < 2) {
      fails.current.set(c, (fails.current.get(c) ?? 0) + 1);
      setQueue((q) => requeueAfterFail(q, idx, c));
    }
    if (grade === Rating.Again && isLeech(write)) setLeech(c);
    else next();
  };

  if (!item) {
    const total = stats.good + stats.again;
    return (
      <Card className="mx-auto max-w-md py-8 text-center">
        <BrushCheck size={40} className="mx-auto text-celadon-ink" />
        <h2 className="font-serif-es mt-3 text-2xl font-semibold text-ink">Sesión terminada</h2>
        <p className="mt-2 text-sm text-ink-soft">
          {total} escrituras de memoria · <span className="text-celadon-ink">{stats.good} bien</span> · <span className="text-danger">{stats.again} otra vez</span>
        </p>
        <p className="mt-2 text-xs text-ink-faint">Los caracteres que fallaste volverán pronto; los que salieron bien, dentro de unos días.</p>
        <Button className="mt-5" onClick={onExit}>
          Volver al taller
        </Button>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-2 flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 text-ink-faint">
          <span className="font-medium tabular-nums text-ink">
            {idx + 1} / {queue.length}
          </span>
          <span aria-hidden="true">·</span>
          <span>{STEP_LABEL[item.step]}</span>
          {item.isNew && item.step !== "recall" ? <Badge variant="outline">nuevo</Badge> : null}
        </span>
        <Button size="sm" variant="ghost" onClick={onExit}>
          <X /> Terminar
        </Button>
      </div>
      <Progress value={(idx / queue.length) * 100} className="mb-4 h-1.5" />
      <Card className="relative overflow-hidden">
        <span className="absolute inset-x-6 top-0 h-[2px] rounded-b bg-cinnabar/80" aria-hidden="true" />
        {leech ? (
          <LeechPanel ch={leech} onDone={next} />
        ) : item.step === "observe" ? (
          <Observe key={idx} ch={item.char} deck={deck} onNext={next} />
        ) : item.step === "trace" ? (
          <Guided key={idx} ch={item.char} outline onNext={next} />
        ) : item.step === "copy" ? (
          <Guided key={idx} ch={item.char} outline={false} onNext={next} />
        ) : (
          <Recall key={idx} ch={item.char} deck={deck} onCommit={(p, g) => void commit(p, g)} />
        )}
      </Card>
    </div>
  );
}

function useBoxSize(max = 300) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(260);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((e) => setSize(Math.max(200, Math.min(max, Math.floor(e[0]?.contentRect.width ?? 300) - 8))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [max]);
  return { ref, size };
}

function CharHeader({ ch, hidden = false }: { ch: string; hidden?: boolean }) {
  const info = getCharInfo(ch);
  return (
    <div className="text-center">
      <div className="flex items-center justify-center gap-2">
        <Pinyin text={pinyinOf(ch)} className="text-2xl" />
        <AudioButton text={ch} size="sm" />
      </div>
      <p className="font-serif-es text-lg text-ink">
        <Mixed>{meaningOf(ch)}</Mixed>
      </p>
      {info && !hidden ? <p className="text-xs text-ink-faint">{info.strokes} trazos</p> : null}
    </div>
  );
}

/** Paso 1: ver el carácter, su animación, sus piezas y palabras donde aparece. */
function Observe({ ch, deck, onNext }: { ch: string; deck: Map<string, Word>; onNext: () => void }) {
  const info = getCharInfo(ch);
  const rad = info ? radicalInfo(info.radical) : undefined;
  const [kw, setKw] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    void Promise.all([loadComponentKeywords(), userKeywords()]).then(([list, mine]) => {
      const m = new Map(list.map((k) => [k.c, k.keyword]));
      for (const [c, k] of Object.entries(mine)) m.set(c, k);
      setKw(m);
    });
  }, []);
  const parts = componentsOf(ch);
  const ety = info?.etymology;
  const words = useMemo(() => Array.from(deck.values()).filter((w) => w.hanzi.includes(ch) && w.hanzi !== ch).slice(0, 6), [deck, ch]);
  const { ref, size } = useBoxSize(240);
  return (
    <div className="grid gap-5 sm:grid-cols-[auto_1fr]">
      <div ref={ref} className="flex flex-col items-center gap-2">
        <StrokeOrder char={ch} size={size} mode="animate" speed={0.8} />
        <p className="text-xs text-ink-faint">Mira el orden de los trazos (▶ para repetirlo).</p>
      </div>
      <div className="space-y-3">
        <CharHeader ch={ch} />
        {info ? (
          <p className="text-center text-sm text-ink-soft sm:text-left">
            Radical{" "}
            <span lang="zh-CN" className="zh text-base text-cinnabar">
              {info.radical}
            </span>
            {rad ? ` («${rad.meaning}»)` : ""}
            {ety?.type === "pictophonetic" && ety.semantic && ety.phonetic ? (
              <>
                {" "}
                · pista: <span lang="zh-CN" className="zh">{ety.semantic}</span> da el significado y <span lang="zh-CN" className="zh">{ety.phonetic}</span> el sonido
              </>
            ) : null}
          </p>
        ) : null}
        {parts.length ? (
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.12em] text-ink-faint">Se construye con</p>
            <div className="flex flex-wrap gap-1.5">
              {parts.map((p, i) => (
                <span key={p + i} className="flex items-center gap-1.5 rounded-[8px] border border-line bg-paper-raised px-2 py-1">
                  <span lang="zh-CN" className="zh-serif text-xl leading-none text-ink">
                    {p}
                  </span>
                  <span className="text-xs text-ink-soft">{kw.get(p) ?? meaningOf(p)}</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {words.length ? (
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.12em] text-ink-faint">En tus palabras</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {words.map((w) => (
                <li key={w.id}>
                  <span lang="zh-CN" className="zh text-base text-ink">
                    {w.hanzi}
                  </span>{" "}
                  <span className="text-ink-faint">
                    {w.pinyin} · <Mixed>{w.meaning}</Mixed>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <MnemonicEditor ch={ch} kw={kw} collapsed />
        <div className="pt-1 text-center sm:text-left">
          <Button variant="ink" onClick={onNext}>
            Ya lo he visto: a calcar <ArrowRight />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Pasos 2 y 3: calcar (con contorno) y copiar (sin contorno, con el modelo al lado). No se valoran. */
function Guided({ ch, outline, onNext }: { ch: string; outline: boolean; onNext: () => void }) {
  const [done, setDone] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { ref, size } = useBoxSize(300);
  useEffect(() => {
    if (done === null || done > 2) return;
    const t = setTimeout(onNext, 900);
    return () => clearTimeout(t);
  }, [done, onNext]);
  return (
    <div ref={ref} className="flex flex-col items-center gap-3">
      <CharHeader ch={ch} />
      <p className="text-sm text-ink-soft">{outline ? "Repasa el contorno trazo a trazo, en orden." : "Ahora sin contorno: cópialo mirando el modelo."}</p>
      <div className="flex flex-wrap items-center justify-center gap-4">
        {!outline ? (
          <div className="flex flex-col items-center gap-1">
            <StrokeOrder char={ch} size={110} mode="animate" autoplay={false} controls={false} />
            <span className="text-[11px] text-ink-faint">modelo</span>
          </div>
        ) : null}
        <div className="rounded-lg shadow-[var(--shadow-paper)]">
          <StrokeOrder key={attempt} char={ch} mode="quiz" size={outline ? size : Math.min(size, 240)} showOutline={outline} hintAfterMisses={outline ? 1 : 2} controls={false} onQuizComplete={(r) => setDone(r.totalMistakes)} />
        </div>
      </div>
      {done !== null ? (
        done <= 2 ? (
          <p className="flex items-center gap-2 font-medium text-celadon-ink motion-safe:animate-pop">
            <BrushCheck size={20} /> {done === 0 ? "Perfecto" : "Bien"}
          </p>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <p className="text-sm text-danger">{done} fallos: vale la pena repetirlo una vez más.</p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setDone(null);
                  setAttempt((a) => a + 1);
                }}
              >
                Repetir
              </Button>
              <Button onClick={onNext}>
                Seguir <ArrowRight />
              </Button>
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}

/** Paso 4: escribir de memoria. Es lo único que se valora (FSRS). */
function Recall({ ch, deck, onCommit }: { ch: string; deck: Map<string, Word>; onCommit: (p: Performance, g: Grade) => void }) {
  const perf = useRef<Performance>({ mistakes: 0, hinted: false, gaveUp: false });
  const [result, setResult] = useState<{ perf: Performance; grade: Grade } | null>(null);
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const ctx = useMemo(() => contextWord(ch, deck.values()), [deck, ch]);
  const mnemonic = useLiveQuery(() => db.charStates.get(`zh:${ch}`).then((s) => s?.mnemonic ?? ""), [ch]);
  const [story, setStory] = useState(false);
  const { ref, size } = useBoxSize(300);

  const finish = (p: Performance) => {
    perf.current = p;
    setResult({ perf: p, grade: gradeWriting(p) });
  };
  const commit = (g: Grade) => {
    if (busy || !result) return;
    setBusy(true);
    onCommit(result.perf, g);
  };

  useEffect(() => {
    if (!result) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") commit(result.grade);
      else if (["1", "2", "3", "4"].includes(e.key)) commit(Number(e.key) as Grade);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  return (
    <div ref={ref} className="flex flex-col items-center gap-3">
      {ctx ? (
        <div className="text-center">
          <div className="flex items-center justify-center gap-2">
            <span lang="zh-CN" className="zh-serif flex items-center gap-1 text-4xl text-ink" aria-label={result ? ctx.hanzi : blankInWord(ctx.hanzi, ch)}>
              {Array.from(ctx.hanzi).map((c, i) =>
                c === ch && !result ? (
                  <span key={i} aria-hidden="true" className="inline-block size-[1em] rounded-[4px] border-2 border-dashed border-cinnabar/70 bg-cinnabar/5" />
                ) : (
                  <span key={i} aria-hidden="true" className={cn(c === ch && "text-cinnabar")}>
                    {c}
                  </span>
                ),
              )}
            </span>
            <AudioButton text={ctx.hanzi} size="sm" />
          </div>
          <p className="text-sm text-ink-soft">
            <Pinyin text={ctx.pinyin} /> · <Mixed>{ctx.meaning}</Mixed>
          </p>
          <p className="mt-2 text-xs text-ink-faint">
            Escribe el carácter del hueco: <Pinyin text={pinyinOf(ch)} /> · <Mixed>{meaningOf(ch)}</Mixed>
          </p>
        </div>
      ) : (
        <CharHeader ch={ch} hidden />
      )}
      <div className="rounded-lg shadow-[var(--shadow-paper)]">
        {reveal ? (
          <StrokeOrder key="reveal" char={ch} size={Math.min(size, 260)} mode="animate" />
        ) : (
          <StrokeOrder
            char={ch}
            mode="quiz"
            size={Math.min(size, 280)}
            showOutline={false}
            hintAfterMisses={RECALL_HINT}
            controls={false}
            onMistake={(r) => {
              perf.current.mistakes = r.totalMistakes;
              if (r.mistakesOnStroke >= RECALL_HINT) perf.current.hinted = true;
            }}
            onQuizComplete={(r) => finish({ ...perf.current, mistakes: r.totalMistakes })}
          />
        )}
      </div>
      {story && mnemonic ? (
        <p className="max-w-md rounded-[10px] bg-paper-sunk/60 px-3 py-2 text-sm text-ink-soft">
          <Lightbulb className="mr-1 inline size-4 text-gold-ink" />
          {mnemonic}
        </p>
      ) : null}
      {!result ? (
        <div className="flex flex-wrap justify-center gap-1">
          {mnemonic && !story ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStory(true);
                perf.current.hinted = true;
              }}
            >
              <Lightbulb /> Ver mi historia (cuenta como pista)
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setReveal(true);
              finish({ ...perf.current, gaveUp: true });
            }}
          >
            <Eye /> No me acuerdo
          </Button>
        </div>
      ) : (
        <div className="w-full space-y-2 motion-safe:animate-pop">
          <p className={cn("flex items-center justify-center gap-2 font-medium", result.grade >= Rating.Good ? "text-celadon-ink" : result.grade === Rating.Hard ? "text-gold-ink" : "text-danger")}>
            {result.grade >= Rating.Good ? <BrushCheck size={20} /> : result.grade === Rating.Again ? <X className="size-4" /> : <Check className="size-4" />}
            {result.perf.gaveUp
              ? "Míralo bien: lo copiarás ahora y volverá en unos minutos."
              : result.perf.hinted
                ? `Necesitaste la pista (${result.perf.mistakes} fallos): volverá pronto.`
                : result.perf.mistakes === 0
                  ? "¡De memoria y sin fallos! 太棒了"
                  : `${result.perf.mistakes} fallo${result.perf.mistakes > 1 ? "s" : ""}`}
          </p>
          <div className="grid grid-cols-4 gap-2" role="group" aria-label="Valoración">
            {[1, 2, 3, 4].map((g) => (
              <button
                key={g}
                type="button"
                disabled={busy}
                onClick={() => commit(g as Grade)}
                className={cn(
                  "min-h-11 rounded-[10px] border bg-paper-raised px-1 text-sm font-medium transition-colors",
                  GRADE_STYLE[g],
                  g === result.grade && "ring-2 ring-offset-1 ring-ink/25",
                )}
              >
                {GRADE_LABEL[g]}
              </button>
            ))}
          </div>
          <p className="text-center text-xs text-ink-faint">
            Valoración sugerida marcada (Enter para aceptarla). Cámbiala si el trazo estaba bien pero dudaste mucho, o al revés.
          </p>
        </div>
      )}
    </div>
  );
}

/** Mnemotecnia por componentes: sugerida automáticamente y editable; se guarda en charStates.mnemonic. */
function MnemonicEditor({ ch, kw, collapsed = false }: { ch: string; kw: Map<string, string>; collapsed?: boolean }) {
  const state = useLiveQuery(() => db.charStates.get(`zh:${ch}`), [ch]);
  const [open, setOpen] = useState(!collapsed);
  const [text, setText] = useState<string | null>(null);
  const suggestion = useMemo(() => suggestMnemonic(ch, kw).text, [ch, kw]);
  const value = text ?? state?.mnemonic ?? "";
  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="flex items-center gap-1.5 text-sm text-indigo underline underline-offset-2">
        <Brain className="size-4" /> {state?.mnemonic ? "Ver mi mnemotecnia" : "Crear una mnemotecnia (si te cuesta)"}
      </button>
    );
  return (
    <div className="space-y-2 rounded-[10px] border border-line bg-paper-sunk/50 p-3">
      <p className="flex items-start gap-1.5 text-sm text-ink-soft">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-gold-ink" />
        <span>
          <Mixed>{suggestion}</Mixed>
        </span>
      </p>
      <Textarea rows={2} value={value} onChange={(e) => setText(e.target.value)} placeholder="Tu historia con los componentes (cuanto más absurda y visual, mejor)" />
      <Button
        size="sm"
        variant="secondary"
        disabled={text === null}
        onClick={() =>
          void patchChar(ch, { mnemonic: value.trim() || undefined }).then(() => {
            setText(null);
            toast.success("Mnemotecnia guardada");
          })
        }
      >
        <Save /> Guardar
      </Button>
    </div>
  );
}

/** Aviso de carácter rebelde: parar y crear una mnemotecnia antes de seguir. */
function LeechPanel({ ch, onDone }: { ch: string; onDone: () => void }) {
  const [kw, setKw] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    void Promise.all([loadComponentKeywords(), userKeywords()]).then(([list, mine]) => {
      const m = new Map(list.map((k) => [k.c, k.keyword]));
      for (const [c, k] of Object.entries(mine)) m.set(c, k);
      setKw(m);
    });
  }, []);
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 font-medium text-gold-ink">
        <Flame className="size-4" /> <span lang="zh-CN" className="zh-serif text-2xl text-ink">{ch}</span> es un carácter rebelde
      </p>
      <p className="text-sm text-ink-soft">Se te ha olvidado varias veces. Repetirlo más no suele bastar: dedica un minuto a una historia que una sus componentes con el significado. Al escribirlo de memoria podrás consultarla (contará como pista).</p>
      <div className="flex justify-center">
        <StrokeOrder char={ch} size={160} mode="animate" />
      </div>
      <MnemonicEditor ch={ch} kw={kw} />
      <div className="text-right">
        <Button onClick={onDone}>
          Seguir <ArrowRight />
        </Button>
      </div>
    </div>
  );
}
