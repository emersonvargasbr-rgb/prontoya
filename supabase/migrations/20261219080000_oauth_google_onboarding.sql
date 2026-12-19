-- ============================================================================
-- ProntoYA · Autenticación Google OAuth + Onboarding de rol sin re-pedir correo/clave
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  m jsonb := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);
  v_rol text := coalesce(nullif(m ->> 'rol', ''), 'funcionario');
  v_nombre text := coalesce(
    nullif(btrim(m ->> 'nombre_completo'), ''),
    nullif(btrim(m ->> 'full_name'), ''),
    nullif(btrim(m ->> 'name'), ''),
    nullif(split_part(coalesce(NEW.email, ''), '@', 1), ''),
    'Usuario'
  );
  v_tel text := nullif(regexp_replace(coalesce(m ->> 'telefono', ''), '\s', '', 'g'), '');
  v_avatar_raw text := coalesce(
    nullif(btrim(m ->> 'avatar_svg_id'), ''),
    nullif(btrim(m ->> 'avatar_url'), ''),
    nullif(btrim(m ->> 'picture'), ''),
    'tira'
  );
  v_avatar text;
  v_prev text;
BEGIN
  IF v_rol NOT IN ('tienda', 'oficina', 'funcionario') THEN
    v_rol := 'funcionario';
  END IF;
  IF char_length(v_nombre) < 2 THEN
    v_nombre := 'Usuario';
  END IF;
  IF v_tel IS NOT NULL AND EXISTS (SELECT 1 FROM public.perfiles WHERE telefono = v_tel) THEN
    v_tel := NULL;
  END IF;

  IF v_avatar_raw ~* '^https?://' THEN
    v_avatar := left(v_avatar_raw, 500);
  ELSE
    v_avatar := 'tira';
  END IF;

  v_prev := public._priv_on();
  INSERT INTO public.perfiles (
    id, nombre_completo, rol, correo, telefono, avatar_svg_id,
    terminos_aceptados, terminos_version, terminos_aceptados_en
  )
  VALUES (
    NEW.id,
    left(v_nombre, 120),
    v_rol,
    NEW.email,
    v_tel,
    v_avatar,
    coalesce((m ->> 'terminos_aceptados')::boolean, false),
    m ->> 'terminos_version',
    CASE WHEN coalesce((m ->> 'terminos_aceptados')::boolean, false) THEN now() END
  )
  ON CONFLICT (id) DO NOTHING;
  PERFORM public._priv_off(v_prev);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.completar_onboarding_oauth(
  p_rol text,
  p_nombre_completo text DEFAULT NULL,
  p_zona_ubicacion text DEFAULT NULL,
  p_especialidad_principal text DEFAULT NULL,
  p_avatar_url text DEFAULT NULL,
  p_terminos_version text DEFAULT '1.0-2026'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_perfil record;
  v_auth record;
  v_nombre text;
  v_avatar text;
  v_zona text := nullif(btrim(coalesce(p_zona_ubicacion, '')), '');
  v_esp text := nullif(btrim(coalesce(p_especialidad_principal, '')), '');
  v_prev text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión requerida.';
  END IF;

  IF p_rol NOT IN ('funcionario', 'oficina', 'tienda') THEN
    RAISE EXCEPTION 'Rol inválido.';
  END IF;

  IF v_zona IS NULL THEN
    RAISE EXCEPTION 'Indica tu zona o ciudad en São Paulo.';
  END IF;

  SELECT * INTO v_perfil
  FROM public.perfiles
  WHERE id = v_uid
  FOR UPDATE;

  SELECT id, email, raw_user_meta_data
  INTO v_auth
  FROM auth.users
  WHERE id = v_uid;

  IF FOUND AND v_perfil.id IS NOT NULL THEN
    IF v_perfil.terminos_aceptados = true AND v_perfil.zona_ubicacion IS NOT NULL THEN
      RAISE EXCEPTION 'Tu perfil ya completó el registro inicial y su rol no puede cambiarse aquí.';
    END IF;
  END IF;

  v_nombre := coalesce(
    nullif(btrim(coalesce(p_nombre_completo, '')), ''),
    nullif(btrim(coalesce(v_perfil.nombre_completo, '')), ''),
    nullif(btrim(coalesce(v_auth.raw_user_meta_data ->> 'full_name', '')), ''),
    nullif(btrim(coalesce(v_auth.raw_user_meta_data ->> 'name', '')), ''),
    nullif(split_part(coalesce(v_auth.email, ''), '@', 1), ''),
    'Usuario'
  );

  v_avatar := coalesce(
    CASE WHEN nullif(btrim(coalesce(p_avatar_url, '')), '') ~* '^https://' THEN left(btrim(p_avatar_url), 500) END,
    CASE WHEN nullif(btrim(coalesce(v_auth.raw_user_meta_data ->> 'avatar_url', '')), '') ~* '^https://' THEN left(btrim(v_auth.raw_user_meta_data ->> 'avatar_url'), 500) END,
    CASE WHEN nullif(btrim(coalesce(v_auth.raw_user_meta_data ->> 'picture', '')), '') ~* '^https://' THEN left(btrim(v_auth.raw_user_meta_data ->> 'picture'), 500) END,
    nullif(v_perfil.avatar_svg_id, ''),
    'tira'
  );

  v_prev := public._priv_on();
  INSERT INTO public.perfiles (
    id, nombre_completo, rol, correo, zona_ubicacion, especialidad_principal,
    avatar_svg_id, terminos_aceptados, terminos_version, terminos_aceptados_en
  )
  VALUES (
    v_uid,
    left(v_nombre, 120),
    p_rol,
    v_auth.email,
    left(v_zona, 120),
    coalesce(left(v_esp, 120), 'Taller de Costura General'),
    v_avatar,
    true,
    coalesce(nullif(btrim(p_terminos_version), ''), '1.0-2026'),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    rol = p_rol,
    nombre_completo = CASE
      WHEN nullif(btrim(coalesce(public.perfiles.nombre_completo, '')), '') IS NULL
        OR public.perfiles.nombre_completo = 'Usuario'
        OR nullif(btrim(coalesce(p_nombre_completo, '')), '') IS NOT NULL
      THEN left(v_nombre, 120)
      ELSE public.perfiles.nombre_completo
    END,
    zona_ubicacion = left(v_zona, 120),
    especialidad_principal = coalesce(left(v_esp, 120), public.perfiles.especialidad_principal),
    avatar_svg_id = CASE
      WHEN public.perfiles.avatar_svg_id IS NULL OR public.perfiles.avatar_svg_id = 'tira'
      THEN v_avatar
      ELSE public.perfiles.avatar_svg_id
    END,
    terminos_aceptados = true,
    terminos_version = coalesce(nullif(btrim(p_terminos_version), ''), '1.0-2026'),
    terminos_aceptados_en = COALESCE(public.perfiles.terminos_aceptados_en, now());
  PERFORM public._priv_off(v_prev);

  RETURN jsonb_build_object(
    'id', v_uid,
    'rol', p_rol,
    'nombre_completo', left(v_nombre, 120),
    'zona_ubicacion', left(v_zona, 120)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.completar_onboarding_oauth(text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.completar_onboarding_oauth(text, text, text, text, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
