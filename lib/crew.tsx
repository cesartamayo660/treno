"use client";

/**
 * CrewProvider: amigos reales en Supabase.
 *  - Cada cuenta tiene un código de amigo de 6 caracteres (tabla `perfiles`).
 *  - Solicitudes: se envían con el código y el otro las acepta o rechaza (`amistades`).
 *  - Tu fila del ranking (puntos, rachas, objetivo) se publica para tus amigos; el peso solo
 *    si activaste "Mostrar mis kilos".
 *  - Actividad del Crew: tus check-ins y récords se publican; tus amigos reaccionan, comentan
 *    y validan el gesto (`actividad`, `reacciones`, `comentarios`).
 * Sin cuenta o sin internet, el Crew muestra solo lo tuyo y publica cuando vuelve la conexión.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCloud } from "@/lib/cloud";
import { FeedItem, useTreno } from "@/lib/store";
import type { CrewMemberRankingRow } from "@/lib/demoData";
import { esAvatarMarca } from "@/components/AvatarMarca";

/** Emoji reservado para "validar el gesto" de un check-in (no se muestra como reacción). */
export const VALIDAR = "✅";
const CADA_MS = 30000;

export interface Amigo {
  relId: string;
  userId: string;
  nombre: string;
  fila: CrewMemberRankingRow;
}

export interface Solicitud {
  id: string;
  userId: string;
  nombre: string;
  creado: string;
}

export type ResultadoSolicitud =
  | "enviada"
  | "aceptada"
  | "ya_amigos"
  | "ya_enviada"
  | "no_existe"
  | "eres_tu"
  | "limite"
  | "error";

interface CrewCtx {
  /** Hay cuenta: el Crew real está disponible. */
  activo: boolean;
  cargando: boolean;
  miCodigo: string | null;
  amigos: Amigo[];
  recibidas: Solicitud[];
  enviadas: Solicitud[];
  /** Tú + tus amigos (para rankings). */
  ranking: CrewMemberRankingRow[];
  /** Actividad tuya y de tus amigos, lo más reciente primero. */
  actividad: FeedItem[];
  refrescar: () => Promise<void>;
  buscarCodigo: (codigo: string) => Promise<{ nombre: string } | null>;
  enviarSolicitud: (codigo: string) => Promise<{ resultado: ResultadoSolicitud; nombre?: string }>;
  responder: (id: string, aceptar: boolean) => Promise<void>;
  /** Cancelar una solicitud enviada o eliminar a un amigo. */
  quitar: (relId: string) => Promise<void>;
  reaccionar: (eventoId: string, emoji: string) => Promise<void>;
  comentar: (eventoId: string, texto: string) => Promise<void>;
  validar: (eventoId: string) => Promise<void>;
}

const Ctx = createContext<CrewCtx | null>(null);

export const limpiarCodigo = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

/** "Ahora mismo", "Hace 5 min", "Ayer"… */
export function haceTiempo(iso?: string): string {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "Ahora mismo";
  if (s < 3600) return `Hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `Hace ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d === 1 ? "Ayer" : `Hace ${d} días`;
}

/** Lo que tus amigos ven de ti: sin peso ni estatura salvo que lo compartas. */
function filaPublica(f: CrewMemberRankingRow) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { userId, codigoDemo, avatar, nombre, ...resto } = f;
  // Solo se comparte un avatar de la marca (nunca una URL cualquiera)
  const base = esAvatarMarca(avatar) ? { ...resto, avatar } : resto;
  return f.comparteKilos ? base : { ...base, pesoKg: 0, estaturaCm: 0 };
}

/** El avatar de un amigo solo se acepta si es de la marca: evita imágenes externas inyectadas. */
const avatarSeguro = (a: unknown): string => (typeof a === "string" && esAvatarMarca(a) ? a : "");

function filaDeAmigo(userId: string, nombre: string, stats: Partial<CrewMemberRankingRow>): CrewMemberRankingRow {
  return {
    objetivo: "recomposicion",
    etiquetaObjetivo: "",
    estaturaCm: 0,
    pesoKg: 0,
    comparteKilos: false,
    trenoScore: 0,
    asistenciaPts: 0,
    asistenciaPct: 0,
    fuerzaPts: 0,
    dotsTotalTresBasicos: 0,
    subidaCargaSemanalPct: 0,
    metaPts: 0,
    progresoMetaTemporadaPct: 0,
    volumenPts: 0,
    registroPts: 0,
    rachaDias: 0,
    rachaSemanas: 0,
    historialSemanalScores: [],
    ...stats,
    userId,
    nombre,
    handle: "",
    avatar: avatarSeguro(stats.avatar),
    codigoDemo: "amigo",
  };
}

interface FilaActividad {
  id: string;
  user_id: string;
  tipo: FeedItem["tipo"];
  titulo: string;
  subtitulo: string;
  gesto: string | null;
  creado: string;
}

export function CrewProvider({ children }: { children: React.ReactNode }) {
  const { userId, configurado } = useCloud();
  const { onboarded, miFila, currentUser, feed, marcarPublicados } = useTreno();
  const activo = configurado && !!userId && !!supabase;

  const [cargando, setCargando] = useState(false);
  const [miCodigo, setMiCodigo] = useState<string | null>(null);
  const [amigos, setAmigos] = useState<Amigo[]>([]);
  const [recibidas, setRecibidas] = useState<Solicitud[]>([]);
  const [enviadas, setEnviadas] = useState<Solicitud[]>([]);
  const [remota, setRemota] = useState<FeedItem[]>([]);

  const fotos = useRef<Map<string, string>>(new Map());
  const publicando = useRef(false);
  const ultimoPerfil = useRef<string>("");
  const refrescando = useRef(false);

  // ---------- Perfil público: crear al entrar y mantener al día ----------
  const publicarPerfil = useCallback(async () => {
    if (!supabase || !userId || !onboarded) return;
    const datos = { user_id: userId, nombre: miFila.nombre.slice(0, 60) || "Atleta", stats: filaPublica(miFila) };
    const firma = JSON.stringify(datos);
    if (firma === ultimoPerfil.current) return;
    const { error } = await supabase.from("perfiles").upsert(datos, { onConflict: "user_id" });
    if (!error) ultimoPerfil.current = firma;
  }, [userId, onboarded, miFila]);

  useEffect(() => {
    if (!activo || !onboarded) return;
    const t = window.setTimeout(() => void publicarPerfil(), 1500);
    return () => window.clearTimeout(t);
  }, [activo, onboarded, publicarPerfil]);

  // ---------- Leer todo lo del Crew ----------
  const refrescar = useCallback(async () => {
    if (!supabase || !userId || refrescando.current) return;
    refrescando.current = true;
    setCargando(true);
    try {
      // Mi código (el perfil se crea con la primera publicación)
      if (!miCodigo) {
        await publicarPerfil();
        const { data: yo } = await supabase.from("perfiles").select("codigo").eq("user_id", userId).maybeSingle();
        if (yo?.codigo) setMiCodigo(yo.codigo as string);
      }

      const { data: rel } = await supabase.from("amistades").select("id, de, para, estado, creado");
      const relaciones = (rel ?? []) as { id: string; de: string; para: string; estado: string; creado: string }[];
      const otros = Array.from(new Set(relaciones.map((r) => (r.de === userId ? r.para : r.de))));

      const nombres = new Map<string, string>();
      const stats = new Map<string, Partial<CrewMemberRankingRow>>();
      if (otros.length) {
        const { data: perfs } = await supabase.from("perfiles").select("user_id, nombre, stats").in("user_id", otros);
        for (const p of perfs ?? []) {
          nombres.set(p.user_id as string, p.nombre as string);
          stats.set(p.user_id as string, (p.stats ?? {}) as Partial<CrewMemberRankingRow>);
        }
      }
      const nombreDe = (id: string) => (id === userId ? miFila.nombre : nombres.get(id) ?? "Alguien");

      setAmigos(
        relaciones
          .filter((r) => r.estado === "aceptada")
          .map((r) => {
            const id = r.de === userId ? r.para : r.de;
            return { relId: r.id, userId: id, nombre: nombreDe(id), fila: filaDeAmigo(id, nombreDe(id), stats.get(id) ?? {}) };
          })
      );
      setRecibidas(
        relaciones
          .filter((r) => r.estado === "pendiente" && r.para === userId)
          .map((r) => ({ id: r.id, userId: r.de, nombre: nombreDe(r.de), creado: r.creado }))
      );
      setEnviadas(
        relaciones
          .filter((r) => r.estado === "pendiente" && r.de === userId)
          .map((r) => ({ id: r.id, userId: r.para, nombre: nombreDe(r.para), creado: r.creado }))
      );

      // Actividad (sin fotos primero: pesan)
      const { data: acts } = await supabase
        .from("actividad")
        .select("id, user_id, tipo, titulo, subtitulo, gesto, creado")
        .order("creado", { ascending: false })
        .limit(30);
      const eventos = (acts ?? []) as FilaActividad[];
      const ids = eventos.map((e) => e.id);

      // Fotos de los check-ins más recientes que aún no tenemos
      const faltan = eventos
        .filter((e) => e.tipo === "checkin")
        .slice(0, 8)
        .map((e) => e.id)
        .filter((id) => !fotos.current.has(id));
      if (faltan.length) {
        const { data: fs } = await supabase.from("actividad").select("id, foto").in("id", faltan);
        for (const f of fs ?? []) fotos.current.set(f.id as string, (f.foto as string) ?? "");
      }

      const [reacs, coms] = ids.length
        ? await Promise.all([
            supabase.from("reacciones").select("evento_id, user_id, emoji").in("evento_id", ids),
            supabase.from("comentarios").select("id, evento_id, user_id, texto, creado").in("evento_id", ids).order("creado"),
          ])
        : [{ data: [] }, { data: [] }];

      const porEvento = new Map<string, { user_id: string; emoji: string }[]>();
      for (const r of (reacs.data ?? []) as { evento_id: string; user_id: string; emoji: string }[]) {
        porEvento.set(r.evento_id, [...(porEvento.get(r.evento_id) ?? []), r]);
      }
      const comPorEvento = new Map<string, { id: string; user_id: string; texto: string }[]>();
      for (const c of (coms.data ?? []) as { id: string; evento_id: string; user_id: string; texto: string }[]) {
        comPorEvento.set(c.evento_id, [...(comPorEvento.get(c.evento_id) ?? []), c]);
      }

      setRemota(
        eventos.map((e) => {
          const rs = porEvento.get(e.id) ?? [];
          const conteo = new Map<string, { count: number; mia: boolean }>();
          for (const r of rs) {
            if (r.emoji === VALIDAR) continue;
            const c = conteo.get(r.emoji) ?? { count: 0, mia: false };
            conteo.set(r.emoji, { count: c.count + 1, mia: c.mia || r.user_id === userId });
          }
          const validaciones = rs.filter((r) => r.emoji === VALIDAR);
          return {
            id: e.id,
            userId: e.user_id,
            autor: nombreDe(e.user_id),
            avatar: e.user_id === userId ? currentUser.avatar : avatarSeguro(stats.get(e.user_id)?.avatar),
            tipo: e.tipo,
            titulo: e.titulo,
            subtitulo: e.subtitulo,
            haceTiempo: haceTiempo(e.creado),
            creado: e.creado,
            gesto: e.gesto ?? undefined,
            foto: fotos.current.get(e.id) || undefined,
            validaciones: validaciones.length,
            validoPorMi: validaciones.some((r) => r.user_id === userId),
            reacciones: Array.from(conteo.entries()).map(([emoji, v]) => ({ emoji, count: v.count, reactedByMe: v.mia })),
            comentarios: (comPorEvento.get(e.id) ?? []).map((c) => ({
              id: c.id,
              autor: nombreDe(c.user_id),
              texto: c.texto,
              esMio: c.user_id === userId,
            })),
          } satisfies FeedItem;
        })
      );
    } catch (e) {
      console.warn("[TRENO] Crew:", e);
    } finally {
      refrescando.current = false;
      setCargando(false);
    }
  }, [userId, miCodigo, miFila.nombre, publicarPerfil]);

  // Al entrar, cada 30 s con la app visible y al volver a ella
  useEffect(() => {
    if (!activo || !onboarded) return;
    void refrescar();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void refrescar();
    }, CADA_MS);
    const alVolver = () => document.visibilityState === "visible" && void refrescar();
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("online", alVolver);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("online", alVolver);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, onboarded, userId]);

  // Al cerrar sesión, nada del Crew anterior queda en pantalla
  useEffect(() => {
    if (userId) return;
    setMiCodigo(null);
    setAmigos([]);
    setRecibidas([]);
    setEnviadas([]);
    setRemota([]);
    fotos.current.clear();
    ultimoPerfil.current = "";
  }, [userId]);

  // ---------- Publicar mis check-ins y récords ----------
  useEffect(() => {
    if (!activo || !supabase || publicando.current) return;
    const pendientes = feed.filter((ev) => ev.porPublicar && ev.userId === currentUser.id);
    if (!pendientes.length) return;
    publicando.current = true;
    (async () => {
      const hechos: string[] = [];
      for (const ev of pendientes) {
        const { error } = await supabase!.from("actividad").insert({
          tipo: ev.tipo,
          titulo: ev.titulo.slice(0, 140),
          subtitulo: ev.subtitulo.slice(0, 240),
          gesto: ev.gesto ?? null,
          foto: ev.foto && ev.foto.length < 400000 ? ev.foto : null,
        });
        if (error) break;
        hechos.push(ev.id);
      }
      marcarPublicados(hechos);
      publicando.current = false;
      if (hechos.length) void refrescar();
    })();
  }, [activo, feed, currentUser.id, marcarPublicados, refrescar]);

  // ---------- Acciones ----------
  const buscarCodigo = useCallback(async (codigo: string) => {
    if (!supabase) return null;
    const { data } = await supabase.rpc("buscar_por_codigo", { p_codigo: limpiarCodigo(codigo) });
    const fila = Array.isArray(data) ? data[0] : null;
    return fila ? { nombre: fila.nombre as string } : null;
  }, []);

  const enviarSolicitud = useCallback(
    async (codigo: string) => {
      if (!supabase) return { resultado: "error" as const };
      const { data, error } = await supabase.rpc("enviar_solicitud", { p_codigo: limpiarCodigo(codigo) });
      if (error || !data) return { resultado: "error" as const };
      const r = data as { resultado: ResultadoSolicitud; nombre?: string };
      void refrescar();
      return r;
    },
    [refrescar]
  );

  const responder = useCallback(
    async (id: string, aceptar: boolean) => {
      if (!supabase) return;
      setRecibidas((prev) => prev.filter((s) => s.id !== id));
      await supabase.rpc("responder_solicitud", { p_id: id, p_aceptar: aceptar });
      void refrescar();
    },
    [refrescar]
  );

  const quitar = useCallback(
    async (relId: string) => {
      if (!supabase) return;
      setEnviadas((prev) => prev.filter((s) => s.id !== relId));
      setAmigos((prev) => prev.filter((a) => a.relId !== relId));
      await supabase.from("amistades").delete().eq("id", relId);
      void refrescar();
    },
    [refrescar]
  );

  const reaccionar = useCallback(
    async (eventoId: string, emoji: string) => {
      if (!supabase || !userId) return;
      const ev = remota.find((e) => e.id === eventoId);
      const ya = ev?.reacciones.find((r) => r.emoji === emoji)?.reactedByMe ?? false;
      // Respuesta inmediata en pantalla
      setRemota((prev) =>
        prev.map((e) => {
          if (e.id !== eventoId) return e;
          const existe = e.reacciones.find((r) => r.emoji === emoji);
          const reacciones = existe
            ? e.reacciones
                .map((r) => (r.emoji === emoji ? { ...r, count: r.count + (ya ? -1 : 1), reactedByMe: !ya } : r))
                .filter((r) => r.count > 0)
            : [...e.reacciones, { emoji, count: 1, reactedByMe: true }];
          return { ...e, reacciones };
        })
      );
      if (ya) await supabase.from("reacciones").delete().match({ evento_id: eventoId, user_id: userId, emoji });
      else await supabase.from("reacciones").insert({ evento_id: eventoId, emoji });
    },
    [userId, remota]
  );

  const comentar = useCallback(
    async (eventoId: string, texto: string) => {
      if (!supabase) return;
      const limpio = texto.trim().slice(0, 140);
      if (!limpio) return;
      setRemota((prev) =>
        prev.map((e) =>
          e.id === eventoId
            ? { ...e, comentarios: [...(e.comentarios ?? []), { id: `tmp-${Date.now()}`, autor: miFila.nombre, texto: limpio, esMio: true }] }
            : e
        )
      );
      await supabase.from("comentarios").insert({ evento_id: eventoId, texto: limpio });
      void refrescar();
    },
    [miFila.nombre, refrescar]
  );

  const validar = useCallback(
    async (eventoId: string) => {
      if (!supabase) return;
      // Nadie valida su propio check-in: lo valida otra persona (la base de datos también lo impide)
      const ev = remota.find((e) => e.id === eventoId);
      if (!ev || ev.userId === userId) return;
      setRemota((prev) =>
        prev.map((e) => (e.id === eventoId && !e.validoPorMi ? { ...e, validoPorMi: true, validaciones: (e.validaciones ?? 0) + 1 } : e))
      );
      await supabase.from("reacciones").insert({ evento_id: eventoId, emoji: VALIDAR });
    },
    [remota, userId]
  );

  // Lo mío que aún no se publicó (sin internet o sin cuenta) también se ve
  const actividad = useMemo(() => {
    const locales = feed.filter((ev) => (activo ? ev.porPublicar : true)).map((ev) => ({ ...ev, haceTiempo: ev.creado ? haceTiempo(ev.creado) : ev.haceTiempo }));
    return [...locales, ...remota];
  }, [feed, remota, activo]);

  const ranking = useMemo(() => [miFila, ...amigos.map((a) => a.fila)], [miFila, amigos]);

  const valor = useMemo<CrewCtx>(
    () => ({
      activo,
      cargando,
      miCodigo,
      amigos,
      recibidas,
      enviadas,
      ranking,
      actividad,
      refrescar,
      buscarCodigo,
      enviarSolicitud,
      responder,
      quitar,
      reaccionar,
      comentar,
      validar,
    }),
    [activo, cargando, miCodigo, amigos, recibidas, enviadas, ranking, actividad, refrescar, buscarCodigo, enviarSolicitud, responder, quitar, reaccionar, comentar, validar]
  );

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useCrew(): CrewCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCrew debe usarse dentro de CrewProvider");
  return c;
}
