/**
 * Lógica pura del respaldo en la nube (sin red ni navegador, para poder probarla).
 *
 * Cada "caja" de localStorage se compara en tres versiones:
 *  - local:  lo que hay ahora en este celular
 *  - nube:   lo que hay guardado en Supabase
 *  - base:   la huella de la última vez que ambos coincidieron en ESTE celular
 * Con eso se sabe quién cambió desde la última sincronización.
 */

/** Cajas que se respaldan. `treno:notif` no: el permiso de avisos es de cada aparato. */
export const CLAVES_SYNC = [
  "treno:v2",
  "treno:training:v1",
  "treno:photos",
  "treno:crews",
  "treno:badges:v1",
  "treno:creature:v1",
] as const;
export type ClaveSync = (typeof CLAVES_SYNC)[number];

/** Huella corta de un texto (FNV-1a de 32 bits + largo): suficiente para detectar cambios. */
export function huella(texto: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(36)}.${texto.length.toString(36)}`;
}

export type Accion = "subir" | "bajar" | "igual";

/**
 * Decide qué hacer con una caja.
 * - Sin base (primera vez en este celular con esta cuenta): si la nube tiene algo, manda la nube
 *   (así "recuperar mis datos" en un celular nuevo funciona); si no, se sube lo local.
 * - Con base: gana quien cambió. Si cambiaron los dos, gana este celular (es el que estás usando).
 */
export function decidir(local: string | null, nube: string | null, base: string | undefined): Accion {
  if (local === nube) return "igual";
  if (nube === null) return local === null ? "igual" : "subir";
  if (local === null) return "bajar";
  if (base === undefined) return "bajar";
  const cambioLocal = huella(local) !== base;
  const cambioNube = huella(nube) !== base;
  if (cambioNube && !cambioLocal) return "bajar";
  return "subir";
}

export interface PlanSync {
  subir: ClaveSync[];
  bajar: ClaveSync[];
}

export function planificar(
  local: Partial<Record<ClaveSync, string | null>>,
  nube: Partial<Record<ClaveSync, string | null>>,
  base: Partial<Record<ClaveSync, string>>
): PlanSync {
  const plan: PlanSync = { subir: [], bajar: [] };
  for (const k of CLAVES_SYNC) {
    const a = decidir(local[k] ?? null, nube[k] ?? null, base[k]);
    if (a === "subir") plan.subir.push(k);
    if (a === "bajar") plan.bajar.push(k);
  }
  return plan;
}

/** Cajas locales que cambiaron desde la última sincronización (para subir solo eso). */
export function cambiadasDesde(
  local: Partial<Record<ClaveSync, string | null>>,
  base: Partial<Record<ClaveSync, string>>
): ClaveSync[] {
  return CLAVES_SYNC.filter((k) => {
    const v = local[k] ?? null;
    return v !== null && huella(v) !== base[k];
  });
}
