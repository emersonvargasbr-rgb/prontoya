/**
 * Normalización única de avatar para toda la app (`detalle-trabajo`, `vista-perfil`, feed y tarjetas).
 * Evita divergencias entre `avatar_icono`, `avatar_svg_id`, `avatar_color`, `avatar_marco` y URLs de imagen.
 */
export interface FuenteAvatar {
  nombre_completo?: string | null;
  nombre?: string | null;
  empresa?: string | null;
  avatar_icono?: string | null;
  icono?: string | null;
  avatar_svg_id?: string | null;
  svgId?: string | null;
  avatar_color?: string | null;
  color?: string | null;
  avatar_marco?: string | null;
  marco?: string | null;
  avatar_url?: string | null;
  foto_url?: string | null;
  imagen_url?: string | null;
  verificado?: boolean | null;
  documento_verificado?: boolean | null;
}

export interface AvatarNormalizado {
  nombre: string;
  icono: string | null;
  svgId: string | null;
  color: string | null;
  marco: string | null;
  imagenUrl: string | null;
  verificado: boolean;
}

const RE_URL_IMAGEN = /^(https?:\/\/|data:image\/|blob:|\/|assets\/)/i;

function textoLimpio(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const t = valor.trim();
  return t ? t : null;
}

/** Convierte identificadores `img:*` o URLs directas en una ruta `<img>` válida. */
export function resolverImagenAvatar(valor: unknown): string | null {
  const limpio = textoLimpio(valor);
  if (!limpio) return null;
  if (limpio.startsWith('img:')) {
    const slug = limpio.slice(4).trim();
    return slug ? `assets/avatars/${slug}.svg` : null;
  }
  return RE_URL_IMAGEN.test(limpio) ? limpio : null;
}

/** Normaliza cualquier fila de perfil o autor hacia las props canónicas de `<app-avatar>`. */
export function normalizarAvatar(
  fuente: FuenteAvatar | null | undefined,
  respaldoNombre = '',
): AvatarNormalizado {
  const f = fuente ?? {};
  const nombre = textoLimpio(f.nombre_completo) ?? textoLimpio(f.nombre) ?? textoLimpio(f.empresa) ?? respaldoNombre;

  const rawIcono = textoLimpio(f.avatar_icono) ?? textoLimpio(f.icono);
  const rawSvgId = textoLimpio(f.avatar_svg_id) ?? textoLimpio(f.svgId);
  const rawFoto = textoLimpio(f.avatar_url) ?? textoLimpio(f.foto_url) ?? textoLimpio(f.imagen_url);

  const imagenUrl =
    resolverImagenAvatar(rawFoto) ??
    resolverImagenAvatar(rawIcono) ??
    resolverImagenAvatar(rawSvgId);

  const iconoNoUrl = rawIcono && !resolverImagenAvatar(rawIcono) ? rawIcono : null;
  const svgNoUrl = rawSvgId && !resolverImagenAvatar(rawSvgId) ? rawSvgId : null;

  return {
    nombre,
    icono: imagenUrl ? null : (iconoNoUrl ?? svgNoUrl),
    svgId: svgNoUrl,
    color: textoLimpio(f.avatar_color) ?? textoLimpio(f.color),
    marco: textoLimpio(f.avatar_marco) ?? textoLimpio(f.marco),
    imagenUrl,
    verificado: !!(f.verificado || f.documento_verificado),
  };
}
