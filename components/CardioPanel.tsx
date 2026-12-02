"use client";

import React, { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { Check, Minus, Pause, Play, Plus } from "lucide-react";
import { Block, cardioSeg, useNow, useTraining } from "@/lib/training";
import { fmt } from "@/components/FloatingTraining";

const vibrar = (ms: number | number[]) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* sin vibración */
  }
};

/**
 * Temporizador de cardio: anillo con el tiempo, iniciar/pausar, meta en minutos.
 * El tiempo se calcula con marcas de reloj, así que sigue contando aunque bloquees el teléfono.
 */
export function CardioPanel({ block, grande = false }: { block: Block; grande?: boolean }) {
  const { cardioToggle, cardioMeta, cardioTerminar } = useTraining();
  const c = block.cardio;
  const terminado = !!block.sets[0]?.completed;
  const corriendo = !!c?.inicio && !terminado;
  const now = useNow(250, corriendo);

  const hecho = c ? cardioSeg(c, now) : 0;
  const meta = c?.metaSeg ?? 0;
  const progreso = meta > 0 ? Math.min(1, hecho / meta) : 0;
  const cumplida = meta > 0 && hecho >= meta;

  // Aviso (una sola vez) al llegar a la meta
  const avisado = useRef(false);
  useEffect(() => {
    if (cumplida && corriendo && !avisado.current) {
      avisado.current = true;
      vibrar([200, 100, 200, 100, 300]);
    }
    if (!cumplida) avisado.current = false;
  }, [cumplida, corriendo]);

  if (!c) return null;
  const metaMin = Math.round(meta / 60);
  const R = 98;
  const L = 2 * Math.PI * R;
  const lado = grande ? "h-[16rem] w-[16rem]" : "h-56 w-56";

  return (
    <div className="flex flex-col items-center text-center">
      <div className={`relative ${lado}`} role="timer" aria-label="Temporizador de cardio">
        <svg viewBox="0 0 220 220" className="h-full w-full -rotate-90">
          <circle cx="110" cy="110" r={R} fill="none" strokeWidth="10" className="stroke-white/10" />
          <circle
            cx="110"
            cy="110"
            r={R}
            fill="none"
            strokeWidth="10"
            strokeLinecap="round"
            stroke="rgb(var(--c-accent))"
            strokeDasharray={L}
            strokeDashoffset={L * (1 - progreso)}
            style={{ filter: "drop-shadow(0 0 10px rgb(var(--c-accent) / 0.45))", transition: "stroke-dashoffset 0.25s linear" }}
          />
        </svg>
        <span className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={`num font-semibold ${grande ? "text-6xl" : "text-5xl"}`}>{fmt(hecho)}</span>
          <span className="mt-1 text-xs text-white/45">de {metaMin} min</span>
        </span>
      </div>

      {terminado ? (
        <p className="mt-4 flex items-center gap-2 rounded-full bg-accent/15 px-4 py-2 text-sm font-semibold text-accent">
          <Check className="h-4 w-4 stroke-[3]" /> Cardio terminado · {Math.max(1, Math.round(c.acumSeg / 60))} min
        </p>
      ) : (
        <>
          {cumplida && (
            <motion.p
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-3 rounded-full bg-accent/15 px-4 py-1.5 text-sm font-semibold text-accent"
            >
              ¡Meta cumplida! Puedes seguir o terminar.
            </motion.p>
          )}
          <div className="mt-4 flex items-center justify-center gap-3">
            <button
              type="button"
              aria-label="Restar 5 minutos a la meta"
              onClick={() => cardioMeta(block.id, metaMin - 5)}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 transition active:scale-90"
            >
              <Minus className="h-5 w-5" />
            </button>
            <span className="min-w-[6.5rem] text-sm text-white/60">
              Meta <span className="num text-base font-semibold text-white">{metaMin}</span> min
            </span>
            <button
              type="button"
              aria-label="Sumar 5 minutos a la meta"
              onClick={() => cardioMeta(block.id, metaMin + 5)}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 transition active:scale-90"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => {
              cardioToggle(block.id);
              vibrar(20);
            }}
            className={`mt-5 flex w-full max-w-xs items-center justify-center gap-2.5 rounded-full py-4 text-lg font-semibold transition ${
              corriendo ? "bg-white/10 text-white" : "bg-accent text-canvas shadow-glow"
            }`}
          >
            {corriendo ? (
              <>
                <Pause className="h-5 w-5 fill-current" /> Pausar
              </>
            ) : hecho > 0 ? (
              <>
                <Play className="h-5 w-5 fill-current" /> Reanudar
              </>
            ) : (
              <>
                <Play className="h-5 w-5 fill-current" /> Empezar cardio
              </>
            )}
          </motion.button>
        </>
      )}

      {!grande && (
        <button
          type="button"
          onClick={() => {
            cardioTerminar(block.id);
            vibrar(25);
          }}
          className={`mt-3 w-full max-w-xs rounded-full py-3 text-sm font-semibold transition active:scale-[0.99] ${
            terminado ? "border border-white/15 text-white/60" : "border border-accent/50 text-accent"
          }`}
        >
          {terminado ? "Reabrir cardio" : "Terminar cardio"}
        </button>
      )}
    </div>
  );
}
