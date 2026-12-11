import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';

const ESTADOS_QUE_BLOQUEAN_LIMPIEZA = ['Pendiente', 'Aceptado', 'En Proceso', 'Terminado'];

interface PostulacionAnuncio {
  id: string;
  publicacion_id: string;
  estado: string;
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

  async obtenerPublicacionesConProceso(publicacionIds: string[]): Promise<Set<string> | null> {
    const ids = Array.from(new Set(publicacionIds.filter(Boolean)));
    if (!ids.length) return new Set();

    const { data: postulaciones, error: errorPostulaciones } = await this.supabaseService.supabase
      .from('postulaciones_lotes')
      .select('id, publicacion_id, estado')
      .in('publicacion_id', ids);

    if (errorPostulaciones) {
      console.error('No se pudo verificar el estado de las postulaciones de los anuncios:', errorPostulaciones);
      return null;
    }

    const filas = (postulaciones ?? []) as PostulacionAnuncio[];
    const conPostulacionActiva = new Set(
      filas
        .filter(fila => ESTADOS_QUE_BLOQUEAN_LIMPIEZA.includes(fila.estado))
        .map(fila => fila.publicacion_id)
    );

    if (!filas.length) return conPostulacionActiva;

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
    for (const asignacion of asignaciones ?? []) {
      const publicacionId = publicacionesPorPostulacion.get(asignacion.lote_origen_id);
      if (publicacionId) conPostulacionActiva.add(publicacionId);
    }

    return conPostulacionActiva;
  }
}
