import { Injectable, computed, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import {
  Beneficio,
  Ciclo,
  Limites,
  MESES_CICLO,
  calcularPrecioCiclo,
  Plan,
  PlanId,
  esPlanPagoId,
  maxCompanerosCorteDePlan,
  nombreDePlan,
  planVigente,
  rangoCosmeticos as calcularRango,
} from '../utils/planes';

/** Límites del plan. `postulaciones_max` cuenta TODOS los tipos de postulación en espera. */
export type LimitesPlan = Limites & { voladoras_activas_max?: number | null };

/** Valores del plan gratis: sólo se usan mientras llega la respuesta del servidor. */
const LIMITES_VACIOS: LimitesPlan = {
  max_operarios: 1,
  max_companeros_corte: 1,
  anuncios_activos_max: 3,
  anuncios_vip_mes: 0,
  postulaciones_max: 3,
  ofertas_corte_max: 3,
  voladoras_activas_max: 1,
  cosmeticos: 'basico',
  erp_completo: false,
  reportes: false,
  registro_manual: false,
};

export interface EstadoPlan {
  plan_id: string;
  grupo: 'empresa' | 'operario';
  rol: string | null;
  estado: 'gratis' | 'activo';
  vigente_hasta: string | null;
}

export interface UsoPlan {
  anunciosActivos: number;
  vipUsadosMes: number;
  operariosActivos: number;
  /** Postulaciones en espera de respuesta, de todos los tipos (lotes, vacantes, propuestas y voladoras). */
  postulacionesActivas: number;
  ofertasCorteActivas: number;
  voladorasActivas: number;
  postulacionesResetEn?: string | null;
}

export type NivelMedidor = 'ok' | 'aviso' | 'agotado' | 'ilimitado';

export interface Medidor {
  id: string;
  clave: keyof LimitesPlan;
  etq: string;
  icono: string;
  usado: number;
  tope: number | null;
  pct: number;
  nivel: NivelMedidor;
  restante: number | null;
  mensaje: string;
}

export interface Capacidad {
  id: string;
  etq: string;
  detalle: string;
  ok: boolean;
  icono: string;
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
}

const USO_VACIO: UsoPlan = {
  anunciosActivos: 0,
  vipUsadosMes: 0,
  operariosActivos: 0,
  postulacionesActivas: 0,
  ofertasCorteActivas: 0,
  voladorasActivas: 0,
};

function redondearDosDecimales(valor: number): number {
  return Math.round((Number(valor || 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Tarifa en USDT / USDC (1:1) SOLO para suscripciones. Los montos internos (cortes, vales,
 * liquidaciones) van siempre en reales: ver helpers.moneda.
 * La cotización del servidor es la autoridad; las columnas de `planes` (centavos) sólo respaldan
 * la presentación del catálogo mientras se despliega `cotizar_catalogo`.
 */
function tarifaUsdt(
  fila: { mensual?: number | null; trimestral?: number | null; anual?: number | null } | undefined,
  ciclo: Ciclo,
): { monto: number; descuentoPct: number } {
  if (!fila) return { monto: 0, descuentoPct: 0 };
  const mensual = Number(fila.mensual ?? 0);
  const meses = MESES_CICLO[ciclo] ?? 1;
  const propio = ciclo === 'mensual' ? mensual : Number((fila as any)[ciclo] ?? 0);
  const centavos = propio > 0
    ? propio
    : calcularPrecioCiclo(mensual, ciclo); // respaldo si la columna del ciclo está vacía
  const base = mensual * meses;
  const pct = ciclo === 'mensual' || base <= 0
    ? 0
    : Math.max(0, Math.round(((base - centavos) / base) * 10_000) / 100);
  return { monto: redondearDosDecimales(centavos / 100), descuentoPct: pct };
}

/** null = ilimitado; undefined = el plan no define el límite (se toma el valor de respaldo). */
const norm = (v: number | null | undefined, respaldo: number | null): number | null =>
  v === undefined ? respaldo : v;

@Injectable({ providedIn: 'root' })
export class PlanService {
  readonly limites = signal<LimitesPlan>(LIMITES_VACIOS);
  readonly cargado = signal(false);
  readonly rolUsuario = signal<string | null>(null);
  readonly planActivo = signal<PlanId | null>(null);
  readonly estado = signal<EstadoPlan | null>(null);
  readonly uso = signal<UsoPlan>(USO_VACIO);
  readonly postulacionesResetEn = signal<string | null>(null);
  /** Catálogo que administras en la tabla `planes` (sin planes gratis). */
  readonly catalogo = signal<any[]>([]);
  readonly catalogoAviso = signal<string | null>(null);
  readonly catalogoError = signal<string | null>(null);

  readonly rangoCosmeticos = computed<number>(() => calcularRango(this.limites()));

  /** El informe de cuentas es sólo para quien tiene un plan de pago vigente (el servidor lo vuelve a comprobar). */
  readonly puedeGenerarInforme = computed<boolean>(() => this.estado()?.estado === 'activo');
  readonly tienePlanPago = computed<boolean>(() => this.estado()?.estado === 'activo' && esPlanPagoId(this.estado()?.plan_id));
  readonly plantillasMax = computed<number | null>(() => {
    const v = (this.limites() as Record<string, any>)['plantillas_max'];
    return typeof v === 'number' && v >= 0 ? v : null;
  });
  readonly erpCompleto = computed<boolean>(() => !!this.limites().erp_completo);
  readonly registroManual = computed<boolean>(() => !!this.limites().registro_manual);
  readonly reportes = computed<boolean>(() => !!this.limites().reportes);
  readonly esGratis = computed<boolean>(() => (this.estado()?.estado ?? 'gratis') === 'gratis');

  readonly maxOperarios = computed<number | null>(() => norm(this.limites().max_operarios, 1));
  readonly maxCompanerosCorte = computed<number | null>(() => {
    const d = this.limites().max_companeros_corte;
    if (d !== undefined) return d;
    return maxCompanerosCorteDePlan(this.rolUsuario(), this.planActivo());
  });
  readonly anunciosActivosMax = computed<number | null>(() => norm(this.limites().anuncios_activos_max, 3));
  readonly anunciosVipMes = computed<number | null>(() => norm(this.limites().anuncios_vip_mes, 0));
  readonly postulacionesMax = computed<number | null>(() => norm(this.limites().postulaciones_max, 3));
  readonly ofertasCorteMax = computed<number | null>(() => norm(this.limites().ofertas_corte_max, 3));
  readonly voladorasActivasMax = computed<number | null>(() => norm(this.limites().voladoras_activas_max, 1));

  /** Días que faltan para que venza el plan de pago (null si es gratis o sin vencimiento). */
  readonly diasRestantes = computed<number | null>(() => {
    const e = this.estado();
    if (!e || e.estado !== 'activo' || !e.vigente_hasta) return null;
    return Math.max(0, Math.ceil((new Date(e.vigente_hasta).getTime() - Date.now()) / 86_400_000));
  });

  /** Cada límite con su consumo, listo para pintar medidores con estados (ok / aviso / agotado). */
  readonly medidores = computed<Medidor[]>(() => {
    const u = this.uso();
    const empresa = (this.estado()?.grupo ?? (this.rolUsuario() === 'funcionario' ? 'operario' : 'empresa')) === 'empresa';
    const puedeVip = this.rolUsuario() === 'tienda' || this.rolUsuario() === 'oficina';

    const defs: { id: string; clave: keyof LimitesPlan; etq: string; icono: string; usado: number; tope: number | null; aplica: boolean; unidad: string }[] = [
      { id: 'postulaciones', clave: 'postulaciones_max', etq: 'Postulaciones en espera', icono: 'briefcase', usado: u.postulacionesActivas, tope: this.postulacionesMax(), aplica: true, unidad: 'postulaciones' },
      { id: 'anuncios', clave: 'anuncios_activos_max', etq: 'Anuncios activos', icono: 'megaphone', usado: u.anunciosActivos, tope: this.anunciosActivosMax(), aplica: true, unidad: 'anuncios' },
      { id: 'voladoras', clave: 'voladoras_activas_max', etq: 'Voladoras activas', icono: 'clock', usado: u.voladorasActivas, tope: this.voladorasActivasMax(), aplica: true, unidad: 'voladoras' },
      { id: 'operarios', clave: 'max_operarios', etq: 'Operarios en tu equipo', icono: 'users', usado: u.operariosActivos, tope: this.maxOperarios(), aplica: empresa, unidad: 'operarios' },
      { id: 'ofertas', clave: 'ofertas_corte_max', etq: 'Ofertas de corte activas', icono: 'scissors', usado: u.ofertasCorteActivas, tope: this.ofertasCorteMax(), aplica: empresa, unidad: 'ofertas' },
      { id: 'vip', clave: 'anuncios_vip_mes', etq: 'Anuncios VIP este mes', icono: 'star', usado: u.vipUsadosMes, tope: this.anunciosVipMes(), aplica: empresa && puedeVip, unidad: 'anuncios VIP' },
    ];

    return defs.filter(d => d.aplica).map(d => {
      if (d.tope === null) {
        return { id: d.id, clave: d.clave, etq: d.etq, icono: d.icono, usado: d.usado, tope: null, pct: 0, nivel: 'ilimitado' as const, restante: null, mensaje: 'Sin límite en tu plan' };
      }
      if (d.tope <= 0) {
        return { id: d.id, clave: d.clave, etq: d.etq, icono: d.icono, usado: d.usado, tope: 0, pct: 100, nivel: 'agotado' as const, restante: 0, mensaje: 'No incluido en tu plan' };
      }
      const restante = Math.max(0, d.tope - d.usado);
      const pct = Math.min(100, Math.round((d.usado / d.tope) * 100));
      const nivel: NivelMedidor = restante === 0 ? 'agotado' : (restante === 1 || pct >= 80 ? 'aviso' : 'ok');
      const mensaje =
        nivel === 'agotado' ? `Llegaste al tope de ${d.unidad}`
        : nivel === 'aviso' ? (restante === 1 ? `Te queda 1 ${d.unidad === 'postulaciones' ? 'postulación' : 'cupo'}` : `Te quedan ${restante}`)
        : `${restante} disponibles`;
      return { id: d.id, clave: d.clave, etq: d.etq, icono: d.icono, usado: d.usado, tope: d.tope, pct, nivel, restante, mensaje };
    });
  });

  /** Qué puedes (o no) hacer hoy con tu plan. */
  readonly capacidades = computed<Capacidad[]>(() => {
    const l = this.limites();
    const empresa = (this.estado()?.grupo ?? (this.rolUsuario() === 'funcionario' ? 'operario' : 'empresa')) === 'empresa';
    const lista: Capacidad[] = [
      { id: 'manual', etq: empresa ? 'Cortes manuales y liquidaciones' : 'Cortes manuales y vales', detalle: 'Calcula y divide tus cortes en R$ con compañeros', ok: !!l.registro_manual, icono: 'scissors' },
    ];
    if (empresa) {
      lista.push({ id: 'erp', etq: 'Dividir lotes por máquina (ERP)', detalle: 'Asigna operaciones a tu equipo y liquida con descuentos', ok: !!l.erp_completo, icono: 'layers' });
      lista.push({ id: 'vip', etq: 'Anuncios VIP destacados', detalle: 'Aparecen arriba en el feed', ok: l.anuncios_vip_mes === null || (l.anuncios_vip_mes ?? 0) > 0, icono: 'star' });
    }
    lista.push({ id: 'reportes', etq: 'Reportes de tu actividad', detalle: 'Resumen de producción e ingresos', ok: !!l.reportes, icono: 'archive' });
    lista.push({ id: 'cosm', etq: 'Apariencia premium', detalle: 'Ilustraciones, patrones y marcos exclusivos', ok: this.rangoCosmeticos() >= 2, icono: 'verified' });
    return lista;
  });

  constructor(private supabaseService: SupabaseService) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  // ================================================================== CARGA
  /** Plan efectivo y límites. Los calcula el servidor (RPC `plan_efectivo`). */
  async cargar(): Promise<LimitesPlan> {
    const { data: { user } } = await this.db.auth.getUser();
    if (!user) {
      this.rolUsuario.set(null);
      this.planActivo.set(null);
      this.estado.set(null);
      this.limites.set(LIMITES_VACIOS);
      this.uso.set(USO_VACIO);
      this.cargado.set(true);
      return LIMITES_VACIOS;
    }

    const { data, error } = await this.db.rpc('plan_efectivo');
    if (!error && data && typeof data === 'object') {
      const e = data as any;
      const l: LimitesPlan = { ...LIMITES_VACIOS, ...(e.limites ?? {}) };
      this.estado.set({
        plan_id: e.plan_id,
        grupo: e.grupo,
        rol: e.rol ?? null,
        estado: e.estado,
        vigente_hasta: e.vigente_hasta ?? null,
      });
      this.rolUsuario.set(e.rol ?? null);
      this.planActivo.set(e.estado === 'activo' ? (e.plan_id as PlanId) : null);
      this.limites.set(l);
      this.cargado.set(true);
      return l;
    }

    // Respaldo mientras no exista la migración 001 en la base de datos.
    return this.cargarRespaldo(user.id);
  }

  private async cargarRespaldo(userId: string): Promise<LimitesPlan> {
    const [rpcRes, perfilRes] = await Promise.all([
      this.db.rpc('limites_de', { pid: userId }),
      this.db.from('perfiles').select('rol, plan, plan_vigente_hasta').eq('id', userId).maybeSingle(),
    ]);
    const rol = perfilRes.data?.rol ?? null;
    const vigente = planVigente(perfilRes.data?.plan, perfilRes.data?.plan_vigente_hasta);
    this.rolUsuario.set(rol);
    this.planActivo.set(vigente);
    this.estado.set({
      plan_id: vigente ?? 'free',
      grupo: rol === 'funcionario' ? 'operario' : 'empresa',
      rol,
      estado: vigente ? 'activo' : 'gratis',
      vigente_hasta: perfilRes.data?.plan_vigente_hasta ?? null,
    });
    const l: LimitesPlan = {
      ...LIMITES_VACIOS,
      max_companeros_corte: maxCompanerosCorteDePlan(rol, vigente),
      ...(!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object' ? (rpcRes.data as LimitesPlan) : {}),
    };
    this.limites.set(l);
    this.cargado.set(true);
    return l;
  }

  /** Uso actual de los límites (RPC `uso_plan`). */
  async cargarUso(userId?: string): Promise<UsoPlan> {
    const { data, error } = await this.db.rpc('uso_plan');
    if (!error && data && typeof data === 'object') {
      const d = data as any;
      const r: UsoPlan = {
        anunciosActivos: Number(d.anuncios_activos) || 0,
        vipUsadosMes: Number(d.vip_mes) || 0,
        operariosActivos: Number(d.operarios_activos) || 0,
        postulacionesActivas: Number(d.postulaciones_pendientes) || 0,
        ofertasCorteActivas: Number(d.ofertas_corte_activas) || 0,
        voladorasActivas: Number(d.voladoras_activas) || 0,
        postulacionesResetEn: d.postulaciones_reset_en ?? null,
      };
      this.uso.set(r);
      this.postulacionesResetEn.set(r.postulacionesResetEn ?? null);
      return r;
    }
    return this.cargarUsoRespaldo(userId);
  }

  private async cargarUsoRespaldo(userId?: string): Promise<UsoPlan> {
    let uid = userId;
    if (!uid) {
      const { data: { user } } = await this.db.auth.getUser();
      uid = user?.id;
    }
    if (!uid) {
      this.uso.set(USO_VACIO);
      return USO_VACIO;
    }

    const inicioMes = new Date();
    inicioMes.setDate(1);
    inicioMes.setHours(0, 0, 0, 0);
    const inicioMesMs = inicioMes.getTime();

    const hace24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [pubsRes, empRes, postRes, volPostRes, propRes, volRes] = await Promise.all([
      this.db.from('publicaciones').select('id, estado, tipo_publicacion, destacado, es_vip, destacado_en, created_at').eq('creador_id', uid),
      this.db.from('empleados').select('id', { count: 'exact', head: true }).eq('empleador_id', uid).eq('estado', 'Activo'),
      this.db.from('postulaciones_lotes').select('id,created_at').eq('taller_id', uid).gte('created_at', hace24h),
      this.db.from('voladora_postulaciones').select('id,created_at').eq('postulante_id', uid).gte('created_at', hace24h),
      this.db.from('propuestas').select('id,created_at').eq('emisor_id', uid).gte('created_at', hace24h),
      this.db.from('voladoras').select('id', { count: 'exact', head: true }).eq('creador_id', uid).eq('estado', 'Activo').gt('vence_en', new Date().toISOString()),
    ]);

    const pubs = pubsRes.data ?? [];
    const activas = pubs.filter((p: any) => ['activo', 'activa'].includes(String(p.estado ?? '').trim().toLowerCase()));
    const fechasRecientes = [
      ...(postRes.data ?? []).map((p: any) => p.created_at),
      ...(volPostRes.data ?? []).map((p: any) => p.created_at),
      ...(propRes.data ?? []).map((p: any) => p.created_at),
    ].filter(Boolean).map(v => new Date(v).getTime()).filter(Number.isFinite);
    const resetEn = fechasRecientes.length
      ? new Date(Math.min(...fechasRecientes) + 24 * 60 * 60 * 1000).toISOString()
      : null;
    const r: UsoPlan = {
      anunciosActivos: activas.length,
      ofertasCorteActivas: activas.filter((p: any) => p.tipo_publicacion === 'busco_corte').length,
      vipUsadosMes: pubs.filter((p: any) => {
        if (!(p.destacado || p.es_vip || p.destacado_en)) return false;
        const ref = p.destacado_en || p.created_at;
        return ref ? new Date(ref).getTime() >= inicioMesMs : false;
      }).length,
      operariosActivos: empRes.count ?? 0,
      postulacionesActivas: (postRes.data ?? []).length + (volPostRes.data ?? []).length + (propRes.data ?? []).length,
      voladorasActivas: volRes.count ?? 0,
      postulacionesResetEn: resetEn,
    };
    this.uso.set(r);
    this.postulacionesResetEn.set(resetEn);
    return r;
  }

  /** Catálogo cotizado por el servidor, con lectura directa de `planes` sólo si aún no existe el RPC. */
  async cargarCatalogo(): Promise<void> {
    this.catalogoError.set(null);
    this.catalogoAviso.set(null);

    const { data, error } = await this.db.rpc('cotizar_catalogo');
    if (!error) {
      if (!Array.isArray(data)) {
        this.catalogo.set([]);
        this.catalogoError.set('El catálogo de planes devolvió un formato inesperado.');
        return;
      }
      this.catalogo.set(data);
      return;
    }

    if (error.code !== 'PGRST202') {
      this.catalogo.set([]);
      this.catalogoError.set(error.message || 'No se pudo cargar el catálogo de planes.');
      return;
    }

    this.catalogoAviso.set('cotizar_catalogo() aún no está disponible; los precios se leen directamente de public.planes.');
    const { data: planes, error: errorTabla } = await this.db
      .from('planes')
      .select('id, nombre, grupo, mensual, trimestral, anual, resumen, beneficios, apariencia, limites, activo, orden, popular, es_gratis')
      .eq('activo', true)
      .order('orden', { ascending: true });
    if (errorTabla) {
      this.catalogo.set([]);
      this.catalogoError.set(errorTabla.message || 'No se pudo cargar el catálogo de planes.');
      return;
    }
    this.catalogo.set(planes ?? []);
  }

  /** Planes de pago de un grupo, ordenados, con el formato que usa la pantalla de planes. */
  planesCatalogo(grupo: string): Plan[] {
    return this.catalogo()
      .filter(p => p.grupo === grupo && !p.es_gratis)
      .map(p => {
        const limites = (p.limites ?? {}) as Limites;
        const beneficios = (Array.isArray(p.beneficios) ? p.beneficios : [])
          .map((b: Beneficio) => ({ ...b })) as Beneficio[];
        const vip = limites.anuncios_vip_mes;
        const beneficioVip = vip === null
          ? null
          : { txt: vip === 0 ? 'Sin anuncios VIP incluidos' : `Hasta ${vip} anuncio${vip === 1 ? '' : 's'} VIP al mes`, auto: true };
        if (beneficioVip && !beneficios.some(b => /VIP/i.test(b.txt))) beneficios.unshift(beneficioVip);
        return {
          id: p.id as PlanId,
          nombre: p.nombre,
          grupo: p.grupo,
          mensual: p.mensual,
          trimestral: p.trimestral,
          anual: p.anual,
          popular: !!p.popular,
          resumen: p.resumen ?? '',
          limites,
          beneficios,
          apariencia: (p.apariencia ?? []) as string[],
        };
      });
  }

  nombreDe(id: string | null | undefined): string {
    const c = this.catalogo().find(p => p.id === id);
    return c?.nombre ?? nombreDePlan(id);
  }

  // ================================================== REGLAS (aviso en el cliente)
  // La regla real la aplican los triggers de la base de datos; esto sólo evita el viaje
  // y permite mostrar un mensaje claro con la opción de mejorar el plan.
  private chequear(usados: number, tope: number | null, motivoLleno: string, motivoCero?: string) {
    if (tope === null) return { ok: true, usados, tope };
    if (tope <= 0) return { ok: false, usados, tope, motivo: motivoCero ?? motivoLleno };
    if (usados >= tope) return { ok: false, usados, tope, motivo: motivoLleno };
    return { ok: true, usados, tope };
  }

  puedePostularse(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.postulacionesMax();
    const usados = this.uso().postulacionesActivas;
    const reset = this.postulacionesResetEn();
    let restauracion = '';
    if (reset) {
      const fecha = new Date(reset);
      if (Number.isFinite(fecha.getTime())) {
        restauracion = ` Tus cupos vuelven a estar disponibles el ${fecha.toLocaleString('es-419', {
          day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
        })}.`;
      }
    }
    return this.chequear(
      usados, tope,
      `Alcanzaste el máximo de ${tope} postulaciones de tu plan en las últimas 24 horas (${usados}/${tope}).${restauracion} También puedes mejorar tu plan.`
    );
  }

  puedePublicarAnuncio(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.anunciosActivosMax();
    const usados = this.uso().anunciosActivos;
    return this.chequear(
      usados, tope,
      `Alcanzaste el límite de ${tope} anuncios activos de tu plan (${usados}/${tope}). Pausa o elimina uno, o mejora tu plan.`
    );
  }

  puedePublicarVoladora(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.voladorasActivasMax();
    const usados = this.uso().voladorasActivas;
    return this.chequear(
      usados, tope,
      `Ya tienes ${usados} voladora(s) activa(s), el máximo de tu plan (${usados}/${tope}). Espera a que venzan o mejora tu plan.`
    );
  }

  puedeDestacarVip(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.anunciosVipMes();
    const usados = this.uso().vipUsadosMes;
    return this.chequear(
      usados, tope,
      `Ya usaste tus ${tope} anuncios VIP de este mes (${usados}/${tope}).`,
      'Tu plan actual no incluye anuncios VIP destacados.'
    );
  }

  puedeAgregarOperario(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.maxOperarios();
    const usados = this.uso().operariosActivos;
    return this.chequear(
      usados, tope,
      `Tu plan permite hasta ${tope} operario(s) activo(s) (${usados}/${tope}). Mejora tu plan para ampliar tu equipo.`,
      'Tu plan actual no permite agregar operarios a un equipo.'
    );
  }

  puedeOfertarCorte(): { ok: boolean; usados: number; tope: number | null; motivo?: string } {
    const tope = this.ofertasCorteMax();
    const usados = this.uso().ofertasCorteActivas;
    return this.chequear(
      usados, tope,
      `Alcanzaste el límite de ${tope} ofertas de corte activas de tu plan (${usados}/${tope}). Mejora tu plan para publicar más.`
    );
  }

  /** Evalúa si se puede sumar un compañero extra más a un corte manual. */
  puedeAgregarCompaneroCorte(companerosActuales: number): { ok: boolean; actuales: number; tope: number | null; motivo?: string } {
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
          ? `Tu plan permite hasta ${tope} compañero(a) extra por corte (${actuales}/${tope}). Mejora a Operario Pro para sumar más.`
          : `Tu plan permite hasta ${tope} compañero(s) extra por corte (${actuales}/${tope}). Mejora tu plan para ampliar el cupo.`,
      };
    }
    return { ok: true, actuales, tope };
  }

  // ============================================================ SUSCRIPCIONES (USDT)
  async cotizarSuscripcion(planId: string, ciclo: Ciclo): Promise<CotizacionSuscripcion> {
    const planLimpio = (planId || '').toLowerCase().trim();
    const enCatalogo = this.catalogo().find(p => p.id === planLimpio && !p.es_gratis);
    if (!planLimpio) {
      throw new Error('El plan seleccionado no es válido.');
    }

    const { data, error } = await this.db.rpc('cotizar_suscripcion', {
      p_plan: planLimpio,
      p_ciclo: ciclo,
    });

    if (error) throw new Error(error.message || 'No se pudo cotizar el plan.');
    if (!data || typeof data !== 'object') {
      throw new Error('El servidor devolvió una cotización inválida.');
    }

    const quote = data as any;
    const monto = Number(quote.monto_usdt);
    const descuento = Number(quote.descuento_pct);
    const meses = Number(quote.meses);
    if (
      quote.monto_usdt === null || quote.monto_usdt === undefined || !Number.isFinite(monto) ||
      quote.descuento_pct === null || quote.descuento_pct === undefined || !Number.isFinite(descuento) ||
      !Number.isInteger(meses) || meses <= 0
    ) {
      throw new Error('El servidor devolvió una cotización incompleta.');
    }

    return {
      plan: quote.plan ?? planLimpio,
      nombre: quote.nombre ?? enCatalogo?.nombre ?? nombreDePlan(planLimpio),
      ciclo: (quote.ciclo ?? ciclo) as Ciclo,
      meses,
      descuento_pct: descuento,
      monto_usdt: redondearDosDecimales(monto),
      receptor_binance_id: quote.receptor_binance_id ?? null,
      receptor_nombre: quote.receptor_nombre ?? null,
    };
  }

  async solicitarSuscripcion(params: {
    plan: string;
    ciclo: Ciclo;
    referencia: string;
    comprobante: string | null;
    pagador: string | null;
    pagadorEsTercero?: boolean;
    notaTercero?: string | null;
    reintentoId?: string | null;
  }) {
    const { data, error } = await this.db.rpc('solicitar_suscripcion', {
      p_plan: params.plan,
      p_ciclo: params.ciclo,
      p_referencia: params.referencia,
      p_comprobante: params.comprobante,
      p_pagador: params.pagador,
      p_pagador_es_tercero: !!params.pagadorEsTercero,
      p_nota_tercero: params.notaTercero ?? null,
      p_reintento_id: params.reintentoId ?? null,
    });
    if (error) {
      console.error('[PlanService.solicitarSuscripcion]', {
        code: error.code,
        message: error.message,
        details: error.details,
      });
      throw error;
    }
    return data;
  }

  tope(valor: number | null | undefined): string {
    return valor === null ? 'sin configurar' : String(valor ?? 0);
  }

  private filaDePlan(planId: string) {
    return this.catalogo().find(p => p.id === planId);
  }

  precioEnUsdt(planId: string, ciclo: Ciclo): number {
    const fila = this.filaDePlan(planId);
    const cotizacion = fila?.cotizaciones?.[ciclo];
    const precioServidor = Number(cotizacion?.monto_usdt);
    if (Number.isFinite(precioServidor) && precioServidor >= 0) {
      return redondearDosDecimales(precioServidor);
    }
    return tarifaUsdt(fila, ciclo).monto;
  }

  /** Descuento real del ciclo desde la cotización del servidor o, en su ausencia, desde precios en centavos. */
  descuentoPorcentaje(ciclo: Ciclo, planId?: string): number {
    if (!planId) return 0;
    const fila = this.filaDePlan(planId);
    const cotizacion = fila?.cotizaciones?.[ciclo];
    const descuentoServidor = Number(cotizacion?.descuento_pct);
    if (Number.isFinite(descuentoServidor) && descuentoServidor >= 0) return descuentoServidor;
    return tarifaUsdt(fila, ciclo).descuentoPct;
  }
}