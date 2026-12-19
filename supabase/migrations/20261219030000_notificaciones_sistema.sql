-- Sistema persistente de notificaciones por eventos clave (trabajo, produccion, social)
-- Mantiene intactas las tablas y RPCs existentes.

CREATE TABLE IF NOT EXISTS public.notificaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receptor_id uuid NOT NULL REFERENCES public.perfiles(id) ON DELETE CASCADE,
  actor_id uuid NULL REFERENCES public.perfiles(id) ON DELETE SET NULL,
  ambito text NOT NULL CHECK (ambito IN ('trabajo', 'produccion', 'social')),
  seccion text NOT NULL DEFAULT 'inicio',
  entidad_tipo text NOT NULL,
  entidad_id uuid NULL,
  resumen text NOT NULL CHECK (char_length(btrim(resumen)) BETWEEN 1 AND 300),
  dedupe_clave text NULL,
  leida_en timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notificaciones_receptor_unread_idx
  ON public.notificaciones (receptor_id, ambito, seccion, created_at DESC)
  WHERE leida_en IS NULL;

CREATE INDEX IF NOT EXISTS notificaciones_receptor_created_idx
  ON public.notificaciones (receptor_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS notificaciones_dedupe_unica_idx
  ON public.notificaciones (receptor_id, dedupe_clave)
  WHERE dedupe_clave IS NOT NULL;

ALTER TABLE public.notificaciones ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.notificaciones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.notificaciones TO authenticated;

DROP POLICY IF EXISTS notificaciones_select_propia ON public.notificaciones;
CREATE POLICY notificaciones_select_propia
  ON public.notificaciones
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = receptor_id);

DROP POLICY IF EXISTS notificaciones_insert_actor ON public.notificaciones;
CREATE POLICY notificaciones_insert_actor
  ON public.notificaciones
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = actor_id
    OR ((select auth.uid()) = receptor_id AND actor_id IS NULL)
  );

DROP POLICY IF EXISTS notificaciones_update_propia ON public.notificaciones;
CREATE POLICY notificaciones_update_propia
  ON public.notificaciones
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = receptor_id)
  WITH CHECK ((select auth.uid()) = receptor_id);

CREATE OR REPLACE FUNCTION public.fn_guard_notificacion_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.receptor_id IS DISTINCT FROM OLD.receptor_id
     OR NEW.actor_id IS DISTINCT FROM OLD.actor_id
     OR NEW.ambito IS DISTINCT FROM OLD.ambito
     OR NEW.seccion IS DISTINCT FROM OLD.seccion
     OR NEW.entidad_tipo IS DISTINCT FROM OLD.entidad_tipo
     OR NEW.entidad_id IS DISTINCT FROM OLD.entidad_id
     OR NEW.resumen IS DISTINCT FROM OLD.resumen
     OR NEW.dedupe_clave IS DISTINCT FROM OLD.dedupe_clave
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Solo puedes marcar la notificación como leída.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_guard_notificacion_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notificaciones_guard_update ON public.notificaciones;
CREATE TRIGGER trg_notificaciones_guard_update
  BEFORE UPDATE ON public.notificaciones
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_notificacion_update();

NOTIFY pgrst, 'reload schema';
