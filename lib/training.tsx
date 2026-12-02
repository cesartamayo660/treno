"use client";

/**
 * Entrenamiento: rutinas propias, sesión activa, descanso e historial REAL.
 * Vive por encima de las pestañas para que el entrenamiento y el temporizador
 * sigan corriendo mientras revisas Hoy, Crew o Cuerpo.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { calculate1RM } from "./bodyMetrics";
import { EXERCISES_LIBRARY, ExerciseItem } from "./exercisesData";
import { useTreno } from "./store";
import { todayIso } from "./freshUser";
import { avisarDescansoTerminado } from "./pwa";

export interface SetRow {
  id: string;
  pesoKg: number;
  reps: number;
  completed: boolean;
  esPr: boolean;
  /** Aviso de antitrampas en lenguaje claro. */
  aviso: string | null;
}

/** Temporizador de un ejercicio de cardio (se guarda con marcas de tiempo: sigue corriendo con la app en segundo plano). */
export interface CardioState {
  /** Meta en segundos. */
  metaSeg: number;
  /** Segundos ya acumulados antes de la última pausa. */
  acumSeg: number;
  /** Momento en que se inició/reanudó; null si está en pausa. */
  inicio: number | null;
}

export interface Block {
  id: string;
  exerciseId: string;
  /** En cardio hay una sola "serie": marcarla = terminar el cardio. */
  sets: SetRow[];
  cardio?: CardioState;
}

/** Segundos de cardio hechos hasta `now`. */
export function cardioSeg(c: CardioState, now: number): number {
  return c.acumSeg + (c.inicio ? Math.max(0, (now - c.inicio) / 1000) : 0);
}

export const CARDIO_MIN_DEFECTO = 20;

export interface Session {
  nombre: string;
  startedAt: number;
  blocks: Block[];
  currentBlockId: string;
}

export interface Routine {
  id: string;
  nombre: string;
  ejercicios: string[];
  /** Minutos objetivo de cada ejercicio de cardio de la rutina. */
  cardioMin?: Record<string, number>;
}

export interface RoutineInput {
  id?: string;
  nombre: string;
  ejercicios: string[];
  cardioMin?: Record<string, number>;
}

export interface HistoryEntry {
  fecha: string;
  pesoKg: number;
  reps: number;
  oneRm: number;
  /** Series completadas ese día en el ejercicio. */
  series?: number;
}

export interface PrInfo {
  ejercicio: string;
  oneRm: number;
  pesoKg: number;
  reps: number;
  /** Mejor 1RM estimado anterior (kg). */
  previo: number;
}

export interface SessionSummary {
  nombre: string;
  duracionMin: number;
  seriesHechas: number;
  ejercicios: number;
  prs: PrInfo[];
  /** Minutos de cardio completados (0 si no hubo). */
  cardioMin: number;
}

/** Récord recién logrado en una serie (dispara la celebración). */
export interface PrEvent extends PrInfo {
  id: number;
  ejercicioId: string;
}

interface RestState {
  endsAt: number | null;
  total: number;
  /** Momento en que terminó el último descanso (para el aviso "¡A darle!"). */
  doneAt: number | null;
}

interface TrainingContextValue {
  /** true cuando ya se leyó el almacenamiento local. */
  hydrated: boolean;
  routines: Routine[];
  saveRoutine: (r: RoutineInput) => void;
  deleteRoutine: (id: string) => void;

  /** Ejercicios creados por la persona. */
  customExercises: ExerciseItem[];
  /** Biblioteca + ejercicios propios (los propios primero). */
  allExercises: ExerciseItem[];
  /** Crea un ejercicio propio. Devuelve su id, o un mensaje de error. */
  addCustomExercise: (e: { nombre: string; tipo: "fuerza" | "cardio"; grupoMuscular: ExerciseItem["grupoMuscular"]; equipo: ExerciseItem["equipo"] }) => { id: string } | { error: string };
  deleteCustomExercise: (id: string) => void;

  cardioToggle: (blockId: string) => void;
  cardioMeta: (blockId: string, minutos: number) => void;
  cardioTerminar: (blockId: string) => void;

  history: Record<string, HistoryEntry[]>;
  lastOf: (exerciseId: string) => HistoryEntry | undefined;
  best1RmOf: (exerciseId: string) => number;

  session: Session | null;
  startSession: (nombre: string, ejercicios: string[], cardioMin?: Record<string, number>) => void;
  discardSession: () => void;
  finishSession: () => SessionSummary | null;
  setBlocks: (blocks: Block[]) => void;
  setCurrentBlock: (id: string) => void;
  addExercise: (exerciseId: string) => void;
  removeBlock: (id: string) => void;
  addSet: (blockId: string) => void;
  updateSet: (blockId: string, setId: string, field: "pesoKg" | "reps", value: number) => void;
  toggleSet: (blockId: string, setId: string) => void;
  /** Rellena las series sin completar de un ejercicio con la carga sugerida. */
  applyLoad: (blockId: string, pesoKg: number, reps: number) => void;

  /** Último récord logrado en vivo (se limpia al cerrar la celebración). */
  prEvent: PrEvent | null;
  clearPrEvent: () => void;

  rest: RestState;
  restPref: number;
  setRestPref: (s: number) => void;
  startRest: (seconds?: number) => void;
  addRest: (seconds: number) => void;
  stopRest: () => void;
}

const KEY = "treno:training:v1";
const uid = () => Math.random().toString(36).slice(2, 9);

export const STARTER_ROUTINES: Routine[] = [
  {
    id: "tpl-upper",
    nombre: "Tren superior",
    ejercicios: ["ex-bench", "ex-pullups", "ex-ohp", "ex-incline-db", "ex-seated-row"],
  },
  {
    id: "tpl-lower",
    nombre: "Tren inferior",
    ejercicios: ["ex-squat", "ex-rdl", "ex-leg-press", "ex-hip-thrust", "ex-calf-standing"],
  },
  {
    id: "tpl-pull",
    nombre: "Tracción y brazos",
    ejercicios: ["ex-deadlift", "ex-bb-row", "ex-lat-pulldown", "ex-bb-curl", "ex-face-pull"],
  },
];

/** Ejercicios propios, en memoria para que `exerciseById` los encuentre desde cualquier componente. */
let propios: ExerciseItem[] = [];

export function exerciseById(id: string): ExerciseItem | undefined {
  return propios.find((e) => e.id === id) ?? EXERCISES_LIBRARY.find((e) => e.id === id);
}

export const esCardio = (id: string) => exerciseById(id)?.tipo === "cardio";

const newBlock = (exerciseId: string, prev?: HistoryEntry, cardioMin?: number): Block => {
  if (esCardio(exerciseId)) {
    return {
      id: uid(),
      exerciseId,
      sets: [{ id: uid(), pesoKg: 0, reps: 0, completed: false, esPr: false, aviso: null }],
      cardio: { metaSeg: Math.round((cardioMin ?? CARDIO_MIN_DEFECTO) * 60), acumSeg: 0, inicio: null },
    };
  }
  return {
    id: uid(),
    exerciseId,
    sets: [1, 2, 3].map(() => ({
      id: uid(),
      pesoKg: prev?.pesoKg ?? 0,
      reps: prev?.reps ?? 8,
      completed: false,
      esPr: false,
      aviso: null,
    })),
  };
};

interface Persisted {
  routines: Routine[];
  history: Record<string, HistoryEntry[]>;
  session: Session | null;
  restPref: number;
  customExercises?: ExerciseItem[];
}

const TrainingContext = createContext<TrainingContextValue | null>(null);

export function TrainingProvider({ children }: { children: React.ReactNode }) {
  const { completeWorkoutSession } = useTreno();

  const [hydrated, setHydrated] = useState(false);
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [history, setHistory] = useState<Record<string, HistoryEntry[]>>({});
  const [session, setSession] = useState<Session | null>(null);
  const [restPref, setRestPrefState] = useState(90);
  const [rest, setRest] = useState<RestState>({ endsAt: null, total: 90, doneAt: null });
  const [prEvent, setPrEvent] = useState<PrEvent | null>(null);
  const [customExercises, setCustomExercises] = useState<ExerciseItem[]>([]);
  // Disponible de inmediato para exerciseById en este mismo render
  propios = customExercises;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const p = JSON.parse(raw) as Persisted;
        propios = p.customExercises ?? [];
        setCustomExercises(p.customExercises ?? []);
        setRoutines(p.routines ?? []);
        setHistory(p.history ?? {});
        setSession(p.session ?? null);
        setRestPrefState(p.restPref ?? 90);
      }
    } catch {
      /* sin almacenamiento */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const p: Persisted = { routines, history, session, restPref, customExercises };
      localStorage.setItem(KEY, JSON.stringify(p));
    } catch {
      /* lleno o bloqueado */
    }
  }, [hydrated, routines, history, session, restPref, customExercises]);

  // Fin del descanso: vibra (si el dispositivo lo permite) y marca "terminado"
  useEffect(() => {
    if (!rest.endsAt) return;
    const ms = rest.endsAt - Date.now();
    const t = setTimeout(() => {
      try {
        navigator.vibrate?.([200, 100, 200]);
      } catch {
        /* sin vibración */
      }
      avisarDescansoTerminado();
      setRest((r) => ({ ...r, endsAt: null, doneAt: Date.now() }));
    }, Math.max(0, ms));
    return () => clearTimeout(t);
  }, [rest.endsAt]);

  const lastOf = useCallback(
    (id: string) => {
      const h = history[id];
      return h && h.length ? h[h.length - 1] : undefined;
    },
    [history]
  );

  const best1RmOf = useCallback(
    (id: string) => (history[id] ?? []).reduce((m, e) => Math.max(m, e.oneRm), 0),
    [history]
  );

  const saveRoutine: TrainingContextValue["saveRoutine"] = (r) => {
    setRoutines((prev) => {
      if (r.id && prev.some((x) => x.id === r.id)) {
        return prev.map((x) =>
          x.id === r.id ? { ...x, nombre: r.nombre, ejercicios: r.ejercicios, cardioMin: r.cardioMin } : x
        );
      }
      return [...prev, { id: uid(), nombre: r.nombre, ejercicios: r.ejercicios, cardioMin: r.cardioMin }];
    });
  };

  const deleteRoutine = (id: string) => setRoutines((p) => p.filter((r) => r.id !== id));

  const addCustomExercise: TrainingContextValue["addCustomExercise"] = (e) => {
    const nombre = e.nombre.trim().replace(/\s+/g, " ");
    if (nombre.length < 2) return { error: "Ponle un nombre al ejercicio." };
    const existe = [...customExercises, ...EXERCISES_LIBRARY].some(
      (x) => x.nombre.toLowerCase() === nombre.toLowerCase()
    );
    if (existe) return { error: "Ya existe un ejercicio con ese nombre." };
    const cardio = e.tipo === "cardio";
    const nuevo: ExerciseItem = {
      id: `mi-${uid()}${uid()}`,
      nombre,
      tipo: e.tipo,
      grupoMuscular: cardio ? "Cardio" : e.grupoMuscular,
      equipo: cardio ? "Cardio" : e.equipo,
      esPrincipal: false,
      propio: true,
    };
    propios = [nuevo, ...customExercises];
    setCustomExercises((p) => [nuevo, ...p]);
    return { id: nuevo.id };
  };

  const deleteCustomExercise = (id: string) => {
    setCustomExercises((p) => p.filter((e) => e.id !== id));
    // Se quita también de las rutinas; el historial se conserva por si lo vuelves a crear
    setRoutines((p) =>
      p.map((r) => (r.ejercicios.includes(id) ? { ...r, ejercicios: r.ejercicios.filter((x) => x !== id) } : r))
    );
  };

  const startSession: TrainingContextValue["startSession"] = (nombre, ejercicios, cardioMin) => {
    if (!ejercicios.length) return;
    const blocks = ejercicios.map((id) => newBlock(id, lastOf(id), cardioMin?.[id]));
    setSession({ nombre: nombre || "Entrenamiento", startedAt: Date.now(), blocks, currentBlockId: blocks[0].id });
    setRest({ endsAt: null, total: restPref, doneAt: null });
  };

  const discardSession = () => {
    setSession(null);
    setRest({ endsAt: null, total: restPref, doneAt: null });
  };

  const setBlocks = (blocks: Block[]) => setSession((s) => (s ? { ...s, blocks } : s));
  const setCurrentBlock = (id: string) => setSession((s) => (s ? { ...s, currentBlockId: id } : s));

  const addExercise = (exerciseId: string) =>
    setSession((s) => {
      if (!s) return s;
      const b = newBlock(exerciseId, lastOf(exerciseId));
      return { ...s, blocks: [...s.blocks, b] };
    });

  const removeBlock = (id: string) =>
    setSession((s) => {
      if (!s || s.blocks.length <= 1) return s;
      const blocks = s.blocks.filter((b) => b.id !== id);
      return { ...s, blocks, currentBlockId: s.currentBlockId === id ? blocks[0].id : s.currentBlockId };
    });

  const addSet = (blockId: string) =>
    setSession((s) => {
      if (!s) return s;
      return {
        ...s,
        blocks: s.blocks.map((b) => {
          if (b.id !== blockId) return b;
          const last = b.sets[b.sets.length - 1];
          return {
            ...b,
            sets: [...b.sets, { id: uid(), pesoKg: last?.pesoKg ?? 0, reps: last?.reps ?? 8, completed: false, esPr: false, aviso: null }],
          };
        }),
      };
    });

  const updateSet: TrainingContextValue["updateSet"] = (blockId, setId, field, value) =>
    setSession((s) =>
      s
        ? {
            ...s,
            blocks: s.blocks.map((b) =>
              b.id !== blockId
                ? b
                : { ...b, sets: b.sets.map((x) => (x.id === setId ? { ...x, [field]: value, completed: false, esPr: false, aviso: null } : x)) }
            ),
          }
        : s
    );

  const toggleSet: TrainingContextValue["toggleSet"] = (blockId, setId) => {
    if (!session) return;
    const bloque = session.blocks.find((b) => b.id === blockId);
    if (!bloque || bloque.cardio) return; // el cardio se termina con cardioTerminar

    // Todo se calcula fuera de setState para que la celebración se dispare una sola vez
    const prevBest = best1RmOf(bloque.exerciseId);
    const hallazgo: { pr: PrEvent | null } = { pr: null };

    const blocks = session.blocks.map((b) => {
      if (b.id !== blockId) return b;
      return {
        ...b,
        sets: b.sets.map((x) => {
          if (x.id !== setId) return x;
          if (x.completed) return { ...x, completed: false, esPr: false, aviso: null };
          const est = x.pesoKg > 0 && x.reps > 0 ? calculate1RM(x.pesoKg, x.reps).principal1RM : 0;
          // Mejor marca ya lograda HOY en este ejercicio (otras series): para no celebrar la misma marca dos veces
          const mejorHoy = b.sets
            .filter((o) => o.id !== x.id && o.completed && o.pesoKg > 0 && o.reps > 0)
            .reduce((m, o) => Math.max(m, calculate1RM(o.pesoKg, o.reps).principal1RM), 0);
          // Solo hay récord si ya existe un historial contra el cual comparar
          const esPr = prevBest > 0 && est > Math.max(prevBest, mejorHoy);
          // Antitrampas: solo si SUBES de golpe más del 18 % sobre tu mejor marca
          const salto = prevBest > 0 ? (est - prevBest) / prevBest : 0;
          const aviso =
            salto > 0.18
              ? `Subiste ${Math.round(salto * 100)} % de golpe sobre tu mejor marca. Es posible, pero tu Crew podrá validarlo.`
              : null;
          if (esPr) {
            hallazgo.pr = {
              id: Date.now(),
              ejercicioId: b.exerciseId,
              ejercicio: exerciseById(b.exerciseId)?.nombre ?? "Ejercicio",
              oneRm: est,
              pesoKg: x.pesoKg,
              reps: x.reps,
              previo: prevBest,
            };
          }
          return { ...x, completed: true, esPr, aviso };
        }),
      };
    });

    setSession({ ...session, blocks });
    if (hallazgo.pr) {
      setPrEvent(hallazgo.pr);
      try {
        navigator.vibrate?.([40, 70, 40, 70, 160]);
      } catch {
        /* sin vibración */
      }
    }
  };

  const applyLoad: TrainingContextValue["applyLoad"] = (blockId, pesoKg, reps) =>
    setSession((s) =>
      s
        ? {
            ...s,
            blocks: s.blocks.map((b) =>
              b.id !== blockId
                ? b
                : {
                    ...b,
                    sets: b.sets.map((x) => (x.completed ? x : { ...x, pesoKg, reps, esPr: false, aviso: null })),
                  }
            ),
          }
        : s
    );

  const clearPrEvent = () => setPrEvent(null);

  /** Cambia un bloque de cardio con la función dada. */
  const editarCardio = (blockId: string, fn: (b: Block, c: CardioState) => Block) =>
    setSession((s) =>
      s
        ? { ...s, blocks: s.blocks.map((b) => (b.id === blockId && b.cardio && !b.sets[0]?.completed ? fn(b, b.cardio) : b)) }
        : s
    );

  const cardioToggle = (blockId: string) =>
    editarCardio(blockId, (b, c) => {
      const t = Date.now();
      return {
        ...b,
        cardio: c.inicio
          ? { ...c, acumSeg: cardioSeg(c, t), inicio: null }
          : { ...c, inicio: t },
      };
    });

  const cardioMeta = (blockId: string, minutos: number) =>
    editarCardio(blockId, (b, c) => ({
      ...b,
      cardio: { ...c, metaSeg: Math.max(60, Math.min(600, Math.round(minutos))) * 60 },
    }));

  /** Termina el cardio (o lo reabre si ya estaba terminado). */
  const cardioTerminar = (blockId: string) =>
    setSession((s) => {
      if (!s) return s;
      return {
        ...s,
        blocks: s.blocks.map((b) => {
          if (b.id !== blockId || !b.cardio) return b;
          const set0 = b.sets[0];
          if (set0?.completed) {
            return { ...b, sets: [{ ...set0, completed: false, reps: 0 }] };
          }
          const total = cardioSeg(b.cardio, Date.now());
          return {
            ...b,
            cardio: { ...b.cardio, acumSeg: total, inicio: null },
            // reps guarda los minutos hechos (mínimo 1) para el resumen
            sets: [{ ...set0, completed: true, reps: Math.max(1, Math.round(total / 60)) }],
          };
        }),
      };
    });

  const finishSession = (): SessionSummary | null => {
    if (!session) return null;
    const hoy = todayIso();
    const nuevoHist: Record<string, HistoryEntry[]> = { ...history };
    const prs: SessionSummary["prs"] = [];
    let seriesHechas = 0;
    let ejercicios = 0;
    let cardioMin = 0;

    for (const b of session.blocks) {
      if (b.cardio) {
        // Cardio: solo cuenta si lo terminaste; suma sus minutos y no entra al historial de fuerza
        if (b.sets[0]?.completed) {
          cardioMin += Math.max(1, Math.round(b.cardio.acumSeg / 60));
          ejercicios += 1;
        }
        continue;
      }
      const hechas = b.sets.filter((s) => s.completed && s.pesoKg > 0 && s.reps > 0);
      seriesHechas += b.sets.filter((s) => s.completed).length;
      if (!hechas.length) continue;
      ejercicios += 1;
      // La mejor serie del ejercicio (por 1RM estimado) pasa al historial
      const mejor = hechas
        .map((s) => ({ s, oneRm: calculate1RM(s.pesoKg, s.reps).principal1RM }))
        .sort((a, c) => c.oneRm - a.oneRm)[0];
      const nombre = exerciseById(b.exerciseId)?.nombre ?? "Ejercicio";
      if (hechas.some((s) => s.esPr)) {
        prs.push({
          ejercicio: nombre,
          oneRm: mejor.oneRm,
          pesoKg: mejor.s.pesoKg,
          reps: mejor.s.reps,
          previo: (history[b.exerciseId] ?? []).reduce((m, e) => Math.max(m, e.oneRm), 0),
        });
      }
      nuevoHist[b.exerciseId] = [
        ...(nuevoHist[b.exerciseId] ?? []),
        { fecha: hoy, pesoKg: mejor.s.pesoKg, reps: mejor.s.reps, oneRm: mejor.oneRm, series: hechas.length },
      ].slice(-60);
    }

    const duracionMin = Math.max(1, Math.round((Date.now() - session.startedAt) / 60000));
    const tonelaje = session.blocks.reduce(
      (t, b) => t + (b.cardio ? 0 : b.sets.filter((s) => s.completed).reduce((a, s) => a + s.pesoKg * s.reps, 0)),
      0
    );

    setHistory(nuevoHist);
    completeWorkoutSession({
      nombreRutina: session.nombre,
      duracionMin,
      tonelajeKg: Math.round(tonelaje),
      nuevosPrs: prs.length,
      ejercicioDestacado: prs[0]?.ejercicio,
      nuevo1RmKg: prs[0]?.oneRm,
    });

    const summary: SessionSummary = { nombre: session.nombre, duracionMin, seriesHechas, ejercicios, prs, cardioMin };
    setSession(null);
    setRest({ endsAt: null, total: restPref, doneAt: null });
    return summary;
  };

  const setRestPref = (s: number) => setRestPrefState(s);
  const startRest = (seconds?: number) => {
    const total = seconds ?? restPref;
    setRest({ endsAt: Date.now() + total * 1000, total, doneAt: null });
  };
  const addRest = (seconds: number) =>
    setRest((r) => (r.endsAt ? { ...r, endsAt: r.endsAt + seconds * 1000, total: r.total + seconds } : r));
  const stopRest = () => setRest((r) => ({ ...r, endsAt: null, doneAt: null }));

  const value = useMemo(
    () => ({
      hydrated,
      routines,
      saveRoutine,
      deleteRoutine,
      customExercises,
      allExercises: [...customExercises, ...EXERCISES_LIBRARY],
      addCustomExercise,
      deleteCustomExercise,
      cardioToggle,
      cardioMeta,
      cardioTerminar,
      history,
      lastOf,
      best1RmOf,
      session,
      startSession,
      discardSession,
      finishSession,
      setBlocks,
      setCurrentBlock,
      addExercise,
      removeBlock,
      addSet,
      updateSet,
      toggleSet,
      applyLoad,
      prEvent,
      clearPrEvent,
      rest,
      restPref,
      setRestPref,
      startRest,
      addRest,
      stopRest,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hydrated, routines, history, session, rest, restPref, lastOf, best1RmOf, prEvent, customExercises]
  );

  return <TrainingContext.Provider value={value}>{children}</TrainingContext.Provider>;
}

export function useTraining() {
  const ctx = useContext(TrainingContext);
  if (!ctx) throw new Error("useTraining debe usarse dentro de TrainingProvider");
  return ctx;
}

/** Hora actual refrescada cada `ms` (para cronómetros). */
export function useNow(ms = 1000, active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, active]);
  return now;
}
