-- ============================================================================
-- ProntoYA · Contraoferta de oficinas en lotes de tienda + cupo único + seguridad
-- 1. Columnas `es_contraoferta` y `mensaje` en `public.postulaciones_lotes`
-- 2. Unificación de `uso_plan()`, `fn_limitar_postulaciones_24h()` y
--    `fn_validar_insert_propuesta()` para que postular y contraofertar compartan
--    el mismo gasto de cupos (`postulaciones_max`).
-- 3. Revocación de EXECUTE público en funciones de trigger internas.
-- ============================================================================

ALTER TABLE public.postulaciones_lotes
  ADD COLUMN IF NOT EXISTS es_contraoferta boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mensaje text NULL;

CREATE OR REPLACE FUNCTION public.uso_plan()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'postulaciones_pendientes',
      (SELECT count(*) FROM public.postulaciones_lotes
       WHERE taller_id = auth.uid() AND created_at >= now() - interval '24 hours')
      + (SELECT count(*) FROM public.voladora_postulaciones
         WHERE postulante_id = auth.uid() AND created_at >= now() - interval '24 hours')
      + (SELECT count(*) FROM public.propuestas
         WHERE emisor_id = auth.uid() AND created_at >= now() - interval '24 hours'),
    'postulaciones_reset_en',
      (SELECT to_char(min(reset_en), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
       FROM (
         SELECT created_at + interval '24 hours' AS reset_en
         FROM public.postulaciones_lotes
         WHERE taller_id = auth.uid() AND created_at >= now() - interval '24 hours'
         UNION ALL
         SELECT created_at + interval '24 hours'
         FROM public.voladora_postulaciones
         WHERE postulante_id = auth.uid() AND created_at >= now() - interval '24 hours'
         UNION ALL
         SELECT created_at + interval '24 hours'
         FROM public.propuestas
         WHERE emisor_id = auth.uid() AND created_at >= now() - interval '24 hours'
       ) recientes),
    'voladoras_activas',
      (SELECT count(*) FROM public.voladoras WHERE creador_id = auth.uid() AND estado = 'Activo' AND vence_en > now()),
    'anuncios_activos',
      (SELECT count(*) FROM public.publicaciones WHERE creador_id = auth.uid() AND estado = 'Activo'),
    'ofertas_corte_activas',
      (SELECT count(*) FROM public.publicaciones WHERE creador_id = auth.uid() AND estado = 'Activo' AND tipo_publicacion = 'busco_corte'),
    'vip_mes',
      (SELECT count(*) FROM public.publicaciones WHERE creador_id = auth.uid() AND (destacado OR es_vip)
       AND coalesce(destacado_en, created_at) >= date_trunc('month', now())),
    'operarios_activos',
      (SELECT count(*) FROM public.empleados WHERE empleador_id = auth.uid() AND estado = 'Activo')
  )
$function$;

CREATE OR REPLACE FUNCTION public.fn_limitar_postulaciones_24h()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid;
  v_tope int;
  v_usadas int;
BEGIN
  IF tg_table_name = 'postulaciones_lotes' THEN
    v_uid := NEW.taller_id;
  ELSE
    v_uid := NEW.postulante_id;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_uid::text));

  v_tope := public._limite_de(v_uid, 'postulaciones_max');
  IF v_tope IS NOT NULL THEN
    SELECT
      (SELECT count(*) FROM public.postulaciones_lotes
       WHERE taller_id = v_uid AND created_at >= now() - interval '24 hours')
      + (SELECT count(*) FROM public.voladora_postulaciones
         WHERE postulante_id = v_uid AND created_at >= now() - interval '24 hours')
      + (SELECT count(*) FROM public.propuestas
         WHERE emisor_id = v_uid AND created_at >= now() - interval '24 hours')
    INTO v_usadas;

    IF v_usadas >= v_tope THEN
      RAISE EXCEPTION 'Alcanzaste el máximo de postulaciones y contraofertas de tu plan en las últimas 24 horas. Tus cupos se liberan automáticamente al cumplirse el plazo.'
        USING errcode = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_validar_insert_propuesta()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rol_emisor text;
  v_rol_receptor text;
  v_estado_receptor text;
  v_pub_creador uuid;
  v_pub_tipo text;
  v_pub_estado text;
  v_ultimo_rechazo timestamptz;
  v_tope int;
  v_usadas int;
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

  -- Valida el mismo cupo global de postulaciones/propuestas en 24h
  PERFORM pg_advisory_xact_lock(hashtext(NEW.emisor_id::text));
  v_tope := public._limite_de(NEW.emisor_id, 'postulaciones_max');
  IF v_tope IS NOT NULL THEN
    SELECT
      (SELECT count(*) FROM public.postulaciones_lotes
       WHERE taller_id = NEW.emisor_id AND created_at >= now() - interval '24 hours')
      + (SELECT count(*) FROM public.voladora_postulaciones
         WHERE postulante_id = NEW.emisor_id AND created_at >= now() - interval '24 hours')
      + (SELECT count(*) FROM public.propuestas
         WHERE emisor_id = NEW.emisor_id AND created_at >= now() - interval '24 hours')
    INTO v_usadas;

    IF v_usadas >= v_tope THEN
      RAISE EXCEPTION 'Alcanzaste el máximo de postulaciones y propuestas de tu plan en las últimas 24 horas.'
        USING errcode = 'P0001';
    END IF;
  END IF;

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
$function$;

-- Revoca EXECUTE directo sobre funciones internas de trigger (siguen operando como triggers)
REVOKE ALL ON FUNCTION public.fn_limitar_asignaciones_erp() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_limitar_cortes_manuales() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_limitar_empleados() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_limitar_postulaciones_24h() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_ocultar_publicacion_por_asignacion() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_ocultar_publicacion_por_postulacion() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
