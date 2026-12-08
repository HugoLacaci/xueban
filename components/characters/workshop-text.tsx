"use client";
/**
 * Taller de hanzi · Leer un texto: pega un texto de clase, léelo con el diccionario emergente y mira qué
 * caracteres reconoces. Los que no, se mandan a la cola del taller (o se marcan como conocidos).
 */
import { useEffect, useMemo, useState } from "react";
import { BookOpenText, Check, PenLine } from "lucide-react";
import type { CharacterState } from "@/lib/db";
import { useKnowledge } from "@/lib/knowledge";
import { lookupFirst, getCharInfo } from "@/lib/languages/zh/dictionary";
import { textCoverage } from "@/lib/hanzi/workshop";
import { patchChar, queueForWorkshop } from "@/lib/hanzi/workshop-db";
import { Button } from "@/components/ui/button";
import { Card, Progress, Textarea } from "@/components/ui/primitives";
import { toast } from "@/components/ui/toast";
import { ChineseText } from "@/components/target/target-text";
import { cn } from "@/lib/utils";

const TEXT_KEY = "xueban:taller:texto";

export function WorkshopText({ byChar }: { byChar: Map<string, CharacterState> }) {
  const knownWords = useKnowledge((s) => s.known);
  const knownChars = useKnowledge((s) => s.knownChars);
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    const t = localStorage.getItem(TEXT_KEY);
    if (t) {
      /* eslint-disable react-hooks/set-state-in-effect -- lectura única de localStorage al montar */
      setText(t);
      setReading(true);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, []);

  const isKnown = (c: string) => {
    const s = byChar.get(c);
    return Boolean(s?.known || s?.write || knownChars.has(c) || knownWords.has(c));
  };
  const cov = useMemo(() => textCoverage(text, isKnown), [text, byChar, knownChars, knownWords]); // eslint-disable-line react-hooks/exhaustive-deps
  const unknown = cov.unique.filter((u) => !u.known);
  const pct = cov.total ? Math.round((cov.known / cov.total) * 100) : 0;
  const selection = picked.size ? Array.from(picked) : unknown.map((u) => u.char);

  const toggle = (c: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });

  return (
    <Card>
      <p className="flex items-center gap-2 font-medium text-ink">
        <BookOpenText className="size-4" /> Leer un texto de clase
      </p>
      <p className="mt-1 text-sm text-ink-soft">
        Pega el texto que estáis leyendo en clase. Léelo en voz alta pulsando las palabras que no sepas; abajo verás qué caracteres reconoces y podrás mandar los demás al taller.
      </p>
      {!reading ? (
        <div className="mt-3 space-y-2">
          <Textarea lang="zh-CN" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="我叫雨果。我是西班牙人……" className="zh text-lg" />
          <Button
            variant="secondary"
            disabled={!cov.total}
            onClick={() => {
              localStorage.setItem(TEXT_KEY, text);
              setPicked(new Set());
              setReading(true);
            }}
          >
            Leer
          </Button>
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          <div className="rounded-[10px] border border-line bg-paper-raised p-3 sm:p-4">
            {text
              .split(/\n+/)
              .filter((l) => l.trim())
              .map((line, i) => (
                <ChineseText key={i} text={line} size="lg" as="p" className="mb-2 last:mb-0" />
              ))}
          </div>
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="text-ink">
                Reconoces <strong className="tabular-nums">{pct} %</strong> de los caracteres del texto
              </span>
              <span className="tabular-nums text-ink-faint">
                {cov.known} de {cov.total} · {cov.unique.length} distintos
              </span>
            </div>
            <Progress value={pct} className="mt-1.5" color="rgb(var(--celadon))" />
            <p className="mt-1 text-xs text-ink-faint">Para leer con soltura conviene reconocer más del 95 %; por debajo del 90 %, el texto todavía es para estudiarlo, no para leerlo de corrido.</p>
          </div>
          {unknown.length ? (
            <div>
              <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-ink-faint">
                Aún no los reconoces ({unknown.length}) · pulsa para elegir solo algunos
              </p>
              <div className="flex flex-wrap gap-1.5">
                {unknown.map((u) => (
                  <button
                    key={u.char}
                    onClick={() => toggle(u.char)}
                    aria-pressed={picked.has(u.char)}
                    title={lookupFirst(u.char)?.es ?? getCharInfo(u.char)?.definition ?? ""}
                    className={cn(
                      "relative flex flex-col items-center rounded-[8px] border px-2 py-1 transition-colors",
                      picked.has(u.char) ? "border-ink/60 bg-ink text-paper" : "border-line bg-paper-raised text-ink hover:border-ink/40",
                    )}
                  >
                    <span lang="zh-CN" className="zh-serif text-2xl leading-none">
                      {u.char}
                    </span>
                    <span className={cn("text-[10px] tabular-nums", picked.has(u.char) ? "text-paper/80" : "text-ink-faint")}>×{u.count}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="ink"
                  onClick={() =>
                    void queueForWorkshop(selection).then((n) => {
                      toast.success(n ? `${n} caracteres en la cola del taller` : "Ya estaban en el taller");
                      setPicked(new Set());
                    })
                  }
                >
                  <PenLine /> Aprender a escribir {picked.size ? `los ${picked.size} elegidos` : `los ${unknown.length}`}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    void Promise.all(selection.map((c) => patchChar(c, { known: true }))).then(() => {
                      toast.success("Marcados como reconocidos");
                      setPicked(new Set());
                    })
                  }
                >
                  <Check /> Ya los reconozco
                </Button>
              </div>
              <p className="mt-1.5 text-xs text-ink-faint">Los de la cola entran primero en las sesiones del taller, en el orden del texto (los más repetidos antes), respetando tu cupo diario.</p>
            </div>
          ) : cov.total ? (
            <p className="text-sm text-celadon-ink">¡Reconoces todos los caracteres de este texto!</p>
          ) : null}
          <Button variant="ghost" size="sm" onClick={() => setReading(false)}>
            Cambiar el texto
          </Button>
        </div>
      )}
    </Card>
  );
}
