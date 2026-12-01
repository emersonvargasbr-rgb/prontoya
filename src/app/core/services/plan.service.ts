import { Injectable, computed, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import {
  Ciclo,
  Limites,
  MESES_CICLO,
  PLANES,
  PlanId,
  maxCompanerosCorteDePlan,
  planVigente,
  rangoCosmeticos as calcularRango,
} from '../utils/planes';

const LIMITES_VACIOS: Limites = {
  max_operarios: 1,
  max_companeros_corte: 1,
  anuncios_activos_max: 4,
  anuncios_vip_mes: 0,
  postulaciones_max: 3,
  ofertas_corte_max: 3,
  cosmeticos: 'basico',
  erp_completo: false,
  reportes: false,
  registro_manual: false,
};

export interface UsoPlan {
  anunciosActivos: number;
  vipUsadosMes: number;
  operariosActivos: number;
  postulacionesActivas: number;
  ofertasCorteActivas: number;
}

export interface CotizacionSuscripcion {
  plan: string;
  nombre: string;
  ciclo: Ciclo;
  meses: number;
  descuento_pct: number;
  monto_usdt: number;
  receptor_binance_id: string | null;
  receptor_nombre: string | null;
  origen: 'servidor' | 'catalogo';
}

const DESCUENTOS_USDT: Record<Ciclo, number> = {
  mensual: 0,
  trimestral: 11,
  anual: 22,
};

/**
 * Precio base mensual en USDT / USDC (1:1) para suscripciones:
 * - Operarios: 3.99 / mes -> 10.65 trimestral -> 37.35 anual
 * - Tiendas / Oficinas: escalonados
 */
const PRECIO_MENSUAL_USDT: Record<string, number> = {
  operario: 3.99,
  operario_pro: 3.99,

  basico: 7.99,
  taller: 9.99,
  pro: 9.99,
  gold: 14.99,
  empresa: 24.99,
  enterprise: 24.99,
};

function redondearDosDecimales(valor: number): number {
  return Math.round((Number(valor || 0) + Number.EPSILON) * 100) / 100;
}

function resolverTarifaUsdt(planId: string, ciclo: Ciclo): { monto: number; descuentoPct: number } {
  const key = (planId || '').toLowerCase().trim();
  const mensual = PRECIO_MENSUAL_USDT[key] ?? 9.99;
  const meses = MESES_CICLO[ciclo] ?? 1;
  const pct = DESCUENTOS_USDT[ciclo] ?? 0;

  if (ciclo === 'mensual' || meses <= 1) {
    return { monto: redondearDosDecimales(mensual), descuentoPct: 0 };
  }

  const total = mensual * meses * ((100 - pct) / 100);
  return {
    monto: redondearDosDecimales(total),
    descuentoPct: pct,
  };
}

@Injectable({ providedIn: 'root' })
export class PlanService {
  readonly limites = signal<Limites>(LIMITES_VACIOS);
  readonly cargado = signal(false);
  readonly rolUsuario = signal<string | null>(null);
  readonly planActivo = signal<PlanId | null>(null);
  readonly uso = signal<UsoPlan>({
    anunciosActivos: 0,
    vipUsadosMes: 0,
    operariosActivos: 0,
    postulacionesActivas: 0,
    ofertasCorteActivas: 0,
  });

  readonly rangoCosmeticos = computed<number>(() => calcularRango(this.limites()));
  readonly erpCompleto = computed<boolean>(() => !!this.limites().erp_completo);
  readonly registroManual = computed<boolean>(() => !!this.limites().registro_manual);

  readonly maxOperarios = computed<number | null>(() => {
    const v = this.limites().max_operarios;
    return v === undefined ? 1 : v;
  });

  /** Cupo de compañeros extra en cortes manuales (null = ilimitado). */
  readonly maxCompanerosCorte = computed<number | null>(() => {
    const desdeLimites = this.limites().max_companeros_corte;
    if (desdeLimites !== undefined) return desdeLimites;
    return maxCompanerosCorteDePlan(this.rolUsuario(), this.planActivo());
  });

  readonly anunciosActivosMax = computed<number | null>(() => {
    const v = this.limites().anuncios_activos_max;
    return v === undefined ? 4 : v;
  });

  readonly anunciosVipMes = computed<number | null>(() => {
    const v = this.limites().anuncios_vip_mes;
    return v === undefined ? 0 : v;
  });

  readonly postulacionesMax = computed<number | null>(() => {
    const v = this.limites().postulaciones_max;
    return v === undefined ? 3 : v;
  });

  readonly ofertasCorteMax = computed<number | null>(() => {
    const v = this.limites().ofertas_corte_max;
    return v === undefined ? 3 : v;
  });

  constructor(private supabaseService: SupabaseService) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  async cargar(): Promise<Limites> {
    const { data: { user } } = await this.db.auth.getUser();
    if (!user) {
      this.rolUsuario.set(null);
      this.planActivo.set(null);
      this.limites.set(LIMITES_VACIOS);
      this.uso.set({
        anunciosActivos: 0,
        vipUsadosMes: 0,
        operariosActivos: 0,
        postulacionesActivas: 0,
        ofertasCorteActivas: 0,
      });
      this.cargado.set(true);
      return LIMITES_VACIOS;
    }

    const [rpcRes, perfilRes] = await Promise.all([
      this.db.rpc('limites_de', { pid: user.id }),
      this.db
        .from('perfiles')
        .select('rol, plan, plan_vigente_hasta')
        .eq('id', user.id)
        .maybeSingle(),
    ]);

    const rol = perfilRes.data?.rol ?? null;
    const vigente = planVigente(perfilRes.data?.plan, perfilRes.data?.plan_vigente_hasta);
    this.rolUsuario.set(rol);
    this.planActivo.set(vigente);

    const cupoPorDefecto = maxCompanerosCorteDePlan(rol, vigente);
    const l: Limites =
      !rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object'
        ? {
            ...LIMITES_VACIOS,
            max_companeros_corte: cupoPorDefecto,
            ...(rpcRes.data as Limites),
          }
        : {
            ...LIMITES_VACIOS,
            max_companeros_corte: cupoPorDefecto,
          };

    this.limites.set(l);
    this.cargado.set(true);
    return l;
  }

  /** Evalúa si se puede sumar un compañero extra más a un corte manual. */
  puedeAgregarCompaneroCorte(companerosActuales: number): {
    ok: boolean;
    actuales: number;
    tope: number | null;
    motivo?: string;
  } {
    const tope = this.maxCompanerosCorte();
    const actuales = Math.max(0, Number(companerosActuales) || 0);
    if (tope === null) return { ok: true, actuales, tope };
    if (actuales >= tope) {
      const esFuncionario = this.rolUsuario() === 'funcionario';
      return {
        ok: false,
        actuales,
        tope,
        motivo: esFuncionario
          ? `Tu plan permite hasta ${tope} compañero(a) extra por corte (${actuales}/${tope}). Mejora a Operario Pro para sumar hasta 5.`
          : `Tu plan permite hasta ${tope} compañero(s) extra por corte (${actuales}/${tope}). Mejora tu plan para ampliar el cupo.`,
      };
    }
    return { ok: true, actuales, tope };
  }

  async cargarUso(userId?: string): Promise<UsoPlan> {
    let uid = userId;
    if (!uid) {
      const { data: { user } } = await this.db.auth.getUser();
      uid = user?.id;
    }
    if (!uid) {
      const vacio: UsoPlan = {
        anunciosActivos: 0,
        vipUsadosMes: 0,
        operariosActivos: 0,
        postulacionesActivas: 0,
        ofertasCorteActivas: 0,
      };
      this.uso.set(vacio);
      return vacio;
    }

    const inicioMes = new Date();
    inicioMes.setDate(1);
    inicioMes.setHours(0, 0, 0, 0);
    const inicioMesMs = inicioMes.getTime();

    const [pubsRes, empRes, postRes] = await Promise.all([
      this.db
        .from('publicaciones')
        .select('id, estado, tipo_publicacion, destacado, es_vip, destacado_en, created_at')
        .eq('creador_id', uid),
      this.db
        .from('empleados')
        .select('id', { count: 'exact', head: true })
        .eq('empleador_id', uid)
        .eq('estado', 'Activo'),
      this.db
        .from('postulaciones_lotes')
        .select('id', { count: 'exact', head: true })
        .eq('taller_id', uid)
        .in('estado', ['Pendiente', 'Aceptado', 'En Proceso']),
    ]);

    const pubs = pubsRes.data ?? [];
    const pubsActivas = pubs.filter((p: any) =>
      ['Activo', 'Activa', 'activo', 'activa'].includes(String(p.estado ?? '').trim())
    );

    const anunciosActivos = pubsActivas.length;
    const ofertasCorteActivas = pubsActivas.filter(
      (p: any) => String(p.tipo_publicacion ?? '').trim() === 'busco_corte'
    ).length;

    const vipUsadosMes = pubs.filter((p: any) => {
      if (!(p.destacado || p.es_vip || p.destacado_en)) return false;
      const ref = p.destacado_en || p.created_at;
      return ref ? new Date(ref).getTime() >= inicioMesMs : false;
    }).length;

    const resultado: UsoPlan = {
      anunciosActivos,
      vipUsadosMes,
      operariosActivos: empRes.count ?? 0,
      postulacionesActivas: postRes.count ?? 0,
      ofertasCorteActivas,
    };
    this.uso.set(resultado);
    return resultado;
  }

  puedePublicarAnuncio(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.anunciosActivosMax();
    const usados = this.uso().anunciosActivos;
    if (tope === null) return { ok: true, usados, tope };
    if (usados >= tope) {
      return {
        ok: false,
        usados,
        tope,
        motivo: `Alcanzaste el límite de ${tope} anuncios activos de tu plan actual (${usados}/${tope}). Pausa o elimina uno, o mejora tu plan.`,
      };
    }
    return { ok: true, usados, tope };
  }

  puedeDestacarVip(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.anunciosVipMes();
    const usados = this.uso().vipUsadosMes;
    if (tope === null) return { ok: true, usados, tope };
    if (tope <= 0 || usados >= tope) {
      return {
        ok: false,
        usados,
        tope,
        motivo:
          tope <= 0
            ? 'Tu plan actual no incluye anuncios VIP destacados.'
            : `Ya usaste tus ${tope} anuncios VIP de este mes (${usados}/${tope}).`,
      };
    }
    return { ok: true, usados, tope };
  }

  puedeAgregarOperario(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.maxOperarios();
    const usados = this.uso().operariosActivos;
    if (tope === null) return { ok: true, usados, tope };
    if (tope <= 0 || usados >= tope) {
      return {
        ok: false,
        usados,
        tope,
        motivo:
          tope <= 0
            ? 'Tu plan actual no permite agregar operarios a un equipo.'
            : `Tu plan permite hasta ${tope} operario(s) activo(s) (${usados}/${tope}). Mejora tu plan para ampliar tu equipo.`,
      };
    }
    return { ok: true, usados, tope };
  }

  puedePostularse(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.postulacionesMax();
    const usados = this.uso().postulacionesActivas;
    if (tope === null) return { ok: true, usados, tope };
    if (usados >= tope) {
      return {
        ok: false,
        usados,
        tope,
        motivo: `Alcanzaste el límite de ${tope} postulaciones activas de tu plan (${usados}/${tope}). Mejora a Operario Pro para tener hasta 15.`,
      };
    }
    return { ok: true, usados, tope };
  }

  puedeOfertarCorte(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.ofertasCorteMax();
    const usados = this.uso().ofertasCorteActivas;
    if (tope === null) return { ok: true, usados, tope };
    if (usados >= tope) {
      return {
        ok: false,
        usados,
        tope,
        motivo: `Alcanzaste el límite de ${tope} ofertas de corte activas de tu plan (${usados}/${tope}). Mejora tu plan para publicar más.`,
      };
    }
    return { ok: true, usados, tope };
  }

  async cotizarSuscripcion(planId: string, ciclo: Ciclo): Promise<CotizacionSuscripcion> {
    const planLimpio = (planId || '').toLowerCase().trim() as PlanId;
    const planCatalogo = PLANES.find(p => p.id === planLimpio);
    if (!planCatalogo) {
      throw new Error('El plan seleccionado no es válido.');
    }

    const tarifaLocal = resolverTarifaUsdt(planCatalogo.id, ciclo);

    const { data, error } = await this.db.rpc('cotizar_suscripcion', {
      p_plan: planCatalogo.id,
      p_ciclo: ciclo,
    });

    if (!error && data) {
      const c = data as any;
      const montoServidor =
        c.monto_usdt !== undefined && c.monto_usdt !== null
          ? redondearDosDecimales(Number(c.monto_usdt))
          : tarifaLocal.monto;

      return {
        plan: c.plan ?? planCatalogo.id,
        nombre: c.nombre ?? planCatalogo.nombre,
        ciclo: (c.ciclo ?? ciclo) as Ciclo,
        meses: Number(c.meses ?? MESES_CICLO[ciclo]),
        descuento_pct:
          c.descuento_pct !== undefined && c.descuento_pct !== null
            ? Number(c.descuento_pct)
            : tarifaLocal.descuentoPct,
        monto_usdt: montoServidor,
        receptor_binance_id: c.receptor_binance_id ?? null,
        receptor_nombre: c.receptor_nombre ?? null,
        origen: 'servidor',
      };
    }

    if (error && error.code !== 'PGRST202') {
      throw new Error(error.message || 'No se pudo cotizar el plan.');
    }

    return {
      plan: planCatalogo.id,
      nombre: planCatalogo.nombre,
      ciclo,
      meses: MESES_CICLO[ciclo],
      descuento_pct: tarifaLocal.descuentoPct,
      monto_usdt: tarifaLocal.monto,
      receptor_binance_id: null,
      receptor_nombre: 'CosturaPronta / ProntoYA',
      origen: 'catalogo',
    };
  }

  async solicitarSuscripcion(params: {
    plan: string;
    ciclo: Ciclo;
    referencia: string;
    comprobante: string | null;
    pagador: string | null;
  }) {
    const { data, error } = await this.db.rpc('solicitar_suscripcion', {
      p_plan: params.plan,
      p_ciclo: params.ciclo,
      p_referencia: params.referencia,
      p_comprobante: params.comprobante,
      p_pagador: params.pagador,
    });
    if (error) throw error;
    return data;
  }

  tope(valor: number | null | undefined): string {
    return valor === null ? 'ilimitados' : String(valor ?? 0);
  }

  precioEnUsdt(planId: string, ciclo: Ciclo): number {
    return resolverTarifaUsdt(planId, ciclo).monto;
  }

  descuentoPorcentaje(ciclo: Ciclo): number {
    return DESCUENTOS_USDT[ciclo] ?? 0;
  }
}