-- TRENO · 004 · Nadie puede validar su propio check-in.
-- Validar el gesto = una reacción con ✅ (U+2705). Solo puede hacerlo otra persona
-- (un amigo que ve el evento), nunca la autora del check-in. Se ejecuta después de la 003.

-- 1) Limpia validaciones propias que pudieran existir.
DELETE FROM public.reacciones r
USING public.actividad a
WHERE r.evento_id = a.id
  AND r.user_id = a.user_id
  AND r.emoji = E'✅';

-- 2) Regla de inserción: reaccionar a lo que ves, y ✅ solo si el evento NO es tuyo.
DROP POLICY IF EXISTS "Reacciones: reaccionar a lo que ves" ON public.reacciones;
CREATE POLICY "Reacciones: reaccionar a lo que ves" ON public.reacciones FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND public.puede_ver_evento(evento_id)
    AND (
      emoji <> E'✅'
      OR NOT EXISTS (
        SELECT 1 FROM public.actividad a
        WHERE a.id = evento_id AND a.user_id = (SELECT auth.uid())
      )
    )
  );
