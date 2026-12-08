"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "@/lib/languages/link";
import { useLiveQuery } from "dexie-react-hooks";
import { Brush, Grid3x3, History, Lightbulb, PenLine, Printer, X } from "lucide-react";
import { db } from "@/lib/db";
import { getCharInfo, getHsk, loadCharInfo, loadHsk, RADICALS, radicalVariants, useDictionary, charsByRadical } from "../dictionary";
import { useKnowledge } from "@/lib/knowledge";
import { useSettings } from "@/lib/settings";
import { Button } from "@/components/ui/button";
import { Card, Dialog, DialogContent, PageHeader, Progress, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { Pinyin } from "@/components/target/reading";
import { CharDetail } from "./char-detail";
import { SealTag } from "@/components/ornament/seal";
import { CalligraphySheet } from "./calligraphy-sheet";
import { cn } from "@/lib/utils";
import { Mixed } from "@/components/target/mixed";
import { OriginTab } from "@/components/characters/origin-tab";
import { MemorizeTab } from "@/components/characters/memorize";
import { HanziWorkshop } from "@/components/characters/workshop";

/** Chip de selección (tinta cuando está activo). */
const chip = (on: boolean) => cn("min-h-9 rounded-[8px] border px-3 text-sm transition-colors", on ? "border-ink/60 bg-ink text-paper" : "border-line bg-paper-raised text-ink-soft hover:border-ink/30 hover:text-ink");

export function CharactersPage() {
  const [ready, setReady] = useState(false);
  const hskList = useSettings((s) => s.settings.hskList);
  const known = useKnowledge((s) => s.known);
  const knownChars = useKnowledge((s) => s.knownChars);
  const dictStatus = useDictionary((s) => s.status);
  const load = useDictionary((s) => s.load);
  const charStatesLive = useLiveQuery(() => db.charStates.where("lang").equals("zh").toArray(), []);
  const charStates = useMemo(() => charStatesLive ?? [], [charStatesLive]);
  const [open, setOpen] = useState<string | null>(null);
  const [level, setLevel] = useState(1);
  const [radicalOrder, setRadicalOrder] = useState<"freq" | "strokes">("freq");
  const [sheetChars, setSheetChars] = useState<string[]>([]);
  const [tab, setTab] = useState("taller");
  const [focus, setFocus] = useState<string[] | undefined>();

  useEffect(() => {
    // ?q=马 (enlaces desde los artículos de origen) abre directamente la ficha del carácter
    const sp = new URLSearchParams(window.location.search);
    const q = sp.get("q");
    const t = sp.get("tab");
    /* eslint-disable react-hooks/set-state-in-effect -- lectura única de la URL al montar (exportación estática) */
    if (t) setTab(t);
    else if (q) setTab("hsk");
    const c = sp.get("c");
    if (c) setFocus(Array.from(c).filter((x) => /[㐀-鿿]/.test(x)));
    /* eslint-enable react-hooks/set-state-in-effect */
    const first = q ? Array.from(q).find((c) => /[㐀-鿿]/.test(c)) : undefined;
    void Promise.all([loadCharInfo(), loadHsk()]).then(() => {
      setReady(true);
      if (first) setOpen(first);
    });
    if (dictStatus === "idle") void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hsk = getHsk();
  const levelChars = useMemo(() => {
    if (!hsk) return [];
    const key = hskList === "2.0" ? "2.0" : "3.0";
    const set: string[] = [];
    for (let lv = 1; lv <= level; lv++) for (const c of hsk.chars[key]?.[lv] ?? []) set.push(c);
    if (hskList === "both" && level === 1) for (const c of hsk.chars["2.0"]?.[1] ?? []) if (!set.includes(c)) set.push(c);
    return set;
  }, [hsk, hskList, level, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const stateMap = useMemo(() => new Map(charStates.map((c) => [c.hanzi, c])), [charStates]);
  const isKnown = (c: string) => stateMap.get(c)?.known || known.has(c) || knownChars.has(c);
  const canWrite = (c: string) => Boolean(stateMap.get(c)?.canWrite);
  const knownCount = levelChars.filter(isKnown).length;
  const writeCount = levelChars.filter(canWrite).length;

  // Radicales ordenados por frecuencia entre los caracteres HSK
  const radicalStats = useMemo(() => {
    if (!ready || !hsk) return [];
    const pool = new Set<string>();
    for (const key of ["3.0", "2.0"] as const) for (const lv of Object.values(hsk.chars[key])) for (const c of lv) pool.add(c);
    return RADICALS.map((r) => {
      const variants = radicalVariants(r.radical);
      let count = 0;
      for (const c of pool) {
        const info = getCharInfo(c);
        if (info && variants.has(info.radical)) count++;
      }
      return { ...r, count };
    }).sort((a, b) => (radicalOrder === "freq" ? b.count - a.count || a.strokes - b.strokes : a.strokes - b.strokes || a.number - b.number));
  }, [ready, hsk, radicalOrder]);

  return (
    <div>
      <PageHeader
        title="Caracteres y radicales"
        zh="汉字"
        subtitle="Aprende los caracteres por componentes: los 214 radicales (primero los ~50 más útiles), los caracteres del HSK 1 y el Taller de hanzi para aprender a escribirlos de memoria con repaso espaciado."
        action={
          <Button variant="secondary" asChild>
            <Link href="/diccionario">Buscar en el diccionario</Link>
          </Button>
        }
      />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto max-w-full flex-wrap justify-start">
          <TabsTrigger value="taller">
            <PenLine className="mr-1 size-4" /> Taller de hanzi
          </TabsTrigger>
          <TabsTrigger value="hsk">
            <Grid3x3 className="mr-1 size-4" /> Caracteres HSK
          </TabsTrigger>
          <TabsTrigger value="radicals">
            <Brush className="mr-1 size-4" /> Radicales
          </TabsTrigger>
          <TabsTrigger value="sheet">
            <Printer className="mr-1 size-4" /> Hoja de caligrafía
          </TabsTrigger>
          <TabsTrigger value="origin">
            <History className="mr-1 size-4" /> Origen y evolución
          </TabsTrigger>
          <TabsTrigger value="memorize">
            <Lightbulb className="mr-1 size-4" /> Memorizar
          </TabsTrigger>
        </TabsList>

        <TabsContent value="taller">
          <HanziWorkshop hskPool={levelChars} focus={focus} />
        </TabsContent>

        <TabsContent value="hsk">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5" role="group" aria-label="Nivel HSK">
                <span className="mr-1 text-sm text-ink-faint">Nivel HSK {hskList === "2.0" ? "2.0" : "3.0"}</span>
                {[1, 2, 3, 4].map((lv) => (
                  <button key={lv} onClick={() => setLevel(lv)} className={chip(level === lv)} aria-pressed={level === lv}>
                    {lv}
                  </button>
                ))}
              </div>
              <p className="text-sm tabular-nums text-ink-faint">
                {levelChars.length} caracteres · <span className="text-celadon-ink">{knownCount} reconocidos</span> · <span className="text-indigo">{writeCount} sé escribir</span>
              </p>
            </div>
            <Progress value={levelChars.length ? (knownCount / levelChars.length) * 100 : 0} className="mt-3" color="rgb(var(--celadon))" />
            <p className="mt-1.5 text-xs text-ink-faint">
              La norma de 2021 marca 300 caracteres por banda; según fuentes secundarias, el temario del examen de 2026 pide reconocer unos 246 en HSK 1 (sin escritura) y 371 en HSK 2 (100 de ellos escritos). Compruébalo en chinesetest.cn. Pulsa un carácter para ver su ficha y marcarlo.
            </p>
            <div className="mt-4 flex items-center gap-3 text-[11px] text-ink-faint" aria-hidden="true">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block size-3 rounded-[3px] border border-celadon/60 bg-celadon/14" /> reconocido
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block size-1.5 rounded-full bg-cinnabar" /> sé escribirlo
              </span>
            </div>
            <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(3rem,1fr))] gap-1.5">
              {levelChars.map((c) => (
                <button
                  key={c}
                  onClick={() => setOpen(c)}
                  lang="zh-CN"
                  className={cn(
                    "zh-serif relative flex aspect-square items-center justify-center rounded-[8px] border text-[26px] leading-none transition-colors",
                    isKnown(c) ? "border-celadon/50 bg-celadon/14 text-ink hover:bg-celadon/22" : "border-line bg-paper-raised text-ink hover:border-ink/40 hover:bg-paper-sunk",
                  )}
                  title={isKnown(c) ? (canWrite(c) ? "reconocido · sé escribirlo" : "reconocido") : "aún no"}
                >
                  {c}
                  {canWrite(c) ? <span className="absolute right-1 top-1 size-1.5 rounded-full bg-cinnabar" aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
            {!ready ? <p className="mt-2 text-sm text-ink-faint">Cargando…</p> : null}
          </Card>
        </TabsContent>

        <TabsContent value="radicals">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="max-w-xl text-sm text-ink-faint">Los 214 radicales Kangxi. Ordenados por frecuencia entre los caracteres HSK (los primeros ~50 cubren la mayoría) o por número de trazos.</p>
              <div className="flex gap-1" role="group" aria-label="Orden">
                <button onClick={() => setRadicalOrder("freq")} className={chip(radicalOrder === "freq")} aria-pressed={radicalOrder === "freq"}>
                  por frecuencia
                </button>
                <button onClick={() => setRadicalOrder("strokes")} className={chip(radicalOrder === "strokes")} aria-pressed={radicalOrder === "strokes"}>
                  por trazos
                </button>
              </div>
            </div>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {radicalStats.map((r, i) => (
                <li key={r.number}>
                  <button onClick={() => setOpen(r.radical)} className="group flex w-full items-center gap-3 rounded-[10px] border border-line bg-paper-raised p-2 text-left shadow-[var(--shadow-paper)] transition-colors hover:border-ink/40 hover:bg-paper-sunk">
                    <span lang="zh-CN" className="zh-serif flex size-14 shrink-0 items-center justify-center rounded-[6px] border-[1.5px] border-ink/45 bg-paper text-[30px] leading-none text-ink transition-colors group-hover:border-ink/70">
                      {r.radical}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <Pinyin text={r.pinyin} className="text-sm" />
                        <span className="truncate text-sm text-ink"><Mixed>{r.meaning}</Mixed></span>
                      </span>
                      <span className="block text-[11px] tabular-nums text-ink-faint">
                        n.º {r.number} · {r.strokes} trazos{r.variants.length ? ` · variantes ${r.variants.join(" ")}` : ""} · {r.count} car. HSK
                      </span>
                    </span>
                    {radicalOrder === "freq" && i < 50 ? <SealTag tone="gold">top 50</SealTag> : null}
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </TabsContent>


        <TabsContent value="sheet">
          <CalligraphySheet chars={sheetChars} setChars={setSheetChars} suggestions={levelChars.slice(0, 40)} />
        </TabsContent>

        <TabsContent value="origin">
          <OriginTab onOpen={setOpen} />
        </TabsContent>

        <TabsContent value="memorize">
          <MemorizeTab />
        </TabsContent>
      </Tabs>

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent title={open ?? ""} side="bottom" className="max-w-2xl">
          {open ? <CharOrRadical ch={open} onNavigate={(w) => setOpen(w)} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CharOrRadical({ ch, onNavigate }: { ch: string; onNavigate: (w: string) => void }) {
  const rad = RADICALS.find((r) => r.radical === ch || r.variants.some((v) => v.replace(/\(.*\)/, "") === ch));
  const [chars, setChars] = useState<string[]>([]);
  useEffect(() => {
    if (!rad) return;
    void Promise.all([loadCharInfo(), loadHsk()]).then(() => {
      const h = getHsk();
      const pool = new Set<string>();
      if (h) for (const key of ["3.0", "2.0"] as const) for (const lv of Object.values(h.chars[key])) for (const c of lv) pool.add(c);
      setChars(charsByRadical(rad.radical, pool).slice(0, 80));
    });
  }, [rad]);
  return (
    <div className="space-y-3">
      {rad ? (
        <div className="card-sunk p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span lang="zh-CN" className="zh-serif flex size-14 items-center justify-center rounded-[6px] border-[1.5px] border-cinnabar bg-cinnabar/8 text-3xl leading-none text-cinnabar">
              {rad.radical}
            </span>
            <div className="min-w-0">
              <p className="font-medium text-ink">
                Radical n.º {rad.number} · <Pinyin text={rad.pinyin} /> · «{rad.meaning}» <span className="text-ink-faint">({rad.meaningEn})</span>
              </p>
              <p className="text-sm text-ink-faint">
                {rad.strokes} trazos{rad.variants.length ? ` · variantes: ${rad.variants.join(" ")}` : ""}
              </p>
            </div>
          </div>
          {chars.length ? (
            <div className="mt-3">
              <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-ink-faint">Caracteres HSK con este radical</p>
              <div className="flex flex-wrap gap-1">
                {chars.map((c) => (
                  <button key={c} onClick={() => onNavigate(c)} lang="zh-CN" className="zh-serif flex size-10 items-center justify-center rounded-[8px] border border-line bg-paper-raised text-xl leading-none text-ink transition-colors hover:border-ink/40 hover:bg-paper-sunk">
                    {c}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      <CharDetail ch={ch} onNavigate={onNavigate} />
      <div className="text-right">
        <Button size="sm" variant="link" asChild>
          <Link href={`/diccionario?q=${encodeURIComponent(ch)}`}>Abrir en el diccionario →</Link>
        </Button>
      </div>
    </div>
  );
}

export { X };
