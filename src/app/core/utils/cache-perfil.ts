// src/app/core/utils/cache-perfil.ts
// Caché en memoria (por pestaña) para reutilizar perfiles durante su TTL y evitar consultas duplicadas.

/** Sólo campos públicos: nunca documento, cnpj, cep ni correo. */
export const CAMPOS_PERFIL_PUBLICO = `id, nombre_completo, rol, verificado, zona_ubicacion, especialidad_principal, bio_taller, lema,
  color_portada, patron_portada, avatar_svg_id, avatar_icono, avatar_color, avatar_marco, insignias_destacadas, created_at,
  documento_tipo, documento_verificado, estado_documento, apodo, modalidad_comercial, es_aspirante, pais_origen, pais_residencia,
  promedio_estrellas, total_evaluaciones, operaciones_cerradas, operaciones_sin_defectos, piezas_totales,
  seguidores_count, conexiones_count, equipo_count, cantidad_maquinas, cantidad_operarios, tipo_tienda,
  estado_laboral, maquinas_maneja, tiene_vehiculo, trabaja_en_casal, busca_alojamiento, alojamiento_propio,
  modalidad_trabajo, visibilidad_whatsapp, visibilidad_direccion, visibilidad_cnpj, plan, plan_vigente_hasta, codigo_invitacion`;

/** Proyección privada del dueño; deriva los campos públicos para evitar listas duplicadas. */
export const CAMPOS_PERFIL_PROPIO = `${CAMPOS_PERFIL_PUBLICO}, color_texto_portada, telefono, cep, cnpj, documento, fecha_nacimiento`;

interface Entrada<T> { valor: T; t: number; }

export class CacheTTL<T> {
  private mapa = new Map<string, Entrada<T>>();
  constructor(private ttlMs: number, private maximo = 40) {}

  get(clave: string): T | undefined {
    const e = this.mapa.get(clave);
    if (!e) return undefined;
    if (Date.now() - e.t > this.ttlMs) { this.mapa.delete(clave); return undefined; }
    return e.valor;
  }

  set(clave: string, valor: T): void {
    this.mapa.delete(clave);
    this.mapa.set(clave, { valor, t: Date.now() });
    if (this.mapa.size > this.maximo) this.mapa.delete(this.mapa.keys().next().value as string); // el más antiguo
  }

  delete(clave: string): void { this.mapa.delete(clave); }
  clear(): void { this.mapa.clear(); }
}

/** Fila pública del perfil, 3 minutos. */
export const cachePerfiles = new CacheTTL<any>(3 * 60_000);
/** Contexto de relación (amistad, vínculo, teléfono...), 1 minuto y por usuario. */
export const cacheContextos = new CacheTTL<any>(60_000);

/**
 * Precarga el perfil antes de entrar. Llámala al tocar o pasar el ratón por una tarjeta con enlace:
 *   (pointerdown)="precargarPerfil(db, anuncio.creador_id)"
 * Cuando la persona abre el perfil, ya está en caché y se pinta al instante.
 */
export async function precargarPerfil(db: any, id: string): Promise<void> {
  if (!id || cachePerfiles.get(id)) return;
  try {
    const { data } = await db.from('perfiles_publicos').select(CAMPOS_PERFIL_PUBLICO).eq('id', id).maybeSingle();
    if (data) cachePerfiles.set(id, data);
  } catch { /* la precarga nunca debe molestar */ }
}
