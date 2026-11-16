"use client";
/**
 * Apuntes → Mis clases → «Hojas para imprimir» (solo chino): los apuntes de las últimas clases importadas maquetados
 * para papel (A4). Solo apuntes, sin ejercicios: estructuras con el título al margen, su explicación y sus ejemplos,
 * el vocabulario nuevo (sin repetir palabras entre clases ni las que ya se tienen en otras hojas), las frases de la
 * clase y, al final, la tabla de interrogativos de los apuntes vivos para tenerla a mano. Sale de los paquetes de clase que hay en el navegador; no se guarda ni se sube nada.
 * La maqueta vive en styles/class-print.css.
 */
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, BookOpen, Download, Printer } from "lucide-react";
import Link from "@/lib/languages/link";
import { db, type Note } from "@/lib/db";
import { usePack } from "@/lib/languages/provider";
import { getLexicon, useDictionary } from "@/lib/dictionary/service";
import { lastClasses, type CatchUpClass } from "@/lib/classes/catch-up";
import { classPinyin, linePinyin, newVocabByClass, printBlocks, wordSet } from "@/lib/classes/print";
import interrogatives from "@/content/zh/living/tabla-interrogativas.json";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { Mixed } from "@/components/target/mixed";
import { cn } from "@/lib/utils";
import { classPackageOf } from "./class-note-view";
import "@/styles/class-print.css";

/** Solo mientras esta página está abierta: A4, márgenes y pie con el número de página. */
const PAGE_CSS = `@page { size: A4; margin: 14mm 15mm 17mm; @bottom-right { content: counter(page); font: 9pt Georgia, serif; color: #161412; } }`;
/** Palabras que ya están en otras hojas en papel (se queda en este navegador). */
const OWNED_KEY = "xueban:hojas-ya-tengo";

const EMPTY_NOTES: Note[] = [];
const HOW_MANY = [1, 2, 3, 5];
const PARTS = [
  { id: "vocab", label: "Vocabulario nuevo" },
  { id: "phrases", label: "Frases" },
  { id: "table", label: "Tabla de interrogativos" },
] as const;
type Part = (typeof PARTS)[number]["id"];
type Vocab = CatchUpClass["pkg"]["vocab"];

function readOwned(): string {
  try {
    return window.localStorage.getItem(OWNED_KEY) ?? "";
  } catch {
    return "";
  }
}

const Zh = ({ children }: { children: string }) => (
  <span className="hj-zh">
    <Mixed>{children}</Mixed>
  </span>
);

export function PrintSheetsPage() {
  const pack = usePack();
  const notes = useLiveQuery(() => db.notes.where("[lang+kind]").equals(["zh", "class"]).toArray(), []) ?? EMPTY_NOTES;
  const [n, setN] = useState(3);
  const [off, setOff] = useState<ReadonlySet<Part>>(new Set());
  const [brief, setBrief] = useState(false);
  const [apart, setApart] = useState(false);
  const [owned, setOwned] = useState(() => (typeof window === "undefined" ? "" : readOwned()));

  const all = useMemo<CatchUpClass[]>(
    () =>
      notes.flatMap((note) => {
        const pkg = classPackageOf(note);
        return pkg ? [{ noteId: note.id, pkg, excluded: new Set((note.fields.classExcluded as string[] | undefined) ?? []) }] : [];
      }),
    [notes],
  );
  const classes = useMemo(() => lastClasses(all, n), [all, n]);
  const ownedSet = useMemo(() => wordSet(owned), [owned]);
  const vocab = useMemo(() => newVocabByClass(classes, ownedSet), [classes, ownedSet]);
  const dictStatus = useDictionary((s) => s.status); // con el diccionario cargado, el pinyin junta mejor las palabras
  const py = useMemo(() => {
    const known = classPinyin(all);
    return (zh: string) => linePinyin(zh, known, getLexicon() ?? undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dictStatus: getLexicon() cambia cuando termina de cargar
  }, [all, dictStatus]);

  if (pack.id !== "zh") return <EmptyState icon={<BookOpen />} title="Solo en chino" description="Las hojas se hacen con las clases grabadas de chino." />;

  const back = (
    <Link href="/apuntes/clases" className="no-print inline-flex items-center gap-1 text-sm text-ink-faint hover:text-ink">
      <ArrowLeft className="size-4" /> Mis clases
    </Link>
  );

  if (!all.length)
    return (
      <div className="space-y-4">
        {back}
        <EmptyState
          icon={<Printer />}
          title="Aún no hay clases que imprimir"
          description="Cuando importes tus clases grabadas, aquí tendrás sus apuntes maquetados para papel."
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

  const toggle = (p: Part) =>
    setOff((s) => {
      const next = new Set(s);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  const saveOwned = (text: string) => {
    setOwned(text);
    try {
      window.localStorage.setItem(OWNED_KEY, text);
    } catch {
      /* sin almacenamiento: vale para esta visita */
    }
  };
  const chip = (on: boolean) => cn("rounded-full border px-2.5 py-1 text-xs font-medium", on ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:border-ink/40");

  return (
    <div className="space-y-4">
      {back}
      <div className="no-print space-y-3">
        <PageHeader
          title="Hojas para imprimir"
          zh="讲义"
          subtitle="Los apuntes de tus últimas clases en A4: estructuras con sus ejemplos, vocabulario nuevo y la tabla de interrogativos. Lo que ves abajo es lo que sale por la impresora."
          action={
            <Button variant="ink" onClick={() => window.print()}>
              <Printer /> Imprimir o guardar en PDF
            </Button>
          }
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-1" role="group" aria-label="Cuántas clases imprimir">
            {HOW_MANY.map((k) => (
              <button key={k} type="button" onClick={() => setN(k)} aria-pressed={n === k} className={chip(n === k)}>
                {k === 1 ? "La última" : `${k} clases`}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="Cuánto detalle en las estructuras">
            <button type="button" onClick={() => setBrief(false)} aria-pressed={!brief} className={chip(!brief)}>
              Con explicaciones
            </button>
            <button type="button" onClick={() => setBrief(true)} aria-pressed={brief} className={chip(brief)}>
              Solo esquema
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Qué incluir">
            {PARTS.map((p) => (
              <button key={p.id} type="button" onClick={() => toggle(p.id)} aria-pressed={!off.has(p.id)} className={chip(!off.has(p.id))}>
                {p.label}
              </button>
            ))}
            <button type="button" onClick={() => setApart((v) => !v)} aria-pressed={apart} className={chip(apart)}>
              Cada clase en hoja nueva
            </button>
          </div>
        </div>
        <details className="rounded-[10px] border border-line bg-paper-raised p-3">
          <summary className="cursor-pointer text-sm font-medium text-ink">
            Palabras que ya tengo en papel{ownedSet.size ? ` (${ownedSet.size})` : ""}
          </summary>
          <p className="mt-2 text-xs text-ink-faint">Pega aquí, en caracteres, el vocabulario de las hojas que ya tienes impresas: no se repetirá en estas. Se guarda solo en este navegador.</p>
          <textarea
            value={owned}
            onChange={(e) => saveOwned(e.target.value)}
            rows={4}
            lang="zh-CN"
            aria-label="Palabras que ya tengo en papel"
            placeholder="是 在 去 来 朋友 老师…"
            className="mt-2 w-full rounded-[8px] border border-line bg-paper-sunk p-2 text-sm text-ink"
          />
        </details>
        <p className="text-xs text-ink-faint">En el cuadro de impresión elige A4 y quita «Encabezados y pies de página».</p>
      </div>

      <style>{PAGE_CSS}</style>
      <div className={cn("hj", brief && "hj-brief", apart && "hj-apart")}>
        {classes.map((c, i) => (
          <Sheet key={c.noteId} cls={c} vocab={vocab[i] ?? []} off={off} py={py} />
        ))}
        {off.has("table") ? null : <ReferenceSheet title={interrogatives.title} sections={interrogatives.sections} />}
      </div>
    </div>
  );
}

function Sheet({ cls, vocab, off, py }: { cls: CatchUpClass; vocab: Vocab; off: ReadonlySet<Part>; py: (zh: string) => string }) {
  const { pkg, excluded } = cls;
  const grammar = pkg.grammar.filter((_, i) => !excluded?.has(`grammar:${i}`));
  const show = (p: Part) => !off.has(p);

  return (
    <article className="hj-sheet" lang="es">
      <header className="hj-head">
        {pkg.syllabusOrder ? <small>Clase {pkg.syllabusOrder}</small> : null}
        <h2>
          <Mixed>{pkg.title}</Mixed>
        </h2>
      </header>
      {pkg.homework ? (
        <p className="hj-homework">
          <b>Deberes. </b>
          <Mixed>{pkg.homework}</Mixed>
        </p>
      ) : null}

      {grammar.length ? (
        <section>
          <h3 className="hj-sec">Estructuras</h3>
          {grammar.map((g, i) => (
            <div key={g.title} className="hj-gram">
              <h3>
                <i>{i + 1}</i>
                <Mixed>{g.title}</Mixed>
              </h3>
              <div>
                <p className="hj-pattern">
                  <Mixed>{g.pattern}</Mixed>
                </p>
                <p className="hj-expl">
                  <Mixed>{g.explanationEs}</Mixed>
                </p>
                {g.examples.length ? (
                  <ul className="hj-examples">
                    {g.examples.map((e) => (
                      <li key={e.zh}>
                        <span>
                          <Zh>{e.zh}</Zh>
                          <span className="hj-py">{py(e.zh)}</span>
                        </span>
                        <span className="es">
                          <Mixed>{e.es}</Mixed>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {g.teacherSaid ? (
                  <p className="hj-said">
                    «<Mixed>{g.teacherSaid}</Mixed>»
                  </p>
                ) : null}
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {show("vocab") && vocab.length ? (
        <section>
          <h3 className="hj-sec">Vocabulario nuevo</h3>
          <ul className="hj-vocab">
            {vocab.map((v) => (
              <li key={v.hanzi}>
                <Zh>{v.hanzi}</Zh>
                <span className="py">{v.pinyin ?? py(v.hanzi).toLowerCase()}</span>
                <span className="es">
                  <Mixed>{v.es}</Mixed>
                </span>
                {v.example ? (
                  <span className="ex">
                    <Zh>{v.example.zh}</Zh>
                    <span className="hj-py">{py(v.example.zh)}</span>
                    <i>
                      <Mixed>{v.example.es}</Mixed>
                    </i>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {show("phrases") && pkg.phrases.length ? (
        <section>
          <h3 className="hj-sec">Frases de la clase</h3>
          <ul className="hj-phrases">
            {pkg.phrases.map((p) => (
              <li key={p.zh}>
                <Zh>{p.zh}</Zh>
                <span className="hj-py">{py(p.zh)}</span>
                <span className="es">
                  <Mixed>{p.es}</Mixed>
                  {p.situation ? (
                    <small>
                      <Mixed>{p.situation}</Mixed>
                    </small>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}

/** «**吗** al final» → negrita de verdad. */
function Inline({ children }: { children: string }) {
  return (
    <>
      {children.split("**").map((part, i) =>
        i % 2 ? (
          <b key={i}>
            <Mixed>{part}</Mixed>
          </b>
        ) : (
          <Mixed key={i}>{part}</Mixed>
        ),
      )}
    </>
  );
}

/** Tabla de un apunte vivo. El pinyin del ejemplo va debajo del ejemplo (una columna menos y más sitio para la frase). */
function RefTable({ head, rows }: { head: string[]; rows: string[][] }) {
  const ex = head.findIndex((h, k) => h === "Ejemplo" && head[k + 1] === "Pinyin");
  const keep = (k: number) => ex < 0 || k !== ex + 1;
  return (
    <table className="hj-table">
      <thead>
        <tr>
          {head.map((h, k) => (keep(k) ? <th key={k}>{h}</th> : null))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r}>
            {row.map((cell, k) =>
              !keep(k) ? null : k === ex ? (
                <td key={k} className="ex">
                  <span className="hj-zh">
                    <Mixed>{cell}</Mixed>
                  </span>
                  <span className="hj-py">{row[k + 1]}</span>
                </td>
              ) : (
                <td key={k}>
                  <Inline>{cell}</Inline>
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Un apunte vivo de consulta (tablas y listas) como hoja aparte, al final. */
function ReferenceSheet({ title, sections }: { title: string; sections: { id: string; title: string; markdown: string }[] }) {
  return (
    <article className="hj-sheet hj-ref" lang="es">
      <header className="hj-head">
        <small>Para tener a mano</small>
        <h2>{title}</h2>
      </header>
      {sections.map((sec) => (
        <section key={sec.id}>
          <h3 className="hj-sec">{sec.title}</h3>
          {printBlocks(sec.markdown).map((b, i) =>
            b.type === "table" ? (
              <RefTable key={i} head={b.head} rows={b.rows} />
            ) : b.type === "list" ? (
              <ol key={i} className="hj-rules">
                {b.items.map((item) => (
                  <li key={item}>
                    <Inline>{item}</Inline>
                  </li>
                ))}
              </ol>
            ) : null,
          )}
        </section>
      ))}
    </article>
  );
}
