"use client";

import React from "react";
import { Check, Crown, Disc3, Dumbbell, Flame, Trophy, Zap } from "lucide-react";
import { Creature } from "@/components/Creature";
import { ETAPAS } from "@/lib/creature";
import { Avatar, Sheet, SheetHeader } from "@/components/ui";
import { useTreno } from "@/lib/store";

/** Avatares de la marca: Treno en sus 5 etapas y símbolos del gimnasio. */
export const PREFIJO_AVATAR = "treno:";

type Simbolo = { id: string; nombre: string; Icono: React.ComponentType<{ className?: string }> };

const SIMBOLOS: Simbolo[] = [
  { id: "mancuerna", nombre: "Mancuerna", Icono: Dumbbell },
  { id: "rayo", nombre: "Rayo", Icono: Zap },
  { id: "llama", nombre: "Llama", Icono: Flame },
  { id: "trofeo", nombre: "Trofeo", Icono: Trophy },
  { id: "corona", nombre: "Corona", Icono: Crown },
  { id: "disco", nombre: "Disco", Icono: Disc3 },
];

/** Las etapas pequeñas se acercan para que llenen el círculo. */
const ENCUADRE = [
  "h-[150%] w-[150%] translate-y-[12%]",
  "h-[135%] w-[135%] translate-y-[9%]",
  "h-[122%] w-[122%] translate-y-[7%]",
  "h-[114%] w-[114%] translate-y-[5%]",
  "h-[110%] w-[110%] translate-y-[4%]",
];

export const esAvatarMarca = (src?: string): boolean =>
  !!src && src.startsWith(PREFIJO_AVATAR) && nombreAvatar(src) !== null;

/** Nombre legible del avatar de marca, o null si no existe (por ejemplo, un id inventado). */
export function nombreAvatar(src: string): string | null {
  const id = src.slice(PREFIJO_AVATAR.length);
  const c = /^criatura-([1-5])$/.exec(id);
  if (c) return ETAPAS[Number(c[1]) - 1].nombre;
  return SIMBOLOS.find((s) => s.id === id)?.nombre ?? null;
}

/** Dibuja un avatar de marca dentro de un círculo. */
export function AvatarMarca({ src, className = "h-10 w-10" }: { src: string; className?: string }) {
  const id = src.slice(PREFIJO_AVATAR.length);
  const c = /^criatura-([1-5])$/.exec(id);
  const nombre = nombreAvatar(src) ?? "Avatar";

  if (c) {
    return (
      <span
        role="img"
        aria-label={`Treno ${nombre}`}
        className={`${className} relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent/15 ring-1 ring-accent/30`}
      >
        <Creature nivel={Number(c[1]) as 1 | 2 | 3 | 4 | 5} respira={false} className={ENCUADRE[Number(c[1]) - 1]} />
      </span>
    );
  }
  const Icono = SIMBOLOS.find((s) => s.id === id)?.Icono ?? Dumbbell;
  return (
    <span
      role="img"
      aria-label={nombre}
      className={`${className} inline-flex shrink-0 items-center justify-center rounded-full bg-accent text-canvas ring-1 ring-accent/40`}
    >
      <Icono className="h-[52%] w-[52%]" />
    </span>
  );
}

/** Hoja para elegir tu avatar. Se guarda al tocar y tu Crew lo ve. */
export function AvatarPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { currentUser: u, setAvatar } = useTreno();
  const actual = esAvatarMarca(u.avatar) ? u.avatar : "";

  const opcion = (valor: string, etiqueta: string, nodo: React.ReactNode) => {
    const activo = actual === valor;
    return (
      <button
        key={valor || "iniciales"}
        type="button"
        aria-pressed={activo}
        onClick={() => setAvatar(valor)}
        className="group flex flex-col items-center gap-1.5 text-center"
      >
        <span
          className={`relative rounded-full p-0.5 transition group-active:scale-95 ${
            activo ? "ring-2 ring-accent ring-offset-2 ring-offset-raised" : ""
          }`}
        >
          {nodo}
          {activo && (
            <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-canvas">
              <Check className="h-3 w-3 stroke-[3]" />
            </span>
          )}
        </span>
        <span className="text-[11px] font-medium text-white/60">{etiqueta}</span>
      </button>
    );
  };

  return (
    <Sheet open={open} onClose={onClose} label="Elegir avatar">
      <SheetHeader eyebrow="Tu imagen en TRENO" title="Elige tu avatar" onClose={onClose} />
      <div className="mt-5 flex justify-center">
        <Avatar nombre={u.nombre} src={actual} className="h-24 w-24 text-3xl" />
      </div>
      <p className="mt-3 text-center text-xs text-white/45">Tu Crew verá este avatar junto a tu nombre.</p>

      <h3 className="mt-6 font-display text-base font-semibold">Treno, en todas sus etapas</h3>
      <div className="mt-3 grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-5">
        {ETAPAS.map((e) =>
          opcion(
            `${PREFIJO_AVATAR}criatura-${e.nivel}`,
            e.nombre,
            <AvatarMarca src={`${PREFIJO_AVATAR}criatura-${e.nivel}`} className="h-14 w-14" />
          )
        )}
      </div>

      <h3 className="mt-6 font-display text-base font-semibold">Símbolos del gimnasio</h3>
      <div className="mt-3 grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-5">
        {SIMBOLOS.map((s) =>
          opcion(`${PREFIJO_AVATAR}${s.id}`, s.nombre, <AvatarMarca src={`${PREFIJO_AVATAR}${s.id}`} className="h-14 w-14" />)
        )}
        {opcion("", "Mis iniciales", <Avatar nombre={u.nombre} className="h-14 w-14 text-base" />)}
      </div>

      <button
        type="button"
        onClick={onClose}
        className="mt-7 w-full rounded-full bg-accent py-3.5 text-base font-semibold text-canvas shadow-glow transition active:scale-[0.99]"
      >
        Listo
      </button>
    </Sheet>
  );
}
