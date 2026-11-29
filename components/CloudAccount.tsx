"use client";

import React, { useEffect, useState } from "react";
import { ChevronRight, Cloud, CloudOff, LogOut, RefreshCw } from "lucide-react";
import { EstadoNube, haceCuanto, useCloud } from "@/lib/cloud";
import { Sheet, SheetHeader } from "@/components/ui";

function textoEstado(estado: EstadoNube, ultimo: string | null): string {
  switch (estado) {
    case "sincronizando":
      return "Guardando…";
    case "al-dia":
      return `Guardado ${haceCuanto(ultimo)}`;
    case "sin-conexion":
      return "Sin internet · se guarda al volver";
    case "error":
      return "No se pudo guardar · se reintentará";
    default:
      return "";
  }
}

/** Fila de ajustes en Perfil: tu cuenta, el estado del respaldo y cerrar sesión. */
export function CuentaFila() {
  const { configurado, email, estado, ultimo, sincronizarAhora, cerrarSesion } = useCloud();
  const [abierta, setAbierta] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, refrescar] = useState(0);

  // Refresca el "hace X min"
  useEffect(() => {
    const t = setInterval(() => refrescar((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  if (!configurado || !email) {
    return (
      <div className="flex items-center gap-3 py-4">
        <CloudOff className="h-5 w-5 shrink-0 text-white/40" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white/70">Cuenta y respaldo</p>
          <p className="text-xs leading-snug text-white/45">Muy pronto: guarda tu progreso y úsalo en otro celular.</p>
        </div>
      </div>
    );
  }

  const problema = estado === "error" || estado === "sin-conexion";

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setAbierta(true);
        }}
        className="flex w-full items-center justify-between gap-4 py-4 text-left"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="relative shrink-0">
            <Cloud className="h-5 w-5 text-accent" />
            <span
              className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ${
                problema ? "bg-warn" : estado === "sincronizando" ? "animate-pulse bg-accent" : "bg-accent"
              }`}
            />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{email}</span>
            <span className={`block truncate text-xs leading-snug ${problema ? "text-warn" : "text-white/45"}`}>
              {textoEstado(estado, ultimo)}
            </span>
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-white/35" />
      </button>

      <Sheet open={abierta} onClose={() => setAbierta(false)} label="Tu cuenta">
        <SheetHeader eyebrow="Cuenta" title="Tu cuenta TRENO" onClose={() => setAbierta(false)} />
        <div className="mt-4 rounded-2xl bg-white/[0.05] p-4">
          <p className="truncate text-[15px] font-semibold">{email}</p>
          <p className={`mt-1 text-sm ${problema ? "text-warn" : "text-white/55"}`}>{textoEstado(estado, ultimo)}</p>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-white/55">
          Tu progreso se guarda solo mientras usas la app. Es privado: solo tú puedes verlo con esta cuenta.
        </p>
        {error && <p className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => void sincronizarAhora()}
            disabled={estado === "sincronizando"}
            className="flex items-center justify-center gap-2 rounded-full bg-white/10 py-3.5 text-sm font-semibold transition hover:bg-white/15 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${estado === "sincronizando" ? "animate-spin" : ""}`} />
            Guardar ahora
          </button>
          <button
            type="button"
            onClick={async () => {
              setSaliendo(true);
              setError(null);
              const r = await cerrarSesion();
              setSaliendo(false);
              if (!r.ok) setError(r.error ?? null);
            }}
            disabled={saliendo}
            className="flex items-center justify-center gap-2 rounded-full bg-white/10 py-3.5 text-sm font-semibold transition hover:bg-white/15 disabled:opacity-60"
          >
            {saliendo ? <RefreshCw className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
            Cerrar sesión
          </button>
        </div>
        <p className="mt-3 text-center text-xs text-white/40">
          Al cerrar sesión, tus datos quedan guardados en tu cuenta y se borran de este celular.
        </p>
      </Sheet>
    </>
  );
}
