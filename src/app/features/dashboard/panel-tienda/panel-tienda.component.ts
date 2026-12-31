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
import { UI, abrirWhatsApp, claseEstado, mensajeAmigable, moneda, uno } from '../../../core/utils/helpers';
import { esPlanPagoId, nombreDePlan, planVigente } from '../../../core/utils/planes';
import { codigoCorte, codigoLote, compartirComprobante, copiarTexto } from '../../../core/utils/codigos';
import {
  claveMesDeFecha, extraerMesesDisponibles, fechaCorta, serieMensual, ultimoMes, variacion,
} from '../../../core/utils/series';
import { IconComponent } from '../../../shared/components/icon.component';
import { AvatarComponent } from '../../../shared/components/avatar.component';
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
import { InformeCuentasComponent } from '../../../shared/boton-informe-cuentas.component';
import { BandejaPropuestasComponent } from '../../../shared/components/bandeja-propuestas/bandeja-propuestas.component';
import { OnboardingChecklistComponent, PasoOnboarding } from '../../../shared/components/onboarding-checklist.component';
import { ChipsPlantillasComponent } from '../../../shared/components/chips-plantillas/chips-plantillas.component';
import { ModalConfirmacionComponent } from '../../../shared/components/modal-confirmacion/modal-confirmacion';
import { CortesManualesComponent } from '../../perfil/mis-ingresos/mis-ingresos.component';

type Seccion = 'inicio' | 'propuestas' | 'produccion' | 'equipo' | 'anuncios' | 'finanzas' | 'historial';

export interface SuscripcionActiva {
  plan_id: string | null;
  expira_el: string | null;
  estado: string | null;
}

const PERFIL_MIN = 'id, nombre_completo, rol, telefono, zona_ubicacion, verificado, promedio_estrellas, es_aspirante, especialidad_principal, avatar_svg_id, avatar_icono, avatar_color, avatar_marco';

@Component({
  selector: 'app-panel-tienda',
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
    InformeCuentasComponent,
    AnuncioCuentaRegresivaComponent,
    BandejaPropuestasComponent,
    OnboardingChecklistComponent,
    ChipsPlantillasComponent,
    ModalConfirmacionComponent,
    CortesManualesComponent,
  ],
  templateUrl: './panel-tienda.component.html',
})
export class PanelTiendaComponent implements OnInit {
  readonly ui = UI;
  readonly claseEstado = claseEstado;
  readonly moneda = moneda;
  private _usuarioId = signal<string>('');
  get usuarioId(): string { return this._usuarioId(); }
  set usuarioId(v: string) { this._usuarioId.set(v); }
  readonly cortesInforme = signal<any[]>([]);
  readonly externosInforme = signal<any[]>([]);
  cargando = signal(true);
  seccion = signal<Seccion>('inicio');
  aviso = signal<Aviso | null>(null);
  formAbierto = signal(false);
  listaTipo = signal<TipoLista | null>(null);

  perfil = signal<any>(null);
  suscripcionActiva = signal<SuscripcionActiva | null>(null);
  conexionesTotal = signal(0);
  anuncioMenuId = signal<string | null>(null);
  equipoMenuId = signal<string | null>(null);
  @ViewChild('chipsAnuncio') chipsAnuncio?: ChipsPlantillasComponent;
  lotes = signal<any[]>([]);
  propuestasPendientes = signal(0);
  vinculosPendientes = signal(0);
  asignaciones = signal<any[]>([]);
  equipo = signal<any[]>([]);
  misPublicaciones = signal<any[]>([]);
  publicacionesConProceso = signal<Set<string> | null>(null);
  estadoOperativoAnuncios = signal<Map<string, EstadoOperativoAnuncio> | null>(null);
  historial = signal<any[]>([]);

  nuevo = { funcionario_id: '', descripcion_corte: '', cantidad_piezas: 0, pago_por_pieza: 0 };
  private borradores: Record<string, { piezas: number; motivo: string }> = {};

  // ----------------------------------------------------------------- derivados
  statsRed = computed(() => ({
    conexiones: this.conexionesTotal(),
  }));

  /** Lotes en marcha, vengan de un anuncio mío (busco_oficina) o de una propuesta mía a un taller libre (busco_corte). */
  produccion = computed(() =>
    this.lotes().filter(
      l =>
        ['Aceptado', 'En Proceso', 'Terminado'].includes(l.estado) &&
        ['busco_oficina', 'busco_corte'].includes(l.tipo)
    )
  );

  tabPedidos = signal<'solicitados' | 'en_taller' | 'recibidos'>('solicitados');
  vistaPedidos = signal<'cuadricula' | 'lista'>('cuadricula');
  loteSeleccionadoId = signal<string | null>(null);
  activeSource = signal<FuenteTrabajo>('postulacion');
  defaultSource = signal<FuenteTrabajo>('postulacion');
  totalCortesManuales = signal(0);

  pedidosEnTaller = computed(() =>
    this.produccion().filter(l => l.estado === 'Aceptado' || l.estado === 'En Proceso')
  );
  pedidosRecibidos = computed(() =>
    this.lotes().filter(
      l => ['Terminado', 'Completado'].includes(l.estado) && ['busco_oficina', 'busco_corte'].includes(l.tipo)
    )
  );
  pedidosEnTab = computed(() => {
    switch (this.tabPedidos()) {
      case 'en_taller': return this.pedidosEnTaller();
      case 'recibidos': return this.pedidosRecibidos();
      default:          return this.produccion();
    }
  });
  loteSeleccionado = computed(() => {
    const id = this.loteSeleccionadoId();
    if (!id) return null;
    return this.lotes().find(l => l.id === id) ?? null;
  });
  resumenPedidos = computed(() => {
    const lista = this.produccion();
    const piezas = lista.reduce((t, l) => t + Number(l.cantidad_piezas || 0), 0);
    const monto = lista.reduce((t, l) => t + Number(l.cantidad_piezas || 0) * Number(l.pago_por_pieza || 0), 0);
    return { lotes: lista.length, piezas, monto };
  });

  saldoPorLiquidarTienda = computed(() =>
    this.historial()
      .filter(h => h.estado_pago !== 'pagado')
      .reduce((t, h) => t + Math.max(0, Number(h.monto_neto ?? h.monto_total ?? 0) - Number(h.monto_pagado || 0)), 0)
  );

  totalPorPagarOficinas = computed(() => {
    const enCurso = this.resumenPedidos().monto;
    const saldoHist = this.saldoPorLiquidarTienda();
    const equipoPend = this.asignaciones()
      .filter(a => a.estado !== 'Cancelado' && a.estado_pago !== 'pagado')
      .reduce((t, a) => t + Math.max(0, Number(a.monto_neto ?? a.monto_total ?? 0) - Number(a.monto_pagado || 0)), 0);
    return +(enCurso + saldoHist + equipoPend).toFixed(2);
  });

  desgloseContrapartes = computed<DesgloseContraparte[]>(() => {
    const mapa = new Map<string, DesgloseContraparte>();
    for (const l of this.produccion()) {
      const cid = l.contraparte?.id || l.taller_id;
      if (!cid) continue;
      const monto = Number(l.cantidad_piezas || 0) * Number(l.pago_por_pieza || 0);
      const prev = mapa.get(cid) ?? {
        id: cid,
        nombre: l.contraparte?.nombre_completo || 'Oficina / Taller',
        subtitulo: 'Lote en curso',
        estadoVinculo: 'activo' as const,
        monto: 0,
      };
      prev.monto = +(prev.monto + monto).toFixed(2);
      mapa.set(cid, prev);
    }
    for (const h of this.historial()) {
      if (h.estado_pago === 'pagado') continue;
      const oid = h.oficina_id || h.oficina?.id;
      if (!oid) continue;
      const saldo = Math.max(0, Number(h.monto_neto ?? h.monto_total ?? 0) - Number(h.monto_pagado || 0));
      if (!(saldo > 0)) continue;
      const prev = mapa.get(oid) ?? {
        id: oid,
        nombre: h.oficina?.nombre_completo || 'Oficina / Taller',
        subtitulo: 'Saldo pendiente por liquidar',
        estadoVinculo: 'activo' as const,
        monto: 0,
      };
      prev.monto = +(prev.monto + saldo).toFixed(2);
      mapa.set(oid, prev);
    }
    return Array.from(mapa.values()).sort((a, b) => b.monto - a.monto);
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
          : 'Pedidos & Lotes quedó fijado como tu vista predeterminada.',
      );
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar tu preferencia.'), 'error');
    }
  }

  seleccionarPedido(id: string) {
    this.loteSeleccionadoId.update(v => (v === id ? null : id));
  }

  /** Oficinas que se postularon a mis lotes. */
  solicitudesLotes = computed(() =>
    this.lotes().filter(
      l => l.estado === 'Pendiente' && !l.soyEmisor && l.tipo === 'busco_oficina'
    )
  );

  candidatos = computed(() =>
    this.lotes().filter(
      l => l.estado === 'Pendiente' && !l.soyEmisor && l.tipo === 'busco_funcionario'
    )
  );

  /** Propuestas que yo envié a talleres libres y siguen sin respuesta. */
  propuestasEnviadas = computed(() =>
    this.lotes().filter(
      l => l.estado === 'Pendiente' && l.soyEmisor && l.tipo === 'busco_corte'
    )
  );

  pendientes = computed(() => this.solicitudesLotes().length + this.candidatos().length);
  propuestasInboxBadge = computed(() =>
    this.propuestasPendientes() + this.pendientes() + this.vinculosPendientes()
  );
  equipoActivo = computed(() => this.equipo().filter(e => e.estado === 'Activo'));
  cortesActivos = computed(() => this.asignaciones().filter(a => !a.lote_origen_id && a.estado !== 'Cerrado'));
  cortesCerrados = computed(() => this.asignaciones().filter(a => !a.lote_origen_id && a.estado === 'Cerrado'));

  pasosOnboarding = computed<PasoOnboarding[]>(() => {
    const p = this.perfil();
    return [
      {
        id: 'perfil',
        titulo: 'Completa zona y WhatsApp de tu tienda',
        completo: Boolean(p?.zona_ubicacion?.trim() && p?.telefono?.trim()),
        ruta: ['/editar-perfil'],
      },
      {
        id: 'lote',
        titulo: 'Publica tu primer lote o vacante',
        completo: this.misPublicaciones().length > 0 || this.lotes().length > 0,
        ruta: ['/crear-publicacion'],
      },
      {
        id: 'red',
        titulo: 'Conecta un taller o suma operarios al equipo',
        completo: this.equipoActivo().length > 0 || this.conexionesTotal() > 0 || this.produccion().length > 0,
        seccion: 'equipo',
      },
    ];
  });

  /** Identificador efectivo del plan priorizando suscripción activa vigente sobre el perfil. */
  planIdEfectivo = computed(() => {
    const sub = this.suscripcionActiva();
    const p = this.perfil();
    const planSub = (sub?.plan_id ?? '').toLowerCase().trim();
    if (sub && esPlanPagoId(planSub) && (!sub.expira_el || new Date(sub.expira_el).getTime() > Date.now())) {
      return planSub;
    }
    return planVigente(p?.plan ?? p?.plan_id, p?.plan_vigente_hasta) ?? 'free';
  });

  esPlanPago = computed(() => esPlanPagoId(this.planIdEfectivo()));

  nombrePlanActual = computed(() => {
    const id = this.planIdEfectivo();
    return id === 'free' ? 'Plan Gratis' : nombreDePlan(id);
  });

  resumenPlan = computed(() => ({
    nombre: this.nombrePlanActual(),
    pago: this.esPlanPago(),
    vence: this.suscripcionActiva()?.expira_el ?? null,
  }));

  // ---- datos para la pantalla de inicio
  totalInvertido = computed(() =>
    this.historial().reduce((t, h) => t + Number(h.monto_total || 0), 0)
  );
  serieGasto = computed(() =>
    serieMensual(this.historial(), h => h.fecha_cierre, h => Number(h.monto_total || 0))
  );
  variacionGasto = computed(() => variacion(this.serieGasto()));

  tiles = computed<TileResumen[]>(() => [
    { etq: 'Invertido este mes', valor: moneda(ultimoMes(this.serieGasto())), icono: 'coin', delta: this.variacionGasto() },
    { etq: 'En producción', valor: String(this.produccion().length), icono: 'layers', evento: 'produccion' },
    { etq: 'Propuestas', valor: String(this.propuestasInboxBadge()), icono: 'briefcase', evento: 'propuestas' },
    { etq: 'Equipo activo', valor: String(this.equipoActivo().length), icono: 'users', evento: 'equipo' },
  ]);

  acciones = computed<AccionRapida[]>(() => [
    { icono: 'plus', txt: 'Publicar', ruta: ['/crear-publicacion'], destacada: true },
    { icono: 'briefcase', txt: 'Propuestas', evento: 'propuestas', badge: this.notifs.porSeccion('propuestas') || undefined },
    { icono: 'layers', txt: 'Producción', evento: 'produccion', badge: this.notifs.porSeccion('produccion') || undefined },
    { icono: 'users', txt: 'Equipo', evento: 'equipo', badge: (this.notifs.porSeccion('equipo') + this.notifs.porSeccion('red')) || undefined },
  ]);

  actividad = computed<ItemActividad[]>(() =>
    this.historial().slice(0, 5).map(h => ({
      icono: 'check',
      titulo: h.descripcion_corte || 'Lote recibido',
      sub: `${h.oficina?.nombre_completo ?? ''} · ${fechaCorta(h.fecha_cierre)}`,
      monto: moneda(h.monto_total),
      tono: 'neutro' as const,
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
    { id: 'inicio',      txt: 'Inicio',      icono: 'user' },
    { id: 'propuestas',  txt: 'Propuestas',  icono: 'briefcase', ...this.badgeTab('propuestas', this.propuestasInboxBadge()) },
    { id: 'produccion',  txt: 'Producción',  icono: 'layers',    ...this.badgeTab('produccion', this.produccion().length) },
    { id: 'equipo',      txt: 'Equipo',      icono: 'users',     ...this.badgeTab('equipo', this.equipoActivo().length) },
    { id: 'anuncios',    txt: 'Anuncios',    icono: 'megaphone', n: this.misPublicaciones().length },
    { id: 'finanzas',    txt: 'Finanzas',    icono: 'coin' },
    { id: 'historial',   txt: 'Historial',   icono: 'archive',   ...this.badgeTab('historial', this.historial().length + this.cortesCerrados().length) },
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
      [...this.historial(), ...this.cortesCerrados()],
      item => item.fecha_cierre || item.fecha_terminado || item.fecha_inicio,
    ),
  );
  historialFiltrado = computed(() => {
    const mes = this.mesHistorial();
    const base = this.historial();
    return mes === 'todos' ? base : base.filter(h => claveMesDeFecha(h.fecha_cierre) === mes);
  });
  cortesCerradosFiltrados = computed(() => {
    const mes = this.mesHistorial();
    const base = this.cortesCerrados();
    return mes === 'todos'
      ? base
      : base.filter(a => claveMesDeFecha(a.fecha_cierre || a.fecha_terminado || a.fecha_inicio) === mes);
  });
  resumenHistorialMes = computed(() => {
    const lotes = this.historialFiltrado();
    const cortes = this.cortesCerradosFiltrados();
    return {
      cantidad: lotes.length + cortes.length,
      piezas:
        lotes.reduce((t, h) => t + (Number(h.cantidad_piezas) || 0), 0) +
        cortes.reduce((t, a) => t + (Number(a.cantidad_piezas) || 0), 0),
      monto:
        lotes.reduce((t, h) => t + (Number(h.monto_total) || 0), 0) +
        cortes.reduce((t, a) => t + (Number(a.monto_neto ?? a.monto_total) || 0), 0),
    };
  });

  codigoLoteDe(l: any): string {
    return codigoLote(l);
  }

  codigoCorteDe(a: any): string {
    return codigoCorte(a);
  }

  async copiarCodigo(codigo: string, ev?: Event) {
    ev?.stopPropagation();
    const ok = await copiarTexto(codigo);
    this.notificar(ok ? `Código ${codigo} copiado.` : `No se pudo copiar ${codigo}.`, ok ? 'ok' : 'error');
  }

  irA(s: string) {
    const destino = (
      s === 'solicitudes'
        ? 'propuestas'
        : s === 'red' || s === 'contactos'
          ? 'equipo'
          : s
    ) as Seccion;
    this.seccion.set(destino);
    this.anuncioMenuId.set(null);
    this.equipoMenuId.set(null);
    void this.notifs.marcarSeccionLeida(destino);
    if (destino === 'equipo') void this.notifs.marcarSeccionLeida('red');
  }

  // =============================================================== SUSCRIPCIÓN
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

  // ===================================================================== CARGA
  async cargar() {
    this.cargando.set(true);
    this.publicacionesConProceso.set(null);
    this.estadoOperativoAnuncios.set(null);
    const id = this.usuarioId;
    try {
      const [perf, subActiva, pubs, lotes, hist, emp, asig, nConexiones, nPropuestas, nVinculos] = await Promise.all([
        this.db.from('perfiles_publicos').select('*').eq('id', id).single(),
        this.cargarSuscripcionActiva(id),
        this.db.from('publicaciones').select('*').eq('creador_id', id).order('created_at', { ascending: false }),
        this.db
          .from('postulaciones_lotes')
          .select(`
            id, codigo, estado, created_at, descripcion_corte, cantidad_piezas, pago_por_pieza,
            logistica_entrega, es_contraoferta, mensaje, taller_id, receptor_id, publicacion_id,
            publicacion:publicacion_id (id, titulo, tipo_publicacion, creador_id, cantidad_piezas, pago_por_pieza,
              creador:creador_id (${PERFIL_MIN})),
            emisor:taller_id (${PERFIL_MIN})
          `)
          .or(`taller_id.eq.${id},receptor_id.eq.${id}`)
          .order('created_at', { ascending: false }),
        this.db
          .from('historial_operaciones')
          .select('*, oficina:oficina_id (nombre_completo, zona_ubicacion)')
          .eq('tienda_id', id)
          .order('fecha_cierre', { ascending: false }),
        this.db
          .from('empleados')
          .select(`id, estado, fecha_ingreso,
            funcionario:funcionario_id (id, nombre_completo, telefono, especialidad_principal, promedio_estrellas, verificado, maquinas_maneja, avatar_svg_id, avatar_icono, avatar_color, avatar_marco)`)
          .eq('empleador_id', id)
          .order('fecha_ingreso', { ascending: false }),
        this.db
          .from('asignaciones_funcionarios')
          .select('*, funcionario:funcionario_id (id, nombre_completo, telefono, avatar_svg_id, avatar_icono, avatar_color, avatar_marco)')
          .eq('empleador_id', id)
          .order('fecha_inicio', { ascending: false })
          .limit(300),
        this.red.contarConexiones(id).catch(() => 0),
        this.propuestasService.contarPendientesRecibidas(id).catch(() => 0),
        this.social.solicitudesRecibidas().then(d => d.length).catch(() => 0),
      ]);
      this.propuestasPendientes.set(nPropuestas);
      this.vinculosPendientes.set(nVinculos);

      [perf, pubs, lotes, hist, emp, asig].forEach(r => r.error && console.error('Error en consulta del panel:', r.error));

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
      const publicaciones = pubs.data ?? [];
      this.misPublicaciones.set(publicaciones);
      this.historial.set((hist.data ?? []).map((h: any) => ({ ...h, oficina: uno(h.oficina) })));
      this.equipo.set((emp.data ?? []).map((e: any) => ({ ...e, funcionario: uno(e.funcionario) })));
      this.asignaciones.set((asig.data ?? []).map((a: any) => ({ ...a, funcionario: uno(a.funcionario) })));
      this.conexionesTotal.set(nConexiones);

      // Desbloquea el primer pintado del panel y ejecuta estado/plan en segundo plano
      queueMicrotask(() => this.cargando.set(false));
      void Promise.all([
        this.plan.cargar().catch(() => null),
        this.plan.cargarUso(id).catch(() => null),
        this.estadoAnuncios.obtenerEstadoOperativo(publicaciones.map((p: any) => p.id)).then(estadosAnuncios => {
          this.estadoOperativoAnuncios.set(estadosAnuncios);
          this.publicacionesConProceso.set(
            estadosAnuncios
              ? new Set(Array.from(estadosAnuncios.entries()).filter(([, est]) => est.protegido).map(([pid]) => pid))
              : null,
          );
        }).catch(() => null),
      ]);

      this.lotes.set(
        (lotes.data ?? []).map((l: any) => {
          const pub = uno(l.publicacion) as any;
          const soyEmisor = l.taller_id === id;
          return {
            ...l,
            publicacion: pub,
            tipo: pub?.tipo_publicacion,
            soyEmisor,
            contraparte: soyEmisor ? uno(pub?.creador) : uno(l.emisor),
          };
        })
      );
    } catch (e) {
      console.error('Error cargando panel de tienda:', e);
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
    const nombre = l.contraparte?.nombre_completo || 'este taller';
    if (!confirm(aceptar ? `¿Asignar este lote a ${nombre}?` : `¿Rechazar la postulación de ${nombre}?`)) return;

    await this.actualizar(
      'postulaciones_lotes',
      l.id,
      { estado: aceptar ? 'Aceptado' : 'Rechazado' },
      aceptar
        ? `Lote asignado a ${nombre}. Ya figura en tu producción.`
        : 'Postulación rechazada.',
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
          ? `Te adjudicaron el lote "${l.descripcion_corte || l.publicacion?.titulo || 'de confección'}".`
          : `La tienda rechazó tu postulación al lote "${l.publicacion?.titulo || ''}".`,
      });
    }
  }

  async cancelarPropuesta(l: any) {
    if (!confirm('¿Retirar esta propuesta enviada?')) return;
    const { error } = await this.db
      .from('postulaciones_lotes')
      .delete()
      .eq('id', l.id)
      .eq('estado', 'Pendiente');

    if (error) {
      console.error('Error al retirar propuesta:', error);
      return this.notificar(
        mensajeAmigable(error, 'No se pudo retirar la propuesta porque ya tiene movimiento.'),
        'error'
      );
    }

    this.notificar('Propuesta retirada.');
    await this.cargar();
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
          resumen: `Fuiste incorporado al equipo de ${this.perfil()?.nombre_completo || 'la tienda'}.`,
        });
      }
      this.notificar(`${nombre} ya forma parte de tu equipo.`);
      await this.cargar();
    } catch (e: any) {
      console.error('Error al incorporar candidato:', e);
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

  lotePendienteRecepcion = signal<any | null>(null);
  confirmandoRecepcion = signal(false);

  // ================================================================= PRODUCCIÓN
  /** Abre el modal propio para confirmar la recepción del lote. */
  confirmarRecepcion(l: any) {
    this.lotePendienteRecepcion.set(l);
  }

  /** Cierra el trato: archiva el comprobante y marca el lote como Cerrado. */
  async ejecutarConfirmarRecepcion() {
    const l = this.lotePendienteRecepcion();
    if (!l || this.confirmandoRecepcion()) return;

    this.confirmandoRecepcion.set(true);
    try {
      const oficinaId = l.contraparte?.id;
      if (!oficinaId) {
        this.notificar('No encontramos los datos del taller para cerrar este lote.', 'error');
        return;
      }

      const { data: existente } = await this.db
        .from('historial_operaciones')
        .select('id')
        .eq('lote_id', l.id)
        .maybeSingle();

      if (!existente) {
        const dias = Math.max(0, Math.round((Date.now() - new Date(l.created_at).getTime()) / 86400000));
        const { error } = await this.db.from('historial_operaciones').insert({
          lote_id: l.id,
          tienda_id: this.usuarioId,
          oficina_id: oficinaId,
          descripcion_corte: l.descripcion_corte || l.publicacion?.titulo || 'Lote de confección',
          cantidad_piezas: l.cantidad_piezas,
          pago_por_pieza: l.pago_por_pieza || 0,
          monto_total: +(Number(l.cantidad_piezas || 0) * Number(l.pago_por_pieza || 0)).toFixed(2),
          dias_ejecucion: dias,
          fecha_inicio: l.created_at,
          fecha_cierre: new Date().toISOString(),
          estado_final: 'Completado',
        });
        if (error) throw error;
      }

      const { error: e2 } = await this.db
        .from('postulaciones_lotes')
        .update({ estado: 'Cerrado' })
        .eq('id', l.id);
      if (e2) throw e2;

      void this.notifs.emitir({
        receptorId: oficinaId,
        ambito: 'produccion',
        seccion: 'historial',
        entidadTipo: 'lote',
        entidadId: l.id,
        resumen: `La tienda confirmó la recepción conforme del lote "${l.descripcion_corte || l.publicacion?.titulo || ''}".`,
      });
      this.lotePendienteRecepcion.set(null);
      this.notificar('Recepción confirmada. Comprobante guardado en tu historial.');
      await this.cargar();
    } catch (e: any) {
      console.error('[PanelTienda.confirmarRecepcion] Error Supabase:', {
        code: e?.code,
        message: e?.message,
        details: e?.details,
      });
      this.notificar(
        mensajeAmigable(e, 'No pudimos cerrar el lote en este momento. Intenta de nuevo.'),
        'error'
      );
    } finally {
      this.confirmandoRecepcion.set(false);
    }
  }

  // ========================================================= OPERARIOS INTERNOS
  abrirFormulario() {
    this.nuevo = { funcionario_id: '', descripcion_corte: '', cantidad_piezas: 0, pago_por_pieza: 0 };
    this.formAbierto.set(true);
  }

  async asignarCorte() {
    const f = this.nuevo;
    const piezas = Number(f.cantidad_piezas);
    const tarifa = Number(f.pago_por_pieza);

    if (!f.funcionario_id) return this.notificar('Selecciona un operario de tu equipo.', 'error');
    if (!f.descripcion_corte.trim()) return this.notificar('Escribe una descripción para el corte.', 'error');
    if (!(piezas > 0) || !(tarifa > 0)) {
      return this.notificar('Ingresa una cantidad de piezas y una tarifa mayor a cero.', 'error');
    }

    try {
      const { error } = await this.db.from('asignaciones_funcionarios').insert({
        empleador_id: this.usuarioId,
        funcionario_id: f.funcionario_id,
        descripcion_corte: f.descripcion_corte.trim(),
        operacion_maquina: 'General',
        cantidad_piezas: piezas,
        pago_por_pieza: tarifa,
        monto_total: +(piezas * tarifa).toFixed(2),
        estado: 'Asignado',
        fecha_inicio: new Date().toISOString(),
      });
      if (error) throw error;

      void this.notifs.emitir({
        receptorId: f.funcionario_id,
        ambito: 'produccion',
        seccion: 'trabajos',
        entidadTipo: 'subcorte',
        entidadId: null,
        resumen: `Nuevo corte asignado: ${f.descripcion_corte.trim()} (${piezas} pzas · ${moneda(tarifa)}).`,
      });
      this.formAbierto.set(false);
      this.notificar('Corte asignado al operario.');
      await this.cargar();
    } catch (e: any) {
      console.error('Error al asignar corte:', e);
      this.notificar(
        mensajeAmigable(e, 'No pudimos asignar el corte. Revisa los datos e intenta de nuevo.'),
        'error'
      );
    }
  }

  async alternarTerminado(a: any) {
    if (a.estado === 'Cerrado') return;
    const terminar = a.estado !== 'Terminado';
    await this.actualizar(
      'asignaciones_funcionarios',
      a.id,
      terminar
        ? { estado: 'Terminado', fecha_terminado: new Date().toISOString() }
        : { estado: 'En Confección', fecha_terminado: null },
      terminar ? 'Corte marcado como terminado.' : 'Corte reabierto.',
      'No pudimos cambiar el estado del corte.'
    );
    if (a.funcionario?.id) {
      void this.notifs.emitir({
        receptorId: a.funcionario.id,
        ambito: 'produccion',
        seccion: 'trabajos',
        entidadTipo: 'subcorte',
        entidadId: a.id,
        resumen: terminar
          ? `Tu corte "${a.descripcion_corte}" fue marcado como terminado.`
          : `Tu corte "${a.descripcion_corte}" fue reabierto.`,
      });
    }
  }

  borrador(a: any) {
    return (this.borradores[a.id] ??= {
      piezas: a.piezas_defectuosas || 0,
      motivo: a.motivo_descuento || '',
    });
  }

  descuento(a: any): number {
    return +(Math.min(this.borrador(a).piezas || 0, a.cantidad_piezas) * a.pago_por_pieza).toFixed(2);
  }

  neto(a: any): number {
    return +((a.monto_total || 0) - this.descuento(a)).toFixed(2);
  }

  async liquidar(a: any) {
    const b = this.borrador(a);
    const defect = Number(b.piezas) || 0;
    const nombre = a.funcionario?.nombre_completo || 'el operario';

    if (defect < 0 || defect > a.cantidad_piezas) {
      return this.notificar('Las piezas con falla no pueden superar el total del corte.', 'error');
    }
    if (defect > 0 && !b.motivo.trim()) {
      return this.notificar('Indica el motivo del descuento por piezas con falla.', 'error');
    }
    if (!confirm(`¿Liquidar este corte a ${nombre} por ${moneda(this.neto(a))} netos?`)) return;

    await this.actualizar(
      'asignaciones_funcionarios',
      a.id,
      {
        estado: 'Cerrado',
        piezas_defectuosas: defect,
        motivo_descuento: b.motivo.trim() || null,
        monto_descuento: this.descuento(a),
        monto_neto: this.neto(a),
        fecha_cierre: new Date().toISOString(),
      },
      'Corte liquidado y archivado en tu historial.',
      'No pudimos liquidar el corte. Intenta nuevamente.'
    );
    if (a.funcionario?.id) {
      void this.notifs.emitir({
        receptorId: a.funcionario.id,
        ambito: 'produccion',
        seccion: 'trabajos',
        entidadTipo: 'subcorte',
        entidadId: a.id,
        resumen: `Liquidaron tu corte "${a.descripcion_corte}" por ${moneda(this.neto(a))}.`,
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
        resumen: `Tu vínculo laboral con ${this.perfil()?.nombre_completo || 'la tienda'} pasó a inactivo.`,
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

  // =================================================================== ANUNCIOS
  async alternarAnuncio(p: any) {
    const nuevoEstado = p.estado === 'Activo' ? 'Pausado' : 'Activo';
    if (nuevoEstado === 'Pausado') {
      const { data: vip } = await this.db.from('vip_imagenes').select('ruta').eq('publicacion_id', p.id).maybeSingle();
      if (vip?.ruta) await this.db.storage.from('vip-anuncios').remove([vip.ruta]);
      await this.db.from('vip_imagenes').delete().eq('publicacion_id', p.id);
    }
    await this.actualizar(
      'publicaciones',
      p.id,
      nuevoEstado === 'Pausado'
        ? { estado: nuevoEstado, es_vip: false, destacado: false, destacado_en: null }
        : { estado: nuevoEstado },
      nuevoEstado === 'Activo' ? 'Anuncio activado.' : 'Anuncio pausado.',
      'No pudimos cambiar el estado del anuncio.'
    );
  }

  async eliminarAnuncio(id: string) {
    if (!confirm('¿Eliminar este anuncio? Si ya tiene postulaciones o trabajos en curso, no podrá borrarse.')) {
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
          'No se puede eliminar este anuncio porque ya tiene postulaciones o trabajos vinculados. Puedes pausarlo en su lugar.'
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

  invertidoMesAnterior = computed(() => {
    const clave = this.mesAnteriorClave();
    return this.historial().reduce((acc, h) => {
      const f = String(h.fecha_cierre ?? '');
      if (f.slice(0, 7) !== clave) return acc;
      return acc + Number(h.monto_total || 0);
    }, 0);
  });

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4000);
  }

  async enviarComprobante(item: any, tipo: 'lote' | 'corte', ev?: Event) {
    ev?.stopPropagation();
    const bruto = Number(item?.monto_total ?? item?.monto_neto ?? 0);
    const neto = Number(item?.monto_neto ?? item?.monto_total ?? 0);
    const descuento = Number(item?.monto_descuento ?? 0);
    const res = await compartirComprobante({
      codigo: tipo === 'lote' ? codigoLote(item) : codigoCorte(item),
      titulo: item?.descripcion_corte || (tipo === 'lote' ? 'Lote liquidado' : 'Corte liquidado'),
      piezas: Number(item?.cantidad_piezas ?? 0),
      bruto,
      descuento,
      neto,
      contraparte: tipo === 'lote' ? item?.oficina?.nombre_completo : item?.funcionario?.nombre_completo,
      fecha: item?.fecha_cierre || item?.fecha_terminado || item?.fecha_inicio,
      motivoDescuento: item?.motivo_descuento ?? null,
    });
    if (res === 'copiado') this.notificar('Comprobante copiado para compartir por WhatsApp.');
    else if (res === 'error') this.notificar('No se pudo compartir el comprobante.', 'error');
  }

  whatsapp(tel: string | null | undefined, nombre: string, concepto: string) {
    if (!abrirWhatsApp(tel, nombre, concepto)) {
      this.notificar('Este usuario no tiene un número de WhatsApp disponible.', 'error');
    }
  }

  etiquetaLote(l: any): string {
    return l.estado === 'Terminado' ? 'Listo para retirar' : 'En producción';
  }
}