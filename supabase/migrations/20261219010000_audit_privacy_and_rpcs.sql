-- Sincronización de privacidad de perfiles y RPCs faltantes detectadas en auditoría de BD vs código

CREATE OR REPLACE FUNCTION public.telefono_ya_registrado(p_telefono text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.perfiles AS p
    WHERE p.telefono = p_telefono
  );
$$;

REVOKE ALL ON FUNCTION public.telefono_ya_registrado(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.telefono_ya_registrado(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.obtener_documentos_perfil(p_perfil_id uuid DEFAULT NULL)
RETURNS TABLE(documento text, cnpj text, fecha_nacimiento date)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_perfil_id uuid := coalesce(p_perfil_id, auth.uid());
BEGIN
  IF auth.uid() IS NULL OR (
    v_perfil_id <> auth.uid()
    AND NOT coalesce(public.es_admin(), false)
  ) THEN
    RAISE EXCEPTION 'No autorizado para consultar los documentos de este perfil'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.documento::text, p.cnpj::text, p.fecha_nacimiento
  FROM public.perfiles AS p
  WHERE p.id = v_perfil_id;
END;
$$;

REVOKE ALL ON FUNCTION public.obtener_documentos_perfil(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obtener_documentos_perfil(uuid) TO authenticated;

CREATE INDEX IF NOT EXISTS perfiles_feed_nuevos_idx
  ON public.perfiles (created_at DESC, rol)
  WHERE rol IN ('oficina', 'funcionario');

CREATE OR REPLACE FUNCTION public.perfiles_nuevos_feed()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_plan jsonb;
  v_plan_id text;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para consultar perfiles nuevos'
      USING ERRCODE = '42501';
  END IF;

  v_plan := to_jsonb(public.plan_efectivo());
  v_plan_id := lower(translate(coalesce(v_plan ->> 'plan_id', ''), 'áéíóú', 'aeiou'));
  IF v_plan ->> 'estado' IS DISTINCT FROM 'activo'
     OR v_plan_id = ''
     OR v_plan_id ~ '^(free|gratis|gratuito|basico|basic)([_-]|$)'
     OR (
       nullif(v_plan ->> 'vigente_hasta', '') IS NOT NULL
       AND (v_plan ->> 'vigente_hasta')::timestamptz <= now()
     ) THEN
    RAISE EXCEPTION 'El filtro Nuevos requiere una suscripción de pago activa'
      USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', perfil.id,
        'nombre_completo', perfil.nombre_completo,
        'apodo', perfil.apodo,
        'rol', perfil.rol,
        'es_aspirante', perfil.es_aspirante,
        'especialidad_principal', perfil.especialidad_principal,
        'pais_origen', perfil.pais_origen,
        'pais_residencia', perfil.pais_residencia,
        'zona_ubicacion', perfil.zona_ubicacion,
        'modalidad_trabajo', perfil.modalidad_trabajo,
        'trabaja_en_casal', perfil.trabaja_en_casal,
        'tiene_vehiculo', perfil.tiene_vehiculo,
        'busca_alojamiento', perfil.busca_alojamiento,
        'alojamiento_propio', perfil.alojamiento_propio,
        'maquinas_maneja', perfil.maquinas_maneja,
        'created_at', perfil.created_at,
        'verificado', perfil.verificado,
        'avatar_svg_id', perfil.avatar_svg_id,
        'avatar_icono', perfil.avatar_icono,
        'avatar_color', perfil.avatar_color,
        'avatar_marco', perfil.avatar_marco
      )
      ORDER BY perfil.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM (
    SELECT p.*
    FROM public.perfiles AS p
    WHERE p.rol IN ('oficina', 'funcionario')
      AND p.estado_cuenta = 'activa'
      AND p.created_at >= now() - INTERVAL '30 days'
    ORDER BY p.created_at DESC
    LIMIT 100
  ) AS perfil;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.perfiles_nuevos_feed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perfiles_nuevos_feed() TO authenticated;

-- Asegura seguridad por columnas en public.perfiles (nunca exponer PII a anon ni documentos por SELECT directo)
DO $$
DECLARE
  v_readable_columns text;
BEGIN
  SELECT string_agg(format('%I', column_name), ', ' ORDER BY ordinal_position)
  INTO v_readable_columns
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'perfiles'
    AND column_name NOT IN (
      'documento', 'cpf', 'cnpj', 'telefono', 'telefone', 'direccion', 'endereco',
      'cep', 'fecha_nacimiento', 'correo', 'email'
    );

  REVOKE SELECT ON TABLE public.perfiles FROM PUBLIC, anon, authenticated;
  EXECUTE format(
    'GRANT SELECT (%s) ON TABLE public.perfiles TO anon, authenticated',
    v_readable_columns
  );
  GRANT SELECT (telefono, correo) ON TABLE public.perfiles TO authenticated;
  GRANT SELECT ON public.perfiles_publicos TO anon, authenticated;
END;
$$;

NOTIFY pgrst, 'reload schema';
