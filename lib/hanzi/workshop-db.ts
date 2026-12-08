/** Taller de hanzi: escritura en Dexie (charStates). */
import { db, type CharacterState } from "@/lib/db";

/** Guarda (o crea) el estado de un carácter chino. */
export async function patchChar(c: string, patch: Partial<CharacterState>): Promise<void> {
  const id = `zh:${c}`;
  const cur = await db.charStates.get(id);
  await db.charStates.put({
    id,
    lang: "zh",
    hanzi: c,
    known: false,
    canWrite: false,
    writingAttempts: 0,
    writingMistakes: 0,
    ...cur,
    ...patch,
    updatedAt: Date.now(),
  });
}

/** Pone caracteres en la cola del taller (desde textos, tarjetas rebeldes o enlaces ?c=). Devuelve cuántos son nuevos en la cola. */
export async function queueForWorkshop(chars: string[]): Promise<number> {
  const now = Date.now();
  let n = 0;
  for (const c of new Set(chars)) {
    if (!/[㐀-鿿]/.test(c)) continue;
    const cur = await db.charStates.get(`zh:${c}`);
    if (cur?.write || cur?.queuedAt) continue;
    await patchChar(c, { queuedAt: now + n++ });
  }
  return n;
}
