import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { NotificacionesService } from './notificaciones.service';
import { uno } from '../utils/helpers';
import {
  CondicionesPropuesta,
  ContraofertaPropuesta,
  EstadoPropuesta,
  TipoPropuesta,
} from '../utils/propuestas';

const PERFIL_PROPUESTA =
  'id, nombre_completo, rol, zona_ubicacion, verificado, documento_verificado, promedio_estrellas, especialidad_principal, maquinas_maneja, busca_alojamiento, trabaja_en_casal, alojamiento_propio, avatar_svg_id, avatar_icono, avatar_color, avatar_marco';

const PUB_PROPUESTA =
  'id, titulo, tipo_publicacion, zona_ubicacion, puesto_trabajo, especialidad_taller, tipo_tejido, cantidad_piezas, pago_por_pieza, maquinas_requeridas, estado';

export interface PropuestaItem {
  id: string;
  tipo: TipoPropuesta;
  estado: EstadoPropuesta;
  emisor_id: string;
  receptor_id: string;
  publicacion_id: string | null;
  condiciones: CondicionesPropuesta;
  contraoferta: ContraofertaPropuesta | null;
  mensaje: string | null;
  whatsapp_habilitado_receptor: boolean;
  whatsapp_habilitado_en: string | null;
  motivo_cierre: string | null;
  expira_en: string;
  respondida_en: string | null;
  aceptada_en: string | null;
  created_at: string;
  updated_at: string;
  soyEmisor: boolean;
  emisor: any;
  receptor: any;
  contraparte: any;
  publicacion: any;
}

export interface WhatsappPropuestaInfo {
  habilitado: boolean;
  telefono: string | null;
  enlace: string | null;
  nombre: string | null;
  motivo: string | null;
}

@Injectable({ providedIn: 'root' })
export class PropuestasService {
  private notifs = inject(NotificacionesService);

  constructor(private supabaseService: SupabaseService) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  private mapearPropuesta(row: any, usuarioId: string): PropuestaItem {
    const emisor = uno(row.emisor);
    const receptor = uno(row.receptor);
    const publicacion = uno(row.publicacion);
    const soyEmisor = row.emisor_id === usuarioId;
    return {
      ...row,
      condiciones: (row.condiciones ?? {}) as CondicionesPropuesta,
      contraoferta: row.contraoferta ? (row.contraoferta as ContraofertaPropuesta) : null,
      soyEmisor,
      emisor,
      receptor,
      contraparte: soyEmisor ? receptor : emisor,
      publicacion,
    };
  }

  async listar(usuarioId: string): Promise<PropuestaItem[]> {
    const { data, error } = await this.db
      .from('propuestas')
      .select(`
        id, tipo, estado, emisor_id, receptor_id, publicacion_id,
        condiciones, contraoferta, mensaje,
        whatsapp_habilitado_receptor, whatsapp_habilitado_en,
        motivo_cierre, expira_en, respondida_en, aceptada_en, created_at, updated_at,
        emisor:emisor_id (${PERFIL_PROPUESTA}),
        receptor:receptor_id (${PERFIL_PROPUESTA}),
        publicacion:publicacion_id (${PUB_PROPUESTA})
      `)
      .or(`emisor_id.eq.${usuarioId},receptor_id.eq.${usuarioId}`)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) throw error;
    return (data ?? []).map((row: any) => this.mapearPropuesta(row, usuarioId));
  }

  async contarPendientesRecibidas(usuarioId: string): Promise<number> {
    if (!usuarioId) return 0;
    const { count, error } = await this.db
      .from('propuestas')
      .select('id', { count: 'exact', head: true })
      .eq('receptor_id', usuarioId)
      .eq('estado', 'pendiente')
      .gt('expira_en', new Date().toISOString());

    if (error) return 0;
    return count ?? 0;
  }

  async buscarEstadoParaPublicacion(
    emisorId: string,
    receptorId: string,
    publicacionId: string | null,
    tipo: TipoPropuesta,
  ): Promise<{ pendiente: PropuestaItem | null; ultimoRechazo: PropuestaItem | null; aceptada: PropuestaItem | null }> {
    let query = this.db
      .from('propuestas')
      .select('*')
      .eq('tipo', tipo)
      .eq('emisor_id', emisorId)
      .eq('receptor_id', receptorId)
      .order('created_at', { ascending: false })
      .limit(10);

    query = publicacionId ? query.eq('publicacion_id', publicacionId) : query.is('publicacion_id', null);

    const { data, error } = await query;
    if (error) throw error;

    const filas = (data ?? []).map((row: any) => this.mapearPropuesta(row, emisorId));
    const ahora = Date.now();
    const pendiente = filas.find(f => f.estado === 'pendiente' && new Date(f.expira_en).getTime() > ahora) ?? null;
    const aceptada = filas.find(f => f.estado === 'aceptada') ?? null;
    const ultimoRechazo = filas.find(f => f.estado === 'rechazada') ?? null;
    return { pendiente, ultimoRechazo, aceptada };
  }

  async obtenerUltimoAnuncio(usuarioId: string, tiposPublicacion?: string[]): Promise<any | null> {
    let query = this.db
      .from('publicaciones')
      .select('*')
      .eq('creador_id', usuarioId)
      .order('created_at', { ascending: false })
      .limit(1);

    if (tiposPublicacion?.length) {
      query = query.in('tipo_publicacion', tiposPublicacion);
    }

    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    return data ?? null;
  }

  async crear(params: {
    tipo: TipoPropuesta;
    emisorId: string;
    receptorId: string;
    publicacionId?: string | null;
    condiciones: CondicionesPropuesta;
    mensaje?: string | null;
  }): Promise<PropuestaItem> {
    const { data, error } = await this.db
      .from('propuestas')
      .insert({
        tipo: params.tipo,
        estado: 'pendiente',
        emisor_id: params.emisorId,
        receptor_id: params.receptorId,
        publicacion_id: params.publicacionId ?? null,
        condiciones: params.condiciones,
        mensaje: params.mensaje?.trim() || null,
        whatsapp_habilitado_receptor: false,
      })
      .select('*')
      .single();

    if (error) throw error;
    const item = this.mapearPropuesta(data, params.emisorId);
    const desc = params.condiciones?.puesto_trabajo || params.condiciones?.descripcion_corte || params.tipo;
    void this.notifs.emitir({
      receptorId: params.receptorId,
      actorId: params.emisorId,
      ambito: 'trabajo',
      seccion: 'propuestas',
      entidadTipo: 'propuesta',
      entidadId: item.id,
      resumen: `Recibiste una nueva propuesta (${desc}).`,
    });
    return item;
  }

  async toggleWhatsappReceptor(propuestaId: string, habilitar: boolean): Promise<void> {
    const { error } = await this.db
      .from('propuestas')
      .update({ whatsapp_habilitado_receptor: habilitar })
      .eq('id', propuestaId);
    if (error) throw error;
  }

  async pedirAjuste(
    propuestaId: string,
    contraoferta: ContraofertaPropuesta,
    emisorId?: string,
  ): Promise<void> {
    const { error } = await this.db
      .from('propuestas')
      .update({
        contraoferta: {
          ...contraoferta,
          solicitado_en: new Date().toISOString(),
        },
      })
      .eq('id', propuestaId);
    if (error) throw error;
    if (emisorId) {
      void this.notifs.emitir({
        receptorId: emisorId,
        ambito: 'trabajo',
        seccion: 'propuestas',
        entidadTipo: 'propuesta',
        entidadId: propuestaId,
        resumen: 'Solicitaron un ajuste o contraoferta en tu propuesta.',
      });
    }
  }

  async actualizarCondiciones(
    propuestaId: string,
    condiciones: CondicionesPropuesta,
    mensaje?: string | null,
    receptorId?: string,
  ): Promise<void> {
    const { error } = await this.db
      .from('propuestas')
      .update({
        condiciones,
        mensaje: mensaje?.trim() || null,
        contraoferta: null,
      })
      .eq('id', propuestaId);
    if (error) throw error;
    if (receptorId) {
      void this.notifs.emitir({
        receptorId,
        ambito: 'trabajo',
        seccion: 'propuestas',
        entidadTipo: 'propuesta',
        entidadId: propuestaId,
        resumen: 'Actualizaron las condiciones de una propuesta pendiente.',
      });
    }
  }

  async retirar(propuestaId: string, motivo?: string, receptorId?: string): Promise<void> {
    const { error } = await this.db
      .from('propuestas')
      .update({
        estado: 'retirada',
        motivo_cierre: motivo?.trim() || 'Retirada por el emisor',
      })
      .eq('id', propuestaId);
    if (error) throw error;
    if (receptorId) {
      void this.notifs.emitir({
        receptorId,
        ambito: 'trabajo',
        seccion: 'propuestas',
        entidadTipo: 'propuesta',
        entidadId: propuestaId,
        resumen: 'Retiraron una propuesta pendiente.',
      });
    }
  }

  async rechazar(propuestaId: string, motivo?: string, emisorId?: string): Promise<void> {
    const { error } = await this.db
      .from('propuestas')
      .update({
        estado: 'rechazada',
        motivo_cierre: motivo?.trim() || 'Rechazada por el destinatario',
      })
      .eq('id', propuestaId);
    if (error) throw error;
    if (emisorId) {
      void this.notifs.emitir({
        receptorId: emisorId,
        ambito: 'trabajo',
        seccion: 'propuestas',
        entidadTipo: 'propuesta',
        entidadId: propuestaId,
        resumen: 'Tu propuesta fue rechazada.',
      });
    }
  }

  async aceptar(propuestaId: string, pausarAnuncio = false, emisorId?: string, tipo?: TipoPropuesta): Promise<any> {
    const { data, error } = await this.db.rpc('aceptar_propuesta', {
      p_propuesta_id: propuestaId,
      p_pausar_anuncio: pausarAnuncio,
    });
    if (error) throw error;
    if (emisorId) {
      void this.notifs.emitir({
        receptorId: emisorId,
        ambito: tipo === 'lote' ? 'produccion' : 'trabajo',
        seccion: tipo === 'lote' ? 'produccion' : 'propuestas',
        entidadTipo: 'propuesta',
        entidadId: propuestaId,
        resumen: tipo === 'lote'
          ? 'Aceptaron tu propuesta de lote y pasó a producción.'
          : '¡Aceptaron tu propuesta de empleo!',
      });
    }
    return data;
  }

  async obtenerWhatsapp(propuestaId: string): Promise<WhatsappPropuestaInfo> {
    const { data, error } = await this.db.rpc('obtener_whatsapp_propuesta', {
      p_propuesta_id: propuestaId,
    });
    if (error) throw error;
    return (data ?? {
      habilitado: false,
      telefono: null,
      enlace: null,
      nombre: null,
      motivo: 'No se pudo verificar el contacto.',
    }) as WhatsappPropuestaInfo;
  }
}
