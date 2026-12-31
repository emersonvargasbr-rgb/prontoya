import { Component, OnInit, ViewChild, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { SocialService } from '../../../core/services/social.service';
import { PlanService } from '../../../core/services/plan.service';
import { PropuestasService } from '../../../core/services/propuestas.service';
import { NotificacionesService } from '../../../core/services/notificaciones.service';
import { PlantillaRapida, PlantillasService } from '../../../core/services/plantillas.service';
import {
  AnunciosAutoeliminacionService, EstadoOperativoAnuncio, resumenEstadoOperativoAnuncio,
} from '../../../core/services/anuncios-autoeliminacion.service';
import { RedService, TipoLista } from '../../../core/services/red.service';
import { OPERACIONES, UI, abrirWhatsApp, claseEstado, mensajeAmigable, moneda, uno } from '../../../core/utils/helpers';
import {
  FRECUENCIAS_COBRO,
  FrecuenciaCobro,
  MODALIDADES_PAGO,
  ModalidadPago,
  sugerirFechaCobro,
} from '../../../core/utils/cobros';
import { esPlanPagoId, nombreDePlan, planVigente } from '../../../core/utils/planes';
import { codigoCorte, codigoLote, compartirComprobante, copiarTexto } from '../../../core/utils/codigos';
import {
  claveMesDeFecha, extraerMesesDisponibles, fechaCorta, serieMensual, ultimoMes, variacion,
} from '../../../core/utils/series';
import { AvatarComponent } from '../../../shared/components/avatar.component';
import { IconComponent } from '../../../shared/components/icon.component';
import { AnuncioCuentaRegresivaComponent } from '../../../shared/components/anuncio-cuenta-regresiva.component';
import { TabItem, TabsComponent } from '../../../shared/components/tabs.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';
import { SolicitudesVinculoComponent } from '../../../shared/components/solicitudes-vinculo.component';
import {
  AccionRapida, DesgloseContraparte, ItemActividad, PanelInicioComponent, TileResumen,
} from '../../../shared/components/panel-inicio.component';
import {
  FuenteTrabajo, guardarPreferenciaFuenteServidor, leerPreferenciaFuenteLocal,
} from '../../../core/utils/preferencia-trabajo';
import { RedPersonasComponent } from '../../../shared/components/red-personas.component';
import { ListaPersonasComponent } from '../../../shared/components/lista-personas.component';
import { ControlLiquidacionCarritoComponent } from '../../../shared/control-liquidacion-carrito.component';
import { CortesManualesComponent } from '../../perfil/mis-ingresos/mis-ingresos.component';
import { InformeCuentasComponent } from '../../../shared/boton-informe-cuentas.component';
import { BandejaPropuestasComponent } from '../../../shared/components/bandeja-propuestas/bandeja-propuestas.component';
import { OnboardingChecklistComponent, PasoOnboarding } from '../../../shared/components/onboarding-checklist.component';
import { ChipsPlantillasComponent } from '../../../shared/components/chips-plantillas/chips-plantillas.component';

type Seccion =
  | 'inicio' | 'propuestas' | 'produccion' | 'equipo'
  | 'anuncios' | 'historial' | 'finanzas' | 'cortes';

const PERFIL_MIN = 'id, nombre_completo, rol, telefono, zona_ubicacion, verificado, promedio_estrellas, es_aspirante, especialidad_principal, avatar_svg_id, avatar_icono, avatar_color, avatar_marco';

@Component({
  selector: 'app-panel-oficina',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    IconComponent,
    AvatarComponent,
    TabsComponent,
    ToastComponent,
    SolicitudesVinculoComponent,
    PanelInicioComponent,
    RedPersonasComponent,
    ListaPersonasComponent,
    ControlLiquidacionCarritoComponent,
    CortesManualesComponent,
    InformeCuentasComponent,
    AnuncioCuentaRegresivaComponent,
    BandejaPropuestasComponent,
    OnboardingChecklistComponent,
    ChipsPlantillasComponent,
  ],
  templateUrl: './panel-oficina.component.html',
})
export class PanelOficinaComponent implements OnInit {
  readonly ui = UI;
  readonly claseEstado = claseEstado;
  readonly moneda = moneda;
  private _usuarioId = signal<string>('');
  get usuarioId(): string { return this._usuarioId(); }
  set usuarioId(v: string) { this._usuarioId.set(v); }
  readonly operaciones = OPERACIONES;
  maquinasBaseTaller: string[] = [
    'Overlock',
    'Interlock',
    'Galoneira',
    'Recta',
    'Elastiquera',
    'Caseadora',
    'Botonera',
    'Atracadora',
    'Corte',
    'Plancha',
    'Empaque',
  ];
  maquinasPersonalizadas = signal<{ id: string; nombre: string }[]>([]);
  otraMaquinaSub = '';
  guardandoMaquinaSub = signal(false);

  operacionesDisponibles = computed(() => {
    const vistas = new Set<string>();
    const salida: string[] = [];
    for (const m of [...this.maquinasBaseTaller, ...this.maquinasPersonalizadas().map(x => x.nombre), ...this.operaciones]) {
      const limpio = String(m || '').trim();
      const norm = limpio.toLowerCase();
      if (!limpio || norm === 'otro' || vistas.has(norm)) continue;
      vistas.add(norm);
      salida.push(limpio);
    }
    salida.push('Otro');
    return salida;
  });

  partesDeLote(l: any): string[] {
    const raw = l?.publicacion?.partes_desglose;
    const lista = Array.isArray(raw) ? raw.filter(Boolean).map((x: any) => String(x).trim()) : [];
    if (lista.length > 0) return lista;
    const n = Number(l?.publicacion?.cantidad_partes || 0);
    if (n > 0 && n <= 20) {
      return Array.from({ length: n }, (_, i) => `Parte ${i + 1}`);
    }
    return [];
  }

  pasadasDeParte(l: any, parte: string): number {
    const norm = parte.toLowerCase();
    return (l?.subs ?? []).filter((s: any) => {
      const partes = Array.isArray(s?.partes_incluidas) ? s.partes_incluidas : [];
      return partes.some((p: any) => String(p).toLowerCase() === norm) ||
        String(s?.operacion_maquina || '').toLowerCase().includes(norm);
    }).length;
  }

  parteYaDelegada(l: any, parte: string): boolean {
    return this.pasadasDeParte(l, parte) > 0;
  }

  seleccionarParteParaDelegar(lote: any, parte: string) {
    if (this.plan.cargado() && !this.plan.erpCompleto()) return;
    if (this.loteConFormulario() !== lote.id) {
      this.abrirFormulario(lote);
    }
    if (!this.nuevoSub.partes_incluidas.includes(parte)) {
      this.alternarParteSub(lote, parte);
    }
  }

  // Dentro de PanelOficinaComponent:
  readonly cortesInforme = signal<any[]>([]);
  readonly externosInforme = signal<any[]>([]);

  // ---------------------------------------------------------------- estado UI
  cargando = signal(true);
  seccion = signal<Seccion>('inicio');
  aviso = signal<Aviso | null>(null);
  loteAbierto = signal<string | null>(null);
  loteConFormulario = signal<string | null>(null);
  activeSource = signal<FuenteTrabajo>('postulacion');
  defaultSource = signal<FuenteTrabajo>('postulacion');
  salidaPendiente = signal<DesgloseContraparte | null>(null);
  salidaForm = { monto: 0, nota: '', comprobante: '' };
  guardandoSalida = signal(false);
  listaTipo = signal<TipoLista | null>(null);

  // --------------------------------------------------------------------- datos
  perfil = signal<any>(null);
  suscripcionActiva = signal<any>(null);
  planesCatalogo = signal<Record<string, string>>({});
  conexionesTotal = signal(0);
  anuncioMenuId = signal<string | null>(null);
  equipoMenuId = signal<string | null>(null);
  @ViewChild('chipsAnuncio') chipsAnuncio?: ChipsPlantillasComponent;

  lotes = signal<any[]>([]);              // todas las postulaciones donde participo
  propuestasPendientes = signal(0);
  vinculosPendientes = signal(0);
  asignaciones = signal<any[]>([]);       // sub-cortes y cortes a operarios
  equipo = signal<any[]>([]);
  misPublicaciones = signal<any[]>([]);
  publicacionesConProceso = signal<Set<string> | null>(null);
  estadoOperativoAnuncios = signal<Map<string, EstadoOperativoAnuncio> | null>(null);
  historial = signal<any[]>([]);
  totalCortesManuales = signal(0);

  // ------------------------------------------------- formularios (no signals)
  readonly frecuenciasCobro = FRECUENCIAS_COBRO;
  readonly modalidadesPago = MODALIDADES_PAGO;
  opNombreEditadoManual = false;
  nuevoSub = {
    funcionario_id: '',
    maquina: 'Overlock',
    partes_incluidas: [] as string[],
    pasada: 1,
    nombre_operacion: 'Overlock',
    operacion_maquina: 'Overlock',
    cantidad_piezas: 0,
    pago_por_pieza: 0,
    modalidad_pago: 'por_pieza' as ModalidadPago,
    monto_fijo: 0,
    frecuencia_cobro: 'libre' as FrecuenciaCobro,
    fecha_corte_cobro: '',
  };
  private borradores: Record<string, { piezas: number; motivo: string }> = {};

  // ------------------------------------------------------------- derivados
  statsRed = computed(() => ({
    conexiones: this.conexionesTotal(),
  }));

  totalGanadoPlataforma = computed(() =>
    this.historial().reduce((t, h) => t + Number(h.monto_total || 0), 0)
  );

  infoPlan = computed(() => {
    const p = this.perfil();
    const sub = this.suscripcionActiva();
    const catalogo = this.planesCatalogo();

    const subVigente =
      sub &&
      sub.estado === 'Activa' &&
      esPlanPagoId(sub.plan_id) &&
      (!sub.expira_el || new Date(sub.expira_el).getTime() > Date.now());

    const planPerfil = planVigente(p?.plan, p?.plan_vigente_hasta);
    const planId = subVigente ? sub.plan_id : (planPerfil ?? 'free');
    const esPago = esPlanPagoId(planId);
    const nombrePlan = esPago ? (catalogo[planId] || nombreDePlan(planId)) : 'Gratis';
    const inicio = subVigente ? sub.inicia_el : null;
    const vence = subVigente ? sub.expira_el : (planPerfil ? p?.plan_vigente_hasta : null);
    const estado = esPago ? (sub?.estado || 'Activa') : 'Gratis';

    return { planId, nombrePlan, inicio, vence, estado, esPago };
  });

  resumenPlan = computed(() => ({
    nombre: this.infoPlan().nombrePlan,
    pago: this.infoPlan().esPago,
    vence: this.infoPlan().vence,
  }));

  pasosOnboarding = computed<PasoOnboarding[]>(() => {
    const p = this.perfil();
    return [
      {
        id: 'perfil',
        titulo: 'Completa zona y especialidades de tu taller',
        completo: Boolean(p?.zona_ubicacion?.trim() && (p?.maquinas?.length || p?.especialidad)),
        ruta: ['/editar-perfil'],
      },
      {
        id: 'equipo',
        titulo: 'Arma tu equipo de operarios',
        completo: this.equipoActivo().length > 0,
        seccion: 'equipo',
      },
      {
        id: 'lotes',
        titulo: 'Postula o contraoferta a un lote en el Feed',
        completo: this.lotes().length > 0 || this.historial().length > 0,
        ruta: ['/feed'],
      },
    ];
  });

  /** Lo que la oficina está produciendo ahora (excluye vacantes de empleo). */
  produccion = computed(() =>
    this.lotes().filter(
      l =>
        ['Aceptado', 'En Proceso', 'Terminado'].includes(l.estado) &&
        !['busco_funcionario', 'busco_trabajo'].includes(l.tipo)
    )
  );

  produccionConProgreso = computed(() =>
    this.produccion().map(l => {
      const subs = this.asignaciones().filter(a => a.lote_origen_id === l.id);
      const hechos = subs.filter(a => ['Terminado', 'Cerrado'].includes(a.estado)).length;
      return {
        ...l,
        subs,
        hechos,
        progreso: subs.length ? Math.round((hechos / subs.length) * 100) : 0,
        todoCerrado: subs.length > 0 && subs.every(a => a.estado === 'Cerrado'),
      };
    })
  );

  tabProduccion = signal<'en_produccion' | 'asignados' | 'terminados'>('en_produccion');
  vistaProduccion = signal<'cuadricula' | 'lista'>('cuadricula');

  lotesEnProduccion = computed(() => this.produccionConProgreso().filter(l => l.estado !== 'Terminado'));
  lotesAsignados = computed(() => this.produccionConProgreso().filter(l => l.subs.length > 0 && l.estado !== 'Terminado'));
  lotesTerminados = computed(() => this.produccionConProgreso().filter(l => l.estado === 'Terminado'));

  lotesEnTab = computed(() => {
    switch (this.tabProduccion()) {
      case 'asignados':  return this.lotesAsignados();
      case 'terminados': return this.lotesTerminados();
      default:           return this.lotesEnProduccion();
    }
  });

  loteSeleccionado = computed(() => {
    const id = this.loteAbierto();
    if (!id) return null;
    return this.produccionConProgreso().find(l => l.id === id) ?? null;
  });

  resumenProduccion = computed(() => {
    const activos = this.lotesEnProduccion();
    const piezas = activos.reduce((t, l) => t + Number(l.cantidad_piezas || 0), 0);
    const monto = activos.reduce((t, l) => t + Number(l.cantidad_piezas || 0) * Number(l.pago_por_pieza || 0), 0);
    return { enCurso: activos.length, piezas, monto };
  });

  porPagarFuncionarios = computed(() =>
    this.asignaciones()
      .filter(a => a.estado !== 'Cancelado' && a.estado_pago !== 'pagado')
      .reduce((t, a) => t + Math.max(0, Number(a.monto_neto ?? a.monto_total ?? 0) - Number(a.monto_pagado || 0)), 0)
  );

  porCobrarTiendas = computed(() => {
    const histPend = this.historial()
      .filter(h => h.estado_pago !== 'pagado')
      .reduce((t, h) => t + Math.max(0, Number(h.monto_neto ?? h.monto_total ?? 0) - Number(h.monto_pagado || 0)), 0);
    const lotesPend = this.produccion()
      .reduce((t, l) => t + Number(l.cantidad_piezas || 0) * Number(l.pago_por_pieza || 0), 0);
    return +(histPend + lotesPend).toFixed(2);
  });

  desgloseContrapartes = computed<DesgloseContraparte[]>(() => {
    const mapa = new Map<string, DesgloseContraparte>();
    for (const a of this.asignaciones()) {
      if (a.estado === 'Cancelado' || a.estado_pago === 'pagado') continue;
      const fid = a.funcionario_id || a.funcionario?.id;
      if (!fid) continue;
      const saldo = Math.max(0, Number(a.monto_neto ?? a.monto_total ?? 0) - Number(a.monto_pagado || 0));
      if (!(saldo > 0)) continue;
      const emp = this.equipo().find(e => (e.funcionario?.id || e.funcionario_id) === fid);
      const estVinc = (emp?.estado_vinculo || (emp?.estado === 'Activo' ? 'activo' : 'cerrado_con_saldo')) as 'activo' | 'cerrado_con_saldo' | 'liquidado';
      const prev = mapa.get(`f_${fid}`) ?? {
        id: fid,
        nombre: a.funcionario?.nombre_completo || 'Operario',
        subtitulo: 'Por pagar a operario',
        estadoVinculo: estVinc,
        monto: 0,
        puedeLiquidarSalida: estVinc === 'cerrado_con_saldo',
      };
      prev.monto = +(prev.monto + saldo).toFixed(2);
      mapa.set(`f_${fid}`, prev);
    }
    for (const h of this.historial()) {
      if (h.estado_pago === 'pagado') continue;
      const tid = h.tienda_id || h.tienda?.id;
      if (!tid) continue;
      const saldo = Math.max(0, Number(h.monto_neto ?? h.monto_total ?? 0) - Number(h.monto_pagado || 0));
      if (!(saldo > 0)) continue;
      const prev = mapa.get(`t_${tid}`) ?? {
        id: tid,
        nombre: h.tienda?.nombre_completo || 'Tienda',
        subtitulo: 'Por cobrar de tienda',
        estadoVinculo: 'activo' as const,
        monto: 0,
        puedeLiquidarSalida: false,
      };
      prev.monto = +(prev.monto + saldo).toFixed(2);
      mapa.set(`t_${tid}`, prev);
    }
    return Array.from(mapa.values()).sort((a, b) => b.monto - a.monto);
  });

  /** Propuestas de tiendas a un anuncio mío "busco_corte". */
  ofertasRecibidas = computed(() =>
    this.lotes().filter(l => l.estado === 'Pendiente' && !l.soyEmisor && l.tipo === 'busco_corte')
  );

  /** Mis postulaciones a lotes de tiendas, esperando respuesta. */
  postulacionesEnviadas = computed(() =>
    this.lotes().filter(l => l.estado === 'Pendiente' && l.soyEmisor && l.tipo === 'busco_oficina')
  );

  candidatos = computed(() =>
    this.lotes().filter(l => l.estado === 'Pendiente' && !l.soyEmisor && l.tipo === 'busco_funcionario')
  );

  pendientes = computed(() => this.ofertasRecibidas().length + this.candidatos().length);
  propuestasInboxBadge = computed(() =>
    this.propuestasPendientes() + this.pendientes() + this.vinculosPendientes()
  );

  equipoActivo = computed(() => this.equipo().filter(e => e.estado === 'Activo'));

  // ---- datos para la pantalla de inicio
  serieDinero = computed(() =>
    serieMensual(this.historial(), h => h.fecha_cierre, h => Number(h.monto_total || 0))
  );
  variacionDinero = computed(() => variacion(this.serieDinero()));

  tiles = computed<TileResumen[]>(() => [
    { etq: 'Cobrado este mes', valor: moneda(ultimoMes(this.serieDinero())), icono: 'coin', delta: this.variacionDinero() },
    { etq: 'En producción', valor: String(this.produccion().length), icono: 'layers', evento: 'produccion' },
    { etq: 'Propuestas', valor: String(this.propuestasInboxBadge()), icono: 'briefcase', evento: 'propuestas' },
    { etq: 'Equipo activo', valor: String(this.equipoActivo().length), icono: 'users', evento: 'equipo' },
  ]);

  acciones = computed<AccionRapida[]>(() => [
    { icono: 'plus', txt: 'Anuncio', ruta: ['/crear-publicacion'], destacada: true },
    { icono: 'briefcase', txt: 'Propuestas', evento: 'propuestas', badge: this.notifs.porSeccion('propuestas') || undefined },
    { icono: 'layers', txt: 'Producción', evento: 'produccion', badge: this.notifs.porSeccion('produccion') || undefined },
    { icono: 'users', txt: 'Equipo', evento: 'equipo', badge: (this.notifs.porSeccion('equipo') + this.notifs.porSeccion('red')) || undefined },
    { icono: 'scissors', txt: 'Cortes manuales', evento: 'cortes', badge: this.notifs.porSeccion('cortes') || undefined },
  ]);

  actividad = computed<ItemActividad[]>(() =>
    this.historial().slice(0, 5).map(h => ({
      icono: 'check',
      titulo: h.descripcion_corte || 'Lote cerrado',
      sub: `${h.tienda?.nombre_completo ?? ''} · ${fechaCorta(h.fecha_cierre)}`,
      monto: moneda(h.monto_total),
      tono: 'pos' as const,
    }))
  );

  private badgeTab(id: Seccion, baseCount?: number): { n?: number; alerta?: boolean } {
    const sinLeer = id === 'equipo'
      ? this.notifs.porSeccion('equipo') + this.notifs.porSeccion('red')
      : this.notifs.porSeccion(id);
    if (sinLeer > 0) return { n: sinLeer, alerta: true };
    if (baseCount && baseCount > 0) return { n: baseCount, alerta: false };
    return {};
  }

  tabs = computed<TabItem[]>(() => [
    { id: 'inicio',      txt: 'Inicio',          icono: 'user' },
    { id: 'propuestas',  txt: 'Propuestas',      icono: 'briefcase', ...this.badgeTab('propuestas', this.propuestasInboxBadge()) },
    { id: 'produccion',  txt: 'Producción',      icono: 'layers',    ...this.badgeTab('produccion', this.produccion().length) },
    { id: 'equipo',      txt: 'Equipo',          icono: 'users',     ...this.badgeTab('equipo', this.equipoActivo().length) },
    { id: 'anuncios',    txt: 'Anuncios',        icono: 'megaphone', n: this.misPublicaciones().length },
    { id: 'historial',   txt: 'Historial',       icono: 'archive',   ...this.badgeTab('historial', this.historial().length) },
    { id: 'finanzas',    txt: 'Finanzas',        icono: 'coin' },
    { id: 'cortes',      txt: 'Cortes manuales', icono: 'scissors',  ...this.badgeTab('cortes') },
  ]);

  constructor(
    private supabaseService: SupabaseService,
    private social: SocialService,
    private red: RedService,
    private router: Router,
    private route: ActivatedRoute,
    readonly plan: PlanService,
    private estadoAnuncios: AnunciosAutoeliminacionService,
    private propuestasService: PropuestasService,
    readonly notifs: NotificacionesService,
    readonly plantillas: PlantillasService,
  ) {}

  private get db() { return this.supabaseService.supabase; }

  async ngOnInit() {
    const { data: { session } } = await this.db.auth.getSession();
    if (!session?.user) { this.router.navigate(['/login']); return; }
    this.usuarioId = session.user.id;
    const secInicial = this.route.snapshot.queryParamMap.get('seccion');
    if (secInicial) this.irA(secInicial);
    this.route.queryParamMap.subscribe(pm => {
      const s = pm.get('seccion');
      if (s) this.irA(s);
    });
    await Promise.all([this.cargar(), this.plan.cargar(), this.notifs.cargar(this.usuarioId)]);
  }

  async alAbrirLista(_tipo: TipoLista): Promise<void> {
    this.listaTipo.set('conexiones');
  }

  async alCerrarLista(): Promise<void> {
    this.listaTipo.set(null);
  }

  // ===================================================================== CARGA
  async cargar() {
    this.cargando.set(true);
    this.publicacionesConProceso.set(null);
    this.estadoOperativoAnuncios.set(null);
    const id = this.usuarioId;
    try {
      const [perf, pubs, lotes, hist, emp, asig, sus, pls, nConexiones, nPropuestas, maqRes] = await Promise.all([
        this.db.from('perfiles_publicos').select('*').eq('id', id).single(),
        this.db.from('publicaciones').select('*').eq('creador_id', id).order('created_at', { ascending: false }),
        this.db
          .from('postulaciones_lotes')
          .select(`
            id, codigo, estado, created_at, descripcion_corte, cantidad_piezas, pago_por_pieza,
            taller_id, receptor_id, publicacion_id,
            publicacion:publicacion_id (id, titulo, tipo_publicacion, creador_id, cantidad_partes, partes_desglose,
              creador:creador_id (${PERFIL_MIN})),
            emisor:taller_id (${PERFIL_MIN})
          `)
          .or(`taller_id.eq.${id},receptor_id.eq.${id}`)
          .order('created_at', { ascending: false }),
        this.db
          .from('historial_operaciones')
          .select('*, tienda:tienda_id (nombre_completo, zona_ubicacion)')
          .eq('oficina_id', id)
          .order('fecha_cierre', { ascending: false }),
        this.db
          .from('empleados')
          .select(`id, funcionario_id, estado, estado_vinculo, ultimo_pago_at, fecha_ingreso,
            modalidad_pago, sueldo_base_brl, dia_pago_mensual, fecha_inicio_ciclo,
            funcionario:funcionario_id (id, nombre_completo, telefono, especialidad_principal, promedio_estrellas, verificado, maquinas_maneja, avatar_svg_id, avatar_icono, avatar_color, avatar_marco)`)
          .eq('empleador_id', id)
          .order('fecha_ingreso', { ascending: false }),
        this.db
          .from('asignaciones_funcionarios')
          .select('*, funcionario:funcionario_id (id, nombre_completo, telefono, avatar_svg_id, avatar_icono, avatar_color, avatar_marco)')
          .eq('empleador_id', id)
          .order('fecha_inicio', { ascending: false })
          .limit(500),
        this.db
          .from('suscripciones')
          .select('plan_id, ciclo, estado, inicia_el, expira_el')
          .eq('perfil_id', id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        this.db.from('planes').select('id, nombre'),
        this.red.contarConexiones(id).catch(() => 0),
        this.propuestasService.contarPendientesRecibidas(id).catch(() => 0),
        this.db.from('maquinas_usuario').select('id, nombre').eq('usuario_id', id).order('nombre', { ascending: true }),
      ]);
      if (maqRes.error) {
        console.error('[PanelOficina.cargar.maquinas_usuario]', {
          code: maqRes.error.code,
          message: maqRes.error.message,
          details: maqRes.error.details,
        });
      } else {
        this.maquinasPersonalizadas.set((maqRes.data ?? []) as { id: string; nombre: string }[]);
      }
      this.propuestasPendientes.set(nPropuestas);

      [perf, pubs, lotes, hist, emp, asig, sus, pls].forEach(
        r => r.error && console.error('Error cargando dato del panel de taller:', r.error)
      );

      this.perfil.set(perf.data);
      const prefSrv = perf.data?.preferencia_fuente_trabajo;
      const prefLocal = leerPreferenciaFuenteLocal(id);
      const prefEfectiva: FuenteTrabajo =
        prefSrv === 'manual' || prefSrv === 'postulacion'
          ? prefSrv
          : (prefLocal ?? 'postulacion');
      this.defaultSource.set(prefEfectiva);
      this.activeSource.set(prefEfectiva);
      this.suscripcionActiva.set(sus.data ?? null);

      const mapaPlanes: Record<string, string> = {};
      for (const item of pls.data ?? []) {
        mapaPlanes[item.id] = item.nombre;
      }
      this.planesCatalogo.set(mapaPlanes);

      const publicaciones = pubs.data ?? [];
      this.misPublicaciones.set(publicaciones);
      this.historial.set(hist.data ?? []);
      this.equipo.set((emp.data ?? []).map((e: any) => ({ ...e, funcionario: uno(e.funcionario) })));
      this.asignaciones.set((asig.data ?? []).map((a: any) => ({ ...a, funcionario: uno(a.funcionario) })));
      this.conexionesTotal.set(nConexiones);
      this.lotes.set(
        (lotes.data ?? []).map((l: any) => {
          const pub = uno(l.publicacion);
          const emisor = uno(l.emisor);
          const soyEmisor = l.taller_id === id;
          return {
            ...l,
            publicacion: pub,
            tipo: pub?.tipo_publicacion,
            soyEmisor,
            contraparte: soyEmisor ? uno(pub?.creador) : emisor,
          };
        })
      );
      this.cargando.set(false);

      // Cargas secundarias en segundo plano para no bloquear el primer pintado del panel
      void Promise.all([
        this.plan.cargarUso(id).catch(() => null),
        this.social.solicitudesRecibidas().then(d => this.vinculosPendientes.set(d.length)).catch(() => this.vinculosPendientes.set(0)),
        this.estadoAnuncios.obtenerEstadoOperativo(publicaciones.map((p: any) => p.id)).then(estadosAnuncios => {
          this.estadoOperativoAnuncios.set(estadosAnuncios);
          this.publicacionesConProceso.set(
            estadosAnuncios
              ? new Set(Array.from(estadosAnuncios.entries()).filter(([, est]) => est.protegido).map(([pid]) => pid))
              : null,
          );
        }).catch(() => null),
      ]);
    } catch (e) {
      console.error('Error cargando panel de taller:', e);
      this.notificar('No pudimos cargar tu panel en este momento. Intenta actualizar en unos segundos.', 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  puedeMostrarCuentaRegresiva(publicacion: { id: string; created_at?: string | null; destacado_en?: string | null }): boolean {
    return this.estadoAnuncios.tieneFechaValida(publicacion) && this.estadoOperativoAnuncios() !== null;
  }

  anuncioEsVip(p: any): boolean { return !!(p?.es_vip || p?.destacado); }
  anuncioEstadoOperativo(p: any): EstadoOperativoAnuncio | null {
    return this.estadoOperativoAnuncios()?.get(p?.id) ?? null;
  }
  anuncioProtegido(p: any): boolean {
    return this.anuncioEstadoOperativo(p)?.protegido ?? (this.publicacionesConProceso()?.has(p?.id) ?? false);
  }
  anuncioEnProduccion(p: any): boolean { return this.anuncioProtegido(p); }
  anuncioResumenOperativo(p: any): string {
    return resumenEstadoOperativoAnuncio(this.anuncioEstadoOperativo(p), p?.tipo_publicacion);
  }
  tipoAnuncio(p: any): string {
    return p?.tipo_publicacion === 'busco_funcionario'
      ? 'Vacante'
      : p?.tipo_publicacion === 'busco_trabajo'
        ? 'Disponibilidad'
        : p?.tipo_publicacion === 'busco_corte'
          ? 'Taller disponible'
          : 'Lote';
  }

  // ================================================================ SOLICITUDES
  async responderLote(l: any, aceptar: boolean) {
    if (!confirm(aceptar ? '¿Aceptar este lote y comenzar la producción?' : '¿Rechazar esta propuesta?')) return;
    await this.actualizar(
      'postulaciones_lotes',
      l.id,
      { estado: aceptar ? 'Aceptado' : 'Rechazado' },
      aceptar ? 'Lote aceptado. Ya puedes asignarlo a tu equipo.' : 'Propuesta rechazada.',
      'No pudimos actualizar la respuesta del lote. Intenta nuevamente.'
    );
    if (l.contraparte?.id) {
      void this.notifs.emitir({
        receptorId: l.contraparte.id,
        ambito: aceptar ? 'produccion' : 'trabajo',
        seccion: aceptar ? 'produccion' : 'propuestas',
        entidadTipo: 'lote',
        entidadId: l.id,
        resumen: aceptar
          ? `El taller aceptó tu lote (${l.descripcion_corte || 'producción'}).`
          : `El taller rechazó el lote (${l.descripcion_corte || 'producción'}).`,
      });
    }
  }

  async aprobarCandidato(c: any) {
    const check = this.plan.puedeAgregarOperario();
    if (!check.ok) {
      return this.notificar(check.motivo || 'Alcanzaste el límite de operarios de tu plan.', 'error');
    }

    const nombre = c.contraparte?.nombre_completo || 'este operario';
    if (!confirm(`¿Sumar a ${nombre} a tu equipo?`)) return;
    try {
      const { error: e1 } = await this.db
        .from('postulaciones_lotes')
        .update({ estado: 'Aceptado' })
        .eq('id', c.id);
      if (e1) throw e1;

      const { error: e2 } = await this.db
        .from('empleados')
        .upsert(
          {
            empleador_id: this.usuarioId,
            funcionario_id: c.contraparte.id,
            postulacion_id: c.id,
            estado: 'Activo',
            fecha_salida: null,
          },
          { onConflict: 'empleador_id,funcionario_id' }
        );
      if (e2) throw e2;

      if (c.contraparte?.id) {
        void this.notifs.emitir({
          receptorId: c.contraparte.id,
          ambito: 'trabajo',
          seccion: 'trabajos',
          entidadTipo: 'empleado',
          entidadId: c.id,
          resumen: `Fuiste incorporado al equipo de ${this.perfil()?.nombre_completo || 'un taller'}.`,
        });
      }
      this.notificar(`${nombre} ya forma parte de tu equipo.`);
      await this.cargar();
    } catch (e: any) {
      console.error('Error al aprobar candidato:', e);
      this.notificar(
        mensajeAmigable(e, 'No pudimos sumar al operario a tu equipo. Intenta de nuevo.'),
        'error'
      );
    }
  }

  async rechazarCandidato(c: any) {
    if (!confirm('¿Rechazar esta postulación?')) return;
    await this.actualizar(
      'postulaciones_lotes',
      c.id,
      { estado: 'Rechazado' },
      'Postulación rechazada.',
      'No pudimos rechazar la postulación. Intenta nuevamente.'
    );
    if (c.contraparte?.id) {
      void this.notifs.emitir({
        receptorId: c.contraparte.id,
        ambito: 'trabajo',
        seccion: 'propuestas',
        entidadTipo: 'lote',
        entidadId: c.id,
        resumen: `Tu postulación a "${c.publicacion?.titulo || 'la vacante'}" fue rechazada.`,
      });
    }
  }

  async quitarDelEquipo(e: any) {
    const nombre = e.funcionario?.nombre_completo || 'este operario';
    if (!confirm(`¿Quitar a ${nombre} de tu equipo activo?`)) return;
    this.equipoMenuId.set(null);
    await this.actualizar(
      'empleados',
      e.id,
      { estado: 'Inactivo', fecha_salida: new Date().toISOString() },
      `${nombre} fue retirado de tu equipo.`,
      'No pudimos retirar al operario del equipo.'
    );
    if (e.funcionario?.id) {
      void this.notifs.emitir({
        receptorId: e.funcionario.id,
        ambito: 'trabajo',
        seccion: 'equipo',
        entidadTipo: 'empleado',
        entidadId: e.id,
        resumen: `Tu vínculo laboral con ${this.perfil()?.nombre_completo || 'el taller'} pasó a inactivo.`,
      });
    }
  }

  // ============================================================ PRODUCCIÓN / CADENA
  alternarFuente() {
    this.activeSource.update(v => (v === 'postulacion' ? 'manual' : 'postulacion'));
  }

  async fijarFuentePredeterminada() {
    const actual = this.activeSource();
    try {
      await guardarPreferenciaFuenteServidor(this.db, this.usuarioId, actual);
      this.defaultSource.set(actual);
      this.notificar(
        actual === 'manual'
          ? 'Cortes manuales quedó fijado como tu vista predeterminada.'
          : 'Control de Producción quedó fijado como tu vista predeterminada.',
      );
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar tu preferencia.'), 'error');
    }
  }

  abrirLiquidarSalida(c: DesgloseContraparte) {
    this.salidaPendiente.set(c);
    this.salidaForm = { monto: c.monto, nota: 'Liquidación de salida / saldo histórico', comprobante: '' };
  }

  async confirmarLiquidarSalida() {
    const c = this.salidaPendiente();
    if (!c || this.guardandoSalida()) return;
    const monto = Number(this.salidaForm.monto || 0);
    if (!(monto > 0)) {
      this.notificar('Ingresa un monto mayor a 0.', 'error');
      return;
    }
    this.guardandoSalida.set(true);
    try {
      const { error } = await this.db.from('liquidaciones_pagos').insert({
        usuario_id: this.usuarioId,
        referencia_tipo: 'cierre_salida',
        referencia_id: c.id,
        monto_brl: monto,
        nota: this.salidaForm.nota.trim() || null,
        comprobante_url: this.salidaForm.comprobante.trim() || null,
      });
      if (error) {
        console.error('[PanelOficina.confirmarLiquidarSalida]', {
          code: error.code,
          message: error.message,
          details: error.details,
        });
        throw error;
      }
      await this.db
        .from('empleados')
        .update({ ultimo_pago_at: new Date().toISOString() })
        .eq('empleador_id', this.usuarioId)
        .eq('funcionario_id', c.id);
      this.salidaPendiente.set(null);
      this.notificar('Abono / cierre de salida registrado con trazabilidad.');
      await this.cargar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo registrar el abono.'), 'error');
    } finally {
      this.guardandoSalida.set(false);
    }
  }

  toggleLote(id: string) {
    this.loteAbierto.update(v => (v === id ? null : id));
    this.loteConFormulario.set(null);
  }

  abrirFormulario(lote: any) {
    this.opNombreEditadoManual = false;
    this.nuevoSub = {
      funcionario_id: '',
      maquina: 'Overlock',
      partes_incluidas: [],
      pasada: 1,
      nombre_operacion: 'Overlock',
      operacion_maquina: 'Overlock',
      cantidad_piezas: lote.cantidad_piezas || 0,
      pago_por_pieza: 0,
      modalidad_pago: 'por_pieza',
      monto_fijo: 0,
      frecuencia_cobro: 'libre',
      fecha_corte_cobro: '',
    };
    this.loteConFormulario.set(lote.id);
  }

  private autocompletarNombreSub() {
    if (this.opNombreEditadoManual) return;
    const maq = this.nuevoSub.maquina === 'Otro' ? (this.otraMaquinaSub.trim() || 'Operación') : this.nuevoSub.maquina;
    const partes = this.nuevoSub.partes_incluidas;
    const pas = Math.max(1, Number(this.nuevoSub.pasada || 1));
    this.nuevoSub.nombre_operacion = partes.length > 0
      ? `${maq} · ${partes.join(' + ')}${pas > 1 ? ` · Pasada ${pas}` : ''}`
      : `${maq}${pas > 1 ? ` · Pasada ${pas}` : ''}`;
  }

  elegirMaquinaSub(maq: string) {
    this.nuevoSub.maquina = maq;
    this.autocompletarNombreSub();
  }

  alternarParteSub(lote: any, parte: string) {
    const actual = this.nuevoSub.partes_incluidas;
    const siguiente = actual.includes(parte)
      ? actual.filter(p => p !== parte)
      : [...actual, parte];
    this.nuevoSub.partes_incluidas = siguiente;
    if (siguiente.length > 0) {
      const maxPrev = Math.max(0, ...siguiente.map(p => this.pasadasDeParte(lote, p)));
      this.nuevoSub.pasada = maxPrev + 1;
    } else {
      this.nuevoSub.pasada = 1;
    }
    this.autocompletarNombreSub();
  }

  operarioSeleccionadoContrato() {
    const fid = this.nuevoSub.funcionario_id;
    const emp = this.equipo().find(e => (e.funcionario?.id || e.funcionario_id) === fid);
    const mod = emp?.modalidad_pago === 'mensual_fijo' ? 'mensual_fijo' : 'por_pieza';
    return {
      esMensualista: mod === 'mensual_fijo',
      sueldoBase: Number(emp?.sueldo_base_brl || 0),
      diaPago: emp?.dia_pago_mensual ? Number(emp.dia_pago_mensual) : null,
      fechaInicio: emp?.fecha_inicio_ciclo ?? null,
    };
  }

  alCambiarOperarioSub(funcionarioId: string) {
    this.nuevoSub.funcionario_id = funcionarioId;
    const contrato = this.operarioSeleccionadoContrato();
    this.nuevoSub.modalidad_pago = contrato.esMensualista ? 'mensual_fijo' : 'por_pieza';
    if (contrato.esMensualista) {
      this.nuevoSub.pago_por_pieza = 0;
      this.nuevoSub.monto_fijo = 0;
    }
  }

  cambiarPasadaSub(pasada: number) {
    this.nuevoSub.pasada = Math.max(1, Number(pasada || 1));
    this.autocompletarNombreSub();
  }

  async duplicarEstructuraLote(lote: any) {
    const partes = this.partesDeLote(lote);
    const ops = (lote?.subs ?? []).map((s: any) => ({
      maquina: s.maquina || s.operacion_maquina || 'Overlock',
      operacion: s.nombre_operacion || s.operacion_maquina || '',
      partes_incluidas: Array.isArray(s.partes_incluidas) ? s.partes_incluidas : [],
      pasada: Math.max(1, Number(s.pasada || 1)),
      pago_por_pieza: Number(s.pago_por_pieza || 0),
    }));
    if (ops.length === 0 && partes.length === 0) {
      this.notificar('Asigna al menos una operación o parte antes de guardar la estructura.', 'error');
      return;
    }
    const nombre = (lote.descripcion_corte || lote.publicacion?.titulo || 'Modelo de lote').slice(0, 40);
    try {
      await this.plantillas.crear(
        'corte_manual',
        nombre,
        this.plantillas.snapshotCorteManual({
          descripcion: nombre,
          partes_desglose: partes,
          operaciones: ops,
        }),
        this.usuarioId,
      );
      this.notificar(`Estructura "${nombre}" guardada en Plantillas guardadas (sin operarios ni saldos).`);
    } catch (e: any) {
      console.error('[PanelOficina.duplicarEstructuraLote]', {
        code: e?.code,
        message: e?.message,
        details: e?.details,
      });
      this.notificar(mensajeAmigable(e, 'No se pudo guardar la estructura como plantilla.'), 'error');
    }
  }

  cambiarModalidadSub(m: ModalidadPago) {
    this.nuevoSub.modalidad_pago = m;
    if (m === 'mensual_fijo') {
      this.nuevoSub.frecuencia_cobro = '30_dias';
      this.nuevoSub.fecha_corte_cobro = sugerirFechaCobro(null, '30_dias');
    } else {
      this.nuevoSub.frecuencia_cobro = 'libre';
      this.nuevoSub.fecha_corte_cobro = '';
    }
  }

  cambiarFrecuenciaSub(f: FrecuenciaCobro) {
    this.nuevoSub.frecuencia_cobro = f;
    const sug = sugerirFechaCobro(null, f);
    if (sug) this.nuevoSub.fecha_corte_cobro = sug;
  }

  piezasAsignadas(lote: any, operacion: string): number {
    return (lote.subs as any[])
      .filter(s => s.operacion_maquina === operacion)
      .reduce((t, s) => t + (s.cantidad_piezas || 0), 0);
  }

  async guardarMaquinaSub() {
    const limpio = this.otraMaquinaSub.trim().replace(/\s+/g, ' ');
    if (limpio.length < 2) {
      this.notificar('Escribe el nombre de la máquina u oficio (mínimo 2 caracteres).', 'error');
      return;
    }
    const existente = this.operacionesDisponibles().find(m => m.toLowerCase() === limpio.toLowerCase() && m !== 'Otro');
    if (existente) {
      this.nuevoSub.operacion_maquina = existente;
      this.otraMaquinaSub = '';
      return;
    }
    this.guardandoMaquinaSub.set(true);
    try {
      const { data, error } = await this.db
        .from('maquinas_usuario')
        .insert({ usuario_id: this.usuarioId, nombre: limpio })
        .select('id, nombre')
        .single();
      if (error) {
        console.error('[PanelOficina.guardarMaquinaSub]', {
          code: error.code,
          message: error.message,
          details: error.details,
        });
        throw error;
      }
      this.maquinasPersonalizadas.update(prev => [...prev, data as { id: string; nombre: string }]);
      this.nuevoSub.maquina = (data as any).nombre;
      this.otraMaquinaSub = '';
      this.autocompletarNombreSub();
      this.notificar(`"${this.nuevoSub.maquina}" guardada en tu catálogo.`);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar la máquina.'), 'error');
    } finally {
      this.guardandoMaquinaSub.set(false);
    }
  }

  async crearSubcorte(lote: any) {
    if (this.nuevoSub.maquina === 'Otro' && this.otraMaquinaSub.trim()) {
      await this.guardarMaquinaSub();
    }
    const f = this.nuevoSub;
    const maquinaFinal = (f.maquina === 'Otro' ? 'Otro' : f.maquina).trim();
    const nombreOp = f.nombre_operacion.trim() || maquinaFinal;
    const contrato = this.operarioSeleccionadoContrato();
    const esFijo = contrato.esMensualista || f.modalidad_pago === 'mensual_fijo';
    const piezas = Math.max(0, Number(f.cantidad_piezas || 0));
    const tarifa = esFijo ? 0 : Number(f.pago_por_pieza);
    const montoTotal = esFijo ? 0 : +(piezas * tarifa).toFixed(2);

    if (!f.funcionario_id) return this.notificar('Selecciona un operario de tu equipo.', 'error');
    if (esFijo) {
      if (!(piezas > 0)) {
        return this.notificar('Indica cuántas piezas tiene esta operación para llevar el avance del lote.', 'error');
      }
    } else {
      if (!(piezas > 0) || !(tarifa > 0)) {
        return this.notificar('Ingresa una cantidad de piezas y una tarifa mayor a cero.', 'error');
      }
      const yaAsignadas = this.piezasAsignadas(lote, nombreOp);
      if (yaAsignadas + piezas > (lote.cantidad_piezas || 0)) {
        return this.notificar(
          `En "${nombreOp}" ya asignaste ${yaAsignadas} de ${lote.cantidad_piezas} piezas del lote.`,
          'error'
        );
      }
    }

    try {
      const { error } = await this.db.from('asignaciones_funcionarios').insert({
        empleador_id: this.usuarioId,
        funcionario_id: f.funcionario_id,
        lote_origen_id: lote.id,
        descripcion_corte: lote.descripcion_corte || lote.publicacion?.titulo,
        operacion_maquina: nombreOp,
        maquina: maquinaFinal,
        partes_incluidas: f.partes_incluidas,
        pasada: Math.max(1, Number(f.pasada || 1)),
        nombre_operacion: nombreOp,
        cantidad_piezas: piezas,
        pago_por_pieza: tarifa,
        monto_total: montoTotal,
        modalidad_pago: f.modalidad_pago || 'por_pieza',
        frecuencia_cobro: f.frecuencia_cobro || 'libre',
        fecha_corte_cobro: f.fecha_corte_cobro || null,
        estado_pago: 'en_espera_de_pago',
        estado: 'Asignado',
        fecha_inicio: new Date().toISOString(),
      });
      if (error) throw error;

      void this.notifs.emitir({
        receptorId: f.funcionario_id,
        ambito: 'produccion',
        seccion: 'trabajos',
        entidadTipo: 'subcorte',
        entidadId: lote.id,
        resumen: `Te delegaron: ${nombreOp} (${piezas} pzas · R$ ${tarifa.toFixed(2)}).`,
      });
      this.loteConFormulario.set(null);
      this.notificar('Operación asignada al operario.');
      await this.cargar();
    } catch (e: any) {
      console.error('[PanelOficina.crearSubcorte]', {
        code: e?.code,
        message: e?.message,
        details: e?.details,
      });
      this.notificar(
        mensajeAmigable(e, 'No pudimos asignar la operación. Intenta de nuevo.'),
        'error'
      );
    }
  }

  async alternarTerminado(s: any) {
    if (s.estado === 'Cerrado') return;
    const terminar = s.estado !== 'Terminado';
    await this.actualizar(
      'asignaciones_funcionarios',
      s.id,
      terminar
        ? { estado: 'Terminado', fecha_terminado: new Date().toISOString() }
        : { estado: 'En Confección', fecha_terminado: null },
      terminar ? 'Operación marcada como terminada.' : 'Operación reabierta.',
      'No pudimos cambiar el estado de la operación.'
    );
    if (s.funcionario?.id) {
      void this.notifs.emitir({
        receptorId: s.funcionario.id,
        ambito: 'produccion',
        seccion: 'trabajos',
        entidadTipo: 'subcorte',
        entidadId: s.id,
        resumen: terminar
          ? `Tu operación "${s.operacion_maquina}" fue marcada como terminada.`
          : `Tu operación "${s.operacion_maquina}" fue reabierta.`,
      });
    }
  }

  mesAnteriorClave = computed(() => {
    const ahora = new Date();
    const prev = new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1);
    return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
  });

  mesAnteriorEtiqueta = computed(() => {
    const [anio, mes] = this.mesAnteriorClave().split('-');
    return new Date(Number(anio), Number(mes) - 1, 1).toLocaleDateString('es-ES', {
      month: 'long',
      year: 'numeric',
    });
  });

  ganadoMesAnterior = computed(() => {
    const clave = this.mesAnteriorClave();
    return this.historial().reduce((acc, h) => {
      const f = String(h.fecha_cierre ?? '');
      if (f.slice(0, 7) !== clave) return acc;
      return acc + Number(h.monto_total || 0);
    }, 0);
  });

  borrador(s: any) {
    return (this.borradores[s.id] ??= {
      piezas: s.piezas_defectuosas || 0,
      motivo: s.motivo_descuento || '',
    });
  }

  descuento(s: any): number {
    return +(Math.min(this.borrador(s).piezas || 0, s.cantidad_piezas) * s.pago_por_pieza).toFixed(2);
  }

  neto(s: any): number {
    return +((s.monto_total || 0) - this.descuento(s)).toFixed(2);
  }

  async liquidar(s: any) {
    const b = this.borrador(s);
    const defect = Number(b.piezas) || 0;
    const nombre = s.funcionario?.nombre_completo || 'el operario';

    if (defect < 0 || defect > s.cantidad_piezas) {
      return this.notificar('Las piezas con falla no pueden superar el total de la operación.', 'error');
    }
    if (defect > 0 && !b.motivo.trim()) {
      return this.notificar('Indica el motivo del descuento por piezas con falla.', 'error');
    }
    if (!confirm(`¿Liquidar a ${nombre}: R$ ${this.neto(s).toFixed(2)} netos?`)) return;

    await this.actualizar(
      'asignaciones_funcionarios',
      s.id,
      {
        estado: 'Cerrado',
        piezas_defectuosas: defect,
        motivo_descuento: b.motivo.trim() || null,
        monto_descuento: this.descuento(s),
        monto_neto: this.neto(s),
        fecha_cierre: new Date().toISOString(),
      },
      'Operación liquidada.',
      'No pudimos liquidar la operación. Intenta nuevamente.'
    );
    if (s.funcionario?.id) {
      void this.notifs.emitir({
        receptorId: s.funcionario.id,
        ambito: 'produccion',
        seccion: 'trabajos',
        entidadTipo: 'subcorte',
        entidadId: s.id,
        resumen: `Liquidaron tu operación "${s.operacion_maquina}" por ${moneda(this.neto(s))}.`,
      });
    }
  }

  async terminarLote(l: any) {
    if (!l.todoCerrado && !confirm('Aún hay operaciones sin liquidar. ¿Marcar el lote como terminado de todas formas?')) {
      return;
    }
    await this.actualizar(
      'postulaciones_lotes',
      l.id,
      { estado: 'Terminado' },
      'Lote marcado como terminado. Ahora la tienda debe confirmar la recepción.',
      'No pudimos marcar el lote como terminado.'
    );
    if (l.contraparte?.id) {
      void this.notifs.emitir({
        receptorId: l.contraparte.id,
        ambito: 'produccion',
        seccion: 'produccion',
        entidadTipo: 'lote',
        entidadId: l.id,
        resumen: `El taller terminó el lote "${l.descripcion_corte || l.publicacion?.titulo || ''}" y espera tu confirmación.`,
      });
    }
  }

  tienePlanPago = computed(() => this.plan.tienePlanPago());

  usarPlantillaAnuncio(pl: PlantillaRapida) {
    this.router.navigate(['/crear-publicacion'], { state: { plantillaPublicacion: pl } });
  }

  duplicarAnuncio(p: any) {
    if (!this.tienePlanPago()) {
      this.notificar('Renueva tu plan para duplicar anuncios y reactivar tus modelos guardados.', 'error');
      return;
    }
    this.router.navigate(['/crear-publicacion'], { state: { duplicarPublicacion: p } });
  }

  guardarAnuncioComoModelo(p: any) {
    this.chipsAnuncio?.abrirGuardarModal(p.titulo || '', this.plantillas.snapshotPublicacion(p));
  }

  // ================================================================== ANUNCIOS
  async alternarAnuncio(p: any) {
    const estado = p.estado === 'Activo' ? 'Pausado' : 'Activo';
    if (estado === 'Pausado') {
      const { data: vip } = await this.db.from('vip_imagenes').select('ruta').eq('publicacion_id', p.id).maybeSingle();
      if (vip?.ruta) await this.db.storage.from('vip-anuncios').remove([vip.ruta]);
      await this.db.from('vip_imagenes').delete().eq('publicacion_id', p.id);
    }
    await this.actualizar(
      'publicaciones',
      p.id,
      estado === 'Pausado'
        ? { estado, es_vip: false, destacado: false, destacado_en: null }
        : { estado },
      estado === 'Activo' ? 'Anuncio activado.' : 'Anuncio pausado.',
      'No pudimos cambiar el estado del anuncio.'
    );
  }

  async eliminarAnuncio(id: string) {
    if (!confirm('¿Eliminar este anuncio? Si ya tiene postulaciones o trabajos vinculados, no se podrá borrar.')) {
      return;
    }
    const { data: imagenVip } = await this.db
      .from('vip_imagenes')
      .select('ruta')
      .eq('publicacion_id', id)
      .maybeSingle();
    const { error } = await this.db.from('publicaciones').delete().eq('id', id);
    if (error) {
      console.error('Error al eliminar anuncio:', error);
      return this.notificar(
        mensajeAmigable(
          error,
          'Este anuncio ya tiene postulaciones o trabajos vinculados, por lo que no se puede eliminar. Puedes pausarlo.'
        ),
        'error'
      );
    }
    if (imagenVip?.ruta) {
      await this.db.storage.from('vip-anuncios').remove([imagenVip.ruta]);
      await this.db.from('vip_imagenes').delete().eq('publicacion_id', id);
    }
    this.misPublicaciones.update(l => l.filter(p => p.id !== id));
    this.notificar('Anuncio eliminado.');
  }

  // ==================================================================== HELPERS
  private async actualizar(
    tabla: string,
    id: string,
    cambios: object,
    ok?: string,
    msgError = 'No pudimos guardar el cambio. Intenta nuevamente.'
  ) {
    try {
      const { error } = await this.db.from(tabla).update(cambios).eq('id', id);
      if (error) throw error;
      if (ok) this.notificar(ok);
      await this.cargar();
    } catch (e: any) {
      console.error(`Error actualizando ${tabla}:`, e);
      this.notificar(mensajeAmigable(e, msgError), 'error');
    }
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4000);
  }

  etiquetaLote(l: any): string {
    return l.estado === 'Terminado' ? 'Esperando confirmación de la tienda' : 'En producción';
  }

  contactarWhatsApp(telefono: string | null | undefined, nombre: string, concepto: string) {
    if (!abrirWhatsApp(telefono, nombre, concepto)) {
      this.notificar('Este usuario no tiene un número de WhatsApp disponible.', 'error');
    }
  }

  mesHistorial = signal<string>('todos');
  mesesHistorial = computed(() => extraerMesesDisponibles(this.historial(), h => h.fecha_cierre));
  historialFiltrado = computed(() => {
    const mes = this.mesHistorial();
    const base = this.historial();
    return mes === 'todos' ? base : base.filter(h => claveMesDeFecha(h.fecha_cierre) === mes);
  });
  resumenHistorialMes = computed(() =>
    this.historialFiltrado().reduce(
      (acc, h) => ({
        cantidad: acc.cantidad + 1,
        piezas: acc.piezas + (Number(h.cantidad_piezas) || 0),
        monto: acc.monto + (Number(h.monto_total) || 0),
      }),
      { cantidad: 0, piezas: 0, monto: 0 },
    ),
  );

  codigoLoteDe(l: any): string {
    return codigoLote(l);
  }

  codigoCorteDe(c: any, lote?: any, idx?: number): string {
    return codigoCorte(c, lote, idx);
  }

  async copiarCodigo(codigo: string, ev?: Event) {
    ev?.stopPropagation();
    const ok = await copiarTexto(codigo);
    this.notificar(ok ? `Código ${codigo} copiado.` : `No se pudo copiar ${codigo}.`, ok ? 'ok' : 'error');
  }

  async enviarComprobante(item: any, tipo: 'lote' | 'corte', lote?: any, idx?: number, ev?: Event) {
    ev?.stopPropagation();
    const bruto = Number(item?.monto_total ?? item?.monto_neto ?? 0);
    const neto = Number(item?.monto_neto ?? item?.monto_total ?? 0);
    const res = await compartirComprobante({
      codigo: tipo === 'lote' ? this.codigoLoteDe(item) : this.codigoCorteDe(item, lote, idx),
      titulo: item?.descripcion_corte || item?.operacion_maquina || 'Liquidación',
      piezas: Number(item?.cantidad_piezas ?? 0),
      bruto,
      descuento: Number(item?.monto_descuento ?? 0),
      neto,
      contraparte: tipo === 'lote' ? item?.tienda?.nombre_completo : item?.funcionario?.nombre_completo,
      fecha: item?.fecha_cierre || item?.fecha_terminado || item?.fecha_inicio,
      motivoDescuento: item?.motivo_descuento ?? null,
    });
    if (res === 'copiado') this.notificar('Comprobante copiado para compartir por WhatsApp.');
    else if (res === 'error') this.notificar('No se pudo compartir el comprobante.', 'error');
  }

  irA(seccion: string) {
    const destino = (
      seccion === 'solicitudes'
        ? 'propuestas'
        : seccion === 'red' || seccion === 'contactos'
          ? 'equipo'
          : seccion
    ) as Seccion;
    this.seccion.set(destino);
    this.anuncioMenuId.set(null);
    this.equipoMenuId.set(null);
    void this.notifs.marcarSeccionLeida(destino);
    if (destino === 'equipo') void this.notifs.marcarSeccionLeida('red');
  }
}