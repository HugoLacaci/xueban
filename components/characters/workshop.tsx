"use client";
/**
 * Taller de hanzi 汉字工坊, con dos pistas:
 *  - Leer 读: muchos caracteres, en el orden de la ruta recomendada (HSK 3.0 + alta frecuencia, componentes primero);
 *    presentar en palabras (sin animación ni colores fijos) → reconocer sin pinyin más tarde → FSRS.
 *  - Escribir 写: solo un subconjunto (la lista de escritura del HSK, cuando ya los reconoces): observar → calcar →
 *    copiar → de memoria → FSRS.
 * Lógica en lib/hanzi/workshop.ts y lib/hanzi/route.ts; método en docs/TALLER_HANZI.md y docs/RUTA_CARACTERES.md.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowRight, BookOpenText, Brain, Check, Eye, Flame, HelpCircle, Lightbulb, PenLine, Route, Save, Sparkles, X } from "lucide-react";
import { db, type Word } from "@/lib/db";
import { patchChar, queueForWorkshop } from "@/lib/hanzi/workshop-db";
import { componentsOf, getCharInfo, hskWordsWith, loadCharInfo, loadHsk, lookupFirst, phoneticFamily, radicalInfo, useDictionary } from "@/lib/languages/zh/dictionary";
import { wordPinyin } from "@/lib/languages/zh/pinyin/convert";
import { SIMILAR_CHARS } from "@/lib/languages/zh/data/pronunciation";
import { loadComponentKeywords, suggestMnemonic, userKeywords } from "@/lib/hanzi/origin";
import { coverageOf, loadRoute, routeProgress, type RouteData } from "@/lib/hanzi/route";
import {
  blankInWord,
  contextWord,
  gradeWriting,
  introducedToday,
  isLeech,
  pickNewChars,
  planReadSession,
  planSession,
  Rating,
  requeueAfterFail,
  scheduleWrite,
  startOfDay,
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
import { AudioButton, playText } from "@/components/target/audio-button";
import { StrokeOrder } from "@/components/target/stroke-order";
import { Mixed } from "@/components/target/mixed";
import { TianZiGe } from "@/components/ornament/tianzige";
import { BrushCheck } from "@/components/ornament/ink-divider";
import { cn } from "@/lib/utils";
import Link from "@/lib/languages/link";
import { WorkshopText } from "./workshop-text";

const chip = (on: boolean) => cn("min-h-9 rounded-[8px] border px-3 text-sm transition-colors", on ? "border-ink/60 bg-ink text-paper" : "border-line bg-paper-raised text-ink-soft hover:border-ink/30 hover:text-ink");
const PREF_KEY = "xueban:taller:prefs";
const MAX_REVIEWS = 40;
const RECALL_HINT = 3;
const HAN = /[㐀-鿿]/;

type Track = "read" | "write";
type Source = "route" | "deck" | "hsk";
interface Prefs {
  source: Source;
  read: number;
  write: number;
}
const DEFAULT_PREFS: Prefs = { source: "route", read: 8, write: 3 };
const LIMITS: Record<Track, number[]> = { read: [5, 8, 12, 15], write: [2, 3, 5] };
/** Freno: con más repasos pendientes que esto, como mucho 2 nuevos (que las novedades no ahoguen los repasos). */
const BRAKE = (perDay: number) => perDay * 15;

const STEP_LABEL: Record<SessionItem["step"], string> = {
  observe: "1 · Observa",
  trace: "2 · Calca",
  copy: "3 · Copia",
  recall: "4 · De memoria",
  present: "Conoce",
  recognize: "Reconoce",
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
const pct = (x: number) => `${Math.round(x * 100)} %`;
/** Primera acepción, corta (las definiciones de CC-CEDICT pueden ser larguísimas). */
const shortGloss = (t: string) => {
  const g = t.split(/[;(]/)[0].trim();
  return g.length > 48 ? g.slice(0, 46) + "…" : g;
};

export function HanziWorkshop({ hskPool, focus }: { hskPool: string[]; focus?: string[] }) {
  const deck = useKnowledge((s) => s.deck);
  const knownChars = useKnowledge((s) => s.knownChars);
  const dictStatus = useDictionary((s) => s.status);
  const loadDict = useDictionary((s) => s.load);
  const statesLive = useLiveQuery(() => db.charStates.where("lang").equals("zh").toArray(), []);
  const states = useMemo(() => statesLive ?? [], [statesLive]);
  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState<RouteData | null>(null);
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [session, setSession] = useState<{ mode: Track; plan: SessionItem[] } | null>(null);
  const [showRoute, setShowRoute] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    void Promise.all([loadCharInfo(), loadHsk()]).then(() => setReady(true));
    void loadRoute().then(setRoute);
    if (dictStatus === "idle") void loadDict();
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? "null") as Partial<Prefs> | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lectura única de preferencias al montar
      if (p) setPrefsState({ ...DEFAULT_PREFS, ...p });
    } catch {
      /* preferencias corruptas: valores por defecto */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setPrefs = (p: Partial<Prefs>) =>
    setPrefsState((cur) => {
      const n = { ...cur, ...p };
      localStorage.setItem(PREF_KEY, JSON.stringify(n));
      return n;
    });

  useEffect(() => {
    if (focus?.length) void queueForWorkshop(focus).then((n) => n && toast.success(`${n} carácter${n > 1 ? "es" : ""} en la cola del taller`));
  }, [focus]);

  const deckChars = useMemo(() => {
    const words = Array.from(deck.values()).sort((a, b) => a.createdAt - b.createdAt);
    return Array.from(new Set(words.flatMap((w) => Array.from(w.hanzi)).filter((c) => HAN.test(c))));
  }, [deck]);

  const byChar = useMemo(() => new Map(states.map((s) => [s.hanzi, s])), [states]);
  /** Ya lo reconoce por otra vía (tarjetas conocidas, marcado a mano): no hace falta presentarlo. */
  const knownElsewhere = (c: string) => Boolean(byChar.get(c)?.known || knownChars.has(c));
  const sod = startOfDay(now);
  /** Listo para escribir: lo reconoce desde antes de hoy (primero leer, después escribir). */
  const readyToWrite = (c: string) => {
    const s = byChar.get(c);
    if (s?.read) return s.read.introduced < sod; // aprendido en el taller: a escribir desde el día siguiente
    return knownElsewhere(c);
  };

  const routeChars = useMemo(() => route?.route ?? [], [route]);
  const queued = useMemo(
    () => states.filter((s) => s.queuedAt && !s.read && !s.write).sort((a, b) => (a.queuedAt ?? 0) - (b.queuedAt ?? 0)).map((s) => s.hanzi),
    [states],
  );
  const startedRead = useMemo(() => new Set(states.filter((s) => s.read).map((s) => s.hanzi)), [states]);
  const startedWrite = useMemo(() => new Set(states.filter((s) => s.write).map((s) => s.hanzi)), [states]);
  const dueOf = (t: Track) => states.filter((s) => s[t] && s[t]!.due <= now).sort((a, b) => a[t]!.due - b[t]!.due).map((s) => s.hanzi);
  const dueRead = useMemo(() => dueOf("read"), [states, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const dueWrite = useMemo(() => dueOf("write"), [states, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const leeches = useMemo(() => states.filter((s) => isLeech(s.write) || isLeech(s.read)), [states]);

  const readPool = useMemo(() => {
    const base = prefs.source === "route" ? routeChars.map((r) => r.c) : prefs.source === "deck" ? deckChars : hskPool;
    return base.filter((c) => !knownElsewhere(c));
  }, [prefs.source, routeChars, deckChars, hskPool, byChar, knownChars]); // eslint-disable-line react-hooks/exhaustive-deps
  const writePool = useMemo(() => {
    const base = prefs.source === "route" ? routeChars.filter((r) => r.w).map((r) => r.c) : prefs.source === "deck" ? deckChars : hskPool;
    return base.filter(readyToWrite);
  }, [prefs.source, routeChars, deckChars, hskPool, byChar, knownChars, sod]); // eslint-disable-line react-hooks/exhaustive-deps

  const brakeRead = dueRead.length > BRAKE(prefs.read);
  const brakeWrite = dueWrite.length > BRAKE(prefs.write);
  const readLeft = Math.max(0, (brakeRead ? Math.min(2, prefs.read) : prefs.read) - introducedToday(states, now, "read"));
  const writeLeft = Math.max(0, (brakeWrite ? Math.min(2, prefs.write) : prefs.write) - introducedToday(states, now, "write"));
  const nextRead = useMemo(
    () => (ready ? pickNewChars({ queued, pool: readPool, started: startedRead, limit: readLeft, componentsOf }) : []),
    [ready, queued, readPool, startedRead, readLeft],
  );
  const nextWrite = useMemo(
    () => (ready ? pickNewChars({ queued: [], pool: writePool, started: startedWrite, limit: writeLeft, componentsOf }) : []),
    [ready, writePool, startedWrite, writeLeft],
  );

  const recognizedSet = useMemo(() => {
    const s = new Set<string>(knownChars);
    for (const st of states) if (st.read || st.write || st.known) s.add(st.hanzi);
    return s;
  }, [states, knownChars]);
  const coverage = route ? coverageOf(recognizedSet, route) : 0;
  const progress = useMemo(() => routeProgress(routeChars, (c) => recognizedSet.has(c)), [routeChars, recognizedSet]);
  const stageCoverage = useMemo(
    () => (route ? coverageOf([...recognizedSet, ...routeChars.filter((r) => r.s <= progress.stage).map((r) => r.c)], route) : 0),
    [route, routeChars, recognizedSet, progress.stage],
  );

  const start = (mode: Track, reviewsOnly = false) => {
    const plan =
      mode === "read"
        ? planReadSession(reviewsOnly ? [] : nextRead, dueRead.slice(0, MAX_REVIEWS))
        : planSession(reviewsOnly ? [] : nextWrite, dueWrite.slice(0, MAX_REVIEWS));
    if (plan.length) setSession({ mode, plan });
  };

  if (session) {
    return (
      <Session
        mode={session.mode}
        queue0={session.plan}
        deck={deck}
        onExit={() => {
          setSession(null);
          setNow(Date.now());
        }}
      />
    );
  }

  const upcoming = routeChars.filter((r) => !recognizedSet.has(r.c)).slice(0, 60);

  return (
    <div className="space-y-4">
      {/* Ruta y cobertura */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-serif-es text-xl font-semibold text-ink">
              Taller de hanzi <span lang="zh-CN" className="zh-serif text-cinnabar">汉字工坊</span>
            </h2>
            <p className="mt-1 max-w-xl text-sm text-ink-soft">
              Dos pistas: <strong>leer</strong> muchos caracteres (rápido, en palabras) y <strong>escribir</strong> solo los que pide el HSK, cuando ya los reconoces. El orden lo marca tu ruta.
            </p>
          </div>
          <div className="text-right">
            <p className="font-serif-es text-4xl font-semibold leading-none text-celadon-ink tabular-nums">{route ? pct(coverage) : "…"}</p>
            <p className="mt-1 max-w-48 text-[11px] text-ink-faint">de los caracteres de un texto típico ya los reconoces ({recognizedSet.size} caracteres)</p>
          </div>
        </div>
        {route ? (
          <div className="mt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="flex items-center gap-1.5 text-ink">
                <Route className="size-4 text-cinnabar" /> Ruta recomendada · etapa {progress.stage} (≈ HSK {progress.stage})
              </span>
              <span className="tabular-nums text-ink-faint">
                {progress.doneInStage} / {progress.totalInStage} · al completarla reconocerás ≈ {pct(stageCoverage)}
              </span>
            </div>
            <Progress value={progress.totalInStage ? (progress.doneInStage / progress.totalInStage) * 100 : 0} className="mt-1.5" color="rgb(var(--celadon))" />
            <button onClick={() => setShowRoute((v) => !v)} className="mt-2 text-sm text-indigo underline underline-offset-2">
              {showRoute ? "Ocultar los próximos caracteres" : "Ver los próximos caracteres de la ruta"}
            </button>
            {showRoute ? (
              <div className="mt-2 flex flex-wrap gap-1">
                {upcoming.map((r) => (
                  <span
                    key={r.c}
                    lang="zh-CN"
                    title={`${meaningOf(r.c)}${r.x ? " · muy frecuente, el HSK lo deja para más tarde" : ""}${r.w ? " · en la lista de escritura del HSK" : ""}`}
                    className={cn("zh-serif relative flex size-9 items-center justify-center rounded-[6px] border text-lg", r.x ? "border-gold/60 bg-gold/8" : "border-line bg-paper-raised")}
                  >
                    {r.c}
                    {r.w ? <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-cinnabar" aria-hidden="true" /> : null}
                  </span>
                ))}
                <p className="mt-1 w-full text-[11px] text-ink-faint">
                  Dorado: muy frecuente aunque el HSK lo pida más tarde · punto rojo: en la lista de escritura del HSK. Orden: frecuencia ÷ dificultad, con las piezas antes que los caracteres que las usan.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label="Caracteres nuevos de">
          <span className="mr-1 text-ink-faint">Caracteres nuevos de</span>
          {(
            [
              ["route", "ruta recomendada"],
              ["deck", "mis tarjetas"],
              ["hsk", "lista HSK"],
            ] as const
          ).map(([s, label]) => (
            <button key={s} onClick={() => setPrefs({ source: s })} className={chip(prefs.source === s)} aria-pressed={prefs.source === s}>
              {label}
            </button>
          ))}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <TrackCard
          track="read"
          title="Leer"
          zh="读"
          blurb="Lo conoces en sus palabras y, unos minutos después, lo reconoces sin pinyin. Rápido: aquí está el grueso de tu progreso."
          due={dueRead.length}
          next={nextRead}
          queued={queued}
          perDay={prefs.read}
          onPerDay={(n) => setPrefs({ read: n })}
          onStart={(r) => start("read", r)}
          ready={ready}
          left={readLeft}
          brake={brakeRead}
        />
        <TrackCard
          track="write"
          title="Escribir"
          zh="写"
          blurb={
            prefs.source === "route"
              ? "Solo los de la lista de escritura del HSK que ya reconoces desde otro día: observar → calcar → copiar → de memoria."
              : "Los caracteres que ya reconoces desde otro día: observar → calcar → copiar → de memoria."
          }
          due={dueWrite.length}
          next={nextWrite}
          queued={[]}
          perDay={prefs.write}
          onPerDay={(n) => setPrefs({ write: n })}
          onStart={(r) => start("write", r)}
          ready={ready}
          left={writeLeft}
          brake={brakeWrite}
          emptyHint="Aún no hay caracteres listos para escribir: primero apréndelos a leer (mañana estarán aquí)."
        />
      </div>

      {leeches.length ? (
        <Card className="border-gold/50">
          <p className="flex items-center gap-2 font-medium text-ink">
            <Flame className="size-4 text-gold-ink" /> Caracteres rebeldes ({leeches.length})
          </p>
          <p className="mt-1 text-sm text-ink-soft">Se te han olvidado 4 veces o más. Aquí no sirve repetir más: inventa una historia con sus componentes (la verás al practicarlos).</p>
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

      <RoutineNote />

      <MethodNote />
    </div>
  );
}

function TrackCard(p: {
  track: Track;
  title: string;
  zh: string;
  blurb: string;
  due: number;
  next: string[];
  queued: string[];
  perDay: number;
  onPerDay: (n: number) => void;
  onStart: (reviewsOnly: boolean) => void;
  ready: boolean;
  left: number;
  brake?: boolean;
  emptyHint?: string;
}) {
  const Icon = p.track === "read" ? BookOpenText : PenLine;
  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-serif-es text-lg font-semibold text-ink">
            <Icon className="size-4" /> {p.title} <span lang="zh-CN" className="zh-serif text-cinnabar">{p.zh}</span>
          </h3>
          <p className="mt-1 text-sm text-ink-soft">{p.blurb}</p>
        </div>
        <div className="flex gap-4 text-center tabular-nums">
          <Stat n={p.due} label="repasos" tone="text-cinnabar" />
          <Stat n={p.next.length} label="nuevos" tone="text-celadon-ink" />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label={`Nuevos al día (${p.title})`}>
        <span className="mr-1 text-ink-faint">Nuevos al día</span>
        {LIMITS[p.track].map((n) => (
          <button key={n} onClick={() => p.onPerDay(n)} className={chip(p.perDay === n)} aria-pressed={p.perDay === n}>
            {n}
          </button>
        ))}
        <span className="text-[11px] text-ink-faint">≈ {p.perDay * 10} repasos/día a la larga</span>
      </div>
      {p.brake ? <p className="mt-2 text-xs text-gold-ink">Tienes muchos repasos acumulados: hoy entran como mucho 2 nuevos hasta que los pongas al día.</p> : null}
      {p.next.length ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {p.next.map((c) => (
            <span key={c} className="flex flex-col items-center rounded-[8px] border border-line bg-paper-raised px-2 py-1" title={meaningOf(c)}>
              <span lang="zh-CN" className="zh-serif text-2xl leading-none text-ink">
                {c}
              </span>
              <span className="mt-0.5 max-w-16 truncate text-[10px] text-ink-faint">{p.queued.includes(c) ? "de tu cola" : meaningOf(c)}</span>
            </span>
          ))}
        </div>
      ) : null}
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        <Button variant="ink" onClick={() => p.onStart(false)} disabled={!p.ready || (!p.due && !p.next.length)}>
          <Icon /> Empezar
          <span className="ml-1 text-xs opacity-80">
            ({Math.min(p.due, MAX_REVIEWS)} + {p.next.length} nuevos)
          </span>
        </Button>
        {p.due && p.next.length ? (
          <Button variant="secondary" onClick={() => p.onStart(true)}>
            Solo repasos
          </Button>
        ) : null}
      </div>
      {p.ready && !p.due && !p.next.length ? <p className="mt-2 text-xs text-ink-faint">{p.left === 0 ? "Hecho por hoy. ¡Vuelve mañana! (o sube el cupo)" : (p.emptyHint ?? "No quedan caracteres nuevos en esta fuente.")}</p> : null}
    </Card>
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

/** Rutina diaria recomendada (síntesis del informe docs/INVESTIGACION_HANZI.md; no es una receta validada). */
function RoutineNote() {
  const rows: [string, string, string, string][] = [
    ["15", "Tarjetas: todos los repasos + 5–8 palabras nuevas", "/flashcards/repasar", "Repasar"],
    ["5", "Taller · Leer: 5–8 caracteres nuevos + repasos", "", ""],
    ["5", "Taller · Escribir: 2–3 de memoria + repasos", "", ""],
    ["5", "Tonos: distinguir pares de tonos de oído", "/practicar", "Practicar"],
    ["20", "Escuchar o leer algo que entiendas casi entero (pinyin solo al tocar)", "/escuchar-leer", "Escuchar y leer"],
    ["10", "Hablar: repetir en sombra, volver a escuchar, decir frases con lo nuevo", "/tutor", "Tutor"],
    ["5", "Preparar la próxima clase: su vocabulario 2–4 días antes", "/aprender", "Aprender"],
  ];
  return (
    <details className="card-paper p-4 text-sm text-ink-soft">
      <summary className="flex cursor-pointer items-center gap-2 font-medium text-ink">
        <Sparkles className="size-4" /> Tu rutina diaria recomendada (≈ 60 min)
      </summary>
      <table className="mt-3 w-full text-left">
        <tbody>
          {rows.map(([min, what, href, label]) => (
            <tr key={what} className="border-t border-line/60">
              <td className="w-12 py-1.5 pr-2 align-top font-medium tabular-nums text-ink">{min}′</td>
              <td className="py-1.5">
                {what}
                {href ? (
                  <>
                    {" · "}
                    <Link href={href} className="text-indigo underline underline-offset-2">
                      {label}
                    </Link>
                  </>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-ink-faint">
        Tarjetas y ejercicios no deberían pasar del 25–40 % de tu tiempo: el resto, escuchar y leer cosas que entiendes. Más vale poco cada día que mucho el domingo; si los repasos se acumulan, el taller frena solo las novedades.
      </p>
    </details>
  );
}

function MethodNote() {
  const items: [string, string][] = [
    ["Primero lo frecuente, sin salirte del HSK.", "La ruta sigue los niveles del HSK 3.0 (lo que pide tu examen y tu escuela) y adelanta los caracteres muy frecuentes que el HSK deja para más tarde (为、以、可、但…). Con los 300 primeros de la ruta reconoces cerca del 60 % de un texto típico; con los ~1000, casi el 90 %."],
    ["Frecuencia ÷ dificultad, con las piezas antes.", "Dentro de cada etapa, el orden de Loach y Wang (2016): primero lo que más se usa y menos cuesta, y cada pieza justo antes del primer carácter que la usa. En simulaciones llega al 76 % del texto con el esfuerzo con el que el orden de Heisig se queda en el 27 %."],
    ["Leer mucho, escribir poco (pero de memoria).", "El HSK 1 pide reconocer unos 250 caracteres y escribir muy pocos. Copiar en bloque resta tiempo al reconocimiento (Lu et al., 2019); escribir de memoria y espaciado sí fija la forma (Guan et al., 2011). Por eso «Escribir» solo usa la lista de escritura del HSK y caracteres que ya reconoces desde otro día."],
    ["Siempre en palabras.", "Aprender la palabra y fijarse en el carácter ayuda a entender palabras nuevas sin perder vocabulario (Chen, Xu y Perfetti, 2024). Cada carácter se presenta en las palabras de tus tarjetas o del HSK."],
    ["Pinyin a demanda.", "Al reconocer no ves el pinyin hasta que lo intentas: si está siempre a la vista, la vista se va al pinyin y no al carácter."],
    ["Piezas cuando las pides.", "Conocer los radicales ayuda a recordar el significado (Nguyen et al., 2017), pero los colores fijos y las animaciones que solo se miran empeoran el reconocimiento (Hou y Jiang, 2022). Las piezas y la familia fonética salen al pulsar."],
    ["Repaso espaciado y recuperación.", "Recordar a intervalos crecientes (FSRS, retención 0,90) es lo que más rinde. Con N nuevos al día acabarás con unos 10×N repasos diarios: elige el cupo pensando en eso."],
    ["Mnemotecnia solo para los rebeldes.", "Las historias ayudan a corto plazo y cuestan tiempo; reservarlas para lo que se resiste (4 olvidos) es lo más eficiente."],
  ];
  return (
    <details className="card-paper group p-4 text-sm text-ink-soft">
      <summary className="flex cursor-pointer items-center gap-2 font-medium text-ink">
        <HelpCircle className="size-4" /> Por qué el taller funciona así (lo que dice la investigación)
      </summary>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        {items.map(([t, d]) => (
          <li key={t}>
            <strong>{t}</strong> {d}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-ink-faint">Informe completo con fuentes: docs/INVESTIGACION_HANZI.md (en el repositorio).</p>
    </details>
  );
}

/* ---------------------------------------------------------------- sesión */

function Session({ mode, queue0, deck, onExit }: { mode: Track; queue0: SessionItem[]; deck: Map<string, Word>; onExit: () => void }) {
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

  /** Leer: valoración propia tras intentar leerlo (pinyin y significado). */
  const commitRead = async (grade: Grade) => {
    if (!item) return;
    const c = item.char;
    const cur = await db.charStates.get(`zh:${c}`);
    const read =scheduleWrite(cur?.read, grade, Date.now(), retention);
    await patchChar(c, { read, known: grade >= Rating.Hard ? true : (cur?.known ?? false), queuedAt: undefined });
    await db.exerciseAttempts.add({ lang: "zh", exerciseType: "char-recognition", itemId: c, itemKind: "character", skill: "reading", correct: grade >= Rating.Hard, at: Date.now(), context: "practice" });
    setStats((s) => (grade === Rating.Again ? { ...s, again: s.again + 1 } : { ...s, good: s.good + 1 }));
    if (grade === Rating.Again && (fails.current.get(c) ?? 0) < 2) {
      fails.current.set(c, (fails.current.get(c) ?? 0) + 1);
      setQueue((q) => requeueAfterFail(q, idx, c, 3, "read"));
    }
    if (grade === Rating.Again && isLeech(read)) setLeech(c);
    else next();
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
          {total} {mode === "read" ? "lecturas" : "escrituras de memoria"} · <span className="text-celadon-ink">{stats.good} bien</span> · <span className="text-danger">{stats.again} otra vez</span>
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
          {item.isNew && item.step !== "recall" && item.step !== "recognize" ? <Badge variant="outline">nuevo</Badge> : null}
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
        ) : item.step === "present" ? (
          <Present key={idx} ch={item.char} deck={deck} onNext={next} />
        ) : item.step === "recognize" ? (
          <Recognize key={idx} ch={item.char} deck={deck} onGrade={(g) => void commitRead(g)} />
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

/** Palabras para presentar un carácter: primero las de tus tarjetas, luego las del HSK más bajas. */
function wordsFor(ch: string, deck: Map<string, Word>, limit = 4): { hanzi: string; pinyin: string; meaning: string }[] {
  const out: { hanzi: string; pinyin: string; meaning: string }[] = [];
  const seen = new Set<string>();
  const mine = Array.from(deck.values())
    .filter((w) => w.hanzi !== ch && w.hanzi.includes(ch))
    .sort((a, b) => Array.from(a.hanzi).length - Array.from(b.hanzi).length);
  for (const w of mine) {
    if (out.length >= limit) break;
    seen.add(w.hanzi);
    out.push({ hanzi: w.hanzi, pinyin: w.pinyin, meaning: w.meaning });
  }
  for (const h of hskWordsWith(ch, limit * 2)) {
    if (out.length >= limit) break;
    if (seen.has(h)) continue;
    const e = lookupFirst(h);
    out.push({ hanzi: h, pinyin: e?.p ?? wordPinyin(h), meaning: shortGloss(e?.es ?? e?.en?.[0] ?? "") });
  }
  return out;
}

/** Piezas del carácter (a demanda: nada de colores fijos ni superposiciones permanentes). */
function Pieces({ ch }: { ch: string }) {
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
  const family = phoneticFamily(ch, undefined, 6);
  return (
    <div className="space-y-2 rounded-[10px] border border-line bg-paper-sunk/50 p-3 text-sm text-ink-soft">
      {parts.length ? (
        <p className="flex flex-wrap items-center gap-1.5">
          <span className="text-ink-faint">Piezas:</span>
          {parts.map((p, i) => (
            <span key={p + i} className="inline-flex items-center gap-1 rounded-[6px] border border-line bg-paper-raised px-1.5 py-0.5">
              <span lang="zh-CN" className="zh-serif text-lg leading-none text-ink">
                {p}
              </span>
              <span className="text-xs">{kw.get(p) ?? meaningOf(p)}</span>
            </span>
          ))}
        </p>
      ) : (
        <p>Se dibuja de una pieza (pictograma o carácter simple).</p>
      )}
      {info ? (
        <p>
          Radical{" "}
          <span lang="zh-CN" className="zh text-base text-ink">
            {info.radical}
          </span>
          {rad ? ` («${rad.meaning}»)` : ""}
          {ety?.type === "pictophonetic" && ety.semantic && ety.phonetic ? (
            <>
              {" "}
              · <span lang="zh-CN" className="zh">{ety.semantic}</span> apunta al significado y <span lang="zh-CN" className="zh">{ety.phonetic}</span> al sonido
            </>
          ) : null}
        </p>
      ) : null}
      {family && family.members.length ? (
        <p>
          Familia fonética de{" "}
          <span lang="zh-CN" className="zh text-base text-ink">
            {family.phonetic}
          </span>{" "}
          <span className="text-ink-faint">({wordPinyin(family.phonetic)})</span>:{" "}
          {family.members.map((m, i) => (
            <span key={m.c}>
              {i ? " · " : ""}
              <span lang="zh-CN" className="zh text-base text-ink">
                {m.c}
              </span>{" "}
              <span className="text-xs">{m.pinyin}</span>
            </span>
          ))}
          <span className="block text-[11px] text-ink-faint">Pista, no regla: solo uno de cada cuatro suena exactamente igual que su fonético.</span>
        </p>
      ) : null}
    </div>
  );
}

/** Leer · Conoce: el carácter quieto, grande, dentro de sus palabras; piezas a demanda. */
function Present({ ch, deck, onNext }: { ch: string; deck: Map<string, Word>; onNext: () => void }) {
  const [pieces, setPieces] = useState(false);
  const words = useMemo(() => wordsFor(ch, deck), [ch, deck]);
  const similar = useMemo(() => SIMILAR_CHARS.find((g) => g.includes(ch))?.filter((c) => c !== ch) ?? [], [ch]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") onNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNext]);
  return (
    <div className="grid gap-5 sm:grid-cols-[auto_1fr]">
      <div className="flex flex-col items-center gap-2">
        <TianZiGe faint size="clamp(120px, 32vw, 170px)">
          <span lang="zh-CN" className="zh-serif leading-none text-ink" style={{ fontSize: "clamp(88px, 24vw, 124px)" }}>
            {ch}
          </span>
        </TianZiGe>
      </div>
      <div className="space-y-3">
        <CharHeader ch={ch} />
        {words.length ? (
          <ul className="space-y-1">
            {words.map((w) => (
              <li key={w.hanzi} className="flex flex-wrap items-baseline gap-x-2">
                <button onClick={() => void playText(w.hanzi)} lang="zh-CN" className="zh text-xl text-ink hover:text-cinnabar" title="Escuchar">
                  {Array.from(w.hanzi).map((c, i) => (
                    <span key={i} className={cn(c === ch && "text-cinnabar")}>
                      {c}
                    </span>
                  ))}
                </button>
                <span className="text-sm text-ink-faint">
                  {w.pinyin} · <Mixed>{w.meaning}</Mixed>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {similar.length ? (
          <p className="text-sm text-ink-soft">
            No lo confundas con{" "}
            {similar.map((c, i) => (
              <span key={c}>
                {i ? ", " : ""}
                <span lang="zh-CN" className="zh text-lg text-ink">
                  {c}
                </span>{" "}
                <span className="text-xs text-ink-faint">({meaningOf(c)})</span>
              </span>
            ))}
          </p>
        ) : null}
        {pieces ? (
          <Pieces ch={ch} />
        ) : (
          <button onClick={() => setPieces(true)} className="text-sm text-indigo underline underline-offset-2">
            Ver sus piezas y su familia fonética
          </button>
        )}
        <div className="pt-1 text-center sm:text-left">
          <Button variant="ink" onClick={onNext}>
            Entendido <ArrowRight />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Leer · Reconoce: el carácter en una palabra, sin pinyin; dilo en voz alta y comprueba. */
function Recognize({ ch, deck, onGrade }: { ch: string; deck: Map<string, Word>; onGrade: (g: Grade) => void }) {
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const ctx = useMemo(() => wordsFor(ch, deck, 1)[0], [ch, deck]);
  const mnemonic = useLiveQuery(() => db.charStates.get(`zh:${ch}`).then((s) => s?.mnemonic ?? ""), [ch]);
  const similar = useMemo(() => SIMILAR_CHARS.find((g) => g.includes(ch))?.filter((c) => c !== ch) ?? [], [ch]);
  const grade = (g: Grade) => {
    if (busy) return;
    setBusy(true);
    onGrade(g);
  };
  const reveal = () => {
    setShown(true);
    void playText(ch);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shown && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        reveal();
      } else if (shown && ["1", "2", "3", "4"].includes(e.key)) grade(Number(e.key) as Grade);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, busy]);
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-faint">¿Cómo se lee y qué significa? Dilo en voz alta</p>
      <TianZiGe faint size="clamp(120px, 32vw, 160px)">
        <span lang="zh-CN" className="zh-serif leading-none text-ink" style={{ fontSize: "clamp(88px, 24vw, 116px)" }}>
          {ch}
        </span>
      </TianZiGe>
      {ctx ? (
        <p lang="zh-CN" className="zh text-2xl text-ink-soft">
          {Array.from(ctx.hanzi).map((c, i) => (
            <span key={i} className={cn(c === ch && "text-cinnabar")}>
              {c}
            </span>
          ))}
        </p>
      ) : null}
      {!shown ? (
        <Button size="lg" variant="ink" onClick={reveal}>
          <Eye /> Comprobar
        </Button>
      ) : (
        <div className="w-full space-y-3 motion-safe:animate-pop">
          <CharHeader ch={ch} />
          {ctx ? (
            <p className="text-sm text-ink-soft">
              {ctx.hanzi} · {ctx.pinyin} · <Mixed>{ctx.meaning}</Mixed>
            </p>
          ) : null}
          {similar.length ? (
            <p className="text-xs text-ink-faint">
              No confundir con {similar.join(" ")} ({similar.map(meaningOf).join(" / ")})
            </p>
          ) : null}
          {mnemonic ? (
            <p className="mx-auto max-w-md rounded-[10px] bg-paper-sunk/60 px-3 py-2 text-sm text-ink-soft">
              <Lightbulb className="mr-1 inline size-4 text-gold-ink" />
              {mnemonic}
            </p>
          ) : null}
          <div className="grid grid-cols-4 gap-2" role="group" aria-label="Valoración">
            {[1, 2, 3, 4].map((g) => (
              <button key={g} type="button" disabled={busy} onClick={() => grade(g as Grade)} className={cn("min-h-11 rounded-[10px] border bg-paper-raised px-1 text-sm font-medium transition-colors", GRADE_STYLE[g])}>
                {GRADE_LABEL[g]}
              </button>
            ))}
          </div>
          <p className="text-xs text-ink-faint">«Bien» solo si acertaste lectura y significado; si dudaste mucho, «Difícil».</p>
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
