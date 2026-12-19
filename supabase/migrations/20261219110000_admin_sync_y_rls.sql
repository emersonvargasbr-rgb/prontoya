-- ============================================================
-- Sincronización de constraints, RLS y checks del panel Admin
-- ============================================================

-- 1. public.logros: restringir metricas soportadas y roles válidos
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'logros_metrica_check' AND conrelid = 'public.logros'::regclass
  ) THEN
    ALTER TABLE public.logros
      ADD CONSTRAINT logros_metrica_check CHECK (
        metrica = ANY (ARRAY[
          'documento_verificado',
          'total_evaluaciones',
          'promedio_con_resenas',
          'operaciones_cerradas',
          'operaciones_sin_defectos',
          'piezas_totales',
          'maquinas_declaradas',
          'equipo_count',
          'seguidores_count',
          'conexiones_count',
          'completitud_perfil',
          'dias_en_plataforma'
        ]::text[])
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'logros_roles_check' AND conrelid = 'public.logros'::regclass
  ) THEN
    ALTER TABLE public.logros
      ADD CONSTRAINT logros_roles_check CHECK (
        cardinality(roles) >= 1
        AND roles <@ ARRAY['tienda', 'oficina', 'funcionario']::text[]
      );
  END IF;
END $$;

-- 2. public.planes: montos no negativos y nombre no vacío
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'planes_precios_no_negativos_check' AND conrelid = 'public.planes'::regclass
  ) THEN
    ALTER TABLE public.planes
      ADD CONSTRAINT planes_precios_no_negativos_check CHECK (
        mensual >= 0 AND trimestral >= 0 AND anual >= 0
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'planes_nombre_no_vacio_check' AND conrelid = 'public.planes'::regclass
  ) THEN
    ALTER TABLE public.planes
      ADD CONSTRAINT planes_nombre_no_vacio_check CHECK (
        btrim(nombre) <> ''
      );
  END IF;
END $$;

-- 3. public.config_cobro: validar tasa y tolerancia
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'config_cobro_valores_check' AND conrelid = 'public.config_cobro'::regclass
  ) THEN
    ALTER TABLE public.config_cobro
      ADD CONSTRAINT config_cobro_valores_check CHECK (
        tasa_usdt_brl > 0 AND tolerancia >= 0
      );
  END IF;
END $$;

-- 4. public.denuncias: unificar políticas admin con public.es_admin()
DROP POLICY IF EXISTS denuncias_select_propia_o_admin ON public.denuncias;
CREATE POLICY denuncias_select_propia_o_admin ON public.denuncias
  FOR SELECT
  USING (auth.uid() = denunciador_id OR public.es_admin());

DROP POLICY IF EXISTS denuncias_update_admin ON public.denuncias;
CREATE POLICY denuncias_update_admin ON public.denuncias
  FOR UPDATE
  USING (public.es_admin())
  WITH CHECK (public.es_admin());
