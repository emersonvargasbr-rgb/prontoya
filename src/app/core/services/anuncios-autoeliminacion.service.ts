import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';

const ESTADOS_ACTIVOS_LOTE = new Set(['Aceptado', 'En Proceso', 'Terminado']);
const ESTADOS_QUE_BLOQUEAN_LIMPIEZA = new Set(['Pendiente', 'Aceptado', 'En Proceso', 'Terminado']);

interface PostulacionAnuncio {
  id: string;
  publicacion_id: string;
  estado: string;
}

interface PropuestaAnuncio {
  id: string;
  publicacion_id: string | null;
  tipo: string;
  estado: string;
  expira_en?: string | null;
}

export interface EstadoOperativoAnuncio {
  lotesActivos: number;
  propuestasPendientes: number;
  enProduccion: boolean;
  protegido: boolean;
}

export function resumenEstadoOperativoAnuncio(
  estado: EstadoOperativoAnuncio | null | undefined,
  tipoPublicacion?: string | null,
): string {
  const lotes = estado?.lotesActivos ?? 0;
  const props = estado?.propuestasPendientes ?? 0;
  if (lotes === 0 && props === 0) return 'Sin trabajo en curso';

  const esEmpleo = tipoPublicacion === 'busco_funcionario' || tipoPublicacion === 'busco_trabajo';
  const singActivo = esEmpleo ? 'trabajo activo' : 'lote activo';
  const plurActivo = esEmpleo ? 'trabajos activos' : 'lotes activos';

  const txtActivos = `${lotes} ${lotes === 1 ? singActivo : plurActivo}`;
  const txtProps = `${props} ${props === 1 ? 'propuesta pendiente' : 'propuestas pendientes'}`;
  return `${txtActivos} · ${txtProps}`;
}

@Injectable({ providedIn: 'root' })
export class AnunciosAutoeliminacionService {
  constructor(private supabaseService: SupabaseService) {}

  puedeMostrarCuentaRegresiva(
    publicacionId: string,
    createdAt: string | null | undefined,
    publicacionesConProceso: Set<string> | null,
  ): boolean {
    return !!createdAt &&
      Number.isFinite(new Date(createdAt).getTime()) &&
      publicacionesConProceso !== null &&
      !publicacionesConProceso.has(publicacionId);
  }

  tieneFechaValida(publicacion: { created_at?: string | null; destacado_en?: string | null }): boolean {
    const f = publicacion.destacado_en || publicacion.created_at;
    return !!f && Number.isFinite(new Date(f).getTime());
  }

  async obtenerEstadoOperativo(
    publicacionIds: string[],
  ): Promise<Map<string, EstadoOperativoAnuncio> | null> {
    const ids = Array.from(new Set(publicacionIds.filter(Boolean)));
    const mapa = new Map<string, EstadoOperativoAnuncio>();
    if (!ids.length) return mapa;

    for (const id of ids) {
      mapa.set(id, {
        lotesActivos: 0,
        propuestasPendientes: 0,
        enProduccion: false,
        protegido: false,
      });
    }

    const [postRes, propRes] = await Promise.all([
      this.supabaseService.supabase
        .from('postulaciones_lotes')
        .select('id, publicacion_id, estado')
        .in('publicacion_id', ids),
      this.supabaseService.supabase
        .from('propuestas')
        .select('id, publicacion_id, tipo, estado, expira_en')
        .in('publicacion_id', ids)
        .in('estado', ['pendiente', 'aceptada']),
    ]);

    if (postRes.error) {
      console.error('No se pudo verificar el estado de las postulaciones de los anuncios:', postRes.error);
      return null;
    }

    const filas = (postRes.data ?? []) as PostulacionAnuncio[];
    const postulacionesActivasIds = new Set<string>();

    for (const fila of filas) {
      const actual = mapa.get(fila.publicacion_id);
      if (!actual) continue;
      if (ESTADOS_ACTIVOS_LOTE.has(fila.estado)) {
        actual.lotesActivos += 1;
        actual.enProduccion = true;
        actual.protegido = true;
        postulacionesActivasIds.add(fila.id);
      } else if (ESTADOS_QUE_BLOQUEAN_LIMPIEZA.has(fila.estado)) {
        actual.propuestasPendientes += 1;
        actual.protegido = true;
      }
    }

    if (filas.length) {
      const { data: asignaciones, error: errorAsignaciones } = await this.supabaseService.supabase
        .from('asignaciones_funcionarios')
        .select('lote_origen_id, estado')
        .in('lote_origen_id', filas.map(fila => fila.id))
        .neq('estado', 'Cerrado');

      if (errorAsignaciones) {
        console.error('No se pudo verificar el estado de los procesos de los anuncios:', errorAsignaciones);
        return null;
      }

      const publicacionesPorPostulacion = new Map(filas.map(fila => [fila.id, fila.publicacion_id]));
      const publicacionContadaPorAsig = new Set<string>();
      for (const asignacion of asignaciones ?? []) {
        const publicacionId = publicacionesPorPostulacion.get(asignacion.lote_origen_id);
        if (!publicacionId) continue;
        const actual = mapa.get(publicacionId);
        if (!actual) continue;
        actual.enProduccion = true;
        actual.protegido = true;
        if (!postulacionesActivasIds.has(asignacion.lote_origen_id) && !publicacionContadaPorAsig.has(asignacion.lote_origen_id)) {
          actual.lotesActivos += 1;
          publicacionContadaPorAsig.add(asignacion.lote_origen_id);
        }
      }
    }

    if (propRes.error) {
      console.warn('No se pudieron consultar propuestas vinculadas al anuncio:', propRes.error);
    } else {
      const ahora = Date.now();
      for (const prop of (propRes.data ?? []) as PropuestaAnuncio[]) {
        if (!prop.publicacion_id) continue;
        const actual = mapa.get(prop.publicacion_id);
        if (!actual) continue;
        if (prop.estado === 'aceptada') {
          actual.lotesActivos += 1;
          actual.enProduccion = true;
          actual.protegido = true;
        } else if (prop.estado === 'pendiente') {
          const expiraMs = prop.expira_en ? new Date(prop.expira_en).getTime() : NaN;
          if (!Number.isFinite(expiraMs) || expiraMs > ahora) {
            actual.propuestasPendientes += 1;
            actual.protegido = true;
          }
        }
      }
    }

    return mapa;
  }

  async obtenerPublicacionesConProceso(publicacionIds: string[]): Promise<Set<string> | null> {
    const mapa = await this.obtenerEstadoOperativo(publicacionIds);
    if (!mapa) return null;
    const protegidos = new Set<string>();
    for (const [id, est] of mapa.entries()) {
      if (est.protegido) protegidos.add(id);
    }
    return protegidos;
  }
}
