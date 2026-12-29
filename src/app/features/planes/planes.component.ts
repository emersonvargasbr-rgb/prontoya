import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { SupabaseService } from '../../core/services/supabase.service';
import { CotizacionSuscripcion, Medidor, NivelMedidor, PlanService } from '../../core/services/plan.service';
import { UI, mensajeAmigable } from '../../core/utils/helpers';
import {
  Ciclo,
  ETIQUETA_CICLO,
  INCLUYE_GRATIS,
  MESES_CICLO,
  PLAN_ESTILO,
  Plan,
  grupoDeRol,
  planesPara,
} from '../../core/utils/planes';
import { IconComponent } from '../../shared/components/icon.component';

const CICLOS_ACTIVOS: Ciclo[] = ['mensual', 'trimestral', 'anual'];
const ESTILO_DEFECTO = { texto: 'text-emerald-600', fondo: 'bg-emerald-50 text-emerald-800' };

interface PrecioServidor { monto_usdt: number; descuento_pct: number; }

@Component({
  selector: 'app-planes',
  standalone: true,
  imports: [CommonModule, RouterModule, IconComponent],
  templateUrl: './planes.component.html',
})
export class PlanesComponent implements OnInit {
  readonly ui = UI;
  readonly incluyeGratis = INCLUYE_GRATIS;
  readonly etiquetaCiclo = ETIQUETA_CICLO;
  readonly mesesCiclo = MESES_CICLO;
  readonly ciclos = CICLOS_ACTIVOS;

  /** Con inject() el servicio existe antes de los campos que lo usan (un parámetro del constructor no). */
  readonly planService = inject(PlanService);

  cargando = signal(true);
  cotizando = signal(false);
  perfil = signal<any>(null);
  trialDiasRestantes = signal<number | null>(null);
  ciclo = signal<Ciclo>('trimestral');
  cotizacionPrevia = signal<CotizacionSuscripcion | null>(null);
  planSeleccionado = signal<Plan | null>(null);

  /** Precios y descuentos tal como los cotiza el servidor (la misma función que cobra). Clave: `plan|ciclo`. */
  precios = signal<Record<string, PrecioServidor>>({});

  /** Desplegables abiertos ('uso', 'caps', 'binance', 'plan:pro', 'cot'...). Todo empieza cerrado para ahorrar espacio. */
  abierto = signal<Record<string, boolean>>({});
  alternar(clave: string) { this.abierto.update(a => ({ ...a, [clave]: !a[clave] })); }
  esAbierto(clave: string): boolean { return !!this.abierto()[clave]; }

  error = signal('');
  exito = signal('');

  grupo = computed(() => grupoDeRol(this.perfil()?.rol ?? ''));

  /** Los planes salen de la tabla `planes` (editable desde el admin). Si aún no hay datos, del código. */
  planes = computed<Plan[]>(() => {
    const desdeBd = this.planService.planesCatalogo(this.grupo());
    return desdeBd.length ? desdeBd : planesPara(this.perfil()?.rol ?? '');
  });

  planActual = computed(() => this.planService.planActivo());
  vigenteHasta = computed(() => this.planService.estado()?.vigente_hasta ?? null);
  diasRestantes = this.planService.diasRestantes;
  medidores = this.planService.medidores;
  capacidades = this.planService.capacidades;

  nombrePlanActual = computed(() => {
    const e = this.planService.estado();
    return !e || e.estado === 'gratis' ? 'Gratis' : this.planService.nombreDe(e.plan_id);
  });

  /** Plan por vencer: gancho de urgencia (7 días o menos). */
  porVencer = computed(() => {
    const d = this.diasRestantes();
    return d !== null && d <= 7;
  });

  /** El límite más urgente (agotado primero, luego "queda 1"), con el plan que lo resuelve. */
  alertaPrincipal = computed(() => {
    const ms = this.medidores();
    const m = ms.find(x => x.nivel === 'agotado' && x.tope !== 0) ?? ms.find(x => x.nivel === 'aviso');
    return m ? { medidor: m, mejora: this.mejoraPara(m) } : null;
  });

  /** Resumen de una línea para el desplegable "Tu uso". */
  resumenUso = computed(() => {
    const ms = this.medidores();
    const agotados = ms.filter(m => m.nivel === 'agotado' && m.tope !== 0).length;
    const avisos = ms.filter(m => m.nivel === 'aviso').length;
    if (agotados) return { txt: agotados === 1 ? '1 límite agotado' : agotados + ' límites agotados', nivel: 'agotado' as const };
    if (avisos) return { txt: avisos === 1 ? '1 por agotarse' : avisos + ' por agotarse', nivel: 'aviso' as const };
    return { txt: ms.length ? 'Todo en orden' : 'Sin datos', nivel: 'ok' as const };
  });

  capacidadesActivas = computed(() => this.capacidades().filter(c => c.ok).length);

  /** Capacidades que tu plan no incluye (para el empujón "desbloquea"). */
  bloqueadas = computed(() => this.capacidades().filter(c => !c.ok));

  docVerificado = computed(() =>
    ['verificado', 'aprobado'].includes(String(this.perfil()?.estado_documento ?? '').toLowerCase()) ||
    !!this.perfil()?.documento_verificado ||
    !!this.perfil()?.verificado,
  );

  constructor(
    private supabaseService: SupabaseService,
    private router: Router,
  ) {}

  private get db() { return this.supabaseService.supabase; }

  async ngOnInit() {
    const { data: { user } } = await this.db.auth.getUser();
    if (!user) { this.router.navigate(['/login']); return; }
    await Promise.all([
      this.cargarPerfil(user.id),
      this.planService.cargar(),
      this.planService.cargarUso(user.id),
      this.planService.cargarCatalogo(),
      this.cargarPrecios(),
    ]);
    this.cargando.set(false);
  }

  private async cargarPerfil(id: string) {
    const [{ data }, { data: trialSub }] = await Promise.all([
      this.db
        .from('perfiles')
        .select('id, rol, verificado, documento_verificado, estado_documento')
        .eq('id', id)
        .maybeSingle(),
      this.db
        .from('suscripciones')
        .select('expira_el')
        .eq('perfil_id', id)
        .eq('metodo_pago', 'trial_verificacion')
        .eq('estado', 'Activa')
        .gt('expira_el', new Date().toISOString())
        .order('expira_el', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    this.perfil.set(data ?? null);
    if (trialSub?.expira_el) {
      const diffMs = new Date(trialSub.expira_el).getTime() - Date.now();
      this.trialDiasRestantes.set(Math.max(1, Math.ceil(diffMs / 86_400_000)));
    } else {
      this.trialDiasRestantes.set(null);
    }
  }

  // ------------------------------------------------------------- presentación
  estiloDe(id: string) { return (PLAN_ESTILO as Record<string, { texto: string; fondo: string }>)[id] ?? ESTILO_DEFECTO; }

  claseBarra(n: NivelMedidor): string {
    return n === 'agotado' ? 'bg-rose-500' : n === 'aviso' ? 'bg-amber-500' : n === 'ilimitado' ? 'bg-teal-300' : 'bg-teal-600';
  }

  claseMensaje(n: NivelMedidor): string {
    return n === 'agotado' ? 'text-rose-700' : n === 'aviso' ? 'text-amber-700' : 'text-slate-500';
  }

  claseTarjetaMedidor(n: NivelMedidor): string {
    return n === 'agotado' ? 'border-rose-200 bg-rose-50/60' : n === 'aviso' ? 'border-amber-200 bg-amber-50/50' : 'border-stone-200 bg-white';
  }

  /** Valor de un límite dentro de un plan, para comparar escalones entre planes. */
  valorLimite(p: Plan, clave: string): string {
    const v = (p.limites as any)?.[clave];
    if (v === null) return 'Ilimitadas';
    if (v === undefined) return '—';
    return String(v);
  }

  /** Primer plan del catálogo que da más cupo que el actual para ese límite. */
  mejoraPara(m: Medidor): { plan: Plan; tope: number | null } | null {
    if (m.tope === null) return null;
    for (const p of this.planes()) {
      const t = (p.limites as any)?.[m.clave];
      if (t === null) return { plan: p, tope: null };
      if (typeof t === 'number' && t > m.tope) return { plan: p, tope: t };
    }
    return null;
  }

  irAPlanes() {
    document.getElementById('planes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ------------------------------------------------------------------ precios
  /**
   * Una sola fuente: `cotizar_catalogo()` del servidor. Lo que se muestra es lo que se cobra y el descuento sale
   * de comparar el precio del ciclo con (precio mensual × meses). Si la función aún no existe, se usa el cálculo local.
   */
  private async cargarPrecios() {
    try {
      const { data, error } = await this.db.rpc('cotizar_catalogo');
      if (error) throw error;
      const mapa: Record<string, PrecioServidor> = {};
      (data ?? []).forEach((r: any) => {
        mapa[`${r.plan}|${r.ciclo}`] = { monto_usdt: Number(r.monto_usdt), descuento_pct: Number(r.descuento_pct) };
      });
      this.precios.set(mapa);
    } catch {
      this.precios.set({});
    }
  }

  private delServidor(p: Plan, c: Ciclo): PrecioServidor | undefined { return this.precios()[`${p.id}|${c}`]; }

  precioCiclo(p: Plan, cicloActual: Ciclo): number {
    return this.delServidor(p, cicloActual)?.monto_usdt ?? this.planService.precioEnUsdt(p.id, cicloActual);
  }

  /** Descuento real del ciclo para ese plan. */
  descuentoCiclo(p: Plan, cicloActual: Ciclo): number {
    const q = this.delServidor(p, cicloActual);
    return q ? q.descuento_pct : this.planService.descuentoPorcentaje(cicloActual, p.id);
  }

  ahorro(p: Plan, cicloActual: Ciclo): number {
    const meses = MESES_CICLO[cicloActual] ?? 1;
    if (meses <= 1) return 0;
    const sinDescuento = this.precioCiclo(p, 'mensual') * meses;
    return Math.max(0, +(sinDescuento - this.precioCiclo(p, cicloActual)).toFixed(2));
  }

  /** Planes de pago que se muestran (el gratis no tiene ciclos). */
  private planesDePago = computed(() => this.planes().filter(p => !(p as any).es_gratis));

  /** Texto de la insignia del selector: cada plan puede tener un descuento distinto, así que se muestra el rango real. */
  etiquetaDescuento(c: Ciclo): string {
    const ds = this.planesDePago().map(p => this.descuentoCiclo(p, c)).filter(d => d > 0);
    if (!ds.length) return '';
    const max = Math.max(...ds), min = Math.min(...ds);
    const f = (n: number) => String(Number(n.toFixed(1)));
    return max - min < 0.05 ? `${f(max)}% OFF` : `hasta ${f(max)}% OFF`;
  }

  cambiarCiclo(nuevo: Ciclo) {
    if (!CICLOS_ACTIVOS.includes(nuevo)) return;
    this.ciclo.set(nuevo);
    if (this.planSeleccionado()) {
      this.abrirCotizacion(this.planSeleccionado()!);
    }
  }

  async abrirCotizacion(p: Plan) {
    this.planSeleccionado.set(p);
    this.cotizando.set(true);
    this.error.set('');
    try {
      const cot = await this.planService.cotizarSuscripcion(p.id, this.ciclo());
      this.cotizacionPrevia.set(cot);
    } catch (e: any) {
      this.error.set(mensajeAmigable(e, 'No se pudo obtener la cotización del plan.'));
    } finally {
      this.cotizando.set(false);
    }
  }

  cerrarCotizacion() {
    this.planSeleccionado.set(null);
    this.cotizacionPrevia.set(null);
  }

  continuarAlCheckout(p: Plan) {
    this.router.navigate(['/checkout-suscripcion'], {
      queryParams: { plan: p.id, ciclo: this.ciclo() },
    });
  }
}