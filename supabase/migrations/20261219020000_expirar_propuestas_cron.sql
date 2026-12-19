-- Expiración automática horaria de propuestas pendientes vencidas (pg_cron)
-- Aprovecha el índice parcial propuestas_expira_pendiente_idx (expira_en WHERE estado = 'pendiente').

CREATE OR REPLACE FUNCTION public.expirar_propuestas_vencidas()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prev text;
  v_total integer := 0;
BEGIN
  v_prev := public._priv_on();
  BEGIN
    UPDATE public.propuestas
    SET estado = 'expirada',
        respondida_en = coalesce(respondida_en, now()),
        motivo_cierre = coalesce(motivo_cierre, 'Expirada automáticamente por vencimiento del plazo'),
        updated_at = now()
    WHERE estado = 'pendiente'
      AND expira_en <= now();

    GET DIAGNOSTICS v_total = ROW_COUNT;
    PERFORM public._priv_off(v_prev);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM public._priv_off(v_prev);
      RAISE;
  END;

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.expirar_propuestas_vencidas() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    SELECT jobid INTO v_job_id
    FROM cron.job
    WHERE jobname = 'expirar-propuestas-vencidas-horario'
    LIMIT 1;

    IF v_job_id IS NOT NULL THEN
      PERFORM cron.unschedule(v_job_id);
    END IF;

    PERFORM cron.schedule(
      'expirar-propuestas-vencidas-horario',
      '0 * * * *',
      'SELECT public.expirar_propuestas_vencidas();'
    );
  END IF;

  PERFORM public.expirar_propuestas_vencidas();
END;
$$;
