-- ============================================================================
-- ProntoYA: Códigos legibles de trazabilidad en Producción, Lotes, Cortes y Subcortes
-- Formatos:
--   - Lote (`postulaciones_lotes`, `lotes_asignados`, `historial_operaciones`): LT-101, LT-102...
--   - Corte vinculado a lote (`asignaciones_funcionarios`): <COD_LOTE>-C1, <COD_LOTE>-C2... (o CT-101 si es directo)
--   - Corte manual (`cortes_manuales`): MN-101, MN-102...
--   - Subcorte / reparto (`cortes_manuales_divisiones`, `cortes_manuales_operaciones`): <MN-###>-S1, <MN-###>-S2...
--   - Subcorte directo (`sub_cortes`): SC-101, SC-102...
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS public.seq_codigo_lote START WITH 101 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_codigo_corte_directo START WITH 101 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_codigo_corte_manual START WITH 101 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_codigo_subcorte_directo START WITH 101 INCREMENT BY 1;

ALTER TABLE public.postulaciones_lotes ADD COLUMN IF NOT EXISTS codigo text;
ALTER TABLE public.lotes_asignados ADD COLUMN IF NOT EXISTS codigo text;
ALTER TABLE public.asignaciones_funcionarios ADD COLUMN IF NOT EXISTS codigo text;
ALTER TABLE public.sub_cortes ADD COLUMN IF NOT EXISTS codigo text;
ALTER TABLE public.cortes_manuales ADD COLUMN IF NOT EXISTS codigo text;
ALTER TABLE public.cortes_manuales_divisiones ADD COLUMN IF NOT EXISTS codigo text;
ALTER TABLE public.cortes_manuales_operaciones ADD COLUMN IF NOT EXISTS codigo text;
ALTER TABLE public.historial_operaciones ADD COLUMN IF NOT EXISTS codigo text;

-- ----------------------------------------------------------------------------
-- Backfill determinista de registros existentes (en orden cronológico)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  rec record;
  v_parent text;
  v_idx integer;
BEGIN
  -- 1. Lotes de postulaciones (solo encargos/lotes, no postulaciones de empleo directo)
  FOR rec IN
    SELECT pl.id
    FROM public.postulaciones_lotes pl
    LEFT JOIN public.publicaciones p ON p.id = pl.publicacion_id
    WHERE pl.codigo IS NULL
      AND (
        p.tipo_publicacion IN ('busco_oficina', 'busco_corte')
        OR (p.id IS NULL AND pl.descripcion_corte IS NOT NULL)
      )
    ORDER BY pl.created_at NULLS LAST, pl.id
  LOOP
    UPDATE public.postulaciones_lotes
    SET codigo = 'LT-' || nextval('public.seq_codigo_lote')::text
    WHERE id = rec.id;
  END LOOP;

  -- 2. Lotes asignados directamente (propuestas de lote aceptadas)
  FOR rec IN
    SELECT la.id
    FROM public.lotes_asignados la
    WHERE la.codigo IS NULL
    ORDER BY la.fecha_asignacion NULLS LAST, la.id
  LOOP
    UPDATE public.lotes_asignados
    SET codigo = 'LT-' || nextval('public.seq_codigo_lote')::text
    WHERE id = rec.id;
  END LOOP;

  -- 3. Historial de operaciones (hereda código del lote si existe, sino genera LT-###)
  FOR rec IN
    SELECT ho.id, COALESCE(pl.codigo, la.codigo) AS parent_cod
    FROM public.historial_operaciones ho
    LEFT JOIN public.postulaciones_lotes pl ON pl.id = ho.lote_id
    LEFT JOIN public.lotes_asignados la ON la.id = ho.lote_id
    WHERE ho.codigo IS NULL
    ORDER BY ho.fecha_cierre NULLS LAST, ho.fecha_inicio NULLS LAST, ho.id
  LOOP
    UPDATE public.historial_operaciones
    SET codigo = COALESCE(rec.parent_cod, 'LT-' || nextval('public.seq_codigo_lote')::text)
    WHERE id = rec.id;
  END LOOP;

  -- 4. Cortes asignados a funcionarios (<COD_LOTE>-C# o CT-### si no tiene lote)
  FOR rec IN
    SELECT af.id,
           af.lote_origen_id,
           COALESCE(pl.codigo, la.codigo) AS parent_cod,
           ROW_NUMBER() OVER (PARTITION BY af.lote_origen_id ORDER BY af.fecha_inicio NULLS LAST, af.id) AS rn
    FROM public.asignaciones_funcionarios af
    LEFT JOIN public.postulaciones_lotes pl ON pl.id = af.lote_origen_id
    LEFT JOIN public.lotes_asignados la ON la.id = af.lote_origen_id
    WHERE af.codigo IS NULL
    ORDER BY af.fecha_inicio NULLS LAST, af.id
  LOOP
    IF rec.parent_cod IS NOT NULL THEN
      UPDATE public.asignaciones_funcionarios
      SET codigo = rec.parent_cod || '-C' || rec.rn::text
      WHERE id = rec.id;
    ELSE
      UPDATE public.asignaciones_funcionarios
      SET codigo = 'CT-' || nextval('public.seq_codigo_corte_directo')::text
      WHERE id = rec.id;
    END IF;
  END LOOP;

  -- 5. Cortes manuales (MN-###)
  FOR rec IN
    SELECT cm.id
    FROM public.cortes_manuales cm
    WHERE cm.codigo IS NULL
    ORDER BY cm.created_at NULLS LAST, cm.id
  LOOP
    UPDATE public.cortes_manuales
    SET codigo = 'MN-' || nextval('public.seq_codigo_corte_manual')::text
    WHERE id = rec.id;
  END LOOP;

  -- 6. Repartos / divisiones de cortes manuales (<MN-###>-S#)
  FOR rec IN
    SELECT d.id, d.corte_id, cm.codigo AS parent_cod
    FROM public.cortes_manuales_divisiones d
    JOIN public.cortes_manuales cm ON cm.id = d.corte_id
    WHERE d.codigo IS NULL
    ORDER BY d.created_at NULLS LAST, d.id
  LOOP
    SELECT COALESCE(MAX(
      NULLIF(substring(cod FROM '-S([0-9]+)$'), '')::integer
    ), 0) + 1
    INTO v_idx
    FROM (
      SELECT codigo AS cod FROM public.cortes_manuales_divisiones WHERE corte_id = rec.corte_id AND codigo IS NOT NULL
      UNION ALL
      SELECT codigo AS cod FROM public.cortes_manuales_operaciones WHERE corte_id = rec.corte_id AND codigo IS NOT NULL
    ) s;

    UPDATE public.cortes_manuales_divisiones
    SET codigo = rec.parent_cod || '-S' || v_idx::text
    WHERE id = rec.id;
  END LOOP;

  -- 7. Subcortes / operaciones de cortes manuales (<MN-###>-S#)
  FOR rec IN
    SELECT o.id, o.corte_id, cm.codigo AS parent_cod
    FROM public.cortes_manuales_operaciones o
    JOIN public.cortes_manuales cm ON cm.id = o.corte_id
    WHERE o.codigo IS NULL
    ORDER BY o.created_at NULLS LAST, o.id
  LOOP
    SELECT COALESCE(MAX(
      NULLIF(substring(cod FROM '-S([0-9]+)$'), '')::integer
    ), 0) + 1
    INTO v_idx
    FROM (
      SELECT codigo AS cod FROM public.cortes_manuales_divisiones WHERE corte_id = rec.corte_id AND codigo IS NOT NULL
      UNION ALL
      SELECT codigo AS cod FROM public.cortes_manuales_operaciones WHERE corte_id = rec.corte_id AND codigo IS NOT NULL
    ) s;

    UPDATE public.cortes_manuales_operaciones
    SET codigo = rec.parent_cod || '-S' || v_idx::text
    WHERE id = rec.id;
  END LOOP;

  -- 8. Subcortes directos (`sub_cortes`) -> SC-###
  FOR rec IN
    SELECT sc.id
    FROM public.sub_cortes sc
    WHERE sc.codigo IS NULL
    ORDER BY sc.created_at NULLS LAST, sc.id
  LOOP
    UPDATE public.sub_cortes
    SET codigo = 'SC-' || nextval('public.seq_codigo_subcorte_directo')::text
    WHERE id = rec.id;
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- Funciones trigger BEFORE INSERT (schema-qualified + search_path fijo)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_codigo_postulacion_lote()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tipo text;
BEGIN
  IF NEW.codigo IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.publicacion_id IS NOT NULL THEN
    SELECT tipo_publicacion INTO v_tipo
    FROM public.publicaciones
    WHERE id = NEW.publicacion_id;
  END IF;

  IF v_tipo IN ('busco_oficina', 'busco_corte')
     OR (v_tipo IS NULL AND NEW.descripcion_corte IS NOT NULL) THEN
    NEW.codigo := 'LT-' || nextval('public.seq_codigo_lote')::text;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_codigo_lote_asignado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.codigo IS NULL THEN
    NEW.codigo := 'LT-' || nextval('public.seq_codigo_lote')::text;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_codigo_historial_operacion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parent text;
BEGIN
  IF NEW.codigo IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.lote_id IS NOT NULL THEN
    SELECT COALESCE(pl.codigo, la.codigo) INTO v_parent
    FROM (SELECT NEW.lote_id AS lid) ref
    LEFT JOIN public.postulaciones_lotes pl ON pl.id = ref.lid
    LEFT JOIN public.lotes_asignados la ON la.id = ref.lid;
  END IF;

  NEW.codigo := COALESCE(v_parent, 'LT-' || nextval('public.seq_codigo_lote')::text);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_codigo_asignacion_funcionario()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parent text;
  v_next integer;
BEGIN
  IF NEW.codigo IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.lote_origen_id IS NOT NULL THEN
    SELECT COALESCE(pl.codigo, la.codigo) INTO v_parent
    FROM (SELECT NEW.lote_origen_id AS lid) ref
    LEFT JOIN public.postulaciones_lotes pl ON pl.id = ref.lid
    LEFT JOIN public.lotes_asignados la ON la.id = ref.lid;
  END IF;

  IF v_parent IS NOT NULL THEN
    SELECT COALESCE(MAX(NULLIF(substring(codigo FROM '-C([0-9]+)$'), '')::integer), 0) + 1
    INTO v_next
    FROM public.asignaciones_funcionarios
    WHERE lote_origen_id = NEW.lote_origen_id;

    NEW.codigo := v_parent || '-C' || v_next::text;
  ELSE
    NEW.codigo := 'CT-' || nextval('public.seq_codigo_corte_directo')::text;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_codigo_corte_manual()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.codigo IS NULL THEN
    NEW.codigo := 'MN-' || nextval('public.seq_codigo_corte_manual')::text;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_codigo_subcorte_manual()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parent text;
  v_next integer;
BEGIN
  IF NEW.codigo IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT codigo INTO v_parent
  FROM public.cortes_manuales
  WHERE id = NEW.corte_id;

  IF v_parent IS NULL THEN
    v_parent := 'MN-' || nextval('public.seq_codigo_corte_manual')::text;
  END IF;

  SELECT COALESCE(MAX(NULLIF(substring(cod FROM '-S([0-9]+)$'), '')::integer), 0) + 1
  INTO v_next
  FROM (
    SELECT codigo AS cod FROM public.cortes_manuales_divisiones WHERE corte_id = NEW.corte_id AND codigo IS NOT NULL
    UNION ALL
    SELECT codigo AS cod FROM public.cortes_manuales_operaciones WHERE corte_id = NEW.corte_id AND codigo IS NOT NULL
  ) s;

  NEW.codigo := v_parent || '-S' || v_next::text;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_codigo_sub_corte()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.codigo IS NULL THEN
    NEW.codigo := 'SC-' || nextval('public.seq_codigo_subcorte_directo')::text;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_codigo_postulacion_lote() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_codigo_lote_asignado() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_codigo_historial_operacion() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_codigo_asignacion_funcionario() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_codigo_corte_manual() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_codigo_subcorte_manual() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_codigo_sub_corte() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_codigo_postulacion_lote ON public.postulaciones_lotes;
CREATE TRIGGER trg_codigo_postulacion_lote
  BEFORE INSERT ON public.postulaciones_lotes
  FOR EACH ROW EXECUTE FUNCTION public.fn_codigo_postulacion_lote();

DROP TRIGGER IF EXISTS trg_codigo_lote_asignado ON public.lotes_asignados;
CREATE TRIGGER trg_codigo_lote_asignado
  BEFORE INSERT ON public.lotes_asignados
  FOR EACH ROW EXECUTE FUNCTION public.fn_codigo_lote_asignado();

DROP TRIGGER IF EXISTS trg_codigo_historial_operacion ON public.historial_operaciones;
CREATE TRIGGER trg_codigo_historial_operacion
  BEFORE INSERT ON public.historial_operaciones
  FOR EACH ROW EXECUTE FUNCTION public.fn_codigo_historial_operacion();

DROP TRIGGER IF EXISTS trg_codigo_asignacion_funcionario ON public.asignaciones_funcionarios;
CREATE TRIGGER trg_codigo_asignacion_funcionario
  BEFORE INSERT ON public.asignaciones_funcionarios
  FOR EACH ROW EXECUTE FUNCTION public.fn_codigo_asignacion_funcionario();

DROP TRIGGER IF EXISTS trg_codigo_corte_manual ON public.cortes_manuales;
CREATE TRIGGER trg_codigo_corte_manual
  BEFORE INSERT ON public.cortes_manuales
  FOR EACH ROW EXECUTE FUNCTION public.fn_codigo_corte_manual();

DROP TRIGGER IF EXISTS trg_codigo_division_manual ON public.cortes_manuales_divisiones;
CREATE TRIGGER trg_codigo_division_manual
  BEFORE INSERT ON public.cortes_manuales_divisiones
  FOR EACH ROW EXECUTE FUNCTION public.fn_codigo_subcorte_manual();

DROP TRIGGER IF EXISTS trg_codigo_operacion_manual ON public.cortes_manuales_operaciones;
CREATE TRIGGER trg_codigo_operacion_manual
  BEFORE INSERT ON public.cortes_manuales_operaciones
  FOR EACH ROW EXECUTE FUNCTION public.fn_codigo_subcorte_manual();

DROP TRIGGER IF EXISTS trg_codigo_sub_corte ON public.sub_cortes;
CREATE TRIGGER trg_codigo_sub_corte
  BEFORE INSERT ON public.sub_cortes
  FOR EACH ROW EXECUTE FUNCTION public.fn_codigo_sub_corte();

CREATE INDEX IF NOT EXISTS idx_postulaciones_lotes_codigo ON public.postulaciones_lotes(codigo) WHERE codigo IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lotes_asignados_codigo ON public.lotes_asignados(codigo) WHERE codigo IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_asignaciones_func_codigo ON public.asignaciones_funcionarios(codigo) WHERE codigo IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sub_cortes_codigo ON public.sub_cortes(codigo) WHERE codigo IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cortes_manuales_codigo ON public.cortes_manuales(codigo) WHERE codigo IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cortes_manuales_div_codigo ON public.cortes_manuales_divisiones(codigo) WHERE codigo IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cortes_manuales_op_codigo ON public.cortes_manuales_operaciones(codigo) WHERE codigo IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_historial_operaciones_codigo ON public.historial_operaciones(codigo) WHERE codigo IS NOT NULL;

NOTIFY pgrst, 'reload schema';
