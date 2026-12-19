-- Sistema unificado de propuestas (empleo, lote, corte)
-- Tabla, índices, RLS, guards de cliente y RPCs atómicas.

CREATE TABLE IF NOT EXISTS public.propuestas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo text NOT NULL CHECK (tipo IN ('empleo', 'lote', 'corte')),
  estado text NOT NULL DEFAULT 'pendiente' CHECK (
    estado IN (
      'pendiente',
      'aceptada',
      'rechazada',
      'retirada',
      'expirada',
      'cerrada_por_aceptacion'
    )
  ),
  emisor_id uuid NOT NULL REFERENCES public.perfiles(id) ON DELETE CASCADE,
  receptor_id uuid NOT NULL REFERENCES public.perfiles(id) ON DELETE CASCADE,
  publicacion_id uuid NULL REFERENCES public.publicaciones(id) ON DELETE SET NULL,
  condiciones jsonb NOT NULL DEFAULT '{}'::jsonb,
  contraoferta jsonb NULL,
  mensaje text NULL,
  whatsapp_habilitado_receptor boolean NOT NULL DEFAULT false,
  whatsapp_habilitado_en timestamptz NULL,
  motivo_cierre text NULL,
  expira_en timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  respondida_en timestamptz NULL,
  aceptada_en timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT propuestas_emisor_receptor_diff CHECK (emisor_id <> receptor_id),
  CONSTRAINT propuestas_condiciones_obj CHECK (jsonb_typeof(condiciones) = 'object'),
  CONSTRAINT propuestas_contraoferta_obj CHECK (contraoferta IS NULL OR jsonb_typeof(contraoferta) = 'object'),
  CONSTRAINT propuestas_mensaje_len CHECK (mensaje IS NULL OR char_length(mensaje) <= 1000),
  CONSTRAINT propuestas_motivo_cierre_len CHECK (motivo_cierre IS NULL OR char_length(motivo_cierre) <= 500)
);

-- Índice único parcial para bloquear duplicados pendientes activos
CREATE UNIQUE INDEX IF NOT EXISTS propuestas_pendiente_unica_idx
  ON public.propuestas (
    tipo,
    emisor_id,
    receptor_id,
    COALESCE(publicacion_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE estado = 'pendiente';

-- Índices de bandeja y expiración
CREATE INDEX IF NOT EXISTS propuestas_receptor_estado_created_idx
  ON public.propuestas (receptor_id, estado, created_at DESC);

CREATE INDEX IF NOT EXISTS propuestas_emisor_estado_created_idx
  ON public.propuestas (emisor_id, estado, created_at DESC);

CREATE INDEX IF NOT EXISTS propuestas_expira_pendiente_idx
  ON public.propuestas (expira_en)
  WHERE estado = 'pendiente';

CREATE INDEX IF NOT EXISTS propuestas_publicacion_idx
  ON public.propuestas (publicacion_id)
  WHERE publicacion_id IS NOT NULL;

-- =====================================================================
-- RLS y permisos de tabla
-- =====================================================================
ALTER TABLE public.propuestas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.propuestas FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.propuestas TO authenticated;

DROP POLICY IF EXISTS propuestas_select_participantes ON public.propuestas;
CREATE POLICY propuestas_select_participantes
  ON public.propuestas
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = emisor_id
    OR (SELECT auth.uid()) = receptor_id
    OR public.es_admin()
  );

DROP POLICY IF EXISTS propuestas_insert_emisor ON public.propuestas;
CREATE POLICY propuestas_insert_emisor
  ON public.propuestas
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = emisor_id
    AND emisor_id <> receptor_id
    AND estado = 'pendiente'
    AND whatsapp_habilitado_receptor = false
    AND whatsapp_habilitado_en IS NULL
    AND respondida_en IS NULL
    AND aceptada_en IS NULL
  );

DROP POLICY IF EXISTS propuestas_update_participantes ON public.propuestas;
CREATE POLICY propuestas_update_participantes
  ON public.propuestas
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT auth.uid()) IN (emisor_id, receptor_id)
    AND estado = 'pendiente'
  )
  WITH CHECK (
    (SELECT auth.uid()) IN (emisor_id, receptor_id)
    AND estado IN ('pendiente', 'rechazada', 'retirada', 'expirada')
  );

-- =====================================================================
-- Triggers de validación y protección de estado
-- =====================================================================
CREATE OR REPLACE FUNCTION public.fn_validar_insert_propuesta()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rol_emisor text;
  v_rol_receptor text;
  v_estado_receptor text;
  v_pub_creador uuid;
  v_pub_tipo text;
  v_pub_estado text;
  v_ultimo_rechazo timestamptz;
BEGIN
  IF public.es_privilegiado() THEN
    RETURN NEW;
  END IF;

  NEW.estado := 'pendiente';
  NEW.whatsapp_habilitado_receptor := false;
  NEW.whatsapp_habilitado_en := NULL;
  NEW.respondida_en := NULL;
  NEW.aceptada_en := NULL;
  NEW.contraoferta := NULL;
  NEW.motivo_cierre := NULL;
  NEW.expira_en := now() + interval '7 days';
  NEW.created_at := now();
  NEW.updated_at := now();

  SELECT rol INTO v_rol_emisor
  FROM public.perfiles
  WHERE id = NEW.emisor_id;

  SELECT rol, estado_cuenta INTO v_rol_receptor, v_estado_receptor
  FROM public.perfiles
  WHERE id = NEW.receptor_id;

  IF v_rol_emisor IS NULL OR v_rol_receptor IS NULL THEN
    RAISE EXCEPTION 'Participante no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_estado_receptor IS DISTINCT FROM 'activa' THEN
    RAISE EXCEPTION 'La cuenta destinataria no está activa.' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.publicacion_id IS NOT NULL THEN
    SELECT creador_id, tipo_publicacion, estado
    INTO v_pub_creador, v_pub_tipo, v_pub_estado
    FROM public.publicaciones
    WHERE id = NEW.publicacion_id;

    IF v_pub_creador IS NULL THEN
      RAISE EXCEPTION 'Publicación no encontrada.' USING ERRCODE = 'P0001';
    END IF;

    IF lower(coalesce(v_pub_estado, '')) NOT IN ('activo', 'activa') THEN
      RAISE EXCEPTION 'Este anuncio ya no está activo.' USING ERRCODE = 'P0001';
    END IF;

    IF NEW.tipo = 'empleo' AND v_pub_tipo = 'busco_trabajo' AND v_pub_creador <> NEW.receptor_id THEN
      RAISE EXCEPTION 'La propuesta de empleo debe dirigirse al autor del anuncio.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF NEW.tipo = 'empleo' THEN
    IF v_rol_emisor NOT IN ('tienda', 'oficina') OR v_rol_receptor <> 'funcionario' THEN
      RAISE EXCEPTION 'Las ofertas de empleo solo pueden enviarse de tienda u oficina hacia un operario.'
        USING ERRCODE = 'P0001';
    END IF;
  ELSIF NEW.tipo = 'lote' THEN
    IF v_rol_emisor <> 'tienda' OR v_rol_receptor <> 'oficina' THEN
      RAISE EXCEPTION 'Las propuestas de lote deben enviarse de tienda hacia una oficina o taller.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Cooldown de 24h tras rechazo para la misma combinación
  SELECT MAX(coalesce(respondida_en, updated_at, created_at))
  INTO v_ultimo_rechazo
  FROM public.propuestas
  WHERE tipo = NEW.tipo
    AND emisor_id = NEW.emisor_id
    AND receptor_id = NEW.receptor_id
    AND COALESCE(publicacion_id, '00000000-0000-0000-0000-000000000000'::uuid)
      = COALESCE(NEW.publicacion_id, '00000000-0000-0000-0000-000000000000'::uuid)
    AND estado = 'rechazada';

  IF v_ultimo_rechazo IS NOT NULL AND v_ultimo_rechazo > (now() - interval '24 hours') THEN
    RAISE EXCEPTION 'Debes esperar 24 horas después de un rechazo para enviar otra propuesta similar.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_propuestas_before_insert ON public.propuestas;
CREATE TRIGGER trg_propuestas_before_insert
  BEFORE INSERT ON public.propuestas
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_validar_insert_propuesta();

REVOKE ALL ON FUNCTION public.fn_validar_insert_propuesta() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_guard_propuesta()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF public.es_privilegiado() THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF v_uid IS NULL OR v_uid NOT IN (OLD.emisor_id, OLD.receptor_id) THEN
    RAISE EXCEPTION 'No tienes permiso para modificar esta propuesta.' USING ERRCODE = '42501';
  END IF;

  IF OLD.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Solo se pueden modificar propuestas pendientes.' USING ERRCODE = 'P0001';
  END IF;

  -- Identidad e inmutables
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tipo IS DISTINCT FROM OLD.tipo
     OR NEW.emisor_id IS DISTINCT FROM OLD.emisor_id
     OR NEW.receptor_id IS DISTINCT FROM OLD.receptor_id
     OR NEW.publicacion_id IS DISTINCT FROM OLD.publicacion_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.aceptada_en IS DISTINCT FROM OLD.aceptada_en
     OR NEW.expira_en IS DISTINCT FROM OLD.expira_en THEN
    RAISE EXCEPTION 'No se pueden alterar los datos base de la propuesta.' USING ERRCODE = '42501';
  END IF;

  -- Bloquear aceptación directa desde el cliente
  IF NEW.estado IN ('aceptada', 'cerrada_por_aceptacion') THEN
    RAISE EXCEPTION 'Usa aceptar_propuesta para aceptar una propuesta.' USING ERRCODE = '42501';
  END IF;

  IF v_uid = OLD.receptor_id THEN
    IF NEW.condiciones IS DISTINCT FROM OLD.condiciones
       OR NEW.mensaje IS DISTINCT FROM OLD.mensaje THEN
      RAISE EXCEPTION 'El receptor no puede editar las condiciones originales; usa contraoferta.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.estado NOT IN ('pendiente', 'rechazada', 'expirada') THEN
      RAISE EXCEPTION 'Transición de estado no permitida para el receptor.' USING ERRCODE = '42501';
    END IF;

    IF NEW.estado = 'expirada' AND OLD.expira_en > now() THEN
      RAISE EXCEPTION 'La propuesta aún no ha expirado.' USING ERRCODE = 'P0001';
    END IF;

    IF NEW.whatsapp_habilitado_receptor IS DISTINCT FROM OLD.whatsapp_habilitado_receptor THEN
      NEW.whatsapp_habilitado_en := CASE
        WHEN NEW.whatsapp_habilitado_receptor THEN coalesce(OLD.whatsapp_habilitado_en, now())
        ELSE NULL
      END;
    ELSE
      NEW.whatsapp_habilitado_en := OLD.whatsapp_habilitado_en;
    END IF;

    IF NEW.estado <> 'pendiente' THEN
      NEW.respondida_en := coalesce(NEW.respondida_en, now());
    END IF;

  ELSIF v_uid = OLD.emisor_id THEN
    IF NEW.whatsapp_habilitado_receptor IS DISTINCT FROM OLD.whatsapp_habilitado_receptor
       OR NEW.whatsapp_habilitado_en IS DISTINCT FROM OLD.whatsapp_habilitado_en THEN
      RAISE EXCEPTION 'Solo el receptor puede habilitar o revocar WhatsApp.' USING ERRCODE = '42501';
    END IF;

    IF NEW.estado NOT IN ('pendiente', 'retirada', 'expirada') THEN
      RAISE EXCEPTION 'El emisor solo puede retirar o ajustar su propuesta pendiente.' USING ERRCODE = '42501';
    END IF;

    IF NEW.estado = 'expirada' AND OLD.expira_en > now() THEN
      RAISE EXCEPTION 'La propuesta aún no ha expirado.' USING ERRCODE = 'P0001';
    END IF;

    IF NEW.estado = 'retirada' THEN
      NEW.respondida_en := coalesce(NEW.respondida_en, now());
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_propuestas_before_update ON public.propuestas;
CREATE TRIGGER trg_propuestas_before_update
  BEFORE UPDATE ON public.propuestas
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_propuesta();

REVOKE ALL ON FUNCTION public.fn_guard_propuesta() FROM PUBLIC, anon, authenticated;

-- =====================================================================
-- RPC: public.aceptar_propuesta
-- =====================================================================
CREATE OR REPLACE FUNCTION public.aceptar_propuesta(
  p_propuesta_id uuid,
  p_pausar_anuncio boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prop public.propuestas%ROWTYPE;
  v_prev text;
  v_emp_id uuid;
  v_emp_estado text;
  v_vinculo_id uuid;
  v_vinculo_estado text;
  v_desc text;
  v_piezas int := 0;
  v_grupo text;
  v_rol_receptor text;
  v_limites jsonb := '{}'::jsonb;
  v_lim_gratis jsonb := '{}'::jsonb;
  v_lim_plan jsonb := '{}'::jsonb;
  v_cupo_corte int;
  v_usados_corte int := 0;
  v_cerradas int := 0;
  v_pausados int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para aceptar una propuesta.' USING ERRCODE = '42501';
  END IF;

  IF p_propuesta_id IS NULL THEN
    RAISE EXCEPTION 'Identificador de propuesta requerido.' USING ERRCODE = 'P0001';
  END IF;

  -- Lock transaccional por propuesta + bloqueo de fila
  PERFORM pg_advisory_xact_lock(hashtext('propuesta:' || p_propuesta_id::text));

  SELECT *
  INTO v_prop
  FROM public.propuestas
  WHERE id = p_propuesta_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Propuesta no encontrada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_prop.receptor_id <> v_uid THEN
    RAISE EXCEPTION 'Solo el destinatario de la propuesta puede aceptarla.' USING ERRCODE = '42501';
  END IF;

  -- Serializa aceptaciones concurrentes del mismo receptor y tipo
  PERFORM pg_advisory_xact_lock(hashtext('propuesta_rx:' || v_prop.tipo || ':' || v_prop.receptor_id::text));

  SELECT *
  INTO v_prop
  FROM public.propuestas
  WHERE id = p_propuesta_id
  FOR UPDATE;

  IF v_prop.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Esta propuesta ya no está pendiente (%).', v_prop.estado USING ERRCODE = 'P0001';
  END IF;

  IF v_prop.expira_en <= now() THEN
    RAISE EXCEPTION 'Esta propuesta expiró y ya no puede aceptarse.' USING ERRCODE = 'P0001';
  END IF;

  v_prev := public._priv_on();
  BEGIN
    IF v_prop.tipo = 'empleo' THEN
      -- Reutilizar o insertar fila activa en public.empleados con postulacion_id = NULL
      SELECT id, estado
      INTO v_emp_id, v_emp_estado
      FROM public.empleados
      WHERE empleador_id = v_prop.emisor_id
        AND funcionario_id = v_prop.receptor_id
      FOR UPDATE;

      IF v_emp_id IS NULL THEN
        INSERT INTO public.empleados (
          empleador_id,
          funcionario_id,
          postulacion_id,
          estado,
          fecha_ingreso,
          fecha_salida
        ) VALUES (
          v_prop.emisor_id,
          v_prop.receptor_id,
          NULL,
          'Activo',
          now(),
          NULL
        );
      ELSIF v_emp_estado IS DISTINCT FROM 'Activo' THEN
        UPDATE public.empleados
        SET estado = 'Activo',
            postulacion_id = NULL,
            fecha_ingreso = now(),
            fecha_salida = NULL
        WHERE id = v_emp_id;
      END IF;

      IF coalesce(p_pausar_anuncio, false) THEN
        UPDATE public.publicaciones
        SET estado = 'Pausado',
            es_vip = false,
            destacado = false,
            destacado_en = NULL
        WHERE creador_id = v_prop.receptor_id
          AND tipo_publicacion = 'busco_trabajo'
          AND lower(coalesce(estado, '')) IN ('activo', 'activa');
        GET DIAGNOSTICS v_pausados = ROW_COUNT;
      END IF;

    ELSIF v_prop.tipo = 'lote' THEN
      -- Asegurar vínculo 'Aceptado' en public.vinculos
      SELECT id, estado
      INTO v_vinculo_id, v_vinculo_estado
      FROM public.vinculos
      WHERE estado IN ('Pendiente', 'Aceptado')
        AND LEAST(solicitante_id, destinatario_id) = LEAST(v_prop.emisor_id, v_prop.receptor_id)
        AND GREATEST(solicitante_id, destinatario_id) = GREATEST(v_prop.emisor_id, v_prop.receptor_id)
      LIMIT 1
      FOR UPDATE;

      IF v_vinculo_id IS NULL THEN
        INSERT INTO public.vinculos (solicitante_id, destinatario_id, estado)
        VALUES (v_prop.emisor_id, v_prop.receptor_id, 'Aceptado');
      ELSIF v_vinculo_estado = 'Pendiente' THEN
        UPDATE public.vinculos
        SET estado = 'Aceptado'
        WHERE id = v_vinculo_id;
      END IF;

      v_desc := NULLIF(btrim(coalesce(v_prop.condiciones ->> 'descripcion_corte', '')), '');
      IF (v_prop.condiciones ->> 'cantidad_piezas') ~ '^\d+(\.\d+)?$' THEN
        v_piezas := floor((v_prop.condiciones ->> 'cantidad_piezas')::numeric)::int;
      ELSE
        v_piezas := 0;
      END IF;

      IF v_desc IS NOT NULL AND v_piezas > 0 THEN
        INSERT INTO public.lotes_asignados (
          tienda_id,
          oficina_id,
          descripcion_corte,
          cantidad_piezas,
          estado,
          fecha_asignacion
        ) VALUES (
          v_prop.emisor_id,
          v_prop.receptor_id,
          v_desc,
          v_piezas,
          'En Proceso',
          now()
        );
      END IF;

    ELSIF v_prop.tipo = 'corte' THEN
      -- Validar cupo desde suscripciones activas + planes.limites (con fallback seguro, sin cobro R$)
      SELECT rol INTO v_rol_receptor
      FROM public.perfiles
      WHERE id = v_prop.receptor_id;

      v_grupo := CASE WHEN v_rol_receptor = 'funcionario' THEN 'operario' ELSE 'empresa' END;

      SELECT coalesce(limites, '{}'::jsonb)
      INTO v_lim_gratis
      FROM public.planes
      WHERE es_gratis = true
        AND activo = true
        AND grupo = v_grupo
      ORDER BY orden
      LIMIT 1;

      SELECT coalesce(pl.limites, '{}'::jsonb)
      INTO v_lim_plan
      FROM public.suscripciones s
      JOIN public.planes pl
        ON pl.id = s.plan_id
       AND pl.grupo = v_grupo
       AND pl.activo = true
       AND pl.es_gratis = false
      WHERE s.perfil_id = v_prop.receptor_id
        AND s.estado = 'Activa'
        AND (s.expira_el IS NULL OR s.expira_el > now())
      ORDER BY s.expira_el DESC NULLS LAST, s.created_at DESC
      LIMIT 1;

      v_limites := coalesce(v_lim_gratis, '{}'::jsonb) || coalesce(v_lim_plan, '{}'::jsonb);

      v_cupo_corte := coalesce(
        NULLIF(v_limites ->> 'max_companeros_corte', '')::int,
        NULLIF(v_limites ->> 'ofertas_corte_max', '')::int,
        CASE WHEN v_rol_receptor = 'funcionario' THEN 1 ELSE 5 END
      );

      IF v_cupo_corte IS NOT NULL THEN
        SELECT count(*)
        INTO v_usados_corte
        FROM public.propuestas
        WHERE tipo = 'corte'
          AND estado = 'aceptada'
          AND (receptor_id = v_prop.receptor_id OR emisor_id = v_prop.receptor_id);

        IF v_usados_corte >= v_cupo_corte THEN
          RAISE EXCEPTION 'Alcanzaste el cupo de % acuerdo(s) de corte de tu plan actual.', v_cupo_corte
            USING ERRCODE = 'P0001';
        END IF;
      END IF;

      -- Crear o asegurar vínculo 'Aceptado'
      SELECT id, estado
      INTO v_vinculo_id, v_vinculo_estado
      FROM public.vinculos
      WHERE estado IN ('Pendiente', 'Aceptado')
        AND LEAST(solicitante_id, destinatario_id) = LEAST(v_prop.emisor_id, v_prop.receptor_id)
        AND GREATEST(solicitante_id, destinatario_id) = GREATEST(v_prop.emisor_id, v_prop.receptor_id)
      LIMIT 1
      FOR UPDATE;

      IF v_vinculo_id IS NULL THEN
        INSERT INTO public.vinculos (solicitante_id, destinatario_id, estado)
        VALUES (v_prop.emisor_id, v_prop.receptor_id, 'Aceptado');
      ELSIF v_vinculo_estado = 'Pendiente' THEN
        UPDATE public.vinculos
        SET estado = 'Aceptado'
        WHERE id = v_vinculo_id;
      END IF;
    END IF;

    UPDATE public.propuestas
    SET estado = 'aceptada',
        respondida_en = coalesce(respondida_en, now()),
        aceptada_en = now(),
        updated_at = now()
    WHERE id = v_prop.id;

    UPDATE public.propuestas
    SET estado = 'cerrada_por_aceptacion',
        motivo_cierre = 'Cerrada automáticamente al aceptar otra propuesta de ' || v_prop.tipo,
        respondida_en = coalesce(respondida_en, now()),
        updated_at = now()
    WHERE receptor_id = v_prop.receptor_id
      AND tipo = v_prop.tipo
      AND estado = 'pendiente'
      AND id <> v_prop.id;
    GET DIAGNOSTICS v_cerradas = ROW_COUNT;

    PERFORM public._priv_off(v_prev);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM public._priv_off(v_prev);
      RAISE;
  END;

  RETURN jsonb_build_object(
    'ok', true,
    'propuesta_id', v_prop.id,
    'tipo', v_prop.tipo,
    'cerradas', v_cerradas,
    'anuncios_pausados', v_pausados
  );
END;
$$;

REVOKE ALL ON FUNCTION public.aceptar_propuesta(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aceptar_propuesta(uuid, boolean) TO authenticated;

-- =====================================================================
-- RPC: public.obtener_whatsapp_propuesta
-- =====================================================================
CREATE OR REPLACE FUNCTION public.obtener_whatsapp_propuesta(p_propuesta_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prop public.propuestas%ROWTYPE;
  v_contraparte_id uuid;
  v_nombre text;
  v_telefono text;
  v_vis text;
  v_perfil_permite boolean := false;
  v_habilitado boolean := false;
  v_digitos text;
  v_enlace text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para consultar el contacto.' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_prop
  FROM public.propuestas
  WHERE id = p_propuesta_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Propuesta no encontrada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_uid NOT IN (v_prop.emisor_id, v_prop.receptor_id) THEN
    RAISE EXCEPTION 'No participas en esta propuesta.' USING ERRCODE = '42501';
  END IF;

  v_contraparte_id := CASE
    WHEN v_uid = v_prop.emisor_id THEN v_prop.receptor_id
    ELSE v_prop.emisor_id
  END;

  SELECT nombre_completo, telefono, coalesce(visibilidad_whatsapp, 'conectados')
  INTO v_nombre, v_telefono, v_vis
  FROM public.perfiles
  WHERE id = v_contraparte_id;

  v_perfil_permite := (v_vis = 'publico')
    OR (
      v_vis = 'conectados'
      AND (
        public.son_conectados(v_uid, v_contraparte_id)
        OR public.tiene_relacion_cercana(v_contraparte_id)
      )
    );

  v_habilitado := (v_prop.whatsapp_habilitado_receptor = true)
    OR (v_prop.estado = 'aceptada')
    OR v_perfil_permite;

  IF NOT v_habilitado THEN
    RETURN jsonb_build_object(
      'habilitado', false,
      'telefono', NULL,
      'enlace', NULL,
      'nombre', v_nombre,
      'motivo', 'El destinatario aún no habilitó su WhatsApp para esta propuesta.'
    );
  END IF;

  v_digitos := regexp_replace(coalesce(v_telefono, ''), '\D', '', 'g');
  IF v_digitos = '' THEN
    RETURN jsonb_build_object(
      'habilitado', false,
      'telefono', NULL,
      'enlace', NULL,
      'nombre', v_nombre,
      'motivo', 'La contraparte no registró un número de WhatsApp.'
    );
  END IF;

  IF char_length(v_digitos) <= 11 THEN
    v_digitos := '55' || v_digitos;
  END IF;
  v_enlace := 'https://wa.me/' || v_digitos;

  RETURN jsonb_build_object(
    'habilitado', true,
    'telefono', v_telefono,
    'enlace', v_enlace,
    'nombre', v_nombre,
    'motivo', NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.obtener_whatsapp_propuesta(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obtener_whatsapp_propuesta(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
