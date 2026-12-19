-- ============================================================================
-- Protege publicaciones con propuestas pendientes o aceptadas (además de
-- postulaciones_lotes activas) frente a ocultamiento y eliminación automática.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.limpiar_publicaciones_antiguas()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_n integer := 0;
BEGIN
  DELETE FROM public.publicaciones p
  WHERE p.created_at <= now() - interval '14 days'
    AND p.estado IN ('Oculto', 'Pausado')
    AND NOT EXISTS (
      SELECT 1 FROM public.postulaciones_lotes x
      WHERE x.publicacion_id = p.id
        AND x.estado IN ('Pendiente', 'Aceptado', 'En Proceso', 'Terminado')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.propuestas pr
      WHERE pr.publicacion_id = p.id
        AND pr.estado IN ('pendiente', 'aceptada')
    );
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

CREATE OR REPLACE FUNCTION public.ocultar_publicaciones_vencidas_feed()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_n integer := 0;
BEGIN
  UPDATE public.publicaciones p
  SET estado = 'Oculto'
  WHERE p.estado = 'Activo'
    AND p.created_at <= now() - interval '7 days'
    AND NOT EXISTS (
      SELECT 1 FROM public.postulaciones_lotes x
      WHERE x.publicacion_id = p.id
        AND x.estado IN ('Pendiente', 'Aceptado', 'En Proceso', 'Terminado')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.propuestas pr
      WHERE pr.publicacion_id = p.id
        AND pr.estado IN ('pendiente', 'aceptada')
    );
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

CREATE OR REPLACE FUNCTION public.procesar_vigencias_anuncios()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  rutas text[] := array[]::text[];
  pub record;
  ocultados int := 0;
  vip_expirados int := 0;
  eliminados int := 0;
BEGIN
  FOR pub IN
    SELECT p.id, vi.ruta
    FROM public.publicaciones p
    JOIN public.vip_imagenes vi ON vi.publicacion_id = p.id
    WHERE (coalesce(p.es_vip, false) OR coalesce(p.destacado, false))
      AND (
        coalesce(p.destacado_en, p.created_at) <= now() - interval '24 hours'
        OR (
          p.created_at <= now() - interval '7 days'
          AND NOT EXISTS (
            SELECT 1 FROM public.postulaciones_lotes pl
            WHERE pl.publicacion_id = p.id
              AND pl.estado IN ('Pendiente', 'Aceptado', 'Asignado', 'En Proceso', 'Terminado', 'Cerrado')
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.propuestas pr
            WHERE pr.publicacion_id = p.id
              AND pr.estado IN ('pendiente', 'aceptada')
          )
        )
      )
  LOOP
    IF pub.ruta IS NOT NULL THEN
      rutas := array_append(rutas, pub.ruta);
    END IF;
  END LOOP;

  WITH expirados AS (
    UPDATE public.publicaciones p
    SET es_vip = false, destacado = false, destacado_en = NULL
    WHERE (coalesce(p.es_vip, false) OR coalesce(p.destacado, false))
      AND coalesce(p.destacado_en, p.created_at) <= now() - interval '24 hours'
    RETURNING p.id
  )
  SELECT count(*) INTO vip_expirados FROM expirados;

  DELETE FROM public.vip_imagenes vi
  WHERE vi.publicacion_id IN (
    SELECT p.id FROM public.publicaciones p
    WHERE (NOT coalesce(p.es_vip, false) AND NOT coalesce(p.destacado, false))
       OR (
         p.created_at <= now() - interval '7 days'
         AND NOT EXISTS (
           SELECT 1 FROM public.postulaciones_lotes pl
           WHERE pl.publicacion_id = p.id
             AND pl.estado IN ('Pendiente', 'Aceptado', 'Asignado', 'En Proceso', 'Terminado', 'Cerrado')
         )
         AND NOT EXISTS (
           SELECT 1 FROM public.propuestas pr
           WHERE pr.publicacion_id = p.id
             AND pr.estado IN ('pendiente', 'aceptada')
         )
       )
  );

  WITH ocultados_vip AS (
    UPDATE public.publicaciones p SET estado = 'Oculto'
    WHERE lower(coalesce(p.estado, '')) IN ('activo', 'activa')
      AND exists (
        SELECT 1 FROM public.postulaciones_lotes pl
        WHERE pl.publicacion_id = p.id
          AND pl.estado IN ('Aceptado', 'Asignado', 'En Proceso', 'Terminado', 'Cerrado')
      )
    RETURNING p.id
  )
  SELECT count(*) INTO ocultados FROM ocultados_vip;

  UPDATE public.publicaciones p SET estado = 'Oculto'
  WHERE lower(coalesce(p.estado, '')) IN ('activo', 'activa')
    AND p.created_at <= now() - interval '7 days'
    AND NOT EXISTS (
      SELECT 1 FROM public.postulaciones_lotes pl
      WHERE pl.publicacion_id = p.id
        AND pl.estado IN ('Pendiente', 'Aceptado', 'Asignado', 'En Proceso', 'Terminado', 'Cerrado')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.propuestas pr
      WHERE pr.publicacion_id = p.id
        AND pr.estado IN ('pendiente', 'aceptada')
    );

  WITH vencidos AS (
    DELETE FROM public.publicaciones p
    WHERE p.created_at <= now() - interval '7 days'
      AND lower(coalesce(p.estado, '')) IN ('activo', 'activa', 'oculto', 'pausado')
      AND NOT EXISTS (
        SELECT 1 FROM public.postulaciones_lotes pl
        WHERE pl.publicacion_id = p.id
          AND pl.estado IN ('Pendiente', 'Aceptado', 'Asignado', 'En Proceso', 'Terminado', 'Cerrado')
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.propuestas pr
        WHERE pr.publicacion_id = p.id
          AND pr.estado IN ('pendiente', 'aceptada')
      )
    RETURNING p.id
  )
  SELECT count(*) INTO eliminados FROM vencidos;

  RETURN jsonb_build_object(
    'vip_expirados', vip_expirados,
    'ocultados', ocultados,
    'eliminados', eliminados,
    'rutas_vip', to_jsonb(rutas)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.procesar_vigencias_anuncios() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.procesar_vigencias_anuncios() TO postgres, service_role;
