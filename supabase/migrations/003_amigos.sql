-- ============================================================================
-- TRENO — Amigos reales (Crew): código de amigo, solicitudes, actividad,
-- reacciones y comentarios. Se ejecuta después de la 002.
--
-- Seguridad (RLS):
--  · Tu perfil público (nombre, código y puntos) lo ven solo tú, tus amigos y
--    quien tenga una solicitud contigo.
--  · La actividad (check-ins, récords) solo la ven tú y tus amigos aceptados.
--  · Enviar y responder solicitudes se hace con funciones del servidor, para que
--    nadie pueda fabricar una amistad desde el celular.
-- ============================================================================

-- ---------- Código de amigo ----------
-- 6 caracteres sin letras confusas (sin I, O, 0, 1)
CREATE OR REPLACE FUNCTION public.nuevo_codigo() RETURNS TEXT
LANGUAGE plpgsql VOLATILE SET search_path = '' AS $$
DECLARE
  alfabeto TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c TEXT;
BEGIN
  LOOP
    c := '';
    FOR i IN 1..6 LOOP
      c := c || substr(alfabeto, 1 + floor(random() * length(alfabeto))::INT, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.perfiles p WHERE p.codigo = c);
  END LOOP;
  RETURN c;
END;
$$;

-- ---------- Perfil público ----------
CREATE TABLE IF NOT EXISTS public.perfiles (
  user_id     UUID        PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  codigo      TEXT        NOT NULL UNIQUE DEFAULT public.nuevo_codigo(),
  nombre      TEXT        NOT NULL DEFAULT 'Atleta' CHECK (char_length(nombre) BETWEEN 1 AND 60),
  stats       JSONB       NOT NULL DEFAULT '{}'::jsonb,
  actualizado TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------- Amistades ----------
CREATE TABLE IF NOT EXISTS public.amistades (
  id     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  de     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  para   UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  estado TEXT        NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aceptada')),
  creado TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (de <> para)
);
-- Una sola relación por pareja, sin importar quién la envió
CREATE UNIQUE INDEX IF NOT EXISTS amistades_pareja ON public.amistades (LEAST(de, para), GREATEST(de, para));
CREATE INDEX IF NOT EXISTS amistades_para ON public.amistades (para);

-- ---------- Actividad del Crew ----------
CREATE TABLE IF NOT EXISTS public.actividad (
  id        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   UUID        NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  tipo      TEXT        NOT NULL CHECK (tipo IN ('checkin', 'pr', 'racha', 'logro', 'reto')),
  titulo    TEXT        NOT NULL CHECK (char_length(titulo) <= 140),
  subtitulo TEXT        NOT NULL DEFAULT '' CHECK (char_length(subtitulo) <= 240),
  gesto     TEXT        CHECK (char_length(gesto) <= 60),
  foto      TEXT        CHECK (octet_length(foto) <= 400000),
  creado    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS actividad_usuario ON public.actividad (user_id, creado DESC);

CREATE TABLE IF NOT EXISTS public.reacciones (
  evento_id UUID        NOT NULL REFERENCES public.actividad(id) ON DELETE CASCADE,
  user_id   UUID        NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  emoji     TEXT        NOT NULL CHECK (char_length(emoji) <= 8),
  creado    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (evento_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS public.comentarios (
  id        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  evento_id UUID        NOT NULL REFERENCES public.actividad(id) ON DELETE CASCADE,
  user_id   UUID        NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  texto     TEXT        NOT NULL CHECK (char_length(texto) BETWEEN 1 AND 140),
  creado    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS comentarios_evento ON public.comentarios (evento_id, creado);

-- ---------- Ayudantes de seguridad ----------
CREATE OR REPLACE FUNCTION public.es_amigo(a UUID, b UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.amistades x
    WHERE x.estado = 'aceptada' AND ((x.de = a AND x.para = b) OR (x.de = b AND x.para = a))
  );
$$;

CREATE OR REPLACE FUNCTION public.tiene_relacion(a UUID, b UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.amistades x
    WHERE (x.de = a AND x.para = b) OR (x.de = b AND x.para = a)
  );
$$;

CREATE OR REPLACE FUNCTION public.puede_ver_evento(ev UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.actividad a
    WHERE a.id = ev AND (a.user_id = auth.uid() OR public.es_amigo(auth.uid(), a.user_id))
  );
$$;

-- El código y el dueño de un perfil no se pueden cambiar
CREATE OR REPLACE FUNCTION public.perfil_inmutable() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.codigo := OLD.codigo;
  NEW.user_id := OLD.user_id;
  NEW.actualizado := NOW();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS perfil_inmutable ON public.perfiles;
CREATE TRIGGER perfil_inmutable BEFORE UPDATE ON public.perfiles
  FOR EACH ROW EXECUTE FUNCTION public.perfil_inmutable();

-- ---------- RLS ----------
ALTER TABLE public.perfiles    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.amistades   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.actividad   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reacciones  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comentarios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Perfiles: ver propio, amigos y solicitudes" ON public.perfiles;
CREATE POLICY "Perfiles: ver propio, amigos y solicitudes" ON public.perfiles FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.tiene_relacion((SELECT auth.uid()), user_id));
DROP POLICY IF EXISTS "Perfiles: crear el propio" ON public.perfiles;
CREATE POLICY "Perfiles: crear el propio" ON public.perfiles FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Perfiles: editar el propio" ON public.perfiles;
CREATE POLICY "Perfiles: editar el propio" ON public.perfiles FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

-- Amistades: se ven y se borran (rechazar, cancelar, eliminar) solo las propias.
-- Crear y aceptar va por funciones del servidor (no hay política de INSERT/UPDATE).
DROP POLICY IF EXISTS "Amistades: ver las propias" ON public.amistades;
CREATE POLICY "Amistades: ver las propias" ON public.amistades FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IN (de, para));
DROP POLICY IF EXISTS "Amistades: borrar las propias" ON public.amistades;
CREATE POLICY "Amistades: borrar las propias" ON public.amistades FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) IN (de, para));

DROP POLICY IF EXISTS "Actividad: ver propia y de amigos" ON public.actividad;
CREATE POLICY "Actividad: ver propia y de amigos" ON public.actividad FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.es_amigo((SELECT auth.uid()), user_id));
DROP POLICY IF EXISTS "Actividad: publicar la propia" ON public.actividad;
CREATE POLICY "Actividad: publicar la propia" ON public.actividad FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Actividad: borrar la propia" ON public.actividad;
CREATE POLICY "Actividad: borrar la propia" ON public.actividad FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Reacciones: ver si ves el evento" ON public.reacciones;
CREATE POLICY "Reacciones: ver si ves el evento" ON public.reacciones FOR SELECT TO authenticated
  USING (public.puede_ver_evento(evento_id));
DROP POLICY IF EXISTS "Reacciones: reaccionar a lo que ves" ON public.reacciones;
CREATE POLICY "Reacciones: reaccionar a lo que ves" ON public.reacciones FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.puede_ver_evento(evento_id));
DROP POLICY IF EXISTS "Reacciones: quitar la propia" ON public.reacciones;
CREATE POLICY "Reacciones: quitar la propia" ON public.reacciones FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Comentarios: ver si ves el evento" ON public.comentarios;
CREATE POLICY "Comentarios: ver si ves el evento" ON public.comentarios FOR SELECT TO authenticated
  USING (public.puede_ver_evento(evento_id));
DROP POLICY IF EXISTS "Comentarios: comentar lo que ves" ON public.comentarios;
CREATE POLICY "Comentarios: comentar lo que ves" ON public.comentarios FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.puede_ver_evento(evento_id));
DROP POLICY IF EXISTS "Comentarios: borrar el propio" ON public.comentarios;
CREATE POLICY "Comentarios: borrar el propio" ON public.comentarios FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- ---------- Funciones de amistad ----------
CREATE OR REPLACE FUNCTION public.limpiar_codigo(p TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

-- Ver a quién pertenece un código antes de enviar la solicitud (solo el nombre)
CREATE OR REPLACE FUNCTION public.buscar_por_codigo(p_codigo TEXT)
RETURNS TABLE (user_id UUID, nombre TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.user_id, p.nombre FROM public.perfiles p
  WHERE p.codigo = public.limpiar_codigo(p_codigo) AND p.user_id <> auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.enviar_solicitud(p_codigo TEXT) RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  yo UUID := auth.uid();
  otro UUID;
  nom TEXT;
  fila public.amistades;
BEGIN
  IF yo IS NULL THEN RAISE EXCEPTION 'sin sesión'; END IF;
  SELECT p.user_id, p.nombre INTO otro, nom FROM public.perfiles p WHERE p.codigo = public.limpiar_codigo(p_codigo);
  IF otro IS NULL THEN RETURN json_build_object('resultado', 'no_existe'); END IF;
  IF otro = yo THEN RETURN json_build_object('resultado', 'eres_tu'); END IF;

  SELECT * INTO fila FROM public.amistades a WHERE (a.de = yo AND a.para = otro) OR (a.de = otro AND a.para = yo);
  IF FOUND THEN
    IF fila.estado = 'aceptada' THEN RETURN json_build_object('resultado', 'ya_amigos', 'nombre', nom); END IF;
    -- Si esa persona ya te había enviado una, se aceptan las dos de una vez
    IF fila.de = otro THEN
      UPDATE public.amistades SET estado = 'aceptada' WHERE id = fila.id;
      RETURN json_build_object('resultado', 'aceptada', 'nombre', nom);
    END IF;
    RETURN json_build_object('resultado', 'ya_enviada', 'nombre', nom);
  END IF;

  IF (SELECT count(*) FROM public.amistades a WHERE a.de = yo AND a.estado = 'pendiente') >= 50 THEN
    RETURN json_build_object('resultado', 'limite');
  END IF;
  INSERT INTO public.amistades (de, para) VALUES (yo, otro);
  RETURN json_build_object('resultado', 'enviada', 'nombre', nom);
END;
$$;

-- Aceptar (solo quien la recibió) o rechazar una solicitud
CREATE OR REPLACE FUNCTION public.responder_solicitud(p_id UUID, p_aceptar BOOLEAN) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_aceptar THEN
    UPDATE public.amistades SET estado = 'aceptada'
    WHERE id = p_id AND para = auth.uid() AND estado = 'pendiente';
  ELSE
    DELETE FROM public.amistades WHERE id = p_id AND para = auth.uid() AND estado = 'pendiente';
  END IF;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.buscar_por_codigo(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enviar_solicitud(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.responder_solicitud(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_por_codigo(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.enviar_solicitud(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.responder_solicitud(UUID, BOOLEAN) TO authenticated;
REVOKE ALL ON FUNCTION public.es_amigo(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tiene_relacion(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.puede_ver_evento(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_amigo(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tiene_relacion(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.puede_ver_evento(UUID) TO authenticated;
