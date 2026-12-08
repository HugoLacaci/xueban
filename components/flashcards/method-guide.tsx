"use client";
import { HelpCircle } from "lucide-react";
import { getActiveLang } from "@/lib/languages/registry";
import Link from "@/lib/languages/link";

/** Cómo sacar partido a las tarjetas: lo que dice la investigación, en siete reglas. Plegado por defecto. */
export function MethodGuide() {
  return (
    <details className="card-paper p-4 text-sm text-ink-soft">
      <summary className="flex cursor-pointer items-center gap-2 font-medium text-ink">
        <HelpCircle className="size-4" /> Cómo estudiar con las tarjetas (el método)
      </summary>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5">
        <li>
          <strong>Primero entiende, luego memoriza.</strong> Añade palabras que ya has visto en clase o en un texto, con su frase de ejemplo. Una tarjeta sin contexto se olvida antes.
        </li>
        <li>
          <strong>Responde antes de mirar.</strong> Di la respuesta en voz alta (o escríbela) y solo entonces pulsa «Mostrar». El esfuerzo de recordar es lo que fija la palabra.
        </li>
        <li>
          <strong>Valora con sinceridad.</strong> «Otra vez» si no te salió; «Difícil» si dudaste mucho; «Bien» si salió con un pequeño esfuerzo; «Fácil» solo si fue inmediato. FSRS calcula el próximo repaso a partir de eso.
        </li>
        <li>
          <strong>Repasa todos los días, poco.</strong> 10–20 minutos diarios rinden más que una hora el domingo. Si un día no puedes, haz al menos los pendientes; las nuevas pueden esperar.
        </li>
        <li>
          <strong>Pocas nuevas al día.</strong> Cada palabra nueva genera repasos durante semanas: con 7–10 al día vas bien. Si los pendientes se acumulan, baja el cupo en Ajustes.
        </li>
        <li>
          <strong>Hermanas separadas.</strong> De una palabra nueva ves primero el reconocimiento; la producción y la escritura llegan otro día, para que una tarjeta no te chive la otra (se puede desactivar en Ajustes).
        </li>
        <li>
          <strong>Las rebeldes, de otra forma.</strong> Si una tarjeta se te olvida 5 veces, la app te lo avisa: no la repitas más, cámbiale la estrategia (una historia con sus componentes, una frase propia
          {getActiveLang() === "zh" ? (
            <>
              , escribirla en el{" "}
              <Link href="/caracteres?tab=taller" className="text-indigo underline underline-offset-2">
                Taller de hanzi
              </Link>
            </>
          ) : null}
          ).
        </li>
      </ol>
      <p className="mt-3 text-xs text-ink-faint">
        Basado en el efecto del test (recuperación activa), el repaso espaciado (FSRS, que en las pruebas públicas con millones de repasos de Anki predice el olvido mejor que el antiguo SM-2) y las «20 reglas para formular el conocimiento» de P. Woźniak.
      </p>
    </details>
  );
}
