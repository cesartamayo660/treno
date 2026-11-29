import { createClient } from "@supabase/supabase-js";

/**
 * Proyecto Supabase de TRENO. La URL y la clave PUBLICABLE están hechas para ir dentro de la app
 * (cualquiera puede verlas en el navegador): la seguridad la ponen las reglas RLS de cada tabla.
 * Por eso van como valor por defecto y Vercel no necesita configurar nada.
 * Se pueden cambiar con NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY (.env.local).
 * Nunca poner aquí la clave secreta (service_role / sb_secret_…).
 */
const URL_POR_DEFECTO = "https://fylcxaagxgahmpncxagh.supabase.co";
const CLAVE_PUBLICA_POR_DEFECTO = "sb_publishable_PPUG8q6pcnQoHlkKVYNPMA_2gRxT7AK";

const valido = (v: string | undefined) => Boolean(v) && !v!.includes("[PEGAR");

const supabaseUrl = valido(process.env.NEXT_PUBLIC_SUPABASE_URL) ? process.env.NEXT_PUBLIC_SUPABASE_URL! : URL_POR_DEFECTO;
const supabaseAnonKey = valido(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  : CLAVE_PUBLICA_POR_DEFECTO;

export const isSupabaseConfigured = supabaseUrl.startsWith("http") && supabaseAnonKey.length > 0;

export const supabase = isSupabaseConfigured ? createClient(supabaseUrl, supabaseAnonKey) : null;
