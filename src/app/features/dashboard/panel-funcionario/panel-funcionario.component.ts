import { Component, OnInit, ViewChild, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { PlanService } from '../../../core/services/plan.service';
import { PropuestasService } from '../../../core/services/propuestas.service';
import { NotificacionesService } from '../../../core/services/notificaciones.service';
import { PlantillaRapida, PlantillasService } from '../../../core/services/plantillas.service';
import { RedService, TipoLista } from '../../../core/services/red.service';
import { UI, abrirWhatsApp, claseEstado, mensajeAmigable, moneda, uno } from '../../../core/utils/helpers';
import { esPlanPagoId, nombreDePlan, planVigente } from '../../../core/utils/planes';
import { codigoCorte, compartirComprobante, copiarTexto } from '../../../core/utils/codigos';
import {
  claveMesDeFecha, extraerMesesDisponibles, fechaCorta, serieMensual, ultimoMes, variacion,
} from '../../../core/utils/series';
import {
  AnunciosAutoeliminacionService, EstadoOperativoAnuncio, resumenEstadoOperativoAnuncio,
} from '../../../core/services/anuncios-autoeliminacion.service';
import { IconComponent } from '../../../shared/components/icon.component';
import { AvatarComponent } from '../../../shared/components/avatar.component';
import { AnuncioCuentaRegresivaComponent } from '../../../shared/components/anuncio-cuenta-regresiva.component';
import { TabItem, TabsComponent } from '../../../shared/components/tabs.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';
import {
  AccionRapida, DesgloseContraparte, ItemActividad, PanelInicioComponent, TileResumen,
} from '../../../shared/components/panel-inicio.component';
import {
  FuenteTrabajo, guardarPreferenciaFuenteServidor, leerPreferenciaFuenteLocal,
} from '../../../core/utils/preferencia-trabajo';
import { RedPersonasComponent } from '../../../shared/components/red-personas.component';
import { ListaPersonasComponent } from '../../../shared/components/lista-personas.component';

import { ControlValesComponent } from '../../../shared/control-vales.component';
import { CortesManualesComponent } from '../../perfil/mis-ingresos/mis-ingresos.component';
import { InformeCuentasComponent } from '../../../shared/boton-informe-cuentas.component';
import { BandejaPropuestasComponent } from '../../../shared/components/bandeja-propuestas/bandeja-propuestas.component';
import { OnboardingChecklistComponent, PasoOnboarding } from '../../../shared/components/onboarding-checklist.component';
import { ChipsPlantillasComponent } from '../../../shared/components/chips-plantillas/chips-plantillas.component';

type Seccion =
  | 'inicio' | 'propuestas' | 'trabajos' | 'contactos' | 'anuncios'
  | 'finanzas' | 'cortes' | 'insignias' | 'resenas';

export interface Insignia {
  id: string; nombre: string; descripcion: string; icono: string; desbloqueada: boolean;
}

export interface SuscripcionActiva {
  plan_id: string | null;
  expira_el: string | null;
  estado: string | null;
}

const NIVELES = [
  { desde: 0,    nombre: 'Operario Bronce' },
  { desde: 300,  nombre: 'Operario Plata' },
  { desde: 800,  nombre: 'Costurero Oro' },
  { desde: 1500, nombre: 'Especialista Diamante' },
  { desde: 3000, nombre: 'Maestro de Costura' },
];

@Component({
  selector: 'app-panel-funcionario',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    IconComponent,
    AvatarComponent,
    TabsComponent,
    ToastComponent,
    PanelInicioComponent,
    RedPersonasComponent,
    ListaPersonasComponent,
    CortesManualesComponent,
    ControlValesComponent,
    InformeCuentasComponent,
    AnuncioCuentaRegresivaComponent,
    BandejaPropuestasComponent,
    OnboardingChecklistComponent,
    ChipsPlantillasComponent,
  ],
  templateUrl: './panel-funcionario.component.html',
})
export class PanelFuncionarioComponent implements OnInit {
  readonly ui = UI;
  readonly claseEstado = claseEstado;
  readonly moneda = moneda;
  private _usuarioId = signal<string>('');
  get usuarioId(): string { return this._usuarioId(); }
  set usuarioId(v: string) { this._usuarioId.set(v); }

  // Dentro de PanelFuncionarioComponent (solo si no tienes esos signals aún):
  readonly cortesInforme = signal<any[]>([]);
  readonly externosInforme = signal<any[]>([]);
  totalCortesManuales = signal(0);
  cargando = signal(true);
  seccion = signal<Seccion>('inicio');
  aviso = signal<Aviso | null>(null);
  listaTipo = signal<TipoLista | null>(null);

  perfil = signal<any>(null);
  suscripcionActiva = signal<SuscripcionActiva | null>(null);
  conexionesTotal = signal(0);
  anuncioMenuId = signal<string | null>(null);
  @ViewChild('chipsAnuncio') chipsAnuncio?: ChipsPlantillasComponent;

  asignaciones = signal<any[]>([]);
  postulaciones = signal<any[]>([]);
  propuestasPendientes = signal(0);
  misPublicaciones = signal<any[]>([]);
  publicacionesConProceso = signal<Set<string> | null>(null);
  estadoOperativoAnuncios = signal<Map<string, EstadoOperativoAnuncio> | null>(null);
  empleadores = signal<any[]>([]);
  valesPersonales = signal<any[]>([]);
  evaluaciones = signal<any[]>([]);
  activeSource = signal<FuenteTrabajo>('postulacion');
  defaultSource = signal<FuenteTrabajo>('postulacion');
  salidaPendiente = signal<DesgloseContraparte | null>(null);
  salidaForm = { monto: 0, nota: '', comprobante: '' };
  guardandoSalida = signal(false);

  // --------------------------------------------------------------- derivados
  statsRed = computed(() => ({
    conexiones: this.conexionesTotal(),
  }));

  trabajosActivos = computed(() => this.asignaciones().filter(a => a.estado !== 'Cerrado'));
  trabajosCerrados = computed(() => this.asignaciones().filter(a => a.estado === 'Cerrado'));
  trabajosPorCobrar = computed(() => this.asignaciones().filter(a => a.estado === 'Terminado'));

  tabTrabajos = signal<'asignados' | 'completados' | 'por_cobrar'>('asignados');
  vistaTrabajos = signal<'cuadricula' | 'lista'>('cuadricula');
  trabajoSeleccionadoId = signal<string | null>(null);

  trabajosEnTab = computed(() => {
    switch (this.tabTrabajos()) {
      case 'completados': return this.trabajosCerrados();
      case 'por_cobrar':  return this.trabajosPorCobrar();
      default:            return this.trabajosActivos();
    }
  });

  trabajoSeleccionado = computed(() => {
    const id = this.trabajoSeleccionadoId();
    if (!id) return null;
    return this.asignaciones().find(a => a.id === id) ?? null;
  });

  resumenTrabajos = computed(() => {
    const todas = this.asignaciones();
    const terminadas = todas.filter(a => a.estado === 'Terminado' || a.estado === 'Cerrado').length;
    const piezas = this.trabajosActivos().reduce((t, a) => t + Number(a.cantidad_piezas || 0), 0);
    const monto = this.trabajosActivos().reduce((t, a) => t + Number(a.monto_total || 0), 0);
    return { terminadas, total: todas.length, piezas, monto };
  });

  seleccionarTrabajo(id: string) {
    this.trabajoSeleccionadoId.update(v => (v === id ? null : id));
  }

  ganado = computed(() =>
    this.trabajosCerrados().reduce((t, a) => t + Number(a.monto_neto ?? a.monto_total ?? 0), 0)
  );
  porCobrar = computed(() =>
    this.asignaciones()
      .filter(a => a.estado === 'Terminado')
      .reduce((t, a) => t + Number(a.monto_total || 0), 0)
  );

  valesCobradosTotal = computed(() =>
    this.valesPersonales()
      .filter(v => ['Pendiente', 'Aprobado', 'Descontado'].includes(v.estado))
      .reduce((t, v) => t + Number(v.monto || 0), 0)
  );

  desgloseContrapartes = computed<DesgloseContraparte[]>(() => {
    const mapa = new Map<string, DesgloseContraparte>();
    for (const emp of this.empleadores()) {
      const eid = emp.empleador_id || emp.empleador?.id;
      if (!eid) continue;
      mapa.set(eid, {
        id: eid,
        nombre: emp.empleador?.nombre_completo || 'Oficina / Taller',
        estadoVinculo: emp.estado_vinculo || (emp.estado === 'Activo' ? 'activo' : 'liquidado'),
        monto: 0,
        puedeLiquidarSalida: emp.estado_vinculo === 'cerrado_con_saldo',
      });
    }
    for (const a of this.asignaciones()) {
      if (a.estado === 'Cancelado' || a.estado_pago === 'pagado') continue;
      const eid = a.empleador_id || a.empleador?.id;
      if (!eid) continue;
      const emp = this.empleadores().find(e => (e.empleador_id || e.empleador?.id) === eid);
      const ultimoPagoMs = emp?.ultimo_pago_at ? new Date(emp.ultimo_pago_at).getTime() : 0;
      const fechaAsigMs = a.fecha_inicio ? new Date(a.fecha_inicio).getTime() : 0;
      if (ultimoPagoMs > 0 && fechaAsigMs > 0 && fechaAsigMs <= ultimoPagoMs && a.estado === 'Cerrado') continue;
      const saldo = Math.max(0, Number(a.monto_neto ?? a.monto_total ?? 0) - Number(a.monto_pagado || 0));
      const prev = mapa.get(eid) ?? {
        id: eid,
        nombre: a.empleador?.nombre_completo || 'Oficina / Taller',
        estadoVinculo: (emp?.estado_vinculo || 'activo') as 'activo' | 'cerrado_con_saldo' | 'liquidado',
        monto: 0,
        puedeLiquidarSalida: emp?.estado_vinculo === 'cerrado_con_saldo',
      };
      prev.monto = +(prev.monto + saldo).toFixed(2);
      if (prev.monto > 0 && prev.estadoVinculo === 'cerrado_con_saldo') prev.puedeLiquidarSalida = true;
      mapa.set(eid, prev);
    }
    return Array.from(mapa.values()).sort((a, b) => b.monto - a.monto);
  });

  acumuladoDesdeUltimoPago = computed(() =>
    this.desgloseContrapartes().reduce((t, c) => t + c.monto, 0)
  );

  postulacionesPendientes = computed(() => this.postulaciones().filter(p => p.estado === 'Pendiente').length);

  planIdEfectivo = computed(() => {
    const sub = this.suscripcionActiva();
    const p = this.perfil();
    const planSub = (sub?.plan_id ?? '').toLowerCase().trim();
    if (sub && esPlanPagoId(planSub) && (!sub.expira_el || new Date(sub.expira_el).getTime() > Date.now())) {
      return planSub;
    }
    return planVigente(p?.plan ?? p?.plan_id, p?.plan_vigente_hasta) ?? 'free';
  });

  esPlanPro = computed(() => esPlanPagoId(this.planIdEfectivo()) || this.plan.registroManual());

  nombrePlanActual = computed(() => {
    const id = this.planIdEfectivo();
    return id === 'free' ? 'Plan Gratis' : nombreDePlan(id);
  });

  resumenPlan = computed(() => ({
    nombre: this.nombrePlanActual(),
    pago: this.esPlanPro(),
    vence: this.suscripcionActiva()?.expira_el ?? null,
  }));

  pasosOnboarding = computed<PasoOnboarding[]>(() => {
    const p = this.perfil();
    return [
      {
        id: 'perfil',
        titulo: 'Completa tus máquinas y zona en tu perfil',
        completo: Boolean(p?.zona_ubicacion?.trim() && p?.maquinas?.length),
        ruta: ['/editar-perfil'],
      },
      {
        id: 'anuncio',
        titulo: 'Publica tu disponibilidad para recibir ofertas',
        completo: this.misPublicaciones().length > 0,
        ruta: ['/crear-publicacion'],
      },
      {
        id: 'oportunidades',
        titulo: 'Postula a vacantes o revisa turnos en el Feed',
        completo: this.empleadores().length > 0 || this.asignaciones().length > 0 || this.postulaciones().length > 0,
        ruta: ['/feed'],
      },
    ];
  });

  // ---- datos para la pantalla de inicio (estilo dashboard)
  serieGanado = computed(() =>
    serieMensual(this.trabajosCerrados(), a => a.fecha_cierre, a => Number(a.monto_neto ?? a.monto_total ?? 0))
  );
  variacionGanado = computed(() => variacion(this.serieGanado()));

  tiles = computed<TileResumen[]>(() => [
    { etq: 'Cobrado este mes', valor: moneda(ultimoMes(this.serieGanado())), icono: 'coin', delta: this.variacionGanado() },
    { etq: 'Por cobrar', valor: moneda(this.porCobrar()), icono: 'clock', evento: 'trabajos' },
    { etq: 'Trabajos activos', valor: String(this.trabajosActivos().length), icono: 'layers', evento: 'trabajos' },
    { etq: 'Valoración', valor: String(this.perfil()?.promedio_estrellas || '0.0'), icono: 'star', evento: 'resenas',
      nota: this.evaluaciones().length + ' reseñas' },
  ]);

  acciones = computed<AccionRapida[]>(() => [
    { icono: 'megaphone', txt: 'Publicarme', ruta: ['/crear-publicacion'], destacada: true },
    { icono: 'inbox', txt: 'Propuestas', evento: 'propuestas', badge: this.notifs.porSeccion('propuestas') || undefined },
    { icono: 'layers', txt: 'Trabajos', evento: 'trabajos', badge: this.notifs.porSeccion('trabajos') || undefined },
    {
      icono: 'users',
      txt: 'Contactos',
      evento: 'contactos',
      badge: (this.notifs.porSeccion('contactos') + this.notifs.porSeccion('red') + this.notifs.porSeccion('equipo')) || undefined,
    },
  ]);

  actividad = computed<ItemActividad[]>(() =>
    [...this.trabajosCerrados()]
      .sort((a, b) => new Date(b.fecha_cierre ?? 0).getTime() - new Date(a.fecha_cierre ?? 0).getTime())
      .slice(0, 5)
      .map(a => ({
        icono: 'check',
        titulo: a.descripcion_corte || 'Trabajo liquidado',
        sub: `${a.empleador?.nombre_completo ?? ''} · ${fechaCorta(a.fecha_cierre)}`,
        monto: moneda(a.monto_neto ?? a.monto_total),
        tono: 'pos' as const,
      }))
  );

  gamificacion = computed(() => {
    const p = this.perfil();
    const cerrados = this.trabajosCerrados();
    const sinDefectos = cerrados.filter(a => !(a.piezas_defectuosas > 0)).length;

    const xp =
      this.evaluaciones().length * 150 +
      cerrados.length * 100 +
      sinDefectos * 50 +
      this.empleadores().length * 200 +
      (p?.verificado ? 300 : 0);

    let idx = NIVELES.length - 1;
    for (let i = 0; i < NIVELES.length; i++) {
      if (xp < (NIVELES[i + 1]?.desde ?? Infinity)) {
        idx = i;
        break;
      }
    }
    const actual = NIVELES[idx];
    const sig = NIVELES[idx + 1];
    const pct = sig
      ? Math.min(100, Math.floor(((xp - actual.desde) / (sig.desde - actual.desde)) * 100))
      : 100;

    return {
      xp,
      nivel: idx + 1,
      nombre: actual.nombre,
      pct,
      faltan: sig ? sig.desde - xp : 0,
      siguiente: sig?.nombre ?? null,
      sinDefectos,
    };
  });

  insignias = computed<Insignia[]>(() => {
    const p = this.perfil();
    const g = this.gamificacion();
    return [
      {
        id: 'verificado',
        nombre: 'Identidad verificada',
        icono: 'verified',
        descripcion: 'Tus datos fueron confirmados por CosturaPronta.',
        desbloqueada: !!p?.verificado,
      },
      {
        id: 'cinco',
        nombre: 'Calidad cinco estrellas',
        icono: 'star',
        descripcion: 'Promedio de 4.8 o más con al menos una reseña.',
        desbloqueada: Number(p?.promedio_estrellas) >= 4.8 && this.evaluaciones().length > 0,
      },
      {
        id: 'multi',
        nombre: 'Multi-máquina',
        icono: 'cog',
        descripcion: 'Dominas tres o más máquinas industriales.',
        desbloqueada: (p?.maquinas_maneja ?? []).length >= 3,
      },
      {
        id: 'primero',
        nombre: 'Primer trabajo',
        icono: 'briefcase',
        descripcion: 'Completaste tu primer corte en la plataforma.',
        desbloqueada: this.trabajosCerrados().length > 0,
      },
      {
        id: 'cero',
        nombre: 'Cero defectos',
        icono: 'check',
        descripcion: 'Cinco cortes liquidados sin piezas defectuosas.',
        desbloqueada: g.sinDefectos >= 5,
      },
      {
        id: 'equipo',
        nombre: 'En equipo',
        icono: 'users',
        descripcion: 'Eres parte del equipo de un taller o tienda.',
        desbloqueada: this.empleadores().length > 0,
      },
    ];
  });

  private badgeTab(id: Seccion, baseCount?: number): { n?: number; alerta?: boolean } {
    const sinLeer = id === 'contactos'
      ? this.notifs.porSeccion('contactos') + this.notifs.porSeccion('red') + this.notifs.porSeccion('equipo')
      : this.notifs.porSeccion(id);
    if (sinLeer > 0) return { n: sinLeer, alerta: true };
    if (baseCount && baseCount > 0) return { n: baseCount, alerta: false };
    return {};
  }

  tabs = computed<TabItem[]>(() => [
    { id: 'inicio',         txt: 'Inicio',           icono: 'user' },
    { id: 'propuestas',     txt: 'Propuestas',       icono: 'inbox',     ...this.badgeTab('propuestas', this.propuestasPendientes()) },
    { id: 'trabajos',       txt: 'Mis trabajos',     icono: 'layers',    ...this.badgeTab('trabajos', this.trabajosActivos().length) },
    { id: 'contactos',      txt: 'Contactos',        icono: 'users',     ...this.badgeTab('contactos') },
    { id: 'anuncios',       txt: 'Anuncios',         icono: 'megaphone', n: this.misPublicaciones().length },
    { id: 'finanzas',       txt: 'Vales y cuentas',  icono: 'wallet' },
    { id: 'cortes',         txt: 'Cortes manuales',  icono: 'scissors',  ...this.badgeTab('cortes') },
    { id: 'insignias',      txt: 'Insignias',        icono: 'verified' },
    { id: 'resenas',        txt: 'Reseñas',          icono: 'star',      n: this.evaluaciones().length },
  ]);

  constructor(
    private supabaseService: SupabaseService,
    private red: RedService,
    private router: Router,
    private route: ActivatedRoute,
    readonly plan: PlanService,
    private estadoAnuncios: AnunciosAutoeliminacionService,
    private propuestasService: PropuestasService,
    readonly notifs: NotificacionesService,
    readonly plantillas: PlantillasService,
  ) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  async ngOnInit() {
    const { data: { session } } = await this.db.auth.getSession();
    if (!session?.user) {
      this.router.navigate(['/login']);
      return;
    }
    this.usuarioId = session.user.id;
    const secInicial = this.route.snapshot.queryParamMap.get('seccion');
    if (secInicial) this.irA(secInicial);
    this.route.queryParamMap.subscribe(pm => {
      const s = pm.get('seccion');
      if (s) this.irA(s);
    });
    await Promise.all([this.cargar(), this.plan.cargar(), this.notifs.cargar(this.usuarioId)]);
  }

  mesHistorial = signal<string>('todos');
  mesesHistorial = computed(() =>
    extraerMesesDisponibles(
      this.trabajosCerrados(),
      a => a.fecha_cierre || a.fecha_terminado || a.fecha_inicio,
    ),
  );
  trabajosCerradosFiltrados = computed(() => {
    const mes = this.mesHistorial();
    const base = this.trabajosCerrados();
    return mes === 'todos'
      ? base
      : base.filter(a => claveMesDeFecha(a.fecha_cierre || a.fecha_terminado || a.fecha_inicio) === mes);
  });
  resumenHistorialMes = computed(() =>
    this.trabajosCerradosFiltrados().reduce(
      (acc, a) => ({
        cantidad: acc.cantidad + 1,
        piezas: acc.piezas + (Number(a.cantidad_piezas) || 0),
        monto: acc.monto + (Number(a.monto_neto ?? a.monto_total) || 0),
      }),
      { cantidad: 0, piezas: 0, monto: 0 },
    ),
  );

  codigoCorteDe(a: any): string {
    return codigoCorte(a);
  }

  async copiarCodigo(codigo: string, ev?: Event) {
    ev?.stopPropagation();
    const ok = await copiarTexto(codigo);
    this.notificar(ok ? `Código ${codigo} copiado.` : `No se pudo copiar ${codigo}.`, ok ? 'ok' : 'error');
  }

  async enviarComprobante(item: any, ev?: Event) {
    ev?.stopPropagation();
    const res = await compartirComprobante({
      codigo: this.codigoCorteDe(item),
      titulo: item?.descripcion_corte || 'Trabajo liquidado',
      piezas: Number(item?.cantidad_piezas ?? 0),
      bruto: Number(item?.monto_total ?? item?.monto_neto ?? 0),
      descuento: Number(item?.monto_descuento ?? 0),
      neto: Number(item?.monto_neto ?? item?.monto_total ?? 0),
      contraparte: item?.empleador?.nombre_completo,
      fecha: item?.fecha_cierre || item?.fecha_terminado || item?.fecha_inicio,
      motivoDescuento: item?.motivo_descuento ?? null,
    });
    if (res === 'copiado') this.notificar('Comprobante copiado para compartir por WhatsApp.');
    else if (res === 'error') this.notificar('No se pudo compartir el comprobante.', 'error');
  }

  irA(s: string) {
    const destino = (
      s === 'postulaciones'
        ? 'propuestas'
        : s === 'red' || s === 'equipo'
          ? 'contactos'
          : s
    ) as Seccion;
    this.seccion.set(destino);
    this.anuncioMenuId.set(null);
    void this.notifs.marcarSeccionLeida(destino);
    if (destino === 'contactos') {
      void this.notifs.marcarSeccionLeida('red');
      void this.notifs.marcarSeccionLeida('equipo');
    }
  }

  async alAbrirLista(_tipo: TipoLista): Promise<void> {
    this.listaTipo.set('conexiones');
  }

  async alCerrarLista(): Promise<void> {
    this.listaTipo.set(null);
  }

  private async cargarSuscripcionActiva(perfilId: string): Promise<SuscripcionActiva | null> {
    const { data, error } = await this.db
      .from('suscripciones')
      .select('plan_id, expira_el, estado')
      .eq('perfil_id', perfilId)
      .eq('estado', 'Activa')
      .or(`expira_el.is.null,expira_el.gt.${new Date().toISOString()}`)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('Error cargando suscripción activa:', error);
      return null;
    }
    return data ?? null;
  }

  async cargar() {
    this.cargando.set(true);
    this.publicacionesConProceso.set(null);
    this.estadoOperativoAnuncios.set(null);
    const id = this.usuarioId;
    try {
      const [perf, subActiva, asig, post, pubs, emp, valesRes, evals, nConexiones, nPropuestas] = await Promise.all([
        this.db.from('perfiles_publicos').select('*').eq('id', id).single(),
        this.cargarSuscripcionActiva(id),
        this.db
          .from('asignaciones_funcionarios')
          .select('*, empleador:empleador_id (id, nombre_completo, telefono, zona_ubicacion, rol, verificado, avatar_svg_id, avatar_icono, avatar_color, avatar_marco)')
          .eq('funcionario_id', id)
          .order('fecha_inicio', { ascending: false })
          .limit(200),
        this.db
          .from('postulaciones_lotes')
          .select(`id, estado, created_at,
            publicacion:publicacion_id (id, titulo, tipo_publicacion,
              creador:creador_id (id, nombre_completo, zona_ubicacion, telefono, verificado, avatar_svg_id, avatar_icono, avatar_color, avatar_marco))`)
          .eq('taller_id', id)
          .order('created_at', { ascending: false }),
        this.db
          .from('publicaciones')
          .select('*')
          .eq('creador_id', id)
          .order('created_at', { ascending: false }),
        this.db
          .from('empleados')
          .select('id, empleador_id, estado, estado_vinculo, ultimo_pago_at, fecha_ingreso, empleador:empleador_id (id, nombre_completo, telefono, zona_ubicacion, rol, verificado, avatar_svg_id, avatar_icono, avatar_color, avatar_marco)')
          .eq('funcionario_id', id),
        this.db
          .from('vales_adelantos')
          .select('id, empleador_id, monto, estado, fecha')
          .eq('funcionario_id', id),
        this.db
          .from('evaluaciones')
          .select('id, estrellas, comentario, created_at, evaluador:evaluador_id (nombre_completo)')
          .eq('evaluado_id', id)
          .order('created_at', { ascending: false }),
        this.red.contarConexiones(id).catch(() => 0),
        this.propuestasService.contarPendientesRecibidas(id).catch(() => 0),
      ]);
      [perf, asig, post, pubs, emp, evals].forEach(
        r => r.error && console.error('Error cargando dato del panel de operario:', r.error)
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
      this.suscripcionActiva.set(subActiva);
      this.conexionesTotal.set(nConexiones);
      this.propuestasPendientes.set(nPropuestas);
      this.asignaciones.set((asig.data ?? []).map((a: any) => ({ ...a, empleador: uno(a.empleador) })));
      const publicaciones = pubs.data ?? [];
      this.misPublicaciones.set(publicaciones);
      this.empleadores.set((emp.data ?? []).map((e: any) => ({ ...e, empleador: uno(e.empleador) })));
      if (valesRes.error) {
        console.error('[PanelFuncionario.cargar.vales]', {
          code: valesRes.error.code,
          message: valesRes.error.message,
          details: valesRes.error.details,
        });
      } else {
        this.valesPersonales.set(valesRes.data ?? []);
      }
      this.evaluaciones.set((evals.data ?? []).map((e: any) => ({ ...e, evaluador: uno(e.evaluador) })));
      this.cargando.set(false);

      void Promise.all([
        this.plan.cargar().catch(() => null),
        this.estadoAnuncios.obtenerEstadoOperativo(publicaciones.map((p: any) => p.id)).then(estadosAnuncios => {
          this.estadoOperativoAnuncios.set(estadosAnuncios);
          this.publicacionesConProceso.set(
            estadosAnuncios
              ? new Set(Array.from(estadosAnuncios.entries()).filter(([, est]) => est.protegido).map(([pid]) => pid))
              : null,
          );
        }).catch(() => null),
      ]);
      this.postulaciones.set(
        (post.data ?? [])
          .map((p: any) => {
            const pub = uno(p.publicacion) as any;
            return { ...p, publicacion: pub ? { ...pub, creador: uno(pub.creador) } : null };
          })
          .filter((p: any) => p.publicacion?.tipo_publicacion === 'busco_funcionario')
      );
    } catch (e) {
      console.error('Error cargando panel de operario:', e);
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

  async cambiarEstadoLaboral() {
    const p = this.perfil();
    if (!p) return;
    const nuevo = p.estado_laboral === 'Disponible' ? 'Ocupado' : 'Disponible';
    const { error } = await this.db
      .from('perfiles')
      .update({ estado_laboral: nuevo })
      .eq('id', this.usuarioId);

    if (error) {
      console.error('Error cambiando estado laboral:', error);
      return this.notificar(
        mensajeAmigable(error, 'No pudimos actualizar tu disponibilidad. Intenta de nuevo.'),
        'error'
      );
    }

    this.perfil.set({ ...p, estado_laboral: nuevo });
    this.notificar(
      nuevo === 'Disponible'
        ? 'Ahora figuras como disponible para nuevos trabajos.'
        : 'Tu estado cambió a ocupado.'
    );
  }

  async iniciar(a: any) {
    await this.actualizarAsignacion(
      a.id,
      { estado: 'En Confección' },
      'Trabajo iniciado. ¡Mucho éxito con la confección!',
      'No pudimos marcar el trabajo como iniciado. Intenta nuevamente.'
    );
    if (a.empleador_id) {
      void this.notifs.emitir({
        receptorId: a.empleador_id,
        ambito: 'produccion',
        seccion: a.lote_origen_id ? 'produccion' : 'equipo',
        entidadTipo: 'subcorte',
        entidadId: a.id,
        resumen: `${this.perfil()?.nombre_completo || 'El operario'} inició confección en "${a.descripcion_corte || 'su corte'}".`,
      });
    }
  }

  async terminar(a: any) {
    if (!confirm('¿Marcar este trabajo como terminado? Tu empleador lo revisará para liquidarlo.')) return;
    await this.actualizarAsignacion(
      a.id,
      { estado: 'Terminado', fecha_terminado: new Date().toISOString() },
      'Trabajo marcado como terminado. Queda pendiente de revisión y pago.',
      'No pudimos actualizar el estado del trabajo. Intenta nuevamente.'
    );
    if (a.empleador_id) {
      void this.notifs.emitir({
        receptorId: a.empleador_id,
        ambito: 'produccion',
        seccion: a.lote_origen_id ? 'produccion' : 'equipo',
        entidadTipo: 'subcorte',
        entidadId: a.id,
        resumen: `${this.perfil()?.nombre_completo || 'El operario'} terminó "${a.descripcion_corte || 'el corte'}" y espera liquidación.`,
      });
    }
  }

  async retirarPostulacion(p: any) {
    if (!confirm('¿Retirar esta postulación?')) return;
    const { error } = await this.db
      .from('postulaciones_lotes')
      .delete()
      .eq('id', p.id)
      .eq('estado', 'Pendiente');

    if (error) {
      console.error('Error retirando postulación:', error);
      return this.notificar(
        mensajeAmigable(error, 'No se pudo retirar la postulación porque ya tiene respuesta.'),
        'error'
      );
    }

    this.notificar('Postulación retirada.');
    await this.cargar();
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

  async alternarAnuncio(p: any) {
    const nuevoEstado = p.estado === 'Activo' ? 'Pausado' : 'Activo';
    if (nuevoEstado === 'Pausado') {
      const { data: vip } = await this.db.from('vip_imagenes').select('ruta').eq('publicacion_id', p.id).maybeSingle();
      if (vip?.ruta) await this.db.storage.from('vip-anuncios').remove([vip.ruta]);
      await this.db.from('vip_imagenes').delete().eq('publicacion_id', p.id);
    }
    const { error } = await this.db
      .from('publicaciones')
      .update(nuevoEstado === 'Pausado'
        ? { estado: nuevoEstado, es_vip: false, destacado: false, destacado_en: null }
        : { estado: nuevoEstado })
      .eq('id', p.id);

    if (error) {
      console.error('Error cambiando estado del anuncio:', error);
      return this.notificar(
        mensajeAmigable(error, 'No pudimos cambiar el estado del anuncio.'),
        'error'
      );
    }

    this.misPublicaciones.update(list =>
      list.map(item => (item.id === p.id
        ? (nuevoEstado === 'Pausado'
          ? { ...item, estado: nuevoEstado, es_vip: false, destacado: false, destacado_en: null }
          : { ...item, estado: nuevoEstado })
        : item))
    );
    this.notificar(nuevoEstado === 'Activo' ? 'Anuncio activado.' : 'Anuncio pausado.');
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
      console.error('Error eliminando anuncio:', error);
      return this.notificar(
        mensajeAmigable(
          error,
          'Este anuncio ya tiene postulaciones o registros vinculados, por lo que no se puede eliminar. Puedes pausarlo.'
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

  private async actualizarAsignacion(
    id: string,
    cambios: object,
    ok: string,
    msgError = 'No pudimos guardar el cambio. Intenta nuevamente.'
  ) {
    const { error } = await this.db
      .from('asignaciones_funcionarios')
      .update(cambios)
      .eq('id', id);

    if (error) {
      console.error('Error actualizando asignación:', error);
      return this.notificar(mensajeAmigable(error, msgError), 'error');
    }

    this.notificar(ok);
    await this.cargar();
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4000);
  }

  whatsapp(tel: string | null | undefined, nombre: string, concepto: string) {
    if (!abrirWhatsApp(tel, nombre, concepto)) {
      this.notificar('Este usuario no tiene un número de WhatsApp disponible.', 'error');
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

  liquidadoMesAnterior = computed(() => {
    const clave = this.mesAnteriorClave();
    return this.trabajosCerrados().reduce((acc, a) => {
      const f = String(a.fecha_cierre ?? '');
      if (f.slice(0, 7) !== clave) return acc;
      return acc + Number(a.monto_neto ?? a.monto_total ?? 0);
    }, 0);
  });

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
          : 'Mis trabajos (postulación) quedó fijado como tu vista predeterminada.',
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
        console.error('[PanelFuncionario.confirmarLiquidarSalida]', {
          code: error.code,
          message: error.message,
          details: error.details,
        });
        throw error;
      }
      this.salidaPendiente.set(null);
      this.notificar('Abono / cierre de salida registrado con trazabilidad.');
      await this.cargar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo registrar el abono.'), 'error');
    } finally {
      this.guardandoSalida.set(false);
    }
  }

  kpiPrincipal = computed(() => ({
    etq: `Liquidado (${this.mesAnteriorEtiqueta()})`,
    valor: moneda(this.liquidadoMesAnterior()),
    sub: 'Solo trabajos cerrados el mes anterior',
  }));
}