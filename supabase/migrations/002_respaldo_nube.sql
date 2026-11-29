-- ============================================================================
-- TRENO — Respaldo en la nube (fase 2, paso 1)
-- ----------------------------------------------------------------------------
-- Guarda una copia de los datos de la app de cada usuario (lo mismo que hoy vive
-- en localStorage) para no perderlos y abrirlos en otro celular.
-- Cada fila = una "caja" de datos (perfil, entrenamientos, fotos…) de un usuario.
--
-- Esta migración es INDEPENDIENTE: se puede ejecutar sola en el SQL Editor de
-- Supabase. La 001 (tablas relacionales del Crew real) queda para más adelante.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.respaldo (
  user_id     UUID        NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  clave       TEXT        NOT NULL CHECK (clave IN (
                'treno:v2',           -- perfil, Crew, feed y tema
                'treno:training:v1',  -- rutinas, historial y sesión activa
                'treno:photos',       -- fotos de progreso (comprimidas)
                'treno:crews',        -- Crews creados
                'treno:badges:v1',    -- fecha de cada insignia
                'treno:creature:v1'   -- última etapa vista de la criatura
              )),
  datos       TEXT        NOT NULL CHECK (octet_length(datos) <= 5000000),
  actualizado TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, clave)
);

COMMENT ON TABLE public.respaldo IS 'Copia de los datos locales de TRENO por usuario. Solo el dueño puede leerla o cambiarla.';

-- Seguridad: cada persona SOLO ve y toca sus propias filas
ALTER TABLE public.respaldo ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Respaldo: leer lo propio" ON public.respaldo;
CREATE POLICY "Respaldo: leer lo propio" ON public.respaldo
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Respaldo: crear lo propio" ON public.respaldo;
CREATE POLICY "Respaldo: crear lo propio" ON public.respaldo
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Respaldo: actualizar lo propio" ON public.respaldo;
CREATE POLICY "Respaldo: actualizar lo propio" ON public.respaldo
  FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Respaldo: borrar lo propio" ON public.respaldo;
CREATE POLICY "Respaldo: borrar lo propio" ON public.respaldo
  FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- La hora de actualización la pone el servidor (no se puede falsear desde el celular)
CREATE OR REPLACE FUNCTION public.respaldo_tocar() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.actualizado := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS respaldo_tocar ON public.respaldo;
CREATE TRIGGER respaldo_tocar BEFORE INSERT OR UPDATE ON public.respaldo
  FOR EACH ROW EXECUTE FUNCTION public.respaldo_tocar();
