import { Injectable, computed, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { PlanService } from './plan.service';

export type AmbitoPlantilla = 'corte_manual' | 'publicacion' | 'voladora';

export interface PlantillaRapida {
  id: string;
  usuario_id: string;
  ambito: AmbitoPlantilla;
  nombre_corto: string;
  datos: Record<string, any>;
  usos: number;
  created_at: string;
  updated_at: string;
}

@Injectable({ providedIn: 'root' })
export class PlantillasService {
  private supabaseService = inject(SupabaseService);
  private planService = inject(PlanService);

  private get db() {
    return this.supabaseService.supabase;
  }

  readonly porAmbito = signal<Record<AmbitoPlantilla, PlantillaRapida[]>>({
    corte_manual: [],
    publicacion: [],
    voladora: [],
  });
  readonly cargando = signal(false);

  readonly tienePlanPago = computed(() => this.planService.tienePlanPago());

  listaDe(ambito: AmbitoPlantilla): PlantillaRapida[] {
    return this.porAmbito()[ambito] ?? [];
  }

  async listar(ambito: AmbitoPlantilla, usuarioId?: string): Promise<PlantillaRapida[]> {
    let uid = usuarioId;
    if (!uid) {
      const { data: { user } } = await this.db.auth.getUser();
      uid = user?.id ?? '';
    }
    if (!uid) {
      this.setLista(ambito, []);
      return [];
    }

    this.cargando.set(true);
    try {
      const { data, error } = await this.db
        .from('plantillas_rapidas')
        .select('id, usuario_id, ambito, nombre_corto, datos, usos, created_at, updated_at')
        .eq('usuario_id', uid)
        .eq('ambito', ambito)
        .order('usos', { ascending: false })
        .order('updated_at', { ascending: false })
        .limit(30);

      if (error) {
        console.error('[PlantillasService.listar]', {
          ambito,
          code: error.code,
          message: error.message,
          details: error.details,
        });
        throw error;
      }
      const filas = (data ?? []) as PlantillaRapida[];
      this.setLista(ambito, filas);
      return filas;
    } finally {
      this.cargando.set(false);
    }
  }

  async crear(
    ambito: AmbitoPlantilla,
    nombreCorto: string,
    datos: Record<string, any>,
    usuarioId?: string,
  ): Promise<PlantillaRapida> {
    if (!this.planService.cargado()) {
      await this.planService.cargar();
    }
    if (!this.tienePlanPago()) {
      throw new Error('Renueva tu plan para reactivar tus modelos guardados.');
    }

    const tope = this.planService.plantillasMax();
    const actuales = this.listaDe(ambito).length;
    if (tope !== null && actuales >= tope) {
      throw new Error(`Tu plan permite hasta ${tope} modelos guardados en esta sección.`);
    }

    const nombre = nombreCorto.trim().slice(0, 40);
    if (nombre.length < 2) {
      throw new Error('Escribe un nombre corto de al menos 2 caracteres.');
    }

    let uid = usuarioId;
    if (!uid) {
      const { data: { user } } = await this.db.auth.getUser();
      uid = user?.id ?? '';
    }
    if (!uid) {
      throw new Error('Inicia sesión para guardar modelos.');
    }

    const { data, error } = await this.db
      .from('plantillas_rapidas')
      .insert({
        usuario_id: uid,
        ambito,
        nombre_corto: nombre,
        datos: datos ?? {},
      })
      .select('id, usuario_id, ambito, nombre_corto, datos, usos, created_at, updated_at')
      .single();

    if (error) {
      console.error('[PlantillasService.crear]', {
        ambito,
        code: error.code,
        message: error.message,
        details: error.details,
      });
      throw error;
    }
    const creada = data as PlantillaRapida;
    this.setLista(ambito, [creada, ...this.listaDe(ambito)]);
    return creada;
  }

  async renombrar(id: string, ambito: AmbitoPlantilla, nuevoNombre: string): Promise<void> {
    if (!this.tienePlanPago()) {
      throw new Error('Renueva tu plan para editar tus modelos guardados.');
    }
    const nombre = nuevoNombre.trim().slice(0, 40);
    if (nombre.length < 2) {
      throw new Error('El nombre debe tener al menos 2 caracteres.');
    }

    const { data, error } = await this.db
      .from('plantillas_rapidas')
      .update({ nombre_corto: nombre })
      .eq('id', id)
      .select('id, nombre_corto, updated_at')
      .maybeSingle();

    if (error) {
      console.error('[PlantillasService.crear]', {
        ambito,
        code: error.code,
        message: error.message,
        details: error.details,
      });
      throw error;
    }
    if (!data) throw new Error('No se pudo confirmar el cambio de nombre.');

    this.setLista(
      ambito,
      this.listaDe(ambito).map(p =>
        p.id === id ? { ...p, nombre_corto: data.nombre_corto, updated_at: data.updated_at } : p,
      ),
    );
  }

  async eliminar(id: string, ambito: AmbitoPlantilla): Promise<void> {
    const { data, error } = await this.db
      .from('plantillas_rapidas')
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle();

    if (error) {
      console.error('[PlantillasService.crear]', {
        ambito,
        code: error.code,
        message: error.message,
        details: error.details,
      });
      throw error;
    }
    if (!data) throw new Error('No se encontró el modelo para eliminar.');

    this.setLista(ambito, this.listaDe(ambito).filter(p => p.id !== id));
  }

  registrarUso(id: string, ambito: AmbitoPlantilla): void {
    if (!id || !this.tienePlanPago()) return;

    this.setLista(
      ambito,
      this.listaDe(ambito)
        .map(p => (p.id === id ? { ...p, usos: (Number(p.usos) || 0) + 1 } : p))
        .sort((a, b) => (b.usos - a.usos) || (b.updated_at ?? '').localeCompare(a.updated_at ?? '')),
    );

    void this.db.rpc('incrementar_uso_plantilla', { p_id: id }).then(({ error }) => {
      if (error) console.warn('No se pudo incrementar el contador del modelo:', error.message);
    });
  }

  snapshotCorteManual(c: {
    descripcion: string;
    taller_nombre?: string | null;
    cantidad_piezas?: number;
    partes_desglose?: string[] | null;
    operaciones?: {
      maquina: string;
      operacion?: string | null;
      partes_incluidas?: string[] | null;
      pasada?: number | null;
      pago_por_pieza?: number | null;
    }[];
    monto_total?: number | null;
  }): Record<string, any> {
    const ops = (c.operaciones ?? [])
      .slice(0, 25)
      .map(op => ({
        maquina: (op.maquina || 'Overlock').trim(),
        operacion: (op.operacion || '').trim(),
        partes_incluidas: Array.isArray(op.partes_incluidas) ? op.partes_incluidas.filter(Boolean) : [],
        pasada: Math.max(1, Number(op.pasada || 1)),
        pago_por_pieza: Math.max(0, Number(op.pago_por_pieza || 0)),
      }));
    const maquinasUnicas = Array.from(new Set(ops.map(o => o.maquina).filter(Boolean)));
    const partes = Array.isArray(c.partes_desglose) ? c.partes_desglose.filter(Boolean) : [];
    return {
      descripcion: (c.descripcion || '').trim(),
      taller_nombre: (c.taller_nombre || '').trim(),
      partes_desglose: partes,
      maquinas_usadas: maquinasUnicas,
      operaciones: ops,
    };
  }

  snapshotPublicacion(p: any): Record<string, any> {
    return {
      tipo_publicacion: p.tipo_publicacion,
      titulo: (p.titulo || '').trim(),
      descripcion: (p.descripcion || '').trim(),
      especialidad_taller: p.especialidad_taller ?? null,
      tipo_tejido: p.tipo_tejido ?? null,
      puesto_trabajo: p.puesto_trabajo ?? null,
      maquinas_requeridas: Array.isArray(p.maquinas_requeridas) ? [...p.maquinas_requeridas] : [],
      zona_ubicacion: p.zona_ubicacion ?? null,
      logistica_entrega: p.logistica_entrega ?? 'acuerdo_mutuo',
      modalidad_trabajo: p.modalidad_trabajo ?? 'Ambos',
      capacidad_produccion: (p.capacidad_produccion || '').trim(),
      modalidad_pago: p.modalidad_pago ?? 'por_pieza',
      modalidad_alojamiento: p.modalidad_alojamiento ?? 'cama_fuera',
      modalidad_contratacion: p.modalidad_contratacion ?? 'individual',
      ofrece_alojamiento: !!p.ofrece_alojamiento,
      ofrece_comida: !!p.ofrece_comida,
      ofrece_wifi: !!p.ofrece_wifi,
      ofrece_banio_privado: !!p.ofrece_banio_privado,
      cantidad_hijos_permitidos: Number(p.cantidad_hijos_permitidos) || 0,
      compartir_whatsapp: !!p.compartir_whatsapp,
    };
  }

  snapshotVoladora(v: any, dias?: string[] | null, vigencia?: string | null): Record<string, any> {
    return {
      titulo: (v.titulo || '').trim(),
      rubro: v.rubro || 'Acabados y limpieza',
      descripcion: (v.descripcion || '').trim(),
      horario: (v.horario || '').trim(),
      pago_monto: Number(v.pago_monto) || null,
      modalidad_pago: v.modalidad_pago ?? 'por_dia',
      pago_en_el_acto: !!v.pago_en_el_acto,
      incluye_transporte: !!v.incluye_transporte,
      tipo_lugar: v.tipo_lugar ?? 'local_comercial',
      cep: String(v.cep || '').replace(/\D/g, ''),
      logradouro: (v.logradouro || '').trim(),
      bairro: (v.bairro || '').trim(),
      cidade: (v.cidade || 'São Paulo').trim(),
      uf: (v.uf || 'SP').trim(),
      numero: (v.numero || '').trim(),
      punto_referencia: (v.punto_referencia || '').trim(),
      vacantes: Math.max(1, Number(v.vacantes) || 1),
      dias_disponibles: Array.isArray(dias) ? [...dias] : (Array.isArray(v.dias_disponibles) ? [...v.dias_disponibles] : ['sabado_tarde', 'domingo']),
      vigencia: vigencia || '5d',
    };
  }

  private setLista(ambito: AmbitoPlantilla, filas: PlantillaRapida[]) {
    this.porAmbito.update(curr => ({ ...curr, [ambito]: filas }));
  }
}
