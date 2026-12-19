-- ============================================================================
-- ProntoYA: Banners patrocinados (tipo marquee) para Feed y Admin existente
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.banners_patrocinados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo text NOT NULL CHECK (char_length(trim(titulo)) BETWEEN 2 AND 80),
  imagen_url text NOT NULL CHECK (imagen_url ~* '^https?://'),
  imagen_ruta text NULL,
  destino_url text NOT NULL CHECK (destino_url ~* '^https://'),
  activo boolean NOT NULL DEFAULT true,
  inicia_en timestamptz NOT NULL DEFAULT now(),
  vence_en timestamptz NOT NULL,
  orden integer NOT NULL DEFAULT 0,
  impresiones bigint NOT NULL DEFAULT 0 CHECK (impresiones >= 0),
  clics bigint NOT NULL DEFAULT 0 CHECK (clics >= 0),
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT banners_vigencia_chk CHECK (vence_en > inicia_en)
);

CREATE INDEX IF NOT EXISTS idx_banners_patrocinados_vigentes
  ON public.banners_patrocinados (orden ASC, creado_en DESC)
  WHERE activo = true;

ALTER TABLE public.banners_patrocinados ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.banners_patrocinados FROM PUBLIC;
GRANT SELECT ON TABLE public.banners_patrocinados TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.banners_patrocinados TO authenticated;

DROP POLICY IF EXISTS banners_select_vigentes_o_admin ON public.banners_patrocinados;
CREATE POLICY banners_select_vigentes_o_admin
  ON public.banners_patrocinados
  FOR SELECT
  TO anon, authenticated
  USING (
    (activo = true AND now() >= inicia_en AND now() < vence_en)
    OR public.es_admin()
  );

DROP POLICY IF EXISTS banners_insert_admin ON public.banners_patrocinados;
CREATE POLICY banners_insert_admin
  ON public.banners_patrocinados
  FOR INSERT
  TO authenticated
  WITH CHECK (public.es_admin());

DROP POLICY IF EXISTS banners_update_admin ON public.banners_patrocinados;
CREATE POLICY banners_update_admin
  ON public.banners_patrocinados
  FOR UPDATE
  TO authenticated
  USING (public.es_admin())
  WITH CHECK (public.es_admin());

DROP POLICY IF EXISTS banners_delete_admin ON public.banners_patrocinados;
CREATE POLICY banners_delete_admin
  ON public.banners_patrocinados
  FOR DELETE
  TO authenticated
  USING (public.es_admin());

-- ============================================================================
-- RPCs seguras para registrar impresiones y clics desde el feed sin abrir UPDATE
-- ============================================================================
CREATE OR REPLACE FUNCTION public.registrar_impresion_banners(p_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN
    RETURN;
  END IF;

  UPDATE public.banners_patrocinados
  SET impresiones = impresiones + 1
  WHERE id = ANY(p_ids[1:30])
    AND activo = true
    AND now() >= inicia_en
    AND now() < vence_en;
END;
$$;

CREATE OR REPLACE FUNCTION public.registrar_clic_banner(p_banner_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_banner_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.banners_patrocinados
  SET clics = clics + 1
  WHERE id = p_banner_id
    AND activo = true
    AND now() >= inicia_en
    AND now() < vence_en;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_impresion_banners(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_impresion_banners(uuid[]) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.registrar_clic_banner(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_clic_banner(uuid) TO anon, authenticated;

-- ============================================================================
-- Bucket de Storage y políticas para imágenes de banners (solo admin escribe)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'banners-patrocinados',
  'banners-patrocinados',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS banners_storage_select ON storage.objects;
CREATE POLICY banners_storage_select
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'banners-patrocinados');

DROP POLICY IF EXISTS banners_storage_insert ON storage.objects;
CREATE POLICY banners_storage_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'banners-patrocinados' AND public.es_admin());

DROP POLICY IF EXISTS banners_storage_update ON storage.objects;
CREATE POLICY banners_storage_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'banners-patrocinados' AND public.es_admin())
  WITH CHECK (bucket_id = 'banners-patrocinados' AND public.es_admin());

DROP POLICY IF EXISTS banners_storage_delete ON storage.objects;
CREATE POLICY banners_storage_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'banners-patrocinados' AND public.es_admin());

NOTIFY pgrst, 'reload schema';
