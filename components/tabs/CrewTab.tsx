"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Clock, Copy, Flame, Hand, RefreshCw, Share2, Sparkles, Swords, Trash2, UserPlus, Users, X } from "lucide-react";
import { CrewMemberRankingRow } from "@/lib/demoData";
import { useTreno } from "@/lib/store";
import { limpiarCodigo, useCrew } from "@/lib/crew";
import { FeedActions } from "@/components/FeedActions";
import { Avatar, Eyebrow, Sheet, SheetHeader } from "@/components/ui";

type Ranking = "general" | "asistencia" | "fuerza" | "rachas";

const CHIPS: { id: Ranking; label: string }[] = [
  { id: "general", label: "General" },
  { id: "asistencia", label: "Asistencia" },
  { id: "fuerza", label: "Fuerza" },
  { id: "rachas", label: "Rachas" },
];

const URL_APP = "https://trenitos.vercel.app";
const esYo = (m: CrewMemberRankingRow) => m.codigoDemo === "usuario_a";
const primerNombre = (n: string) => n.split(" ")[0];

function metricOf(m: CrewMemberRankingRow, r: Ranking) {
  switch (r) {
    case "asistencia":
      return { v: m.asistenciaPct, label: `${m.asistenciaPct}%`, sub: `${m.asistenciaPts} pts de asistencia` };
    case "fuerza":
      return {
        v: m.fuerzaPts,
        label: `${m.fuerzaPts} pts`,
        sub: m.comparteKilos && m.pesoKg ? `Fuerza relativa · ${m.pesoKg} kg` : "Fuerza relativa a su peso",
      };
    case "rachas":
      return {
        v: m.rachaDias,
        label: `${m.rachaDias} ${m.rachaDias === 1 ? "día" : "días"}`,
        sub: `${m.rachaSemanas} semanas perfectas`,
      };
    default:
      return {
        v: m.trenoScore,
        label: `${m.trenoScore}`,
        sub: `${m.etiquetaObjetivo || "Su propio objetivo"}${m.comparteKilos && m.pesoKg ? ` · ${m.pesoKg} kg` : ""}`,
      };
  }
}

// ---------- Código: mostrar, copiar y compartir ----------

function useCopiar() {
  const [copiado, setCopiado] = useState(false);
  const copiar = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      /* portapapeles no disponible */
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1800);
  };
  return { copiado, copiar };
}

async function compartirCodigo(codigo: string) {
  const texto = `¡Entrena conmigo en TRENO! 💪 Agrégame con mi código ${codigo} en ${URL_APP}`;
  try {
    if (navigator.share) {
      await navigator.share({ title: "TRENO", text: texto });
      return;
    }
  } catch {
    return; // canceló el menú de compartir
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
}

function MiCodigo({ codigo, compacto = false }: { codigo: string | null; compacto?: boolean }) {
  const { copiado, copiar } = useCopiar();
  return (
    <div className={compacto ? "" : "rounded-2xl border border-white/10 bg-white/[0.04] p-4"}>
      {!compacto && <p className="text-xs font-medium text-white/50">Tu código de amigo</p>}
      <div className="mt-1 flex items-center justify-between gap-3">
        <span className="num text-[2rem] font-semibold tracking-[0.22em] text-accent">
          {codigo ?? <span className="inline-block h-8 w-36 animate-pulse rounded-lg bg-white/10 align-middle" />}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={!codigo}
          onClick={() => codigo && void copiar(codigo)}
          className="flex items-center justify-center gap-2 rounded-full bg-white/10 py-3 text-sm font-semibold transition hover:bg-white/15 disabled:opacity-40"
        >
          {copiado ? <Check className="h-4 w-4 text-accent" /> : <Copy className="h-4 w-4" />}
          {copiado ? "Copiado" : "Copiar"}
        </button>
        <button
          type="button"
          disabled={!codigo}
          onClick={() => codigo && void compartirCodigo(codigo)}
          className="flex items-center justify-center gap-2 rounded-full bg-accent py-3 text-sm font-semibold text-canvas transition active:scale-[0.98] disabled:opacity-40"
        >
          <Share2 className="h-4 w-4" />
          Compartir
        </button>
      </div>
    </div>
  );
}

// ---------- Agregar con código ----------

const MENSAJES: Record<string, (n?: string) => { texto: string; ok: boolean }> = {
  enviada: (n) => ({ texto: `Solicitud enviada a ${n}. Cuando la acepte, aparecerá en tu Crew.`, ok: true }),
  aceptada: (n) => ({ texto: `¡Listo! ${n} ya te había invitado: ahora son amigos.`, ok: true }),
  ya_amigos: (n) => ({ texto: `${n} ya está en tu Crew.`, ok: true }),
  ya_enviada: (n) => ({ texto: `Ya le enviaste una solicitud a ${n}. Falta que la acepte.`, ok: true }),
  no_existe: () => ({ texto: "No encontramos ese código. Revísalo con tu amigo.", ok: false }),
  eres_tu: () => ({ texto: "Ese es tu propio código 😄", ok: false }),
  limite: () => ({ texto: "Tienes demasiadas solicitudes pendientes. Espera a que te respondan.", ok: false }),
  error: () => ({ texto: "No se pudo enviar. Revisa tu internet e inténtalo de nuevo.", ok: false }),
};

function AgregarAmigo() {
  const { buscarCodigo, enviarSolicitud } = useCrew();
  const [codigo, setCodigo] = useState("");
  const [encontrado, setEncontrado] = useState<{ nombre: string } | null | undefined>(undefined);
  const [buscando, setBuscando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [mensaje, setMensaje] = useState<{ texto: string; ok: boolean } | null>(null);

  // Con 6 caracteres busca solo a quién pertenece el código
  useEffect(() => {
    setEncontrado(undefined);
    if (codigo.length !== 6) return;
    let vivo = true;
    setBuscando(true);
    buscarCodigo(codigo).then((r) => {
      if (!vivo) return;
      setEncontrado(r);
      setBuscando(false);
    });
    return () => {
      vivo = false;
    };
  }, [codigo, buscarCodigo]);

  const enviar = async () => {
    setEnviando(true);
    const r = await enviarSolicitud(codigo);
    setEnviando(false);
    setMensaje((MENSAJES[r.resultado] ?? MENSAJES.error)(r.nombre ?? encontrado?.nombre));
    if (r.resultado !== "no_existe" && r.resultado !== "error") {
      setCodigo("");
      setEncontrado(undefined);
    }
  };

  return (
    <div>
      <label className="block">
        <span className="text-sm font-medium text-white/70">Código de tu amigo</span>
        <input
          value={codigo}
          onChange={(e) => {
            setCodigo(limpiarCodigo(e.target.value));
            setMensaje(null);
          }}
          placeholder="Ej. K7Q2MX"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          inputMode="text"
          maxLength={8}
          className="num mt-2 w-full rounded-2xl border border-white/12 bg-white/[0.05] px-4 py-3.5 text-center text-2xl font-semibold uppercase tracking-[0.3em] placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:text-white/25 focus:border-accent/70 focus:outline-none"
        />
      </label>

      <AnimatePresence mode="wait" initial={false}>
        {codigo.length === 6 && (
          <motion.div
            key={codigo + String(encontrado?.nombre)}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mt-3"
          >
            {buscando || encontrado === undefined ? (
              <p className="flex items-center gap-2 text-sm text-white/50">
                <RefreshCw className="h-4 w-4 animate-spin" /> Buscando…
              </p>
            ) : encontrado ? (
              <div className="flex items-center gap-3 rounded-2xl bg-white/[0.06] p-3">
                <Avatar nombre={encontrado.nombre} className="h-11 w-11 text-sm" />
                <p className="min-w-0 flex-1 truncate text-[15px] font-semibold">{encontrado.nombre}</p>
                <button
                  type="button"
                  onClick={() => void enviar()}
                  disabled={enviando}
                  className="flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-canvas shadow-glow transition active:scale-95 disabled:opacity-60"
                >
                  {enviando ? <RefreshCw className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                  Agregar
                </button>
              </div>
            ) : (
              <p className="text-sm text-danger">No encontramos ese código. Revísalo con tu amigo.</p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {mensaje && (
        <motion.p
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className={`mt-3 rounded-2xl px-4 py-3 text-sm leading-snug ${mensaje.ok ? "bg-accent/10 text-accent" : "bg-danger/10 text-danger"}`}
        >
          {mensaje.texto}
        </motion.p>
      )}
    </div>
  );
}

// ---------- Solicitudes recibidas ----------

function SolicitudesRecibidas() {
  const { recibidas, responder } = useCrew();
  if (!recibidas.length) return null;
  return (
    <ul className="space-y-2.5">
      {recibidas.map((s) => (
        <motion.li
          key={s.id}
          layout
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 rounded-2xl border border-accent/30 bg-accent/[0.08] p-3"
        >
          <Avatar nombre={s.nombre} className="h-11 w-11 text-sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{s.nombre}</span>
            <span className="block text-xs text-white/50">Quiere unirse a tu Crew</span>
          </span>
          <button
            type="button"
            onClick={() => void responder(s.id, false)}
            aria-label={`Rechazar a ${s.nombre}`}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/70 transition hover:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void responder(s.id, true)}
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-canvas transition active:scale-95"
          >
            <Check className="h-4 w-4" />
            Aceptar
          </button>
        </motion.li>
      ))}
    </ul>
  );
}

// ---------- Hoja de amigos ----------

function AmigosSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { miCodigo, amigos, enviadas, quitar } = useCrew();
  const [confirmar, setConfirmar] = useState<string | null>(null);

  return (
    <Sheet open={open} onClose={onClose} label="Amigos">
      <SheetHeader eyebrow="Tu Crew" title="Amigos" onClose={onClose} />

      <div className="mt-5 space-y-6">
        <MiCodigo codigo={miCodigo} />
        <AgregarAmigo />
        <SolicitudesRecibidas />

        {enviadas.length > 0 && (
          <section>
            <Eyebrow>Esperando respuesta</Eyebrow>
            <ul className="mt-2.5 space-y-2">
              {enviadas.map((s) => (
                <li key={s.id} className="flex items-center gap-3 rounded-2xl bg-white/[0.04] p-3">
                  <Avatar nombre={s.nombre} className="h-9 w-9 text-xs" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.nombre}</span>
                  <span className="flex items-center gap-1 text-xs text-white/40">
                    <Clock className="h-3.5 w-3.5" /> Pendiente
                  </span>
                  <button
                    type="button"
                    onClick={() => void quitar(s.id)}
                    className="rounded-full px-2.5 py-1.5 text-xs font-semibold text-white/55 transition hover:bg-white/10 hover:text-white"
                  >
                    Cancelar
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <Eyebrow>
            {amigos.length} {amigos.length === 1 ? "amigo" : "amigos"}
          </Eyebrow>
          {amigos.length === 0 ? (
            <p className="mt-2 text-sm text-white/45">Aún no tienes amigos en tu Crew. Comparte tu código para empezar.</p>
          ) : (
            <ul className="mt-2.5 divide-y divide-white/10">
              {amigos.map((a) => (
                <li key={a.relId} className="flex items-center gap-3 py-3">
                  <Avatar nombre={a.nombre} className="h-10 w-10 text-sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{a.nombre}</span>
                    <span className="block truncate text-xs text-white/45">
                      {a.fila.trenoScore} pts · {a.fila.etiquetaObjetivo || "Su propio objetivo"}
                    </span>
                  </span>
                  {confirmar === a.relId ? (
                    <span className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmar(null)}
                        className="rounded-full px-2.5 py-1.5 text-xs font-semibold text-white/55 hover:bg-white/10"
                      >
                        No
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmar(null);
                          void quitar(a.relId);
                        }}
                        className="rounded-full bg-danger px-3 py-1.5 text-xs font-semibold text-canvas"
                      >
                        Eliminar
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmar(a.relId)}
                      aria-label={`Eliminar a ${a.nombre}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/35 transition hover:bg-white/10 hover:text-danger"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Sheet>
  );
}

// ---------- Pestaña ----------

export function CrewTab() {
  const { currentUser: u } = useTreno();
  const crew = useCrew();
  const { ranking: members, amigos, recibidas, actividad, miCodigo, validar, activo } = crew;

  const [ranking, setRanking] = useState<Ranking>("general");
  const [amigosOpen, setAmigosOpen] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [slide, setSlide] = useState(0);

  // Al entrar a la pestaña, se traen las novedades
  useEffect(() => {
    void crew.refrescar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sorted = useMemo(
    () => members.map((m) => ({ ...m, ...metricOf(m, ranking) })).sort((a, b) => b.v - a.v),
    [members, ranking]
  );
  const solo = amigos.length === 0;
  const top3 = sorted.slice(0, 3);
  const miPos = sorted.findIndex(esYo) + 1;

  // Reto: tú contra el amigo más cercano en puntos
  const porScore = useMemo(() => [...members].sort((a, b) => b.trenoScore - a.trenoScore), [members]);
  const yoIdx = porScore.findIndex(esYo);
  const yo = porScore[yoIdx];
  const rival = solo ? undefined : porScore[yoIdx === 0 ? 1 : yoIdx - 1];

  const mvp = porScore[0];
  const mejorRacha = [...members].sort((a, b) => b.rachaDias - a.rachaDias)[0];
  const slides = [
    { k: "MVP de la semana", big: mvp ? (esYo(mvp) ? "Tú" : primerNombre(mvp.nombre)) : "—", small: `${mvp?.trenoScore ?? 0} puntos` },
    {
      k: "Racha más larga",
      big: `${mejorRacha?.rachaDias ?? 0}`,
      small: `días · ${mejorRacha ? (esYo(mejorRacha) ? "tú" : primerNombre(mejorRacha.nombre)) : ""}`,
    },
    { k: "Tu semana", big: `${yo?.trenoScore ?? 0}`, small: `puntos · vas ${miPos}.º` },
  ];

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <section className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <Eyebrow>
            {solo ? "Compite con tus amigos" : `Tú y ${amigos.length} ${amigos.length === 1 ? "amigo" : "amigos"}`}
          </Eyebrow>
          <h1 className="mt-1.5 font-display text-[2rem] font-semibold leading-none tracking-tight sm:text-4xl">Tu Crew</h1>
        </div>
        <button
          type="button"
          onClick={() => setAmigosOpen(true)}
          className="relative flex h-11 shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-4 text-sm font-semibold transition hover:bg-white/10"
          aria-label={`Amigos${recibidas.length ? `, ${recibidas.length} solicitudes nuevas` : ""}`}
        >
          <UserPlus className="h-[18px] w-[18px]" />
          <span className="hidden sm:inline">Amigos</span>
          {recibidas.length > 0 && (
            <span className="num absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-canvas">
              {recibidas.length}
            </span>
          )}
        </button>
      </section>

      {!activo && (
        <p className="rounded-2xl bg-warn/10 p-4 text-sm leading-snug text-warn">
          Inicia sesión con tu cuenta para agregar amigos y competir con ellos.
        </p>
      )}

      {/* Solicitudes nuevas, siempre a la vista */}
      {recibidas.length > 0 && (
        <section>
          <Eyebrow className="mb-2.5">Solicitudes nuevas</Eyebrow>
          <SolicitudesRecibidas />
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.25fr_1fr] lg:items-start [&>*]:min-w-0">
        <div className="space-y-5">
          {solo ? (
            /* Crew vacío: invitar es el protagonista */
            <section className="glass-card overflow-hidden rounded-card p-5 sm:p-6">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
                <Users className="h-6 w-6" />
              </span>
              <h2 className="mt-4 font-display text-2xl font-semibold leading-tight">Arma tu Crew</h2>
              <p className="mt-1.5 text-[15px] leading-relaxed text-white/55">
                Pásale tu código a tus amigos o escribe el de ellos. Cada uno compite según su propio objetivo, así que
                todos pueden ganar.
              </p>
              <div className="mt-5">
                <MiCodigo codigo={miCodigo} compacto />
              </div>
              <button
                type="button"
                onClick={() => setAmigosOpen(true)}
                className="mt-3 w-full rounded-full border border-white/15 py-3 text-sm font-semibold transition hover:bg-white/5"
              >
                Tengo el código de un amigo
              </button>
            </section>
          ) : (
            <>
              {/* Podio */}
              <section className="glass-card rounded-card px-4 pb-5 pt-6 sm:px-6">
                <div className="grid grid-cols-3 items-end gap-2.5">
                  {[top3[1], top3[0], top3[2]].map((m, i) => {
                    if (!m) return <div key={i} />;
                    const place = i === 1 ? 1 : i === 0 ? 2 : 3;
                    return (
                      <div key={m.userId} className="flex flex-col items-center text-center">
                        <Avatar nombre={m.nombre} src={m.avatar} className={place === 1 ? "h-16 w-16 text-lg" : "h-12 w-12 text-sm"} />
                        <p className="mt-2 w-full truncate text-xs font-semibold">{esYo(m) ? "Tú" : primerNombre(m.nombre)}</p>
                        <p className="num mt-0.5 text-sm font-semibold text-accent">{m.label}</p>
                        <motion.div
                          initial={{ height: 0 }}
                          animate={{ height: place === 1 ? 96 : place === 2 ? 64 : 48 }}
                          transition={{ type: "spring", damping: 18, stiffness: 120, delay: place === 1 ? 0.25 : place === 2 ? 0.1 : 0.18 }}
                          className={`mt-2.5 flex w-full items-start justify-center overflow-hidden rounded-t-2xl pt-2 ${
                            place === 1 ? "bg-accent text-canvas" : place === 2 ? "bg-white/15" : "bg-white/10"
                          }`}
                        >
                          <span className="num text-xl font-semibold">{place}</span>
                        </motion.div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Ranking */}
              <section>
                <div role="tablist" aria-label="Tipo de ranking" className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:px-0">
                  {CHIPS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="tab"
                      aria-selected={ranking === c.id}
                      onClick={() => setRanking(c.id)}
                      className={`shrink-0 rounded-full px-4 py-2 text-[13px] font-semibold transition ${
                        ranking === c.id ? "bg-white text-canvas" : "border border-white/10 text-white/60 hover:text-white"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <ol className="glass-card mt-3 divide-y divide-white/10 rounded-card px-4 sm:px-5">
                  {sorted.map((m, i) => {
                    const me = esYo(m);
                    return (
                      <li key={m.userId} className={`flex items-center gap-3.5 py-3.5 ${me ? "-mx-4 rounded-2xl bg-accent/10 px-4 sm:-mx-5 sm:px-5" : ""}`}>
                        <span className={`num w-5 text-center text-sm font-semibold ${i === 0 ? "text-accent" : "text-white/40"}`}>{i + 1}</span>
                        <Avatar nombre={m.nombre} src={m.avatar} className="h-10 w-10 text-sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{me ? `${primerNombre(m.nombre)} (tú)` : m.nombre}</span>
                          <span className="block truncate text-xs text-white/45">{m.sub}</span>
                        </span>
                        <span className="num text-base font-semibold">{m.label}</span>
                      </li>
                    );
                  })}
                </ol>
              </section>
            </>
          )}
        </div>

        <div className="space-y-5">
          {/* Reto */}
          {rival && yo && (
            <section className="rounded-card bg-white p-5 text-canvas">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-canvas px-3 py-1 text-[11px] font-semibold text-white">
                  <Swords className="h-3.5 w-3.5 text-accent" />
                  Reto 1 vs 1
                </span>
                <span className="text-xs font-medium text-canvas/60">Esta semana</span>
              </div>
              <h2 className="mt-3 font-display text-lg font-semibold leading-snug">
                Tú vs. {primerNombre(rival.nombre)}: ¿quién cierra la semana con más puntos?
              </h2>
              <div className="mt-4 grid grid-cols-2 gap-2.5 text-center">
                {[
                  { n: "Tú", s: yo.trenoScore, lead: yo.trenoScore >= rival.trenoScore },
                  { n: primerNombre(rival.nombre), s: rival.trenoScore, lead: rival.trenoScore > yo.trenoScore },
                ].map((p) => (
                  <div key={p.n} className={`rounded-2xl p-3.5 ${p.lead ? "bg-canvas text-white" : "bg-canvas/10"}`}>
                    <p className="text-xs opacity-70">{p.n}</p>
                    <p className={`num mt-1 text-2xl font-semibold ${p.lead ? "text-accent" : ""}`}>{p.s}</p>
                  </div>
                ))}
              </div>
              <p className="mt-3.5 text-xs font-medium text-canvas/65">🥤 Apuesta: el que pierda invita los batidos de proteína.</p>
            </section>
          )}

          {/* Actividad */}
          <section className="glass-card rounded-card p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Actividad</h2>
              {!solo && (
                <button
                  type="button"
                  onClick={() => {
                    setSlide(0);
                    setRecapOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold transition hover:bg-white/15"
                >
                  <Sparkles className="h-3.5 w-3.5 text-accent" />
                  Recap semanal
                </button>
              )}
            </div>

            {actividad.length === 0 ? (
              <p className="mt-3 text-sm leading-relaxed text-white/45">
                Aquí verás los check-ins y récords tuyos y de tus amigos. Haz tu check-in de hoy para estrenar el muro.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-white/10">
                {actividad.slice(0, 15).map((ev) => {
                  const mio = ev.userId === u.id;
                  const local = !!ev.porPublicar;
                  return (
                    <li key={ev.id} className="flex gap-3 py-4 first:pt-0 last:pb-0">
                      <Avatar nombre={ev.autor} src={ev.avatar} className="h-10 w-10 text-sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] text-white/45">
                          <span className="font-semibold text-white">{mio ? "Tú" : ev.autor}</span> · {ev.haceTiempo}
                          {local && activo && " · publicando…"}
                        </p>
                        <p className="mt-0.5 text-sm font-semibold leading-snug">{ev.titulo}</p>
                        <p className="mt-0.5 text-[13px] leading-snug text-white/50">{ev.subtitulo}</p>

                        {ev.tipo === "checkin" && ev.gesto && (
                          <div className="mt-2.5">
                            {ev.foto && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={ev.foto} alt={`Check-in: ${ev.gesto}`} className="aspect-[4/3] w-full max-w-xs rounded-2xl object-cover" />
                            )}
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.07] px-2.5 py-1 text-xs font-semibold text-white/70">
                                <Hand className="h-3.5 w-3.5" />
                                {ev.gesto}
                              </span>
                              {mio ? (
                                <span className="text-xs text-white/45">
                                  {(ev.validaciones ?? 0) > 0
                                    ? `✓ Validado por ${ev.validaciones} ${ev.validaciones === 1 ? "amigo" : "amigos"}`
                                    : solo
                                    ? "Tus amigos validarán tu gesto"
                                    : "Esperando validación del Crew"}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void validar(ev.id)}
                                  disabled={ev.validoPorMi}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-3 py-1 text-xs font-semibold text-accent disabled:opacity-60"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  {ev.validoPorMi ? "Validado" : "Validar gesto"}
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {!local && activo && <FeedActions ev={ev} />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      <AmigosSheet open={amigosOpen} onClose={() => setAmigosOpen(false)} />

      {/* Recap */}
      <Sheet open={recapOpen} onClose={() => setRecapOpen(false)} label="Recap semanal" maxWidth="max-w-sm">
        <SheetHeader eyebrow="Recap semanal" title="Tu Crew" onClose={() => setRecapOpen(false)} />
        <button
          type="button"
          onClick={() => (slide < slides.length - 1 ? setSlide(slide + 1) : setRecapOpen(false))}
          className="mt-5 flex aspect-[4/5] w-full flex-col justify-between rounded-3xl bg-accent p-6 text-left text-canvas"
        >
          <span className="text-xs font-semibold uppercase tracking-[0.14em] opacity-70">{slides[slide].k}</span>
          <span>
            <span className="num block break-words text-6xl font-semibold">{slides[slide].big}</span>
            <span className="mt-2 flex items-center gap-1.5 text-base font-medium">
              {slide === 1 && <Flame className="h-4 w-4" />}
              {slides[slide].small}
            </span>
          </span>
          <span className="text-xs font-medium opacity-60">
            Toca para continuar · {slide + 1}/{slides.length}
          </span>
        </button>
      </Sheet>
    </div>
  );
}
