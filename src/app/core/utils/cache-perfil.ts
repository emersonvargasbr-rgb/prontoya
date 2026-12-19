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

/** Proyección privada del dueño sobre campos permitidos en `perfiles` (documentos/cep se consultan por RPC). */
export const CAMPOS_PERFIL_PROPIO = `${CAMPOS_PERFIL_PUBLICO}, color_texto_portada, telefono`;

const CAMPOS_COMPLETITUD_MINIMA = [
  'id',
  'nombre_completo',
  'rol',
  'avatar_svg_id',
  'avatar_icono',
  'avatar_color',
  'avatar_marco',
  'created_at',
  'visibilidad_whatsapp',
  'plan',
  'promedio_estrellas',
  'conexiones_count',
] as const;

/** Verifica que el objeto tenga la proyección completa de `perfiles_publicos`. */
export function esPerfilCompleto(perfil: any): boolean {
  return !!perfil && typeof perfil === 'object' && CAMPOS_COMPLETITUD_MINIMA.every(c => c in perfil);
}

interface Entrada<T> {
  valor: T;
  t: number;
  completo: boolean;
}

export interface LecturaCache<T> {
  valor: T;
  completo: boolean;
  fresco: boolean;
}

export class CacheTTL<T> {
  private mapa = new Map<string, Entrada<T>>();
  constructor(private ttlMs: number, private maximo = 40, private frescoMs = 20_000) {}

  get(clave: string): T | undefined {
    const e = this.mapa.get(clave);
    if (!e) return undefined;
    if (Date.now() - e.t > this.ttlMs) { this.mapa.delete(clave); return undefined; }
    return e.valor;
  }

  leerDetalle(clave: string): LecturaCache<T> | undefined {
    const e = this.mapa.get(clave);
    if (!e) return undefined;
    const edad = Date.now() - e.t;
    if (edad > this.ttlMs) { this.mapa.delete(clave); return undefined; }
    return { valor: e.valor, completo: e.completo, fresco: e.completo && edad <= this.frescoMs };
  }

  set(clave: string, valor: T, completo = true): void {
    this.mapa.delete(clave);
    this.mapa.set(clave, { valor, t: Date.now(), completo });
    if (this.mapa.size > this.maximo) this.mapa.delete(this.mapa.keys().next().value as string);
  }

  delete(clave: string): void { this.mapa.delete(clave); }
  clear(): void { this.mapa.clear(); }
}

/** Fila pública del perfil, 3 minutos (fresco 20s; tras 20s o parcial se revalida en segundo plano). */
export const cachePerfiles = new CacheTTL<any>(3 * 60_000, 40, 20_000);
/** Contexto de relación (amistad, vínculo, teléfono...), 1 minuto y por usuario. */
export const cacheContextos = new CacheTTL<any>(60_000);

/**
 * Siembra o actualiza los campos conocidos de un autor/perfil (p. ej. desde `detalle-trabajo`)
 * sin marcarlo como completo si faltan columnas ni pisar un perfil completo más rico.
 */
export function sincronizarPerfilParcialEnCache(parcial: any): void {
  const id = parcial?.id;
  if (!id) return;
  const previo = cachePerfiles.leerDetalle(id);
  const completo = esPerfilCompleto(parcial);
  if (previo?.completo && !completo) {
    cachePerfiles.set(id, { ...previo.valor, ...parcial }, true);
    return;
  }
  cachePerfiles.set(id, previo ? { ...previo.valor, ...parcial } : parcial, completo);
}

/**
 * Precarga el perfil completo antes de entrar. Llámala al tocar o pasar el ratón por una tarjeta con enlace:
 *   (pointerdown)="precargarPerfil(db, anuncio.creador_id)"
 */
export async function precargarPerfil(db: any, id: string): Promise<void> {
  const actual = cachePerfiles.leerDetalle(id);
  if (!id || (actual?.completo && actual.fresco)) return;
  try {
    const { data } = await db.from('perfiles_publicos').select(CAMPOS_PERFIL_PUBLICO).eq('id', id).maybeSingle();
    if (data) cachePerfiles.set(id, data, true);
  } catch { /* la precarga nunca debe molestar */ }
}
