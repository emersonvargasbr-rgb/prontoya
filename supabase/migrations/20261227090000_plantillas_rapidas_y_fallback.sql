-- ============================================================
-- Plantillas rápidas (Modelos guardados) + plan_efectivo(uuid)
-- ============================================================

-- 1. Tabla public.plantillas_rapidas
CREATE TABLE IF NOT EXISTS public.plantillas_rapidas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL REFERENCES public.perfiles(id) ON DELETE CASCADE,
  ambito text NOT NULL CHECK (ambito IN ('corte_manual', 'publicacion', 'voladora')),
  nombre_corto text NOT NULL CHECK (char_length(btrim(nombre_corto)) BETWEEN 2 AND 40),
  datos jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(datos) = 'object'),
  usos integer NOT NULL DEFAULT 0 CHECK (usos >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plantillas_rapidas_usuario_ambito
  ON public.plantillas_rapidas (usuario_id, ambito, usos DESC, updated_at DESC);

DROP TRIGGER IF EXISTS trg_00_updated_at ON public.plantillas_rapidas;
CREATE TRIGGER trg_00_updated_at
  BEFORE UPDATE ON public.plantillas_rapidas
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

-- 2. Función public.plan_efectivo(p_perfil_id uuid) -> text ('free' o plan_id activo)
--    Respeta la versión 0-args plan_efectivo() -> jsonb ya usada por PlanService.
CREATE OR REPLACE FUNCTION public.plan_efectivo(p_perfil_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_plan_id text;
  v_res jsonb;
BEGIN
  IF p_perfil_id IS NULL THEN
    RETURN 'free';
  END IF;

  SELECT s.plan_id
  INTO v_plan_id
  FROM public.suscripciones s
  JOIN public.planes p
    ON p.id = s.plan_id
   AND p.activo = true
   AND p.es_gratis = false
  WHERE s.perfil_id = p_perfil_id
    AND s.estado = 'Activa'
    AND s.expira_el > now()
  ORDER BY s.expira_el DESC
  LIMIT 1;

  IF v_plan_id IS NOT NULL THEN
    RETURN v_plan_id;
  END IF;

  v_res := public._plan_efectivo(p_perfil_id);
  RETURN COALESCE(NULLIF(v_res ->> 'plan_id', ''), 'free');
END;
$function$;

REVOKE ALL ON FUNCTION public.plan_efectivo(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.plan_efectivo(uuid) TO authenticated;

-- 3. RLS estricto sobre public.plantillas_rapidas
ALTER TABLE public.plantillas_rapidas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plantillas_select_propias ON public.plantillas_rapidas;
CREATE POLICY plantillas_select_propias ON public.plantillas_rapidas
  FOR SELECT
  USING (auth.uid() = usuario_id);

DROP POLICY IF EXISTS plantillas_insert_pagado ON public.plantillas_rapidas;
CREATE POLICY plantillas_insert_pagado ON public.plantillas_rapidas
  FOR INSERT
  WITH CHECK (
    auth.uid() = usuario_id
    AND public.plan_efectivo(auth.uid()) <> 'free'
  );

DROP POLICY IF EXISTS plantillas_update_pagado ON public.plantillas_rapidas;
CREATE POLICY plantillas_update_pagado ON public.plantillas_rapidas
  FOR UPDATE
  USING (auth.uid() = usuario_id)
  WITH CHECK (
    auth.uid() = usuario_id
    AND public.plan_efectivo(auth.uid()) <> 'free'
  );

DROP POLICY IF EXISTS plantillas_delete_propias ON public.plantillas_rapidas;
CREATE POLICY plantillas_delete_propias ON public.plantillas_rapidas
  FOR DELETE
  USING (auth.uid() = usuario_id);

-- 4. RPC atómica para incrementar usos sin reemplazar otros campos
CREATE OR REPLACE FUNCTION public.incrementar_uso_plantilla(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR p_id IS NULL THEN
    RETURN;
  END IF;
  IF public.plan_efectivo(auth.uid()) = 'free' THEN
    RAISE EXCEPTION 'Renueva tu plan para usar tus modelos guardados.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.plantillas_rapidas
     SET usos = usos + 1,
         updated_at = now()
   WHERE id = p_id
     AND usuario_id = auth.uid();
END;
$function$;

REVOKE ALL ON FUNCTION public.incrementar_uso_plantilla(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.incrementar_uso_plantilla(uuid) TO authenticated;
