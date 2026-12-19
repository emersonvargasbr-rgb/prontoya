import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { uno } from '../utils/helpers';
import { CAMPOS_PERFIL_PUBLICO } from '../utils/cache-perfil';

/** Una persona en una lista (seguidor, seguido, conexión o integrante del equipo). */
export interface PersonaRed {
  id: string;
  nombre_completo: string;
  rol: string;
  zona_ubicacion: string | null;
  verificado: boolean;
  promedio_estrellas: number | null;
  avatar_svg_id: string | null;
  avatar_icono: string | null;
  avatar_color: string | null;
  avatar_marco: string | null;
  codigo_invitacion?: string | null;
  telefono?: string | null;
  /** desde cuándo (seguimiento, conexión o ingreso al equipo) */
  desde?: string | null;
}

export interface CasalInfo {
  id: string;
  estado: 'Pendiente' | 'Aceptado' | 'Rechazado' | string;
  yoSoySolicitante: boolean;
  otro: PersonaRed;
}

export type TipoLista = 'seguidores' | 'siguiendo' | 'conexiones' | 'amigos';

const CAMPOS =
  'id, nombre_completo, rol, zona_ubicacion, verificado, promedio_estrellas, avatar_svg_id, avatar_icono, avatar_color, avatar_marco, codigo_invitacion';

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Extrae un UUID (desde texto o URL) o normaliza un código de invitación (ej. PRT-SL2NKK). */
export function extraerIdPerfil(entrada: string): string {
  const limpia = (entrada ?? '').trim();
  if (!limpia) return '';
  const matchUuid = limpia.match(UUID_RE);
  if (matchUuid) return matchUuid[0].toLowerCase();
  return limpia.toUpperCase();
}

/**
 * - Listas de personas del perfil: quién me sigue, a quién sigo, mis conexiones y mi equipo.
 * - Sólo lee datos; las acciones sociales (seguir, conectar) siguen en SocialService.
 */
@Injectable({ providedIn: 'root' })
export class RedService {
  constructor(private supabaseService: SupabaseService) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  private normalizar(p: any, desde?: string | null): PersonaRed | null {
    const x = uno(p) as any;
    return x?.id ? { ...x, desde: desde ?? null } : null;
  }

  /** Busca un perfil por UUID (`id`) o por código (`codigo_invitacion`, ej. PRT-SL2NKK). */
  async buscarPerfil(codigoOrId: string): Promise<PersonaRed | null> {
    const limpio = (codigoOrId ?? '').trim();
    if (!limpio) return null;

    const esUuid = UUID_RE.test(limpio);
    const query = this.db.from('perfiles_publicos').select(CAMPOS_PERFIL_PUBLICO);

    const { data, error } = esUuid
      ? await query.eq('id', limpio.match(UUID_RE)![0].toLowerCase()).maybeSingle()
      : await query.ilike('codigo_invitacion', limpio.toUpperCase()).maybeSingle();

    if (error) throw error;
    return this.normalizar(data);
  }

  async contarConexiones(perfilId: string): Promise<number> {
    const { count, error } = await this.db
      .from('vinculos')
      .select('id', { count: 'exact', head: true })
      .eq('estado', 'Aceptado')
      .or(`solicitante_id.eq.${perfilId},destinatario_id.eq.${perfilId}`);
    if (error) throw error;
    return count ?? 0;
  }

  async seguidores(perfilId: string, limite = 300): Promise<PersonaRed[]> {
    const { data, error } = await this.db
      .from('seguidores')
      .select(`created_at, perfil:seguidor_id (${CAMPOS})`)
      .eq('seguido_id', perfilId)
      .order('created_at', { ascending: false })
      .limit(limite);
    if (error) throw error;
    return (data ?? [])
      .map((r: any) => this.normalizar(r.perfil, r.created_at))
      .filter((p): p is PersonaRed => !!p);
  }

  async siguiendo(perfilId: string, limite = 300): Promise<PersonaRed[]> {
    const { data, error } = await this.db
      .from('seguidores')
      .select(`created_at, perfil:seguido_id (${CAMPOS})`)
      .eq('seguidor_id', perfilId)
      .order('created_at', { ascending: false })
      .limit(limite);
    if (error) throw error;
    return (data ?? [])
      .map((r: any) => this.normalizar(r.perfil, r.created_at))
      .filter((p): p is PersonaRed => !!p);
  }

  /** Conexiones aceptadas: siempre devuelve "la otra persona". */
  async conexiones(perfilId: string, limite = 300): Promise<PersonaRed[]> {
    const { data, error } = await this.db
      .from('vinculos')
      .select(`created_at, solicitante:solicitante_id (${CAMPOS}), destinatario:destinatario_id (${CAMPOS})`)
      .eq('estado', 'Aceptado')
      .or(`solicitante_id.eq.${perfilId},destinatario_id.eq.${perfilId}`)
      .order('created_at', { ascending: false })
      .limit(limite);
    if (error) throw error;
    return (data ?? [])
      .map((r: any) => {
        const s = uno(r.solicitante) as any;
        const d = uno(r.destinatario) as any;
        return this.normalizar(s?.id === perfilId ? d : s, r.created_at);
      })
      .filter((p): p is PersonaRed => !!p);
  }

  /**
   * - Equipo contratado:
   *  - tienda y oficina: sus operarios activos
   *  - funcionario: los talleres y tiendas para los que trabaja
   */
  async equipo(perfilId: string, rol: string): Promise<PersonaRed[]> {
    const empleador = rol !== 'funcionario';
    const camposEquipo = empleador ? `${CAMPOS}, telefono` : CAMPOS;
    const { data, error } = await this.db
      .from('empleados')
      .select(`fecha_ingreso, perfil:${empleador ? 'funcionario_id' : 'empleador_id'} (${camposEquipo})`)
      .eq(empleador ? 'empleador_id' : 'funcionario_id', perfilId)
      .eq('estado', 'Activo')
      .order('fecha_ingreso', { ascending: false });
    if (error) throw error;
    return (data ?? [])
      .map((r: any) => this.normalizar(r.perfil, r.fecha_ingreso))
      .filter((p): p is PersonaRed => !!p);
  }

  /** Suma a alguien al equipo (o lo reactiva si ya estuvo). Los límites del plan los valida el servidor. */
  async sumarAlEquipo(empleadorId: string, funcionarioId: string): Promise<void> {
    const { data: previo, error: e1 } = await this.db
      .from('empleados')
      .select('id, estado')
      .eq('empleador_id', empleadorId)
      .eq('funcionario_id', funcionarioId)
      .maybeSingle();
    if (e1) throw e1;

    if (!previo) {
      const { error } = await this.db
        .from('empleados')
        .insert({ empleador_id: empleadorId, funcionario_id: funcionarioId, estado: 'Activo' });
      if (error) throw error;
    } else if (previo.estado !== 'Activo') {
      const { error } = await this.db
        .from('empleados')
        .update({ estado: 'Activo', fecha_salida: null, fecha_ingreso: new Date().toISOString() })
        .eq('id', previo.id);
      if (error) throw error;
    }
  }

  /** Pasa a estado Inactivo el vínculo laboral en `empleados`. */
  async quitarDelEquipo(empleadorId: string, funcionarioId: string): Promise<void> {
    const { error } = await this.db
      .from('empleados')
      .update({ estado: 'Inactivo', fecha_salida: new Date().toISOString() })
      .eq('empleador_id', empleadorId)
      .eq('funcionario_id', funcionarioId)
      .eq('estado', 'Activo');
    if (error) throw error;
  }

  /** Obtiene el casal activo o pendiente del operario usando la tabla `vinculos`. */
  async casal(perfilId: string): Promise<CasalInfo | null> {
    const { data, error } = await this.db
      .from('vinculos')
      .select(`id, estado, solicitante_id, destinatario_id, solicitante:solicitante_id (${CAMPOS}), destinatario:destinatario_id (${CAMPOS})`)
      .neq('estado', 'Rechazado')
      .or(`solicitante_id.eq.${perfilId},destinatario_id.eq.${perfilId}`)
      .order('created_at', { ascending: false });

    if (error) throw error;
    const fila = (data ?? []).find((r: any) => {
      const s = uno(r.solicitante) as any;
      const d = uno(r.destinatario) as any;
      const otro = s?.id === perfilId ? d : s;
      return otro?.rol === 'funcionario';
    }) as any;

    if (!fila) return null;
    const s = uno(fila.solicitante) as any;
    const d = uno(fila.destinatario) as any;
    const yoSoySolicitante = fila.solicitante_id === perfilId;
    const otroNormalizado = this.normalizar(yoSoySolicitante ? d : s);
    if (!otroNormalizado) return null;

    return {
      id: fila.id,
      estado: fila.estado,
      yoSoySolicitante,
      otro: otroNormalizado,
    };
  }

  async pedirCasal(solicitanteId: string, destinatarioId: string): Promise<void> {
    const { error } = await this.db
      .from('vinculos')
      .insert({ solicitante_id: solicitanteId, destinatario_id: destinatarioId, estado: 'Pendiente' });
    if (error) throw error;
  }

  async responderCasal(vinculoId: string, aceptar: boolean): Promise<void> {
    const { error } = await this.db
      .from('vinculos')
      .update({ estado: aceptar ? 'Aceptado' : 'Rechazado' })
      .eq('id', vinculoId);
    if (error) throw error;
  }

  async quitarCasal(info: CasalInfo): Promise<void> {
    const { error } = await this.db
      .from('vinculos')
      .delete()
      .eq('id', info.id);
    if (error) throw error;
  }
async contarAmigos(perfilId: string): Promise<number> {
  const { count, error } = await this.db
    .from('amistades')
    .select('id', { count: 'exact', head: true })
    .eq('estado', 'Aceptada')
    .or(`solicitante_id.eq.${perfilId},destinatario_id.eq.${perfilId}`);
  if (error) throw error;
  return count ?? 0;
}

/** Amigos aceptados: siempre devuelve "la otra persona". */
async amigos(perfilId: string, limite = 300): Promise<PersonaRed[]> {
  const { data, error } = await this.db
    .from('amistades')
    .select(`created_at, solicitante:solicitante_id (${CAMPOS}), destinatario:destinatario_id (${CAMPOS})`)
    .eq('estado', 'Aceptada')
    .or(`solicitante_id.eq.${perfilId},destinatario_id.eq.${perfilId}`)
    .order('created_at', { ascending: false })
    .limit(limite);
  if (error) throw error;
  return (data ?? [])
    .map((r: any) => {
      const s = uno(r.solicitante) as any;
      const d = uno(r.destinatario) as any;
      return this.normalizar(s?.id === perfilId ? d : s, r.created_at);
    })
    .filter((p): p is PersonaRed => !!p);
}
}