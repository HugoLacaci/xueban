"use client";
/**
 * Apuntes → Mis clases → «Ponte al día» (solo chino): repaso de las últimas clases importadas. Temario de cada clase,
 * las estructuras tal como las explicó el profesor, el vocabulario (con el español o el pinyin tapados para ponerse a
 * prueba) y tres tandas de ejercicios que salen de los propios paquetes: elegir el significado, ordenar la frase y
 * decirlo en chino. Nada de esto se guarda ni se sube: se calcula con lo que hay en el navegador.
 */
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, BookOpen, Check, Download, Dumbbell, Eye, EyeOff, RotateCcw, Shuffle, X } from "lucide-react";
import Link from "@/lib/languages/link";
import { db, type Note } from "@/lib/db";
import { usePack } from "@/lib/languages/provider";
import { sentencePinyin } from "@/lib/correction";
import { words as segmentWords } from "@/lib/correction/normalize";
import { getLexicon, useDictionary } from "@/lib/dictionary/service";
import { clipAssetId, classSetId, ddmm } from "@/lib/classes/search";
import { lastClasses, meaningItems, mergeVocab, orderIsRight, orderItems, rng, sayItems, type CatchUpClass, type MeaningItem, type OrderItem, type SayItem } from "@/lib/classes/catch-up";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, PageHeader, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { AudioButton } from "@/components/target/audio-button";
import { Mixed } from "@/components/target/mixed";
import { cn } from "@/lib/utils";
import { ClipButton } from "./clip-button";
import { classPackageOf } from "./class-note-view";

const EMPTY_NOTES: Note[] = [];
const HOW_MANY = [2, 3, 5];

function longDate(d: string) {
  return new Date(`${d}T12:00:00`).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
}

export function CatchUpPage() {
  const pack = usePack();
  const notes = useLiveQuery(() => db.notes.where("[lang+kind]").equals(["zh", "class"]).toArray(), []) ?? EMPTY_NOTES;
  const [n, setN] = useState(3);
  const [seed, setSeed] = useState(1);
  const dictStatus = useDictionary((s) => s.status); // al cargarse el diccionario, las frases se vuelven a cortar en palabras

  const all = useMemo<CatchUpClass[]>(
    () =>
      notes.flatMap((note) => {
        const pkg = classPackageOf(note);
        return pkg ? [{ noteId: note.id, pkg, excluded: new Set((note.fields.classExcluded as string[] | undefined) ?? []) }] : [];
      }),
    [notes],
  );
  const classes = useMemo(() => lastClasses(all, n), [all, n]);
  const vocab = useMemo(() => mergeVocab(classes), [classes]);
  const exercises = useMemo(() => {
    const rand = rng(seed);
    const flat = vocab.flatMap((g) => g.words);
    return {
      meaning: meaningItems(flat, rand),
      order: orderItems(classes, (zh) => segmentWords(zh, getLexicon() ?? undefined), rand),
      say: sayItems(classes),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dictStatus: getLexicon() cambia cuando termina de cargar
  }, [classes, vocab, seed, dictStatus]);

  if (pack.id !== "zh") return <EmptyState icon={<BookOpen />} title="Solo en chino" description="«Ponte al día» repasa las clases grabadas de chino." />;

  const back = (
    <Link href="/apuntes/clases" className="inline-flex items-center gap-1 text-sm text-ink-faint hover:text-ink">
      <ArrowLeft className="size-4" /> Mis clases
    </Link>
  );

  if (!all.length)
    return (
      <div className="space-y-4">
        {back}
        <EmptyState
          icon={<BookOpen />}
          title="Aún no hay clases que repasar"
          zh={{ zh: "温故而知新。", py: "Wēn gù ér zhī xīn.", es: "Repasar lo viejo para aprender lo nuevo." }}
          description="Cuando importes tus clases grabadas, aquí tendrás el repaso de las últimas: qué se dio, las explicaciones, el vocabulario y ejercicios."
          action={
            <Button variant="ink" asChild>
              <Link href="/apuntes/clases/importar">
                <Download /> Importar una clase
              </Link>
            </Button>
          }
        />
      </div>
    );

  const first = classes[0].pkg.classDate;
  const last = classes[classes.length - 1].pkg.classDate;
  const wordCount = vocab.reduce((s, g) => s + g.words.length, 0);
  const exerciseCount = exercises.meaning.length + exercises.order.length + exercises.say.length;

  return (
    <div className="space-y-4">
      {back}
      <PageHeader
        title="Ponte al día"
        zh="加油"
        subtitle={`Tus ${classes.length === 1 ? "última clase" : `${classes.length} últimas clases`} (${first === last ? ddmm(last) : `del ${ddmm(first)} al ${ddmm(last)}`}): qué se dio, cómo lo explicó el profesor, ${wordCount} palabras y ${exerciseCount} ejercicios.`}
        action={
          <div className="flex items-center gap-1" role="group" aria-label="Cuántas clases repasar">
            {HOW_MANY.map((k) => (
              <button key={k} type="button" onClick={() => setN(k)} aria-pressed={n === k} className={cn("rounded-full border px-2.5 py-1 text-xs font-medium", n === k ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:border-ink/40")}>
                {k} clases
              </button>
            ))}
          </div>
        }
      />

      <Tabs defaultValue="temario">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="temario">Temario</TabsTrigger>
          <TabsTrigger value="explicaciones">Explicaciones</TabsTrigger>
          <TabsTrigger value="vocabulario">Vocabulario</TabsTrigger>
          <TabsTrigger value="ejercicios">Ejercicios</TabsTrigger>
        </TabsList>

        <TabsContent value="temario">
          <Syllabus classes={classes} />
        </TabsContent>
        <TabsContent value="explicaciones">
          <Explanations classes={classes} />
        </TabsContent>
        <TabsContent value="vocabulario">
          <Vocabulary groups={vocab} />
        </TabsContent>
        <TabsContent value="ejercicios">
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-faint">
              <span className="min-w-0 flex-1">Las frases son las que se corrigieron en clase; las de audio dudoso no entran.</span>
              <Button size="sm" variant="secondary" onClick={() => setSeed((s) => s + 1)}>
                <Shuffle /> Barajar de nuevo
              </Button>
            </div>
            <MeaningSet key={`m${seed}-${n}`} items={exercises.meaning} />
            <OrderSet key={`o${seed}-${n}`} items={exercises.order} />
            <SaySet key={`s${n}`} items={exercises.say} />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Zh({ children, className }: { children: string; className?: string }) {
  const pack = usePack();
  return (
    <span lang={pack.bcp47} className={cn(pack.meta.cssClass, className)}>
      {children}
    </span>
  );
}

function Syllabus({ classes }: { classes: CatchUpClass[] }) {
  return (
    <ol className="space-y-3">
      {classes.map(({ noteId, pkg }) => (
        <li key={noteId} className="card-paper p-4 sm:p-5">
          <p className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-faint">
            <Badge variant="seal">课 {ddmm(pkg.classDate)}</Badge>
            {longDate(pkg.classDate)}
            {pkg.bookPages?.length ? <span className="normal-case">· libro, pág. {pkg.bookPages.join(", ")}</span> : null}
          </p>
          <h2 className="font-serif-es text-lg font-semibold leading-snug text-ink">
            <Mixed>{pkg.title}</Mixed>
          </h2>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-ink-soft">
            {pkg.topics.map((t) => (
              <li key={t}>
                <Mixed>{t}</Mixed>
              </li>
            ))}
          </ul>
          {pkg.homework ? (
            <p className="mt-3 rounded-[8px] border border-gold/50 bg-gold/10 p-2.5 text-sm text-gold-ink">
              <span className="font-semibold">Deberes: </span>
              <Mixed>{pkg.homework}</Mixed>
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-3 text-xs">
            <Link href={`/apuntes/${encodeURIComponent(noteId)}`} className="inline-flex items-center gap-1 text-indigo hover:underline">
              <BookOpen className="size-3" /> apunte completo
            </Link>
            {pkg.exercises.length ? (
              <Link href={`/apuntes/cuaderno?vista=clase&set=${encodeURIComponent(classSetId(noteId))}`} className="inline-flex items-center gap-1 text-indigo hover:underline">
                <Dumbbell className="size-3" /> practicar con corrección
              </Link>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Explanations({ classes }: { classes: CatchUpClass[] }) {
  return (
    <div className="space-y-6">
      {classes.map(({ noteId, pkg, excluded }) => {
        const grammar = pkg.grammar.filter((_, i) => !excluded?.has(`grammar:${i}`));
        if (!grammar.length && !pkg.teacherTips.length) return null;
        return (
          <section key={noteId} aria-label={`Clase del ${ddmm(pkg.classDate)}`}>
            <h2 className="mb-2 flex flex-wrap items-baseline gap-2 font-serif-es text-lg font-semibold text-ink">
              <Badge variant="seal">课 {ddmm(pkg.classDate)}</Badge>
              <Mixed>{pkg.title}</Mixed>
            </h2>
            <ul className="space-y-3">
              {grammar.map((g) => (
                <li key={g.title} className="card-paper p-4">
                  <div className="flex items-start gap-2">
                    <h3 className="min-w-0 flex-1 font-serif-es text-base font-semibold leading-snug text-ink">
                      <Mixed>{g.title}</Mixed>
                    </h3>
                    <ClipButton assetId={g.clip ? clipAssetId(noteId, g.clip) : undefined} t={g.t} />
                  </div>
                  <p className="mt-2 overflow-x-auto rounded-[8px] bg-paper-sunk px-3 py-2 text-sm font-medium text-ink">
                    <Mixed>{g.pattern}</Mixed>
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-ink">
                    <Mixed>{g.explanationEs}</Mixed>
                  </p>
                  {g.examples.length ? (
                    <ul className="mt-3 space-y-2">
                      {g.examples.map((e) => (
                        <li key={e.zh} className="flex items-start gap-2">
                          <AudioButton text={e.zh} size="sm" />
                          <span className="min-w-0">
                            <Zh className="block text-lg leading-snug text-ink">{e.zh}</Zh>
                            <span className="block text-xs text-cinnabar-ink">{sentencePinyin(e.zh)}</span>
                            <span className="block text-sm text-ink-soft">
                              <Mixed>{e.es}</Mixed>
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {g.teacherSaid ? (
                    <p className="mt-3 border-l-2 border-cinnabar/60 pl-3 text-sm italic text-ink-soft">
                      «<Mixed>{g.teacherSaid}</Mixed>»
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            {pkg.teacherTips.length ? (
              <details className="mt-3 rounded-[10px] border border-line bg-paper-raised p-3">
                <summary className="cursor-pointer text-sm font-medium text-ink">{pkg.teacherTips.length} trucos y avisos del profesor</summary>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
                  {pkg.teacherTips.map((t) => (
                    <li key={t.text}>
                      <Mixed>{t.text}</Mixed>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function Vocabulary({ groups }: { groups: ReturnType<typeof mergeVocab> }) {
  const [hideEs, setHideEs] = useState(false);
  const [hidePy, setHidePy] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (h: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(h)) next.delete(h);
      else next.add(h);
      return next;
    });
  const hiding = hideEs || hidePy;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={hideEs ? "ink" : "secondary"} aria-pressed={hideEs} onClick={() => { setHideEs((v) => !v); setOpen(new Set()); }}>
          {hideEs ? <Eye /> : <EyeOff />} {hideEs ? "Mostrar español" : "Tapar español"}
        </Button>
        <Button size="sm" variant={hidePy ? "ink" : "secondary"} aria-pressed={hidePy} onClick={() => { setHidePy((v) => !v); setOpen(new Set()); }}>
          {hidePy ? <Eye /> : <EyeOff />} {hidePy ? "Mostrar pinyin" : "Tapar pinyin"}
        </Button>
        {hiding ? <span className="text-xs text-ink-faint">Toca una palabra para destaparla.</span> : null}
      </div>
      {groups.map((g) => (
        <section key={g.category} className="card-paper p-4">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
            {g.category} <span className="tabular font-normal">· {g.words.length}</span>
          </h2>
          <ul className="grid gap-x-6 sm:grid-cols-2">
            {g.words.map((w) => {
              const shown = open.has(w.hanzi);
              return (
                <li key={w.hanzi} className="flex items-start gap-2 border-b border-line/70 py-1.5">
                  <AudioButton text={w.hanzi} size="sm" />
                  <button type="button" disabled={!hiding} onClick={() => toggle(w.hanzi)} className="min-w-0 flex-1 text-left disabled:cursor-default">
                    <Zh className="text-xl leading-tight text-ink">{w.hanzi}</Zh>
                    <span className={cn("ml-2 text-xs text-cinnabar-ink", hidePy && !shown && "invisible")}>{w.pinyin}</span>
                    <span className={cn("block text-sm text-ink-soft", hideEs && !shown && "invisible")}>
                      <Mixed>{w.es}</Mixed>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/* ------------------------------- ejercicios ------------------------------- */

function SetHeader({ letter, title, hint, right, done, total }: { letter: string; title: string; hint: string; right: number; done: number; total: number }) {
  return (
    <div className="mb-2">
      <h2 className="flex flex-wrap items-baseline gap-2 font-serif-es text-lg font-semibold text-ink">
        {letter}. {title}
        <span className="tabular text-xs font-normal text-ink-faint">{done ? `${right} bien de ${done} · ${total} en total` : `${total} preguntas`}</span>
      </h2>
      <p className="text-xs text-ink-faint">{hint}</p>
    </div>
  );
}

function MeaningSet({ items }: { items: MeaningItem[] }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  if (!items.length) return null;
  const done = Object.keys(picked).length;
  const right = items.filter((it, i) => picked[i] === it.answer).length;
  return (
    <section aria-label="Elige el significado">
      <SetHeader letter="A" title="¿Qué significa?" hint="Palabras de estas clases; las otras opciones también son de clase." right={right} done={done} total={items.length} />
      <ol className="space-y-2">
        {items.map((it, i) => {
          const choice = picked[i];
          const answered = choice !== undefined;
          return (
            <li key={it.hanzi} className="card-paper p-3">
              <p className="mb-2 flex items-center gap-2">
                <AudioButton text={it.hanzi} size="sm" />
                <Zh className="text-2xl text-ink">{it.hanzi}</Zh>
                {answered && it.pinyin ? <span className="text-sm text-cinnabar-ink">{it.pinyin}</span> : null}
              </p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {it.options.map((o, j) => (
                  <button
                    key={o}
                    type="button"
                    disabled={answered}
                    onClick={() => setPicked((p) => ({ ...p, [i]: j }))}
                    className={cn(
                      "flex items-center gap-2 rounded-[8px] border px-3 py-2 text-left text-sm",
                      !answered && "border-line bg-paper-raised text-ink hover:border-ink/40",
                      answered && j === it.answer && "border-celadon bg-celadon/14 text-ink",
                      answered && j === choice && j !== it.answer && "border-danger bg-danger/10 text-ink",
                      answered && j !== it.answer && j !== choice && "border-line text-ink-faint",
                    )}
                  >
                    {answered && j === it.answer ? <Check className="size-4 shrink-0 text-celadon-ink" /> : null}
                    {answered && j === choice && j !== it.answer ? <X className="size-4 shrink-0 text-danger" /> : null}
                    <span className="min-w-0">
                      <Mixed>{o}</Mixed>
                    </span>
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function OrderCard({ item, index, onResult }: { item: OrderItem; index: number; onResult: (ok: boolean) => void }) {
  const [picked, setPicked] = useState<number[]>([]);
  const [counted, setCounted] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const complete = picked.length === item.tokens.length;
  const ok = complete && orderIsRight(item, picked);
  const full = item.tokens.join("");
  const count = (good: boolean) => {
    if (counted) return;
    setCounted(true);
    onResult(good);
  };
  const place = (i: number) => {
    const next = [...picked, i];
    setPicked(next);
    if (next.length === item.tokens.length) count(orderIsRight(item, next));
  };
  return (
    <li className="card-paper p-3">
      <p className="mb-2 text-sm font-medium text-ink">
        {index + 1}. <Mixed>{item.es}</Mixed>
      </p>
      <div className={cn("flex min-h-12 flex-wrap items-center gap-1.5 border-b-2 pb-2", !complete && "border-ink/60", complete && ok && "border-celadon", complete && !ok && "border-danger")} aria-label="Tu frase">
        {picked.map((i) => (
          <button key={i} type="button" onClick={() => setPicked(picked.filter((x) => x !== i))} className="rounded-[8px] border border-line bg-paper-sunk px-3 py-1.5" aria-label={`Quitar ${item.tokens[i]}`}>
            <Zh className="text-lg text-ink">{item.tokens[i]}</Zh>
          </button>
        ))}
      </div>
      <div className="mt-2 flex min-h-10 flex-wrap gap-1.5" aria-label="Fichas">
        {item.shuffled
          .filter((i) => !picked.includes(i))
          .map((i) => (
            <button key={i} type="button" onClick={() => place(i)} className="rounded-[8px] border border-line bg-paper-raised px-3 py-1.5 hover:border-ink/40">
              <Zh className="text-lg text-ink">{item.tokens[i]}</Zh>
            </button>
          ))}
      </div>
      {complete ? <p className={cn("mt-2 text-sm font-medium", ok ? "text-celadon-ink" : "text-danger")}>{ok ? "Correcto" : "El orden no es ese: toca una ficha colocada para devolverla y prueba otra vez."}</p> : null}
      {ok || revealed ? (
        <div className="mt-2 flex items-start gap-2">
          <AudioButton text={full} size="sm" />
          <span className="min-w-0">
            <Zh className="block text-lg text-ink">{full}</Zh>
            <span className="block text-xs text-cinnabar-ink">{sentencePinyin(full)}</span>
          </span>
          <ClipButton assetId={item.clip ? clipAssetId(item.noteId, item.clip) : undefined} variant="button" label="El profesor" />
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => { setRevealed(true); count(false); }}>
            <Eye /> Ver solución
          </Button>
          {picked.length ? (
            <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
              <RotateCcw /> Empezar de nuevo
            </Button>
          ) : null}
        </div>
      )}
    </li>
  );
}

function OrderSet({ items }: { items: OrderItem[] }) {
  const [score, setScore] = useState({ right: 0, done: 0 });
  if (!items.length) return null;
  return (
    <section aria-label="Ordena la frase">
      <SetHeader letter="B" title="Ordena la frase" hint="Toca las fichas en orden. Cuenta el primer intento." right={score.right} done={score.done} total={items.length} />
      <ol className="space-y-2">
        {items.map((it, i) => (
          <OrderCard key={it.tokens.join("")} item={it} index={i} onResult={(ok) => setScore((s) => ({ right: s.right + (ok ? 1 : 0), done: s.done + 1 }))} />
        ))}
      </ol>
    </section>
  );
}

function SayCard({ item, index, onResult }: { item: SayItem; index: number; onResult: (ok: boolean) => void }) {
  const [shown, setShown] = useState(false);
  const [mark, setMark] = useState<boolean | null>(null);
  const grade = (ok: boolean) => {
    setMark(ok);
    onResult(ok);
  };
  return (
    <li className="card-paper p-3">
      <p className="flex flex-wrap items-start gap-2 text-sm font-medium text-ink">
        <span className="min-w-0 flex-1">
          {index + 1}. <Mixed>{item.es}</Mixed>
        </span>
        <Badge variant="outline">clase {ddmm(item.classDate)}</Badge>
      </p>
      {shown ? (
        <div className="mt-2 space-y-2">
          {item.answers.map((a) => (
            <div key={a} className="flex items-start gap-2">
              <AudioButton text={a} size="sm" />
              <span className="min-w-0">
                <Zh className="block text-xl leading-snug text-ink">{a}</Zh>
                <span className="block text-xs text-cinnabar-ink">{sentencePinyin(a)}</span>
              </span>
            </div>
          ))}
          {item.explanationEs ? (
            <p className="text-sm text-ink-soft">
              <Mixed>{item.explanationEs}</Mixed>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <ClipButton assetId={item.clip ? clipAssetId(item.noteId, item.clip) : undefined} t={item.t} variant="button" label="Escuchar al profesor" />
            {mark === null ? (
              <>
                <Button size="sm" variant="jade" onClick={() => grade(true)}>
                  <Check /> La sabía
                </Button>
                <Button size="sm" variant="secondary" onClick={() => grade(false)}>
                  <RotateCcw /> A repasar
                </Button>
              </>
            ) : (
              <Badge variant={mark ? "jade" : "gold"}>{mark ? "la sabías" : "a repasar"}</Badge>
            )}
          </div>
        </div>
      ) : (
        <Button size="sm" variant="secondary" className="mt-2" onClick={() => setShown(true)}>
          <Eye /> Ver solución
        </Button>
      )}
    </li>
  );
}

function SaySet({ items }: { items: SayItem[] }) {
  const [score, setScore] = useState({ right: 0, done: 0 });
  if (!items.length) return null;
  return (
    <section aria-label="Dilo en chino">
      <SetHeader letter="C" title="Dilo en chino" hint="Dilo en voz alta o escríbelo en tu cuaderno, mira la solución y marca cómo te ha ido." right={score.right} done={score.done} total={items.length} />
      <ol className="space-y-2">
        {items.map((it, i) => (
          <SayCard key={`${it.noteId}-${i}`} item={it} index={i} onResult={(ok) => setScore((s) => ({ right: s.right + (ok ? 1 : 0), done: s.done + 1 }))} />
        ))}
      </ol>
    </section>
  );
}
