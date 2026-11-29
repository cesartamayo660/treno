"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Eye, EyeOff, Lock, Mail, RefreshCw, ShieldCheck } from "lucide-react";
import { useCloud } from "@/lib/cloud";
import { Creature } from "@/components/Creature";

type Modo = "entrar" | "crear" | "verificar" | "olvide" | "recuperar";

const CORREO_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_CLAVE = 8;

// ---------- Piezas ----------

function Campo({
  icono,
  children,
}: {
  icono: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/12 bg-white/[0.05] px-4 transition focus-within:border-accent/70 focus-within:bg-white/[0.07]">
      <span className="shrink-0 text-white/40">{icono}</span>
      {children}
    </div>
  );
}

function CampoCorreo({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-white/70">Correo</span>
      <Campo icono={<Mail className="h-5 w-5" />}>
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="tucorreo@gmail.com"
          className="w-0 min-w-0 flex-1 bg-transparent py-4 text-base text-white placeholder:text-white/25 focus:outline-none"
        />
      </Campo>
    </label>
  );
}

function CampoClave({
  value,
  onChange,
  etiqueta = "Contraseña",
  nueva = false,
}: {
  value: string;
  onChange: (v: string) => void;
  etiqueta?: string;
  nueva?: boolean;
}) {
  const [ver, setVer] = useState(false);
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-white/70">{etiqueta}</span>
      <Campo icono={<Lock className="h-5 w-5" />}>
        <input
          type={ver ? "text" : "password"}
          autoComplete={nueva ? "new-password" : "current-password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={nueva ? `Mínimo ${MIN_CLAVE} caracteres` : "Tu contraseña"}
          className="w-0 min-w-0 flex-1 bg-transparent py-4 text-base text-white placeholder:text-white/25 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setVer((v) => !v)}
          aria-label={ver ? "Ocultar contraseña" : "Mostrar contraseña"}
          className="-mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/45 transition hover:text-white"
        >
          {ver ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      </Campo>
      {nueva && value.length > 0 && (
        <span className="mt-2 flex items-center gap-2">
          <span className="flex flex-1 gap-1">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={`h-1 flex-1 rounded-full transition ${
                  fuerza(value) > i ? (fuerza(value) >= 2 ? "bg-accent" : "bg-warn") : "bg-white/10"
                }`}
              />
            ))}
          </span>
          <span className="w-16 text-right text-[11px] text-white/45">{["Muy corta", "Aceptable", "Buena", "Fuerte"][fuerza(value)]}</span>
        </span>
      )}
    </label>
  );
}

/** 0 = muy corta, 1 = aceptable, 2 = buena, 3 = fuerte */
function fuerza(clave: string): number {
  if (clave.length < MIN_CLAVE) return 0;
  let p = 1;
  if (/[A-Z]/.test(clave) && /[a-z]/.test(clave)) p++;
  if (/\d/.test(clave) && /[^A-Za-z0-9]/.test(clave)) p++;
  else if (clave.length >= 12) p++;
  return Math.min(p, 3);
}

/** Seis casillas para el código; por debajo es un solo input (pegar y autocompletar funcionan). */
function CodigoInput({ value, onChange, onCompleto }: { value: string; onChange: (v: string) => void; onCompleto: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [foco, setFoco] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => ref.current?.focus(), 300);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="relative" onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={value}
        onFocus={() => setFoco(true)}
        onBlur={() => setFoco(false)}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, "").slice(0, 6);
          onChange(v);
          if (v.length === 6) onCompleto(v);
        }}
        aria-label="Código de 6 dígitos"
        className="absolute inset-0 h-full w-full cursor-text opacity-0"
      />
      <div className="pointer-events-none grid grid-cols-6 gap-2" aria-hidden>
        {Array.from({ length: 6 }).map((_, i) => {
          const activa = foco && (i === value.length || (i === 5 && value.length === 6));
          return (
            <div
              key={i}
              className={`num flex aspect-[4/5] items-center justify-center rounded-2xl border text-3xl font-semibold transition ${
                activa
                  ? "border-accent bg-accent/10 text-white"
                  : value[i]
                  ? "border-white/20 bg-white/[0.07] text-white"
                  : "border-white/10 bg-white/[0.04] text-white/20"
              }`}
            >
              {value[i] ?? (activa ? <span className="h-7 w-0.5 animate-pulse rounded bg-accent" /> : "")}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BotonPrincipal({
  children,
  cargando,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  cargando?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type={onClick ? "button" : "submit"}
      onClick={onClick}
      disabled={cargando || disabled}
      className="flex w-full items-center justify-center gap-2 rounded-full bg-accent py-4 text-base font-semibold text-canvas shadow-glow transition active:scale-[0.99] disabled:opacity-50 disabled:shadow-none"
    >
      {cargando && <RefreshCw className="h-5 w-5 animate-spin" />}
      {children}
    </button>
  );
}

function MensajeError({ texto, accion }: { texto: string | null; accion?: React.ReactNode }) {
  if (!texto) return null;
  return (
    <motion.p
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      role="alert"
      className="rounded-2xl bg-danger/10 px-4 py-3 text-sm leading-snug text-danger"
    >
      {texto} {accion}
    </motion.p>
  );
}

function useCuentaAtras() {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (s <= 0) return;
    const t = setTimeout(() => setS((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [s]);
  return [s, setS] as const;
}

// ---------- Pantalla ----------

/** Pantalla de acceso: crear cuenta, iniciar sesión y recuperar la contraseña con un código al correo. */
export function AuthScreen() {
  const cloud = useCloud();
  const [modo, setModo] = useState<Modo>("crear");
  const [correo, setCorreo] = useState("");
  const [clave, setClave] = useState("");
  const [codigo, setCodigo] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [espera, setEspera] = useCuentaAtras();

  const ir = (m: Modo) => {
    setModo(m);
    setError(null);
    setAviso(null);
    setCodigo("");
    if (m === "entrar" || m === "crear" || m === "olvide") setClave("");
  };

  const correoValido = CORREO_OK.test(correo.trim());

  const crear = async () => {
    if (!correoValido) return setError("Escribe un correo válido.");
    if (clave.length < MIN_CLAVE) return setError(`La contraseña debe tener al menos ${MIN_CLAVE} caracteres.`);
    setCargando(true);
    setError(null);
    const r = await cloud.crearCuenta(correo, clave);
    setCargando(false);
    if (!r.ok) {
      setError(r.error ?? null);
      return;
    }
    ir("verificar");
    setEspera(60);
  };

  const verificar = async (v = codigo) => {
    if (v.length < 6) return;
    setCargando(true);
    setError(null);
    const r = await cloud.verificarRegistro(correo, v);
    setCargando(false);
    if (!r.ok) {
      setError(r.error ?? null);
      setCodigo("");
    }
  };

  const entrar = async () => {
    if (!correoValido) return setError("Escribe un correo válido.");
    if (!clave) return setError("Escribe tu contraseña.");
    setCargando(true);
    setError(null);
    const r = await cloud.iniciarSesion(correo, clave);
    if (!r.ok && r.sinVerificar) {
      // La cuenta existe pero falta verificar el correo: se manda un código nuevo
      await cloud.reenviarRegistro(correo);
      setCargando(false);
      ir("verificar");
      setAviso("Tu cuenta aún no estaba verificada: te enviamos un código nuevo.");
      setEspera(60);
      return;
    }
    setCargando(false);
    if (!r.ok) setError(r.error ?? null);
  };

  const pedirCodigoRecuperacion = async () => {
    if (!correoValido) return setError("Escribe un correo válido.");
    setCargando(true);
    setError(null);
    const r = await cloud.pedirRecuperacion(correo);
    setCargando(false);
    if (!r.ok) return setError(r.error ?? null);
    ir("recuperar");
    setEspera(60);
  };

  const recuperar = async () => {
    if (codigo.length < 6) return setError("Escribe el código de 6 dígitos.");
    if (clave.length < MIN_CLAVE) return setError(`La contraseña nueva debe tener al menos ${MIN_CLAVE} caracteres.`);
    setCargando(true);
    setError(null);
    const r = await cloud.recuperarConCodigo(correo, codigo, clave);
    setCargando(false);
    if (!r.ok) {
      setError(r.error ?? null);
      setCodigo("");
    }
  };

  const reenviar = async () => {
    setCargando(true);
    setError(null);
    const r = modo === "verificar" ? await cloud.reenviarRegistro(correo) : await cloud.pedirRecuperacion(correo);
    setCargando(false);
    if (!r.ok) return setError(r.error ?? null);
    setAviso("Te enviamos un código nuevo.");
    setEspera(60);
  };

  const titulos: Record<Modo, { t: string; s: string }> = {
    crear: { t: "Crea tu cuenta", s: "Tu progreso queda guardado y lo llevas a cualquier celular." },
    entrar: { t: "Bienvenido de vuelta", s: "Entra para seguir donde lo dejaste." },
    verificar: { t: "Revisa tu correo", s: "" },
    olvide: { t: "Recupera tu cuenta", s: "Te enviaremos un código para crear una contraseña nueva." },
    recuperar: { t: "Nueva contraseña", s: "" },
  };
  const conCodigo = modo === "verificar" || modo === "recuperar";

  return (
    <div className="treno-bg min-h-dvh">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 pb-[max(env(safe-area-inset-bottom),1.5rem)] pt-[max(env(safe-area-inset-top),1.25rem)] lg:justify-center">
        {/* Cabecera con la mascota */}
        <div className="flex flex-col items-center pt-4 text-center">
          <div className="relative h-28 w-28">
            <div
              className="absolute inset-0 rounded-full"
              style={{ background: "radial-gradient(circle, rgb(var(--c-accent) / 0.3), transparent 68%)" }}
            />
            <Creature nivel={conCodigo ? 3 : 2} className="relative h-full w-full" />
          </div>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight">TRENO</p>
        </div>

        {(modo === "crear" || modo === "entrar") && (
          <div className="mt-6 grid grid-cols-2 rounded-full bg-white/[0.07] p-1" role="tablist" aria-label="Acceso">
            {(
              [
                ["crear", "Crear cuenta"],
                ["entrar", "Iniciar sesión"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={modo === id}
                onClick={() => ir(id)}
                className="relative rounded-full py-2.5 text-sm font-semibold transition"
              >
                {modo === id && (
                  <motion.span
                    layoutId="auth-pill"
                    className="absolute inset-0 rounded-full bg-white"
                    transition={{ type: "spring", damping: 30, stiffness: 380 }}
                  />
                )}
                <span className={`relative ${modo === id ? "text-canvas" : "text-white/60"}`}>{label}</span>
              </button>
            ))}
          </div>
        )}

        {(modo === "olvide" || conCodigo) && (
          <button
            type="button"
            onClick={() => ir(modo === "verificar" ? "crear" : modo === "recuperar" ? "olvide" : "entrar")}
            className="mt-6 flex items-center gap-1.5 self-start text-sm font-medium text-white/55 transition hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" /> Volver
          </button>
        )}

        <AnimatePresence mode="wait" initial={false}>
          <motion.form
            key={modo}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (modo === "crear") void crear();
              else if (modo === "entrar") void entrar();
              else if (modo === "olvide") void pedirCodigoRecuperacion();
              else if (modo === "recuperar") void recuperar();
              else void verificar();
            }}
            className="mt-6 flex flex-1 flex-col"
            noValidate
          >
            <h1 className="font-display text-[2rem] font-semibold leading-tight tracking-tight">{titulos[modo].t}</h1>
            {conCodigo ? (
              <p className="mt-2 text-[15px] leading-relaxed text-white/60">
                Escribe el código de 6 dígitos que enviamos a <strong className="text-white">{correo.trim()}</strong>.
                Si no lo ves, revisa spam.
              </p>
            ) : (
              <p className="mt-2 text-[15px] leading-relaxed text-white/60">{titulos[modo].s}</p>
            )}

            <div className="mt-6 space-y-4">
              {(modo === "crear" || modo === "entrar" || modo === "olvide") && (
                <CampoCorreo value={correo} onChange={setCorreo} />
              )}
              {(modo === "crear" || modo === "entrar") && (
                <CampoClave value={clave} onChange={setClave} nueva={modo === "crear"} />
              )}
              {conCodigo && (
                <CodigoInput
                  value={codigo}
                  onChange={(v) => {
                    setCodigo(v);
                    setError(null);
                  }}
                  onCompleto={(v) => modo === "verificar" && void verificar(v)}
                />
              )}
              {modo === "recuperar" && <CampoClave value={clave} onChange={setClave} etiqueta="Contraseña nueva" nueva />}

              {aviso && !error && (
                <p className="rounded-2xl bg-accent/10 px-4 py-3 text-sm leading-snug text-accent">{aviso}</p>
              )}
              <MensajeError
                texto={error}
                accion={
                  error?.startsWith("Ese correo ya tiene") ? (
                    <button type="button" onClick={() => ir("entrar")} className="font-semibold underline">
                      Ir a iniciar sesión
                    </button>
                  ) : error === "Correo o contraseña incorrectos." ? (
                    <button type="button" onClick={() => ir("olvide")} className="font-semibold underline">
                      ¿La olvidaste?
                    </button>
                  ) : null
                }
              />
            </div>

            <div className="mt-6">
              <BotonPrincipal cargando={cargando}>
                {modo === "crear" && "Crear cuenta"}
                {modo === "entrar" && "Iniciar sesión"}
                {modo === "olvide" && "Enviarme un código"}
                {modo === "verificar" && "Verificar"}
                {modo === "recuperar" && "Guardar y entrar"}
              </BotonPrincipal>
            </div>

            {modo === "entrar" && (
              <button
                type="button"
                onClick={() => ir("olvide")}
                className="mt-4 self-center text-sm font-semibold text-accent"
              >
                ¿Olvidaste tu contraseña?
              </button>
            )}

            {conCodigo && (
              <button
                type="button"
                onClick={() => void reenviar()}
                disabled={espera > 0 || cargando}
                className="mt-4 self-center text-sm font-semibold text-accent disabled:text-white/35"
              >
                {espera > 0 ? `Reenviar código en ${espera}s` : "Reenviar código"}
              </button>
            )}

            <p className="mt-auto flex items-start justify-center gap-2 pt-8 text-center text-xs leading-relaxed text-white/40">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Tus medidas, fotos y entrenamientos son privados: solo tú los ves con tu cuenta.
            </p>
          </motion.form>
        </AnimatePresence>
      </div>
    </div>
  );
}

/** Pantalla breve mientras se traen tus datos al entrar. */
export function CargandoCuenta() {
  return (
    <div className="treno-bg flex min-h-dvh flex-col items-center justify-center px-6 text-center" role="status">
      <motion.div
        animate={{ y: [0, -8, 0] }}
        transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
        className="h-32 w-32"
      >
        <Creature nivel={3} className="h-full w-full" />
      </motion.div>
      <p className="mt-4 font-display text-2xl font-semibold">Preparando tu cuenta…</p>
      <p className="mt-2 text-sm text-white/55">Estamos trayendo tu progreso.</p>
    </div>
  );
}
