"use client";
/**
 * Mi cuaderno de ejercicios 练习本: conjuntos de frases en español (por clase, fecha o tema) para traducir al chino
 * con corrección detallada por capas. Entrada masiva (texto o foto con OCR), 4 modos de respuesta, SRS por ítem,
 * historial de intentos y errores que entran solos en el 错题本.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, ArrowRight, Camera, Check, ClipboardPaste, History, Plus, Play, Trash2, X, Lightbulb, Dumbbell } from "lucide-react";
import Link from "@/lib/languages/link";
import { useLangRouter } from "@/lib/languages/link";
import { db, type AnswerMode, type ExerciseItem, type ExerciseSet, type ItemAttempt } from "@/lib/db";
import { usePack } from "@/lib/languages/provider";
import { useSettings } from "@/lib/settings";
import { addItems, createSet, deleteItem, deleteSet, groupItems, itemPrompt, parseWorkbookText, questionOf, recordAttempt, updateItem, workbookQueue, type ParsedLine } from "@/lib/notes/workbook";
import { getLexicon, useDictionary } from "@/lib/dictionary/service";
import { liveTonesText, onChangeWithTones } from "@/lib/correction/live-tones";
import type { CorrectionReport } from "@/lib/correction/types";
import { Button } from "@/components/ui/button";
import { Badge, Card, Dialog, DialogContent, EmptyState, Input, Label, PageHeader, Progress, Select, Textarea } from "@/components/ui/primitives";
import { toast } from "@/components/ui/toast";
import { TargetText } from "@/components/target/target-text";
import { CorrectionPanel } from "@/components/correction/correction-panel";
import { AnswerInput, MODES } from "@/components/correction/answer-input";
import { cn, formatDate } from "@/lib/utils";
import { todayKey } from "@/lib/utils-date";
import { pageNative } from "@/lib/languages/ui-text";
import { Mixed } from "@/components/target/mixed";

const EMPTY_SETS: ExerciseSet[] = [];
const EMPTY_ITEMS: ExerciseItem[] = [];

// «Corregidos en clase» (solo chino): se carga aparte para no meter el alineador en el cuaderno de ja/ko
const ClassCorrectedView = dynamic(() => import("@/components/classes/class-exercises"), { ssr: false });

export function WorkbookPage() {
  const pack = usePack();
  const sp = useSearchParams();
  const router = useLangRouter();
  const sets = useLiveQuery(() => db.exerciseSets.where("lang").equals(pack.id).reverse().sortBy("updatedAt"), [pack.id]) ?? EMPTY_SETS;
  const counts = useLiveQuery(async () => {
    const items = await db.exerciseItems.where("lang").equals(pack.id).toArray();
    const now = Date.now();
    const m: Record<string, { total: number; due: number; done: number }> = {};
    for (const i of items) {
      const c = (m[i.setId] ??= { total: 0, due: 0, done: 0 });
      c.total++;
      if (i.due <= now || i.state === 0) c.due++;
      if (i.attempts > 0) c.done++;
    }
    return m;
  }, [pack.id]) ?? {};
  const setId = sp.get("set");
  const dueMode = sp.get("due") === "1";
  const classView = pack.id === "zh" && sp.get("vista") === "clase";
  const classCount = useLiveQuery(() => (pack.id === "zh" ? db.exerciseItems.where("origin").equals("class").count() : 0), [pack.id]) ?? 0;
  const [creating, setCreating] = useState(false);
  const [practice, setPractice] = useState<ExerciseItem[] | null>(null);
  const [practiceTitle, setPracticeTitle] = useState("");

  const startPractice = async (id?: string, dueOnly = false) => {
    const q = await workbookQueue({ setId: id, dueOnly });
    if (!q.length) return toast.info("No hay frases que practicar", dueOnly ? "Nada pendiente ahora mismo." : "Añade frases al conjunto.");
    setPracticeTitle(id ? (sets.find((s) => s.id === id)?.title ?? "") : "Todos los conjuntos");
    setPractice(q);
  };
  const autoStarted = useRef(false);
  useEffect(() => {
    if (dueMode && !autoStarted.current) {
      autoStarted.current = true;
      void workbookQueue({ dueOnly: true }).then((q) => {
        if (q.length) {
          setPracticeTitle("Pendientes");
          setPractice(q);
        }
      });
    }
  }, [dueMode]);

  if (practice) return <PracticeSession items={practice} title={practiceTitle} onExit={() => { setPractice(null); if (dueMode) router.replace("/apuntes/cuaderno"); }} />;
  if (setId && !classView) return <SetView id={setId} onPractice={(due) => void startPractice(setId, due)} />;

  const tabs =
    pack.id === "zh" && (classCount || classView) ? (
      <nav aria-label="Vistas del cuaderno" className="flex gap-1.5">
        {[
          { href: "/apuntes/cuaderno", label: "Mis conjuntos", on: !classView },
          { href: "/apuntes/cuaderno?vista=clase", label: `Corregidos en clase (${classCount})`, on: classView },
        ].map((t) => (
          <Link key={t.href} href={t.href} aria-current={t.on ? "page" : undefined} className={cn("inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium transition-colors", t.on ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:border-ink/40")}>
            <Mixed>{t.label}</Mixed>
          </Link>
        ))}
      </nav>
    ) : null;

  if (classView)
    return (
      <div className="space-y-4">
        <Link href="/apuntes" className="inline-flex items-center gap-1 text-sm text-ink-faint hover:text-ink">
          <ArrowLeft className="size-4" /> Apuntes
        </Link>
        <PageHeader title="Corregidos en clase" zh={pageNative("workbook")} subtitle="Las frases que corrigió tu profesor en clase: lo que dijiste, su corrección con su voz y el porqué. Practícalas otra vez y vuelven cuando toque (SRS)." />
        {tabs}
        <ClassCorrectedView
          setId={setId}
          itemId={sp.get("item")}
          onPractice={(items, title) => {
            setPracticeTitle(title);
            setPractice(items);
          }}
        />
      </div>
    );

  const totalDue = Object.values(counts).reduce((a, c) => a + c.due, 0);
  return (
    <div className="space-y-4">
      <Link href="/apuntes" className="inline-flex items-center gap-1 text-sm text-ink-faint hover:text-ink">
        <ArrowLeft className="size-4" /> Apuntes
      </Link>
      <PageHeader
        title="Mi cuaderno de ejercicios"
        zh={pageNative("workbook")}
        subtitle="Las frases en español de tu cuaderno de papel, para traducirlas al chino con corrección detallada: veredicto, errores por colores, frase correcta con audio, alternativas, explicación y práctica extra. Cada fallo va al cuaderno de errores."
        action={
          <>
            <Button variant="outline" onClick={() => void startPractice(undefined, true)} disabled={!totalDue}>
              <Play /> Pendientes ({totalDue})
            </Button>
            <Button variant="ink" onClick={() => setCreating(true)}>
              <Plus /> Nuevo conjunto
            </Button>
          </>
        }
      />
      {tabs}
      {sets.length ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {sets.map((s) => {
            const c = counts[s.id] ?? { total: 0, due: 0, done: 0 };
            return (
              <li key={s.id}>
                <Link href={`/apuntes/cuaderno?set=${s.id}`} className="card-paper flex items-start gap-3 p-4 transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-[var(--shadow-float)]">
                  <span lang="zh-CN" className="zh-serif mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-paper-sunk text-xl text-cinnabar" aria-hidden="true">
                    练
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-ink"><Mixed>{s.title}</Mixed></span>
                    <span className="block text-xs text-ink-faint">
                      {s.date ? `${s.date} · ` : ""}
                      {s.topic ? `${s.topic} · ` : ""}
                      {c.total} frases · {c.done} practicadas
                    </span>
                    <Progress value={c.total ? (c.done / c.total) * 100 : 0} className="mt-2 h-1" />
                  </span>
                  {c.due ? <Badge variant="lacquer">{c.due} pend.</Badge> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={<Dumbbell />} title="Importa las frases de tu cuaderno" zh={{ zh: "熟能生巧。", py: "Shú néng shēng qiǎo.", es: "La práctica hace al maestro." }} description="Crea un conjunto por clase o tema y pega las frases (una por línea, con la solución del profesor tras | si la tienes) o haz una foto del cuaderno." action={<Button variant="ink" onClick={() => setCreating(true)}><Plus /> Nuevo conjunto</Button>} />
      )}
      <Card className="text-sm text-ink-soft">
        <p className="mb-1 font-medium text-ink">Cómo se corrige</p>
        <ol className="list-decimal space-y-0.5 pl-5 text-xs">
          <li>Se normaliza tu respuesta (puntuación, tradicional → simplificado, pinyin con números o tildes).</li>
          <li>Se compara con las soluciones (alineación palabra a palabra): faltas, sobras, orden, homófonos, tonos.</li>
          <li>Un «linter» de gramática HSK 1–2 revisa reglas aunque no haya solución (tiempo antes del verbo, <span lang="zh-CN">很, 不/没, 二/两</span>, clasificadores…).</li>
          <li>Si activas el tutor IA en Ajustes, añade alternativas y matices; las reglas verificadas siempre prevalecen.</li>
        </ol>
      </Card>
      <NewSetDialog open={creating} onOpenChange={setCreating} onCreated={(id) => router.push(`/apuntes/cuaderno?set=${id}`)} />
    </div>
  );
}

function NewSetDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const pack = usePack();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(todayKey());
  const [topic, setTopic] = useState("");
  const [unitId, setUnitId] = useState("");
  const [text, setText] = useState("");
  const rows = useMemo(() => parseWorkbookText(text), [text]);
  const create = async () => {
    const s = await createSet({ title: title || (topic ? `Ejercicios: ${topic}` : `Clase ${date}`), date, topic, unitId: unitId || undefined, tags: unitId ? [unitId] : [] });
    const valid = rows.filter((r) => !r.error);
    if (valid.length) await addItems(s.id, valid.map((r) => toRow(r, unitId || undefined)));
    onOpenChange(false);
    setText("");
    setTitle("");
    onCreated(s.id);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Nuevo conjunto de ejercicios" description="Por clase, fecha o tema. Pega las frases ahora o añádelas después." side="bottom" className="sm:max-w-2xl">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-soft">Título</span>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Clase 3 nov · deberes p. 23" />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-soft">Fecha</span>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="tabular" />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-soft">Tema</span>
            <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="在 + lugar, la familia…" />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-soft">Unidad relacionada</span>
            <Select value={unitId} onChange={(e) => setUnitId(e.target.value)} className="w-full">
              <option value="">—</option>
              {pack.curriculum.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="wb-text">Frases (una por línea; opcional: «español | solución · otra solución | pista»)</Label>
            <PhotoButton onText={(t) => setText((old) => (old.trim() ? `${old.trimEnd()}\n${t}` : t))} />
          </div>
          <Textarea id="wb-text" value={text} onChange={(e) => setText(e.target.value)} className="min-h-36 font-mono text-sm" placeholder={"Hoy como en casa. | 我今天在家吃饭。 · 今天我在家吃饭。\nMi hermano tiene dos gatos.\n¿Dónde está el profesor? | 老师在哪儿？ | pista: 在 para «estar en»"} />
          <p className="mt-1 text-xs text-ink-faint">Para «haz la pregunta», escribe debajo de la frase una línea por pregunta: «P: ¿Con quién?».</p>
          {rows.length ? <p className="mt-1 text-xs text-ink-faint">{countLabel(rows)}</p> : null}
          {rows.filter((r) => r.error).slice(0, 3).map((r) => (
            <p key={r.line} className="text-xs text-danger">
              Línea {r.line}: {r.error}
            </p>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="ink" onClick={() => void create()}>
            <ClipboardPaste /> Crear{rows.length ? ` con ${rows.filter((r) => !r.error).length} frases` : ""}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SetView({ id, onPractice }: { id: string; onPractice: (dueOnly: boolean) => void }) {
  const pack = usePack();
  const router = useLangRouter();
  const set = useLiveQuery(() => db.exerciseSets.get(id), [id]);
  const items = useLiveQuery(() => db.exerciseItems.where("setId").equals(id).sortBy("order"), [id]) ?? EMPTY_ITEMS;
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const rows = useMemo(() => parseWorkbookText(text), [text]);
  const groups = useMemo(() => groupItems(items), [items]);
  const [now] = useState(() => Date.now());
  if (!set) return <Card className="text-sm text-ink-faint">Conjunto no encontrado.</Card>;
  const due = items.filter((i) => i.due <= now || i.state === 0).length;
  return (
    <div className="space-y-4">
      <Link href="/apuntes/cuaderno" className="inline-flex items-center gap-1 text-sm text-ink-faint hover:text-ink">
        <ArrowLeft className="size-4" /> Cuaderno de ejercicios
      </Link>
      <PageHeader
        title={set.title}
        zh="练习本"
        subtitle={`${set.date ?? ""}${set.topic ? ` · ${set.topic}` : ""} · ${items.length} frases${due ? ` · ${due} pendientes` : ""}`}
        action={
          <>
            <Button variant="outline" onClick={() => setAdding(true)}>
              <Plus /> Añadir frases
            </Button>
            <Button variant="ink" onClick={() => onPractice(false)} disabled={!items.length}>
              <Play /> Practicar
            </Button>
          </>
        }
      />
      {adding ? (
        <Card className="space-y-2">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} className="min-h-28 font-mono text-sm" placeholder={"Una frase por línea · español | solución · otra | pista\nP: ¿Con quién?   ← pregunta que hay que hacer sobre la frase de arriba"} aria-label="Frases nuevas" />
          {rows.length ? <p className="text-xs text-ink-faint">{countLabel(rows)}</p> : null}
          {rows.filter((r) => r.error).slice(0, 3).map((r) => (
            <p key={r.line} className="text-xs text-danger">
              Línea {r.line}: {r.error}
            </p>
          ))}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="mr-auto">
              <PhotoButton onText={(t) => setText((old) => (old.trim() ? `${old.trimEnd()}\n${t}` : t))} />
            </span>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancelar
            </Button>
            <Button variant="ink" onClick={async () => { await addItems(id, rows.filter((r) => !r.error).map((r) => toRow(r, set.unitId))); setText(""); setAdding(false); }} disabled={!rows.filter((r) => !r.error).length}>
              Añadir {rows.filter((r) => !r.error).length}
            </Button>
          </div>
        </Card>
      ) : null}
      <ol className="space-y-2">
        {groups.map((g, i) => {
          const it = g.base;
          const tools = (x: ExerciseItem) => (
            <div className="flex shrink-0 gap-0.5">
              <Button size="icon-sm" variant="ghost" onClick={() => setHistory(history === x.id ? null : x.id)} aria-label="Historial de intentos">
                <History />
              </Button>
              <Button size="icon-sm" variant="ghost" onClick={() => setEditing(editing === x.id ? null : x.id)} aria-label="Editar">
                <Plus className="rotate-45" />
              </Button>
              <Button size="icon-sm" variant="ghost" className="text-danger" onClick={() => void deleteItem(x.id)} aria-label="Borrar frase">
                <Trash2 />
              </Button>
            </div>
          );
          const status = (x: ExerciseItem) => (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-faint">
              {x.answers.length ? (
                <span className="inline-flex items-center gap-1 text-celadon-ink">
                  <Check className="size-3" /> {x.answers.length} solución{x.answers.length > 1 ? "es" : ""}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-gold-ink">
                  <Lightbulb className="size-3" /> sin solución del profesor: corrección por reglas
                </span>
              )}
              {x.attempts ? (
                <span>
                  {x.attempts} intento{x.attempts > 1 ? "s" : ""} · última nota {x.lastScore ?? "—"}
                </span>
              ) : null}
              {x.hint ? <span>pista: <Mixed>{x.hint}</Mixed></span> : null}
            </p>
          );
          return (
            <li key={(it ?? g.questions[0]).id} className="card-paper p-3">
              <div className="flex items-start gap-3">
                <span className="tabular mt-0.5 w-6 shrink-0 text-right text-xs text-ink-faint">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  {it && editing === it.id ? (
                    <ItemEditor item={it} onDone={() => setEditing(null)} />
                  ) : it ? (
                    <>
                      <p className={cn("text-ink", g.questions.length && "font-serif-es text-lg leading-snug")}><Mixed>{it.es}</Mixed></p>
                      {status(it)}
                      <ItemAnswer item={it} setTitle={set.title} />
                    </>
                  ) : (
                    <p className="font-serif-es text-lg leading-snug text-ink"><Mixed>{questionOf(g.questions[0])?.context}</Mixed></p>
                  )}
                </div>
                {it ? tools(it) : null}
              </div>
              {it && history === it.id ? <AttemptHistory itemId={it.id} /> : null}
              {g.questions.length ? (
                <div className="ml-9 mt-3 border-t border-line/70 pt-2">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-cinnabar-ink">Haz las preguntas en chino</p>
                  <ul className="divide-y divide-line/60">
                    {g.questions.map((q) => (
                      <li key={q.id} className="py-2">
                        {editing === q.id ? (
                          <ItemEditor item={q} onDone={() => setEditing(null)} />
                        ) : (
                          <ItemAnswer item={q} setTitle={set.title} label={questionOf(q)?.q ?? q.es} extra={tools(q)} />
                        )}
                        {history === q.id ? <AttemptHistory itemId={q.id} /> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {!items.length ? <p className="text-sm text-ink-faint">Este conjunto está vacío: añade frases.</p> : null}
      <div className="flex justify-end">
        <Button variant="ghost" className="text-danger hover:text-danger" onClick={async () => { if (window.confirm("¿Borrar este conjunto y sus frases?")) { await deleteSet(id); router.push("/apuntes/cuaderno"); } }}>
          <Trash2 /> Borrar conjunto
        </Button>
      </div>
      <p className="text-xs text-ink-faint">{pack.id === "zh" ? "" : "El motor de corrección por reglas solo existe para el chino."}</p>
    </div>
  );
}

const toRow = (r: ParsedLine, unitId?: string) => ({ es: r.es, answers: r.answers, hint: r.hint, kind: r.kind, context: r.context, unitId });

function countLabel(rows: ParsedLine[]): string {
  const ok = rows.filter((r) => !r.error);
  const questions = ok.filter((r) => r.kind === "question").length;
  const warn = rows.length - ok.length;
  return [`${ok.length - questions} frases`, questions ? `${questions} preguntas que formular` : "", `${ok.filter((r) => r.answers.length).length} con solución`, warn ? `${warn} con aviso` : ""].filter(Boolean).join(" · ");
}

/**
 * «Foto de la hoja»: una o varias fotos de las hojas de ejercicios. De cada una salen solo las frases (sin título,
 * enunciado ni número) y las preguntas «P:», ya en el formato del cuadro de texto para repasarlas antes de guardar.
 */
function PhotoButton({ onText }: { onText: (text: string) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState("");
  const onFiles = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length) return;
    try {
      const [{ ocrWorkbookPhoto }, { exercisesToText }] = await Promise.all([import("@/lib/notes/ocr"), import("@/lib/notes/workbook-photo")]);
      let sentences = 0;
      let questions = 0;
      const review: string[] = [];
      for (const [i, file] of files.entries()) {
        const label = files.length > 1 ? `Foto ${i + 1} de ${files.length}` : "Leyendo la foto";
        setStatus(`${label}…`);
        const r = await ocrWorkbookPhoto(file, (p) => setStatus(`${label} · ${Math.round(p * 100)} %`));
        if (!r.items.length) {
          review.push(`${files.length > 1 ? `foto ${i + 1}: ` : ""}no he encontrado frases`);
          continue;
        }
        onText(exercisesToText(r.items));
        sentences += r.items.length;
        questions += r.items.reduce((n, it) => n + it.questions.length, 0);
        const where = files.length > 1 ? `foto ${i + 1}: ` : "";
        for (const it of r.items.filter((x) => x.doubtful)) review.push(`${where}«${it.es}»`);
        if (r.missing.length) review.push(`${where}parece que falta la ${r.missing.join(", la ")}`);
      }
      const got = `${sentences} frases${questions ? ` y ${questions} preguntas` : ""}`;
      if (!sentences) toast.error("No he encontrado frases en la foto", "Prueba con más luz y la hoja recta, o escríbelas a mano.");
      else if (review.length) toast.info(`${got}. Repasa antes de guardar`, review.slice(0, 6).join(" · ") + (review.length > 6 ? ` · y ${review.length - 6} más` : ""));
      else toast.info(`${got} listas`, "Solo las frases: sin títulos, enunciados ni números.");
    } catch (e) {
      toast.error("No se pudo leer la foto", (e as Error).message);
    } finally {
      setStatus("");
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()} disabled={Boolean(status)}>
        <Camera /> {status || "Foto de la hoja"}
      </Button>
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void onFiles(e.target.files)} aria-label="Fotos de la hoja de ejercicios" />
    </>
  );
}

const splitAnswers = (s: string) => s.split(/\s*[·;\n]\s*/).map((a) => a.trim()).filter(Boolean);

/** Pinyin de la corrección del profesor (solo de lo escrito en hanzi; el motor se carga bajo demanda). */
function TeacherPinyin({ text, className }: { text: string; className?: string }) {
  const [py, setPy] = useState("");
  useEffect(() => {
    let alive = true;
    const parts = splitAnswers(text).filter((a) => /[㐀-鿿]/.test(a));
    void import("@/lib/correction")
      .then(({ sentencePinyin }) => {
        if (alive) setPy(parts.map((a) => sentencePinyin(a)).filter(Boolean).join(" · "));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [text]);
  return py ? (
    <span lang="zh-Latn" className={cn("block text-ink-soft", className)}>
      {py}
    </span>
  ) : null;
}

/**
 * Responder una frase desde la lista, sin abrir una sesión: escribe tu respuesta (se guarda sola), añade si quieres
 * la corrección del profesor y pulsa «Corregir» cuando quieras. Muestra el panel por capas y si coincide con el profesor.
 */
/**
 * Respuesta a un ítem. Con `label` es la variante en una fila de las preguntas de una frase («P: ¿Con quién?» a la
 * izquierda, la respuesta al lado, como el renglón de la hoja); la corrección del profesor queda plegada debajo.
 */
function ItemAnswer({ item, setTitle, label, extra }: { item: ExerciseItem; setTitle?: string; label?: string; extra?: React.ReactNode }) {
  const pack = usePack();
  const tutorOn = useSettings((s) => Boolean(s.settings.tutor?.provider && s.settings.tutor.provider !== "none" && s.settings.tutor.correct));
  const joined = item.answers.join(" · ");
  const [answer, setAnswer] = useState(liveTonesText(item.myAnswer ?? ""));
  const [teacher, setTeacher] = useState(liveTonesText(joined));
  const [seenJoined, setSeenJoined] = useState(joined);
  if (seenJoined !== joined) {
    // la solución se editó desde el editor de la frase
    setSeenJoined(joined);
    setTeacher(liveTonesText(joined));
  }
  const [report, setReport] = useState<CorrectionReport | null>(null);
  const [match, setMatch] = useState<{ kind: "same" | "equivalent" | "different"; teacher: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const saveDraft = () => {
    if ((item.myAnswer ?? "") !== answer) void updateItem(item.id, { myAnswer: answer });
  };
  const saveTeacher = () => {
    const refs = splitAnswers(teacher);
    if (refs.join(" · ") !== joined) void updateItem(item.id, { answers: refs });
    return refs;
  };
  const run = async () => {
    if (!answer.trim()) return;
    setBusy(true);
    try {
      saveDraft();
      const refs = saveTeacher();
      // el diccionario hace falta para pasar a hanzi una solución en pinyin (audio) y para segmentar
      if (useDictionary.getState().status !== "ready") await useDictionary.getState().load().catch(() => undefined);
      const { correct, normalizeAnswer } = await import("@/lib/correction");
      const tutor = tutorOn ? (await import("@/lib/tutor/corrector")).tutorCorrector : undefined;
      const mode: AnswerMode = normalizeAnswer(answer).kind === "pinyin" ? "pinyin" : "hanzi";
      const r = await correct({ es: itemPrompt(item), answer, references: refs, mode, hint: item.hint, grammarIds: item.grammarIds, useTutor: tutorOn }, { lexicon: getLexicon(), tutor });
      setReport(r);
      if (refs.length) {
        const mine = normalizeAnswer(answer).text;
        const same = refs.find((x) => normalizeAnswer(x).text === mine);
        setMatch(same ? { kind: "same", teacher: same } : { kind: r.verdict === "correct" ? "equivalent" : "different", teacher: refs[0] });
      } else setMatch(null);
      await recordAttempt({ ...item, answers: refs }, mode, answer, r, { setTitle });
    } catch (e) {
      toast.error("No se pudo corregir", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const answerInput = (
    <Input
      value={answer}
      onChange={(e) => onChangeWithTones(e, setAnswer)}
      onBlur={saveDraft}
      onKeyDown={(e) => {
        if (e.key === "Enter") void run();
      }}
      lang={pack.bcp47}
      className={cn("text-lg", pack.meta.cssClass, label && "min-w-0 flex-1 basis-56")}
      placeholder={label ? "la pregunta en chino: hanzi o pinyin" : "hanzi o pinyin (wo3 zai4 jia1…)"}
      aria-label={`Mi respuesta: ${itemPrompt(item)}`}
    />
  );
  const teacherInput = (
    <>
      <Input value={teacher} onChange={(e) => onChangeWithTones(e, setTeacher)} onBlur={() => void saveTeacher()} lang={pack.bcp47} className={cn("text-lg", pack.meta.cssClass)} placeholder="la frase que te dio el profesor · otra válida" aria-label={`Corrección del profesor: ${itemPrompt(item)}`} />
      {pack.id === "zh" ? <TeacherPinyin text={teacher} className="mt-1 text-sm" /> : null}
    </>
  );
  const correctButton = (
    <Button size="sm" variant="ink" onClick={() => void run()} disabled={busy || !answer.trim()}>
      <Check /> {busy ? "Corrigiendo…" : "Corregir"}
    </Button>
  );

  return (
    <div className={label ? "space-y-1.5" : "mt-2 space-y-2 border-t border-line/70 pt-2"}>
      {label ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-full shrink-0 text-sm font-medium text-ink sm:w-44">
              <span className="mr-1 text-ink-faint">P:</span>
              <Mixed>{label}</Mixed>
            </span>
            {answerInput}
            {correctButton}
            {extra}
          </div>
          <details className="text-xs text-ink-faint sm:ml-46" open={Boolean(joined) || undefined}>
            <summary className="cursor-pointer">Corrección del profesor{joined ? "" : " (opcional)"}{item.attempts ? ` · ${item.attempts} intento${item.attempts > 1 ? "s" : ""}, última nota ${item.lastScore ?? "—"}` : ""}</summary>
            <div className="mt-1">{teacherInput}</div>
          </details>
        </>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-soft">Mi respuesta</span>
              {answerInput}
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-soft">Corrección del profesor (opcional)</span>
              {teacherInput}
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {!teacher.trim() ? <span className="mr-auto text-[11px] text-ink-faint">Sin corrección del profesor se corrige con las reglas de gramática{tutorOn ? " y el tutor" : ""}.</span> : null}
            {correctButton}
          </div>
        </>
      )}
      {match ? (
        <p
          role="status"
          className={cn(
            "rounded-[8px] border px-3 py-2 text-sm",
            match.kind === "same" && "border-celadon/50 bg-celadon/10 text-celadon-ink",
            match.kind === "equivalent" && "border-gold/50 bg-gold/10 text-gold-ink",
            match.kind === "different" && "border-danger/40 bg-danger/8 text-danger",
          )}
        >
          {match.kind === "same" ? "✓ Coincide con la corrección del profesor." : match.kind === "equivalent" ? "Es correcta, pero no es la frase exacta del profesor:" : "No coincide con la corrección del profesor:"}
          {match.kind !== "same" ? (
            <span lang={pack.bcp47} className={cn("ml-2 text-base text-ink", pack.meta.cssClass)}>
              {liveTonesText(match.teacher)}
            </span>
          ) : null}
          {match.kind !== "same" && pack.id === "zh" ? <TeacherPinyin text={match.teacher} className="mt-0.5 text-sm" /> : null}
        </p>
      ) : null}
      {report ? <CorrectionPanel report={report} es={itemPrompt(item)} /> : null}
    </div>
  );
}

function ItemEditor({ item, onDone }: { item: ExerciseItem; onDone: () => void }) {
  const [es, setEs] = useState(item.es);
  const [answers, setAnswers] = useState(item.answers.join(" · "));
  const [hint, setHint] = useState(item.hint ?? "");
  return (
    <div className="space-y-1.5">
      <Input value={es} onChange={(e) => setEs(e.target.value)} aria-label="Frase en español" />
      <Input value={answers} onChange={(e) => onChangeWithTones(e, setAnswers)} lang="zh-CN" className="zh" placeholder="soluciones separadas por ·" aria-label="Soluciones" />
      <Input value={hint} onChange={(e) => setHint(e.target.value)} placeholder="pista" aria-label="Pista" />
      <div className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
        <Button size="sm" variant="ink" onClick={async () => { await updateItem(item.id, { es, answers: answers.split(/\s*[·;]\s*/).map((a) => a.trim()).filter(Boolean), hint: hint || undefined }); onDone(); }}>
          Guardar
        </Button>
      </div>
    </div>
  );
}

function AttemptHistory({ itemId }: { itemId: string }) {
  const attempts = useLiveQuery(() => db.itemAttempts.where("itemId").equals(itemId).reverse().sortBy("at"), [itemId]) ?? ([] as ItemAttempt[]);
  const pack = usePack();
  if (!attempts.length) return <p className="mt-2 border-t border-line/70 pt-2 text-xs text-ink-faint">Sin intentos todavía.</p>;
  return (
    <ul className="mt-2 space-y-1 border-t border-line/70 pt-2 text-xs">
      {attempts.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-2">
          <span className="tabular text-ink-faint">{formatDate(a.at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
          <Badge variant={a.verdict === "correct" ? "jade" : a.verdict === "improvable" ? "gold" : a.verdict === "partial" ? "muted" : "lacquer"}>{a.score}</Badge>
          <span lang={pack.bcp47} className={pack.meta.cssClass}>
            {a.answer}
          </span>
          <span className="text-ink-faint">({MODES.find((m) => m.id === a.mode)?.label})</span>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ sesión de práctica */

function PracticeSession({ items, title, onExit }: { items: ExerciseItem[]; title: string; onExit: () => void }) {
  const pack = usePack();
  const tutorOn = useSettings((s) => s.settings.tutor?.provider && s.settings.tutor.provider !== "none");
  const [idx, setIdx] = useState(0);
  const [mode, setMode] = useState<AnswerMode>("hanzi");
  const [answer, setAnswer] = useState("");
  const [report, setReport] = useState<CorrectionReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [extra, setExtra] = useState<{ es: string; zh: string } | null>(null);
  const [results, setResults] = useState<CorrectionReport["verdict"][]>([]);
  const item = items[idx];
  const sets = useLiveQuery(() => db.exerciseSets.where("lang").equals(pack.id).toArray(), [pack.id]) ?? EMPTY_SETS;

  const submit = async () => {
    if (!item || !answer.trim()) return;
    setBusy(true);
    try {
      // el diccionario hace falta para pasar a hanzi una solución en pinyin (audio) y para segmentar
      if (useDictionary.getState().status !== "ready") await useDictionary.getState().load().catch(() => undefined);
      const { correct } = await import("@/lib/correction");
      const tutor = tutorOn ? (await import("@/lib/tutor/corrector")).tutorCorrector : undefined;
      const target = extra ?? { es: itemPrompt(item), zh: "" };
      const r = await correct({ es: target.es, answer, references: extra ? [extra.zh] : item.answers, mode, hint: item.hint, grammarIds: item.grammarIds, useTutor: Boolean(tutorOn) }, { lexicon: getLexicon(), tutor });
      setReport(r);
      if (!extra) {
        await recordAttempt(item, mode, answer, r, { setTitle: sets.find((s) => s.id === item.setId)?.title });
        setResults((x) => [...x, r.verdict]);
      }
    } finally {
      setBusy(false);
    }
  };
  const next = () => {
    setReport(null);
    setAnswer("");
    setExtra(null);
    setIdx((i) => i + 1);
  };
  const practiceExtra = (x: { es: string; zh: string }) => {
    setExtra(x);
    setReport(null);
    setAnswer("");
  };

  if (!item) {
    const ok = results.filter((r) => r === "correct").length;
    return (
      <div className="mx-auto max-w-lg">
        <EmptyState title="Sesión terminada" zh={{ zh: "熟能生巧。", py: "Shú néng shēng qiǎo.", es: "La práctica hace al maestro." }} description={`${ok} de ${results.length} correctas. Los errores están en tu cuaderno de errores y las frases volverán cuando toque.`} action={<div className="flex gap-2"><Button variant="ink" onClick={onExit}>Volver</Button><Button variant="outline" asChild><Link href="/apuntes/errores">Ver errores</Link></Button></div>} />
      </div>
    );
  }
  const asked = questionOf(item);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between text-xs text-ink-faint">
        <button type="button" onClick={onExit} className="inline-flex items-center gap-1 hover:text-ink">
          <X className="size-4" /> Salir
        </button>
        <span className="truncate"><Mixed>{title}</Mixed></span>
        <span className="tabular">
          {idx + 1} / {items.length}
        </span>
      </div>
      <Progress value={(idx / items.length) * 100} className="h-1.5" />
      <Card className="space-y-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{extra ? "Práctica extra · misma estructura" : asked ? "Haz esta pregunta en chino" : "Traduce al chino"}</p>
        {asked && !extra ? <p className="text-sm leading-snug text-ink-soft">Sobre la frase: <Mixed>{asked.context}</Mixed></p> : null}
        <p className="font-serif-es text-2xl leading-snug text-ink"><Mixed>{extra ? extra.es : asked ? asked.q : item.es}</Mixed></p>
        {item.hint && !extra ? (
          <details className="text-xs text-ink-faint">
            <summary className="cursor-pointer">pista</summary>
            <Mixed>{item.hint}</Mixed>
          </details>
        ) : null}
        {!report ? (
          <>
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Cómo responder">
              {MODES.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} onClick={() => { setMode(m.id); setAnswer(""); }} title={m.hint} className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium", mode === m.id ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:border-ink/40")}>
                  {m.icon} {m.label}
                </button>
              ))}
            </div>
            <AnswerInput mode={mode} value={answer} onChange={setAnswer} onSubmit={() => void submit()} disabled={busy} autoFocus />
            {!item.answers.length && !extra ? <p className="text-[11px] text-ink-faint">Esta frase no tiene solución del profesor: se corregirá solo con las reglas de gramática{tutorOn ? " y el tutor" : ""}.</p> : null}
          </>
        ) : null}
      </Card>
      {report ? (
        <>
          <CorrectionPanel report={report} es={extra ? extra.es : itemPrompt(item)} onPractice={practiceExtra} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => { setReport(null); setAnswer(""); }}>
              Otra vez
            </Button>
            {extra ? (
              <Button variant="ink" onClick={() => { setExtra(null); setReport(null); setAnswer(""); }}>
                Volver a la frase
              </Button>
            ) : (
              <Button variant="ink" size="lg" onClick={next}>
                {idx + 1 >= items.length ? "Terminar" : "Siguiente"} <ArrowRight />
              </Button>
            )}
            <TargetText text="" size="sm" className="hidden" />
          </div>
        </>
      ) : null}
    </div>
  );
}
