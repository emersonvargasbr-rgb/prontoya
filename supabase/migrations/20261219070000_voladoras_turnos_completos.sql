-- ============================================================================
-- ProntoYA · Mejoras integrales de Voladoras:
-- 1. Cupos por turno (`vacantes`, `cupos_ocupados`, autocierre `Cubierta`)
-- 2. Turnos urgentes (`urgente boolean`) y vigencia flexible (12h/24h/5d)
-- 3. Ciclo completo postulación -> aceptación -> dirección + contacto WhatsApp
-- 4. Confirmación de asistencia & pago puntual ("Cero plantones")
-- ============================================================================

ALTER TABLE public.voladoras
  ADD COLUMN IF NOT EXISTS vacantes integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS cupos_ocupados integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS urgente boolean NOT NULL DEFAULT false;

ALTER TABLE public.voladoras DROP CONSTRAINT IF EXISTS voladoras_vacantes_chk;
ALTER TABLE public.voladoras
  ADD CONSTRAINT voladoras_vacantes_chk CHECK (vacantes BETWEEN 1 AND 50);

ALTER TABLE public.voladoras DROP CONSTRAINT IF EXISTS voladoras_cupos_chk;
ALTER TABLE public.voladoras
  ADD CONSTRAINT voladoras_cupos_chk CHECK (cupos_ocupados >= 0);

ALTER TABLE public.voladora_postulaciones
  ADD COLUMN IF NOT EXISTS respondida_en timestamptz NULL,
  ADD COLUMN IF NOT EXISTS asistencia_confirmada boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pago_confirmado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cumplido_en timestamptz NULL;

-- Backfill de cupos ocupados en filas existentes
UPDATE public.voladoras v
SET cupos_ocupados = sub.cnt,
    estado = CASE
      WHEN v.estado = 'Activo' AND sub.cnt >= v.vacantes THEN 'Cubierta'
      ELSE v.estado
    END
FROM (
  SELECT v2.id,
         count(vp.id) FILTER (WHERE vp.estado = 'Aceptado')::integer AS cnt
  FROM public.voladoras v2
  LEFT JOIN public.voladora_postulaciones vp ON vp.voladora_id = v2.id
  GROUP BY v2.id
) sub
WHERE sub.id = v.id;

-- Bloquea nuevas postulaciones a turnos cubiertos, pausados o vencidos
CREATE OR REPLACE FUNCTION public.fn_validar_postulacion_voladora()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_vol record;
BEGIN
  SELECT id, creador_id, estado, vence_en, vacantes, cupos_ocupados
  INTO v_vol
  FROM public.voladoras
  WHERE id = NEW.voladora_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La voladora no existe.';
  END IF;

  IF v_vol.creador_id = NEW.postulante_id THEN
    RAISE EXCEPTION 'No puedes postular a tu propia voladora.';
  END IF;

  IF v_vol.estado <> 'Activo' OR v_vol.vence_en <= now() THEN
    RAISE EXCEPTION 'Este turno ya no acepta postulaciones.';
  END IF;

  IF v_vol.cupos_ocupados >= v_vol.vacantes THEN
    RAISE EXCEPTION 'Los cupos para este turno ya están cubiertos.';
  END IF;

  NEW.estado := 'Pendiente';
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_validar_postulacion_voladora() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validar_postulacion_voladora ON public.voladora_postulaciones;
CREATE TRIGGER trg_validar_postulacion_voladora
  BEFORE INSERT ON public.voladora_postulaciones
  FOR EACH ROW EXECUTE FUNCTION public.fn_validar_postulacion_voladora();

-- RPC atómica para aceptar o rechazar postulantes y gestionar cupos
CREATE OR REPLACE FUNCTION public.responder_postulacion_voladora(
  p_postulacion_id uuid,
  p_accion text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_vp record;
  v_vol record;
  v_ocupados integer;
  v_estado_vol text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión requerida.';
  END IF;

  IF p_accion NOT IN ('Aceptado', 'Rechazado') THEN
    RAISE EXCEPTION 'Acción inválida.';
  END IF;

  SELECT * INTO v_vp
  FROM public.voladora_postulaciones
  WHERE id = p_postulacion_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Postulación no encontrada.';
  END IF;

  SELECT * INTO v_vol
  FROM public.voladoras
  WHERE id = v_vp.voladora_id
  FOR UPDATE;

  IF v_vol.creador_id <> v_uid AND NOT public.es_admin() THEN
    RAISE EXCEPTION 'No tienes permiso para responder esta postulación.';
  END IF;

  IF p_accion = 'Aceptado' AND v_vp.estado <> 'Aceptado' THEN
    IF v_vol.cupos_ocupados >= v_vol.vacantes THEN
      RAISE EXCEPTION 'Todos los cupos de este turno ya fueron ocupados.';
    END IF;
  END IF;

  UPDATE public.voladora_postulaciones
  SET estado = p_accion,
      respondida_en = now()
  WHERE id = p_postulacion_id;

  SELECT count(*)::integer INTO v_ocupados
  FROM public.voladora_postulaciones
  WHERE voladora_id = v_vol.id
    AND estado = 'Aceptado';

  v_estado_vol := v_vol.estado;
  IF v_ocupados >= v_vol.vacantes THEN
    v_estado_vol := 'Cubierta';
    -- Cierra automáticamente pendientes excedentes cuando el turno ya completó sus vacantes
    UPDATE public.voladora_postulaciones
    SET estado = 'Rechazado',
        respondida_en = now()
    WHERE voladora_id = v_vol.id
      AND estado = 'Pendiente';
  ELSIF v_vol.estado = 'Cubierta' AND v_vol.vence_en > now() THEN
    v_estado_vol := 'Activo';
  END IF;

  UPDATE public.voladoras
  SET cupos_ocupados = v_ocupados,
      estado = v_estado_vol
  WHERE id = v_vol.id;

  RETURN jsonb_build_object(
    'estado', p_accion,
    'cupos_ocupados', v_ocupados,
    'vacantes', v_vol.vacantes,
    'voladora_estado', v_estado_vol,
    'postulante_id', v_vp.postulante_id,
    'voladora_id', v_vol.id,
    'titulo', v_vol.titulo
  );
END;
$$;

-- RPC para check-in de asistencia y confirmación de pago puntual
CREATE OR REPLACE FUNCTION public.confirmar_cumplimiento_voladora(
  p_postulacion_id uuid,
  p_tipo text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_vp record;
  v_vol record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión requerida.';
  END IF;

  IF p_tipo NOT IN ('asistencia', 'pago') THEN
    RAISE EXCEPTION 'Tipo de confirmación inválido.';
  END IF;

  SELECT * INTO v_vp
  FROM public.voladora_postulaciones
  WHERE id = p_postulacion_id
  FOR UPDATE;

  IF NOT FOUND OR v_vp.estado <> 'Aceptado' THEN
    RAISE EXCEPTION 'Solo se puede confirmar sobre postulaciones aceptadas.';
  END IF;

  SELECT * INTO v_vol
  FROM public.voladoras
  WHERE id = v_vp.voladora_id;

  IF p_tipo = 'asistencia' THEN
    IF v_vol.creador_id <> v_uid AND NOT public.es_admin() THEN
      RAISE EXCEPTION 'Solo el comercio/publicador puede confirmar la asistencia.';
    END IF;
    UPDATE public.voladora_postulaciones
    SET asistencia_confirmada = true,
        cumplido_en = COALESCE(cumplido_en, now())
    WHERE id = p_postulacion_id;
  ELSE
    IF v_uid NOT IN (v_vol.creador_id, v_vp.postulante_id) AND NOT public.es_admin() THEN
      RAISE EXCEPTION 'Sin permiso para confirmar el pago.';
    END IF;
    UPDATE public.voladora_postulaciones
    SET pago_confirmado = true,
        cumplido_en = COALESCE(cumplido_en, now())
    WHERE id = p_postulacion_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'tipo', p_tipo,
    'creador_id', v_vol.creador_id,
    'postulante_id', v_vp.postulante_id
  );
END;
$$;

-- RPC segura que libera dirección exacta + teléfono WhatsApp SOLO si está aceptado o es el creador
CREATE OR REPLACE FUNCTION public.voladora_contacto_aceptado(p_voladora_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'nombre', p.nombre_completo,
    'telefono', p.telefono,
    'cep', v.cep,
    'logradouro', v.logradouro,
    'numero', v.numero,
    'punto_referencia', v.punto_referencia,
    'bairro', v.bairro,
    'cidade', v.cidade,
    'uf', v.uf
  )
  FROM public.voladoras v
  JOIN public.perfiles p ON p.id = v.creador_id
  WHERE v.id = p_voladora_id
    AND (
      v.creador_id = auth.uid()
      OR public.es_admin()
      OR EXISTS (
        SELECT 1
        FROM public.voladora_postulaciones vp
        WHERE vp.voladora_id = v.id
          AND vp.postulante_id = auth.uid()
          AND vp.estado = 'Aceptado'
      )
    );
$$;

-- Conteo público agregado de reputación "Cero plantones" / "Pago puntual"
CREATE OR REPLACE FUNCTION public.reputacion_voladoras(p_perfil_ids uuid[])
RETURNS TABLE (
  perfil_id uuid,
  asistencias_verificadas integer,
  pagos_verificados integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    u.id AS perfil_id,
    COALESCE((
      SELECT count(*)::integer
      FROM public.voladora_postulaciones vp
      WHERE vp.postulante_id = u.id
        AND vp.asistencia_confirmada = true
    ), 0) AS asistencias_verificadas,
    COALESCE((
      SELECT count(*)::integer
      FROM public.voladora_postulaciones vp
      JOIN public.voladoras v ON v.id = vp.voladora_id
      WHERE v.creador_id = u.id
        AND vp.pago_confirmado = true
    ), 0) AS pagos_verificados
  FROM unnest(COALESCE(p_perfil_ids, ARRAY[]::uuid[])) AS u(id);
$$;

REVOKE ALL ON FUNCTION public.responder_postulacion_voladora(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.responder_postulacion_voladora(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.confirmar_cumplimiento_voladora(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirmar_cumplimiento_voladora(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.voladora_contacto_aceptado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.voladora_contacto_aceptado(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.reputacion_voladoras(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reputacion_voladoras(uuid[]) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
