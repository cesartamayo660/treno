"use client";

/**
 * CloudProvider: cuenta (correo + contraseña, verificación y recuperación con código de 6 dígitos)
 * y respaldo automático en Supabase.
 *
 * La app sigue funcionando con localStorage (también sin internet). Este proveedor solo copia esas
 * "cajas" a la tabla `respaldo` y las trae de vuelta:
 *  - al entrar / abrir la app / volver a ella tras un rato: sincronización completa
 *    (si la nube trae algo nuevo, lo escribe en localStorage y recarga para que la app lo lea);
 *  - mientras la usas: cada pocos segundos sube solo lo que cambió.
 * Si Supabase no está configurado (.env.local), todo esto se apaga y la app queda como antes.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import { CLAVES_SYNC, ClaveSync, cambiadasDesde, huella, planificar } from "@/lib/syncPlan";

const META_KEY = "treno:sync:v1";
const CADA_MS = 5000;
const VOLVER_TRAS_MS = 2 * 60 * 1000;

/** Todo lo que la app guarda en este aparato (se limpia al cerrar sesión). */
const CLAVES_LOCALES = [...CLAVES_SYNC, "treno:notif", META_KEY];

export type EstadoNube = "apagado" | "sin-sesion" | "sincronizando" | "al-dia" | "sin-conexion" | "error";

interface Meta {
  userId: string;
  base: Partial<Record<ClaveSync, string>>;
  ultimo: string | null;
}

export interface Resultado {
  ok: boolean;
  error?: string;
  /** Al iniciar sesión: la cuenta existe pero aún no se verificó el correo. */
  sinVerificar?: boolean;
  /** Al crear cuenta: ese correo ya tiene una cuenta verificada. */
  yaExiste?: boolean;
}

interface CloudCtx {
  configurado: boolean;
  /** Ya se leyó si hay sesión guardada (para no mostrar el login un instante de más). */
  sesionLista: boolean;
  /** Id de tu cuenta (null sin sesión). */
  userId: string | null;
  email: string | null;
  estado: EstadoNube;
  ultimo: string | null;
  /** Recién entraste: se están trayendo tus datos de la nube. */
  restaurando: boolean;
  /** Mientras se cambia la contraseña olvidada, la pantalla de acceso sigue visible. */
  enRecuperacion: boolean;
  crearCuenta: (email: string, clave: string) => Promise<Resultado>;
  verificarRegistro: (email: string, codigo: string) => Promise<Resultado>;
  reenviarRegistro: (email: string) => Promise<Resultado>;
  iniciarSesion: (email: string, clave: string) => Promise<Resultado>;
  pedirRecuperacion: (email: string) => Promise<Resultado>;
  recuperarConCodigo: (email: string, codigo: string, nuevaClave: string) => Promise<Resultado>;
  sincronizarAhora: () => Promise<void>;
  /** Guarda lo último, cierra sesión y deja este aparato limpio. */
  cerrarSesion: () => Promise<Resultado>;
  /** Borra el respaldo de la nube y cierra sesión (para "Borrar mis datos"). */
  borrarRespaldo: () => Promise<void>;
}

const Ctx = createContext<CloudCtx | null>(null);

function leerMeta(): Meta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw ? (JSON.parse(raw) as Meta) : null;
  } catch {
    return null;
  }
}

function guardarMeta(m: Meta) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(m));
  } catch {
    /* sin almacenamiento */
  }
}

function leerLocal(): Partial<Record<ClaveSync, string | null>> {
  const r: Partial<Record<ClaveSync, string | null>> = {};
  for (const k of CLAVES_SYNC) {
    try {
      r[k] = localStorage.getItem(k);
    } catch {
      r[k] = null;
    }
  }
  return r;
}

function limpiarAparato() {
  for (const k of CLAVES_LOCALES) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* noop */
    }
  }
}

/** Traduce los errores de Supabase a algo entendible. */
export function traducirError(msg: string | undefined): string {
  const m = (msg || "").toLowerCase();
  if (m.includes("invalid login credentials")) return "Correo o contraseña incorrectos.";
  if (m.includes("email not confirmed")) return "Aún no verificaste tu correo.";
  if (m.includes("already registered") || m.includes("already been registered"))
    return "Ese correo ya tiene una cuenta. Inicia sesión.";
  if (m.includes("different from the old")) return "La nueva contraseña debe ser distinta a la anterior.";
  if (m.includes("password") && (m.includes("at least") || m.includes("weak") || m.includes("short")))
    return "La contraseña es muy débil: usa al menos 8 caracteres.";
  if (m.includes("expired") || m.includes("invalid") || m.includes("otp")) return "El código no es válido o ya venció. Pide uno nuevo.";
  if (m.includes("security purposes") || m.includes("rate limit") || m.includes("too many"))
    return "Demasiados intentos seguidos. Espera un minuto y vuelve a probar.";
  if (m.includes("email") && m.includes("valid")) return "Ese correo no parece válido.";
  if (m.includes("fetch") || m.includes("network") || m.includes("failed to")) return "No hay conexión. Revisa tu internet.";
  return "Algo salió mal. Inténtalo de nuevo.";
}

function baseDe(uid: string): Meta {
  const m = leerMeta();
  return m && m.userId === uid ? m : { userId: uid, base: {}, ultimo: null };
}

async function subirFilas(uid: string, claves: ClaveSync[], local: Partial<Record<ClaveSync, string | null>>) {
  if (!supabase || claves.length === 0) return;
  const filas = claves.map((k) => ({ user_id: uid, clave: k, datos: local[k] as string }));
  const { error } = await supabase.from("respaldo").upsert(filas, { onConflict: "user_id,clave" });
  if (error) throw error;
}

const limpio = (email: string) => email.trim().toLowerCase();
const soloDigitos = (codigo: string) => codigo.replace(/\D/g, "");

export function CloudProvider({ children }: { children: React.ReactNode }) {
  const configurado = isSupabaseConfigured && !!supabase;
  const [sesionLista, setSesionLista] = useState(!configurado);
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [estado, setEstado] = useState<EstadoNube>(configurado ? "sin-sesion" : "apagado");
  const [ultimo, setUltimo] = useState<string | null>(null);
  const [restaurando, setRestaurando] = useState(false);
  const [enRecuperacion, setEnRecuperacion] = useState(false);

  const ocupado = useRef(false);
  const detenido = useRef(false);
  const ocultoDesde = useRef<number | null>(null);

  // Sesión: se lee al abrir (sirve sin internet) y se escucha (entrar, salir, renovar)
  useEffect(() => {
    if (!supabase) return;
    let vivo = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!vivo) return;
      setUserId(data.session?.user.id ?? null);
      setEmail(data.session?.user.email ?? null);
      setSesionLista(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_evento, sesion) => {
      // No llamar a Supabase aquí dentro (puede trabarse): solo actualizar el estado
      setUserId(sesion?.user.id ?? null);
      setEmail(sesion?.user.email ?? null);
      setSesionLista(true);
    });
    return () => {
      vivo = false;
      data.subscription.unsubscribe();
    };
  }, []);

  /** Compara todo con la nube; sube y baja lo que haga falta. */
  const sincronizarCompleto = useCallback(async (uid: string) => {
    if (!supabase || ocupado.current || detenido.current) return;
    ocupado.current = true;
    setEstado("sincronizando");
    let recarga = false;
    try {
      const { data, error } = await supabase.from("respaldo").select("clave, datos").eq("user_id", uid);
      if (error) throw error;
      const nube: Partial<Record<ClaveSync, string | null>> = {};
      for (const fila of data ?? []) nube[fila.clave as ClaveSync] = fila.datos as string;

      const local = leerLocal();
      const meta = baseDe(uid);
      const plan = planificar(local, nube, meta.base);

      await subirFilas(uid, plan.subir, local);

      // Nueva base: lo que quedó igual en ambos lados
      const final: Partial<Record<ClaveSync, string | null>> = { ...local };
      for (const k of plan.bajar) final[k] = nube[k] ?? null;
      const base: Meta["base"] = {};
      for (const k of CLAVES_SYNC) {
        const v = final[k];
        if (v != null) base[k] = huella(v);
      }
      const ahora = new Date().toISOString();
      guardarMeta({ userId: uid, base, ultimo: ahora });
      setUltimo(ahora);

      if (plan.bajar.length > 0 && !detenido.current) {
        // Escribir y recargar en el mismo instante: ningún proveedor alcanza a pisar lo bajado
        for (const k of plan.bajar) {
          const v = nube[k];
          if (v != null) localStorage.setItem(k, v);
        }
        recarga = true;
        window.location.reload();
        return;
      }
      setEstado("al-dia");
    } catch (e) {
      setEstado(typeof navigator !== "undefined" && !navigator.onLine ? "sin-conexion" : "error");
      console.warn("[TRENO] respaldo:", e);
    } finally {
      ocupado.current = false;
      if (!recarga) setRestaurando(false);
    }
  }, []);

  /** Sube solo lo que cambió en este aparato desde la última vez. Devuelve si quedó todo guardado. */
  const subirCambios = useCallback(async (uid: string): Promise<boolean> => {
    if (!supabase || ocupado.current || detenido.current) return false;
    const local = leerLocal();
    const meta = baseDe(uid);
    const cambiadas = cambiadasDesde(local, meta.base);
    if (cambiadas.length === 0) return true;
    ocupado.current = true;
    setEstado("sincronizando");
    try {
      await subirFilas(uid, cambiadas, local);
      const base = { ...meta.base };
      for (const k of cambiadas) base[k] = huella(local[k] as string);
      const ahora = new Date().toISOString();
      guardarMeta({ userId: uid, base, ultimo: ahora });
      setUltimo(ahora);
      setEstado("al-dia");
      return true;
    } catch (e) {
      setEstado(typeof navigator !== "undefined" && !navigator.onLine ? "sin-conexion" : "error");
      console.warn("[TRENO] respaldo:", e);
      return false;
    } finally {
      ocupado.current = false;
    }
  }, []);

  // Con sesión: sincroniza al entrar y luego vigila los cambios
  useEffect(() => {
    if (!configurado) return;
    if (!userId) {
      setEstado("sin-sesion");
      return;
    }
    detenido.current = false;
    setUltimo(baseDe(userId).ultimo);
    void sincronizarCompleto(userId);

    const intervalo = window.setInterval(() => void subirCambios(userId), CADA_MS);
    const alCambiarVista = () => {
      if (document.visibilityState === "hidden") {
        ocultoDesde.current = Date.now();
        void subirCambios(userId);
      } else {
        const fuera = ocultoDesde.current ? Date.now() - ocultoDesde.current : 0;
        ocultoDesde.current = null;
        if (fuera > VOLVER_TRAS_MS) void sincronizarCompleto(userId);
      }
    };
    const alVolverInternet = () => void sincronizarCompleto(userId);
    document.addEventListener("visibilitychange", alCambiarVista);
    window.addEventListener("online", alVolverInternet);
    return () => {
      window.clearInterval(intervalo);
      document.removeEventListener("visibilitychange", alCambiarVista);
      window.removeEventListener("online", alVolverInternet);
    };
  }, [configurado, userId, sincronizarCompleto, subirCambios]);

  // Seguro: la pantalla "Preparando tu cuenta" nunca se queda pegada
  useEffect(() => {
    if (!restaurando) return;
    const t = window.setTimeout(() => setRestaurando(false), 15000);
    return () => window.clearTimeout(t);
  }, [restaurando]);

  // ---------- Cuenta ----------

  const sinConfig: Resultado = { ok: false, error: "Las cuentas aún no están activadas." };

  const crearCuenta = useCallback(async (correo: string, clave: string): Promise<Resultado> => {
    if (!supabase) return sinConfig;
    const { data, error } = await supabase.auth.signUp({ email: limpio(correo), password: clave });
    if (error) {
      const msg = traducirError(error.message);
      return { ok: false, error: msg, yaExiste: msg.startsWith("Ese correo ya tiene") };
    }
    // Supabase no revela si el correo ya existía: devuelve un usuario sin identidades
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0)
      return { ok: false, yaExiste: true, error: "Ese correo ya tiene una cuenta. Inicia sesión." };
    return { ok: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verificarRegistro = useCallback(async (correo: string, codigo: string): Promise<Resultado> => {
    if (!supabase) return sinConfig;
    setRestaurando(true);
    const { error } = await supabase.auth.verifyOtp({ email: limpio(correo), token: soloDigitos(codigo), type: "signup" });
    if (error) {
      setRestaurando(false);
      return { ok: false, error: traducirError(error.message) };
    }
    return { ok: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reenviarRegistro = useCallback(async (correo: string): Promise<Resultado> => {
    if (!supabase) return sinConfig;
    const { error } = await supabase.auth.resend({ type: "signup", email: limpio(correo) });
    return error ? { ok: false, error: traducirError(error.message) } : { ok: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const iniciarSesion = useCallback(async (correo: string, clave: string): Promise<Resultado> => {
    if (!supabase) return sinConfig;
    setRestaurando(true);
    const { error } = await supabase.auth.signInWithPassword({ email: limpio(correo), password: clave });
    if (error) {
      setRestaurando(false);
      const sinVerificar = (error.message || "").toLowerCase().includes("email not confirmed");
      return { ok: false, sinVerificar, error: traducirError(error.message) };
    }
    return { ok: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pedirRecuperacion = useCallback(async (correo: string): Promise<Resultado> => {
    if (!supabase) return sinConfig;
    const { error } = await supabase.auth.resetPasswordForEmail(limpio(correo));
    return error ? { ok: false, error: traducirError(error.message) } : { ok: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const recuperarConCodigo = useCallback(
    async (correo: string, codigo: string, nuevaClave: string): Promise<Resultado> => {
      if (!supabase) return sinConfig;
      // El código abre sesión: la pantalla de acceso se mantiene hasta guardar la contraseña nueva
      setEnRecuperacion(true);
      const v = await supabase.auth.verifyOtp({ email: limpio(correo), token: soloDigitos(codigo), type: "recovery" });
      if (v.error) {
        setEnRecuperacion(false);
        return { ok: false, error: traducirError(v.error.message) };
      }
      const u = await supabase.auth.updateUser({ password: nuevaClave });
      if (u.error) {
        // Ya entró con el código; la contraseña se puede cambiar luego. Se avisa pero se deja pasar.
        setEnRecuperacion(false);
        return { ok: true, error: traducirError(u.error.message) };
      }
      setRestaurando(true);
      setEnRecuperacion(false);
      return { ok: true };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const sincronizarAhora = useCallback(async () => {
    if (userId) await sincronizarCompleto(userId);
  }, [userId, sincronizarCompleto]);

  const cerrarSesion = useCallback(async (): Promise<Resultado> => {
    if (!supabase) return sinConfig;
    if (userId) {
      // Espera a que termine un guardado en curso y sube lo último
      for (let i = 0; i < 20 && ocupado.current; i++) await new Promise((r) => setTimeout(r, 250));
      const guardado = await subirCambios(userId);
      if (!guardado)
        return { ok: false, error: "No se pudo guardar lo último. Conéctate a internet antes de cerrar sesión." };
    }
    detenido.current = true;
    await supabase.auth.signOut();
    limpiarAparato();
    window.location.reload();
    return { ok: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, subirCambios]);

  const borrarRespaldo = useCallback(async () => {
    if (!supabase || !userId) return;
    detenido.current = true;
    try {
      await supabase.from("respaldo").delete().eq("user_id", userId);
    } catch (e) {
      console.warn("[TRENO] no se pudo borrar el respaldo:", e);
    }
    try {
      localStorage.removeItem(META_KEY);
    } catch {
      /* noop */
    }
    await supabase.auth.signOut();
  }, [userId]);

  const valor = useMemo<CloudCtx>(
    () => ({
      configurado,
      sesionLista,
      userId,
      email,
      estado,
      ultimo,
      restaurando,
      enRecuperacion,
      crearCuenta,
      verificarRegistro,
      reenviarRegistro,
      iniciarSesion,
      pedirRecuperacion,
      recuperarConCodigo,
      sincronizarAhora,
      cerrarSesion,
      borrarRespaldo,
    }),
    [
      configurado,
      sesionLista,
      userId,
      email,
      estado,
      ultimo,
      restaurando,
      enRecuperacion,
      crearCuenta,
      verificarRegistro,
      reenviarRegistro,
      iniciarSesion,
      pedirRecuperacion,
      recuperarConCodigo,
      sincronizarAhora,
      cerrarSesion,
      borrarRespaldo,
    ]
  );

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useCloud(): CloudCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCloud debe usarse dentro de CloudProvider");
  return c;
}

/** "hace 2 min", "hace 3 h"… para mostrar el último respaldo. */
export function haceCuanto(iso: string | null): string {
  if (!iso) return "todavía no";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "hace un momento";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} d`;
}
