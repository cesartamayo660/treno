"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  BodyProfileInput,
  calculateFullBodyReport,
  FullBodyReport,
} from "./bodyMetrics";
import { CrewMemberRankingRow, DemoUser } from "./demoData";
import {
  buildFreshUser,
  DEFAULT_PROFILE,
  GYMS_LIST,
  isoWeekday,
  recomputeScore,
  slugNombre,
  todayIso,
} from "./freshUser";

export type ThemeMode = "dark" | "light";

export interface ComentarioFeed {
  id: string;
  autor: string;
  avatar?: string;
  texto: string;
  esMio?: boolean;
  /** true cuando lo escribe un amigo de ejemplo (el Crew real llega con el backend). */
  simulado?: boolean;
}

export interface FeedItem {
  id: string;
  userId: string;
  autor: string;
  avatar: string;
  tipo: "checkin" | "pr" | "racha" | "logro" | "reto";
  titulo: string;
  subtitulo: string;
  haceTiempo: string;
  validadoPor?: string;
  sospechaOutlier?: boolean;
  /** Foto del check-in (JPEG reducido) y gesto del día mostrado. */
  foto?: string;
  gesto?: string;
  /** Validaciones del Crew sobre el gesto de la foto. */
  validaciones?: number;
  validoPorMi?: boolean;
  reacciones: { emoji: string; count: number; reactedByMe: boolean }[];
  comentarios?: ComentarioFeed[];
  /** Evento propio pendiente de publicar en el Crew real. */
  porPublicar?: boolean;
  /** Fecha ISO de creación (para ordenar y decir "hace X"). */
  creado?: string;
}

/** Reacciones disponibles en el selector del Crew. */
export const EMOJIS_CREW = ["🔥", "💪", "👏", "🦍", "⚡", "👑"];

interface TrenoContextValue {
  /** true cuando ya se leyó el almacenamiento local (evita parpadeos). */
  hydrated: boolean;
  /** true cuando el usuario terminó el onboarding. */
  onboarded: boolean;
  currentUser: DemoUser;
  customProfile: BodyProfileInput;
  customReport: FullBodyReport;
  updateCustomProfile: (partial: Partial<BodyProfileInput>) => void;
  completeOnboarding: (params: {
    nombre: string;
    diasPactados: number[];
    sedeGym: string;
  }) => void;
  /** Corrige los datos del alta (nombre, sede, días, medidas y objetivo). */
  editarDatos: (d: {
    nombre: string;
    sedeGym: string;
    diasPactados: number[];
    perfil: BodyProfileInput;
  }) => void;
  /** Elige el avatar ("" = iniciales, "treno:<id>" = avatar de la marca). */
  setAvatar: (avatar: string) => void;
  resetApp: () => void;
  doCheckInToday: (foto: string, gesto: { id: string; nombre: string }) => void;
  registerNewWeight: (pesoKg: number, cinturaCm?: number) => void;
  completeWorkoutSession: (params: {
    nombreRutina: string;
    duracionMin: number;
    tonelajeKg: number;
    nuevosPrs: number;
    ejercicioDestacado?: string;
    nuevo1RmKg?: number;
  }) => void;
  /** Tu fila en el ranking del Crew (se publica para tus amigos). */
  miFila: CrewMemberRankingRow;
  /** Tu propia actividad (check-ins y récords), con lo pendiente de publicar. */
  feed: FeedItem[];
  marcarPublicados: (ids: string[]) => void;
  themeMode: ThemeMode;
  setThemeMode: (m: ThemeMode) => void;
  toggleShareWeightPrivacy: () => void;
}

const STORAGE_KEY = "treno:v2";

const TrenoContext = createContext<TrenoContextValue | null>(null);

function placeholderUser(): DemoUser {
  return buildFreshUser(DEFAULT_PROFILE, {
    nombre: "Atleta",
    diasPactados: [1, 3, 5],
    sedeGym: GYMS_LIST[0],
  });
}

/** Fila del usuario dentro del ranking del Crew, a partir de su estado real. */
function myRow(u: DemoUser): CrewMemberRankingRow {
  const s = u.scoreSemanaActual;
  return {
    userId: u.id,
    codigoDemo: "usuario_a",
    nombre: u.nombre,
    handle: u.handle,
    avatar: u.avatar,
    objetivo: u.perfilActual.objetivo,
    etiquetaObjetivo: u.reporteActual.meta.etiquetaObjetivo,
    estaturaCm: u.perfilActual.estaturaCm,
    pesoKg: u.perfilActual.pesoKg,
    comparteKilos: u.comparteKilos,
    trenoScore: s.total,
    asistenciaPts: s.pilares.asistencia.puntos,
    asistenciaPct: s.pilares.asistencia.porcentajeCumplido,
    fuerzaPts: s.pilares.fuerza.puntos,
    dotsTotalTresBasicos: 0,
    subidaCargaSemanalPct: 0,
    metaPts: s.pilares.meta.puntos,
    progresoMetaTemporadaPct: 0,
    volumenPts: s.pilares.volumen.puntos,
    registroPts: s.pilares.registro.puntos,
    rachaDias: u.rachaDias,
    rachaSemanas: u.rachaSemanasPerfectas,
    historialSemanalScores: [s.total],
  };
}

interface Persisted {
  onboarded: boolean;
  user: DemoUser;
  customProfile: BodyProfileInput;
  feed: FeedItem[];
  themeMode: ThemeMode;
  fechaCheckIn?: string;
}

export function TrenoProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [onboarded, setOnboarded] = useState(false);
  const [user, setUser] = useState<DemoUser>(placeholderUser);
  const [customProfile, setCustomProfile] =
    useState<BodyProfileInput>(DEFAULT_PROFILE);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [themeMode, setThemeModeState] = useState<ThemeMode>("dark");

  // Hidratación desde localStorage (una sola vez, en el cliente)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw) as Persisted;
        if (p.user) {
          const hoy = todayIso();
          // Si cambió el día, el check-in de hoy vuelve a estar disponible
          const u =
            p.fechaCheckIn === hoy ? p.user : { ...p.user, checkedInHoy: false };
          setUser(u);
          setOnboarded(!!p.onboarded);
          if (p.customProfile) setCustomProfile(p.customProfile);
          // Solo tu actividad: se descartan los eventos de los amigos de ejemplo de versiones anteriores
          if (p.feed)
            setFeed(
              p.feed
                .filter((ev) => ev.userId === p.user.id)
                .map((ev) => ({ ...ev, comentarios: (ev.comentarios ?? []).filter((c) => !c.simulado) }))
            );
          if (p.themeMode) setThemeModeState(p.themeMode);
        }
      } else if (window.matchMedia?.("(prefers-color-scheme: light)").matches) {
        setThemeModeState("light");
      }
    } catch {
      /* almacenamiento no disponible: se trabaja en memoria */
    }
    setHydrated(true);
  }, []);

  // Tema aplicado al documento
  useEffect(() => {
    if (!hydrated) return; // el script de arranque ya puso el tema correcto
    document.documentElement.setAttribute("data-theme", themeMode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta)
      meta.setAttribute("content", themeMode === "light" ? "#f4f5f0" : "#0a0c0b");
  }, [themeMode, hydrated]);

  // Persistencia
  useEffect(() => {
    if (!hydrated) return;
    try {
      const data: Persisted = {
        onboarded,
        user,
        customProfile,
        feed,
        themeMode,
        fechaCheckIn: user.checkedInHoy ? todayIso() : undefined,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* sin espacio o bloqueado */
    }
  }, [hydrated, onboarded, user, customProfile, feed, themeMode]);

  const customReport = useMemo(
    () => calculateFullBodyReport(customProfile, todayIso()),
    [customProfile]
  );

  const setThemeMode = useCallback((m: ThemeMode) => setThemeModeState(m), []);

  const updateCustomProfile = (partial: Partial<BodyProfileInput>) => {
    setCustomProfile((prev) => ({ ...prev, ...partial }));
  };

  const completeOnboarding = (params: {
    nombre: string;
    diasPactados: number[];
    sedeGym: string;
  }) => {
    const fresh = buildFreshUser(customProfile, params);
    setUser(fresh);
    setFeed([]);
    setOnboarded(true);
  };

  const editarDatos: TrenoContextValue["editarDatos"] = ({ nombre, sedeGym, diasPactados, perfil }) => {
    const limpio = nombre.trim() || user.nombre;
    const hoy = todayIso();
    const { pesoKg, cinturaCm, ...resto } = perfil;
    // Datos fijos (estatura, edad, objetivo…) se corrigen también en el punto de partida;
    // peso y cintura cuentan como un pesaje de hoy para no falsear tu progreso.
    const inicial: BodyProfileInput = { ...user.perfilInicial, ...resto };
    const actual: BodyProfileInput = { ...user.perfilActual, ...resto, pesoKg, cinturaCm };
    const fecha = user.reporteInicial.meta.fechaInicio || hoy;
    const next: DemoUser = {
      ...user,
      nombre: limpio,
      handle: `@${slugNombre(limpio) || "atleta"}`,
      sedeGym,
      diasPactadosSemana: diasPactados.length ? [...diasPactados].sort() : user.diasPactadosSemana,
      perfilInicial: inicial,
      perfilActual: actual,
      reporteInicial: calculateFullBodyReport(inicial, fecha),
      reporteActual: calculateFullBodyReport(actual, fecha),
    };
    if (pesoKg !== user.perfilActual.pesoKg || cinturaCm !== user.perfilActual.cinturaCm) {
      const sinHoy = user.pesajesUltimos14Dias.filter((p) => p.fecha !== hoy);
      const previo =
        user.pesajesHistoricos ?? user.pesajesUltimos14Dias.map((p) => ({ fecha: p.fecha, pesoKg: p.pesoKg }));
      next.pesajesHistoricos = [...previo.filter((p) => p.fecha !== hoy), { fecha: hoy, pesoKg }].slice(-90);
      next.pesajesUltimos14Dias = [...sinHoy, { fecha: hoy, pesoKg, cinturaCm }].slice(-14);
    }
    next.scoreSemanaActual = recomputeScore(next);
    setUser(next);
    setCustomProfile(actual);
  };

  const setAvatar = (avatar: string) => setUser((u) => ({ ...u, avatar }));

  const resetApp = () => {
    // Borra TODO lo que guarda la app (perfil, entrenamientos, fotos, Crews e insignias)
    try {
      [
        STORAGE_KEY,
        "treno:training:v1",
        "treno:photos",
        "treno:crews",
        "treno:badges:v1",
        "treno:creature:v1",
        "treno:notif",
        "treno:sync:v1",
      ].forEach((k) =>
        window.localStorage.removeItem(k)
      );
    } catch {
      /* noop */
    }
    const p = placeholderUser();
    setUser(p);
    setCustomProfile(DEFAULT_PROFILE);
    setFeed([]);
    setOnboarded(false);
    // Recarga para que el entrenamiento y las insignias en memoria también arranquen de cero
    setTimeout(() => window.location.reload(), 50);
  };

  const doCheckInToday = (foto: string, gesto: { id: string; nombre: string }) => {
    if (user.checkedInHoy) return;
    const hoy = isoWeekday();
    const cumplidos = user.diasCumplidosEstaSemana.includes(hoy)
      ? user.diasCumplidosEstaSemana
      : [...user.diasCumplidosEstaSemana, hoy];
    const next: DemoUser = {
      ...user,
      checkedInHoy: true,
      rachaDias: user.rachaDias + 1,
      diasCumplidosEstaSemana: cumplidos,
      estadisticasVitalicias: {
        ...user.estadisticasVitalicias,
        diasGym: user.estadisticasVitalicias.diasGym + 1,
      },
    };
    next.scoreSemanaActual = recomputeScore(next);
    setUser(next);

    const dias = next.rachaDias === 1 ? "día" : "días";
    const eventId = `ev-checkin-${Date.now()}`;
    setFeed((prev) => [
      {
        id: eventId,
        userId: user.id,
        autor: user.nombre,
        avatar: user.avatar,
        tipo: "checkin",
        titulo: `Check-in en ${user.sedeGym}`,
        subtitulo: `Racha de ${next.rachaDias} ${dias} · Gesto del día: ${gesto.nombre}`,
        haceTiempo: "Ahora mismo",
        foto,
        gesto: gesto.nombre,
        validaciones: 0,
        reacciones: [],
        porPublicar: true,
        creado: new Date().toISOString(),
      },
      // Para no llenar el almacenamiento, solo las 3 fotos más recientes se conservan
      ...prev.map((ev, i) => (ev.foto && i >= 2 ? { ...ev, foto: undefined } : ev)),
    ]);
  };

  const registerNewWeight = (pesoKg: number, cinturaCm?: number) => {
    const perfil: BodyProfileInput = {
      ...user.perfilActual,
      pesoKg,
      cinturaCm: cinturaCm ?? user.perfilActual.cinturaCm,
    };
    const hoy = todayIso();
    const sinHoy = user.pesajesUltimos14Dias.filter((p) => p.fecha !== hoy);
    const historicoPrevio =
      user.pesajesHistoricos ?? user.pesajesUltimos14Dias.map((p) => ({ fecha: p.fecha, pesoKg: p.pesoKg }));
    const next: DemoUser = {
      ...user,
      pesajesHistoricos: [...historicoPrevio.filter((p) => p.fecha !== hoy), { fecha: hoy, pesoKg }].slice(-90),
      perfilActual: perfil,
      reporteActual: calculateFullBodyReport(
        perfil,
        user.reporteInicial.meta.fechaInicio || hoy
      ),
      pesajesUltimos14Dias: [
        ...sinHoy,
        { fecha: hoy, pesoKg, cinturaCm: perfil.cinturaCm },
      ].slice(-14),
    };
    next.scoreSemanaActual = recomputeScore(next);
    setUser(next);
  };

  const completeWorkoutSession = (params: {
    nombreRutina: string;
    duracionMin: number;
    tonelajeKg: number;
    nuevosPrs: number;
    ejercicioDestacado?: string;
    nuevo1RmKg?: number;
  }) => {
    const next: DemoUser = {
      ...user,
      tonelajeSemanaKg: (user.tonelajeSemanaKg ?? 0) + params.tonelajeKg,
      entrenamientosSemana: (user.entrenamientosSemana ?? 0) + 1,
      estadisticasVitalicias: {
        entrenamientos: user.estadisticasVitalicias.entrenamientos + 1,
        tonelajeTotalKg:
          user.estadisticasVitalicias.tonelajeTotalKg + params.tonelajeKg,
        diasGym: user.estadisticasVitalicias.diasGym,
        prsLogrados: user.estadisticasVitalicias.prsLogrados + params.nuevosPrs,
      },
    };
    next.scoreSemanaActual = recomputeScore(next);
    setUser(next);

    if (params.nuevosPrs > 0) {
      const eventId = `ev-pr-${Date.now()}`;
      setFeed((prev) => [
        {
          id: eventId,
          userId: user.id,
          autor: user.nombre,
          avatar: user.avatar,
          tipo: "pr",
          titulo: `¡Nuevo PR en ${params.ejercicioDestacado || params.nombreRutina}!`,
          subtitulo: `${params.tonelajeKg.toLocaleString("es-PE")} kg de tonelaje en ${params.duracionMin} min`,
          haceTiempo: "Ahora mismo",
          reacciones: [],
          porPublicar: true,
          creado: new Date().toISOString(),
        },
        ...prev,
      ]);
    }
  };

  const marcarPublicados = useCallback((ids: string[]) => {
    if (!ids.length) return;
    setFeed((prev) => prev.map((ev) => (ids.includes(ev.id) ? { ...ev, porPublicar: false } : ev)));
  }, []);

  const miFila = useMemo(() => myRow(user), [user]);

  const toggleShareWeightPrivacy = () => {
    const newVal = !user.comparteKilos;
    setUser((u) => ({ ...u, comparteKilos: newVal }));
  };

  return (
    <TrenoContext.Provider
      value={{
        hydrated,
        onboarded,
        currentUser: user,
        customProfile,
        customReport,
        updateCustomProfile,
        completeOnboarding,
        editarDatos,
        setAvatar,
        resetApp,
        doCheckInToday,
        registerNewWeight,
        completeWorkoutSession,
        miFila,
        feed,
        marcarPublicados,
        themeMode,
        setThemeMode,
        toggleShareWeightPrivacy,
      }}
    >
      {children}
    </TrenoContext.Provider>
  );
}

export function useTreno() {
  const ctx = useContext(TrenoContext);
  if (!ctx) throw new Error("useTreno debe usarse dentro de TrenoProvider");
  return ctx;
}
