import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { SesionService } from '../../../core/services/sesion.service';
import { PlanService } from '../../../core/services/plan.service';
import { NotificacionesService } from '../../../core/services/notificaciones.service';
import { PlantillaRapida, PlantillasService } from '../../../core/services/plantillas.service';
import { UI, mensajeAmigable } from '../../../core/utils/helpers';
import {
  FRECUENCIAS_COBRO,
  FrecuenciaCobro,
  LiquidacionPago,
  MODALIDADES_PAGO,
  ModalidadPago,
  ReferenciaTipoPago,
  calcularEstadoYSaldo,
  etiquetaFrecuenciaCobro,
  sugerirFechaCobro,
} from '../../../core/utils/cobros';

export interface OperacionFinanciera {
  id: string;
  tabla: 'historial_operaciones' | 'asignaciones_funcionarios' | 'sub_cortes';
  referenciaTipo: ReferenciaTipoPago;
  codigo: string;
  titulo: string;
  contraparteNombre: string;
  contraparteRol: 'tienda' | 'oficina' | 'funcionario' | 'empleador';
  soyEmpleadorOTienda: boolean;
  cantidad_piezas: number;
  pago_por_pieza: number;
  monto_total: number;
  monto_pagado: number;
  saldo: number;
  estado_pago: EstadoPago;
  fecha_inicio: string;
  fecha_corte_cobro: string | null;
  frecuencia_cobro: FrecuenciaCobro;
  pagado_en: string | null;
  modalidad_pago: ModalidadPago;
  abonos: LiquidacionPago[];
}
import { codigoManual, codigoSubcorte, compartirComprobante, copiarTexto } from '../../../core/utils/codigos';
import { etiquetaMesCorto } from '../../../core/utils/series';
import { IconComponent } from '../../../shared/components/icon.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';
import { ChipsPlantillasComponent } from '../../../shared/components/chips-plantillas/chips-plantillas.component';

export type EstadoTrabajo = 'en_proceso' | 'acabado';
export type EstadoPago = 'en_espera_de_pago' | 'parcial' | 'pagado';
export type FiltroEstado = 'todos' | EstadoTrabajo | EstadoPago;

export interface PersonaVinculada {
  id: string;
  nombre_completo: string;
  codigo_invitacion: string | null;
  rol?: string | null;
  origen: 'equipo' | 'codigo' | 'seguido';
}

export type EstadoEtapa = 'pendiente' | 'en_proceso' | 'terminado';

export interface RamaOperacion {
  id: string;
  codigo?: string | null;
  corte_id: string;
  usuario_id: string;
  asignado_a_id?: string | null;
  asignado_nombre?: string | null;
  asignado_codigo?: string | null;
  maquina: string;
  operacion: string;
  partes_incluidas?: string[] | null;
  pasada?: number | null;
  cantidad_piezas: number;
  piezas_defecto: number;
  pago_por_pieza: number;
  completada: boolean;
  estado?: EstadoEtapa | null;
  completada_en: string | null;
  notas?: string | null;
}

export interface DivisionCompaneroBrl {
  id: string;
  codigo?: string | null;
  corte_id: string;
  creador_id: string;
  participante_id: string | null;
  participante_nombre?: string | null;
  participante_codigo?: string | null;
  es_titular: boolean;
  piezas_asignadas: number;
  monto_brl: number;
  estado_pago: EstadoPago;
  estado_trabajo: EstadoTrabajo;
  estado_aceptacion?: 'pendiente' | 'aceptado';
  permiso_cambio_solicitado?: boolean;
}

export interface CorteManual {
  id: string;
  codigo?: string | null;
  usuario_id: string;
  moneda?: 'BRL' | 'USDT' | 'USDC';
  descripcion: string;
  taller_nombre: string | null;
  cantidad_piezas: number;
  monto_total: number;
  fecha: string;
  fecha_ingreso: string;
  estado_trabajo: EstadoTrabajo;
  estado_pago: EstadoPago;
  pagado_en: string | null;
  monto_pagado?: number | null;
  modalidad_pago?: ModalidadPago;
  fecha_corte_cobro?: string | null;
  frecuencia_cobro?: FrecuenciaCobro;
  partes_desglose?: string[] | null;
  abonos?: LiquidacionPago[];
  operaciones: RamaOperacion[];
  divisiones: DivisionCompaneroBrl[];
}

export interface ResumenCobros {
  total: number;
  cobrado: number;
  porCobrar: number;
  pct: number;
  cantidad: number;
}

export interface CorteVista {
  corte: CorteManual;
  total: number;
  cobrado: number;
  pctCobro: number;
  faltan: number;
  siguienteEtapa: RamaOperacion | null;
  pct: number;
  ramasHechas: number;
  ramasTotal: number;
  montoHecho: number;
  etiquetaEstado: string;
  etiquetaPago: string;
  resumenLinea: string;
  companeros: DivisionCompaneroBrl[];
  equipoDisponible: PersonaVinculada[];
  sugeridosDisponibles: PersonaVinculada[];
  opcionesAsignacion: PersonaVinculada[];
  permisoRequerido: boolean;
  restanteDividir: number;
  subtotalesRama: Record<string, number>;
}

interface PresetOperacion {
  etiqueta: string;
  maquina: string;
  operacion: string;
}

@Component({
  selector: 'app-cortes-manuales',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, ToastComponent, ChipsPlantillasComponent],
  templateUrl: './mis-ingresos.component.html',
})
export class CortesManualesComponent implements OnInit, OnChanges {
  readonly ui = UI;

  /** Estilos compartidos con crear-publicacion. */
  readonly inputCls =
    'h-12 w-full rounded-2xl bg-stone-100 px-4 text-sm text-slate-900 outline-none placeholder:text-slate-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/30';
  readonly labelCls = 'block px-1 text-xs font-semibold text-slate-500 space-y-1';

  @Input() oficinaId: string | null = null;
  @Input() vistaInicial: 'manuales' | 'adjudicados' | 'asignados' = 'manuales';
  @Input() soloManuales = false;
  @Output() totalCambio = new EventEmitter<number>();

  private supabaseService = inject(SupabaseService);
  private sesion = inject(SesionService);
  private planService = inject(PlanService);
  private notifs = inject(NotificacionesService);
  readonly plantillas = inject(PlantillasService);
  @ViewChild('chipsCorte') chipsCorte?: ChipsPlantillasComponent;

  private get db() {
    return this.supabaseService.supabase;
  }

  private uidCargado = '';
  usuarioIdSignal = signal('');
  private inicializado = false;
  private ultimoTotalEmitido: number | null = null;

  guardarComoModelo = false;
  nombreModeloNuevo = '';
  partesModeloPendientes: string[] = [];
  operacionesModeloPendientes: {
    maquina: string;
    operacion: string;
    partes_incluidas?: string[];
    pasada?: number;
    pago_por_pieza: number;
  }[] = [];
  maquinasPersonalizadas = signal<{ id: string; nombre: string }[]>([]);
  otraMaquinaInput: Record<string, string> = {};
  guardandoMaquina = signal(false);

  cargando = signal(true);
  guardando = signal(false);
  buscandoCodigo = signal(false);
  repartoAbierto = signal(false);
  verListaCortes = signal(false);
  aviso = signal<Aviso | null>(null);

  cortes = signal<CorteManual[]>([]);
  operacionesAdjudicadas = signal<OperacionFinanciera[]>([]);
  cortesAsignados = signal<OperacionFinanciera[]>([]);
  vistaFinanzas = signal<'manuales' | 'adjudicados' | 'asignados'>('manuales');
  mostrarResumenGrid = signal(true);
  modoVista = signal<'cuadricula' | 'lista'>('cuadricula');

  resumenManuales = computed(() => {
    const lista = this.cortesVistaFiltrados();
    const total = lista.length;
    let acabados = 0;
    let enProceso = 0;
    let piezas = 0;
    for (const it of lista) {
      if (it.corte.estado_trabajo === 'acabado') acabados++;
      else enProceso++;
      piezas += Number(it.corte.cantidad_piezas || 0);
    }
    const pct = total > 0 ? Math.round((acabados / total) * 100) : 0;
    return { total, acabados, enProceso, piezas, pct };
  });

  tarifaPorPiezaDe(item: CorteVista): number {
    if (item.corte.modalidad_pago === 'mensual_fijo') return 0;
    const pzs = Number(item.corte.cantidad_piezas || 0);
    return pzs > 0 ? item.total / pzs : 0;
  }
  equipoConectado = signal<PersonaVinculada[]>([]);
  seguidos = signal<PersonaVinculada[]>([]);

  corteSeleccionadoId = signal<string | null>(null);
  mesSeleccionado = signal<string>('todos');
  criterioFecha = signal<'inicio' | 'cobro' | 'pendientes'>('inicio');
  filtroEstado = signal<FiltroEstado>('todos');
  mostrarFormNuevoCorte = signal(false);
  editandoCorteId = signal<string | null>(null);

  readonly frecuenciasCobro = FRECUENCIAS_COBRO;
  readonly modalidadesPago = MODALIDADES_PAGO;
  readonly etiquetaFrecuencia = etiquetaFrecuenciaCobro;

  abonoForm = {
    monto: 0,
    pagado_en: new Date().toISOString().slice(0, 10),
    nota: '',
  };

  codigoBusqueda = '';
  borradorCorte = {
    descripcion: '',
    taller_nombre: '',
    cantidad_piezas: 1,
  };

  nuevoCorte = {
    descripcion: '',
    taller_nombre: '',
    fecha_ingreso: new Date().toISOString().slice(0, 10),
    cantidad_piezas: 50,
    modalidad_pago: 'por_pieza' as ModalidadPago,
    monto_fijo: 0,
    frecuencia_cobro: 'libre' as FrecuenciaCobro,
    fecha_corte_cobro: '',
  };

  readonly filtrosEstado: { id: FiltroEstado; etiqueta: string }[] = [
    { id: 'todos', etiqueta: 'Todos' },
    { id: 'en_proceso', etiqueta: 'En proceso' },
    { id: 'acabado', etiqueta: 'Acabados' },
    { id: 'en_espera_de_pago', etiqueta: 'Por cobrar' },
    { id: 'parcial', etiqueta: 'Parciales' },
    { id: 'pagado', etiqueta: 'Cobrados' },
  ];

  readonly maquinasBase: string[] = [
    'Overlock',
    'Interlock',
    'Galoneira / Collareta',
    'Recta',
    'Elastiquera',
    'Caseadora (Ojal)',
    'Botonera',
    'Atracadora',
    'Corte / Tizado',
    'Plancha / Vapor',
    'Revisión / Empaque',
  ];

  readonly presetsOperacion: PresetOperacion[] = [
    { etiqueta: 'Detalle 1', maquina: 'Overlock', operacion: 'Detalle 1' },
    { etiqueta: 'Detalle 2', maquina: 'Recta', operacion: 'Detalle 2' },
    { etiqueta: 'Detalle 3', maquina: 'Galoneira / Collareta', operacion: 'Detalle 3' },
    { etiqueta: 'Cerrar / Unir', maquina: 'Overlock', operacion: 'Cerrar / Unir' },
    { etiqueta: 'Ruedo / Dobladillo', maquina: 'Galoneira / Collareta', operacion: 'Ruedo / Dobladillo' },
    { etiqueta: 'Cintura / Elástico', maquina: 'Elastiquera', operacion: 'Cintura / Elástico' },
    { etiqueta: 'Acabado / Limpieza', maquina: 'Revisión / Empaque', operacion: 'Acabado / Limpieza' },
    { etiqueta: 'Otro', maquina: 'Otro', operacion: '' },
  ];

  maquinasCatalogo = computed(() => {
    const vistas = new Set<string>();
    const salida: string[] = [];
    for (const m of [...this.maquinasBase, ...this.maquinasPersonalizadas().map(x => x.nombre)]) {
      const limpio = m.trim();
      const norm = limpio.toLowerCase();
      if (!limpio || norm === 'otro' || vistas.has(norm)) continue;
      vistas.add(norm);
      salida.push(limpio);
    }
    salida.push('Otro');
    return salida;
  });

  maquinaFueraDeCatalogo(nombre: string | null | undefined): boolean {
    const norm = String(nombre ?? '').trim().toLowerCase();
    if (!norm || norm === 'otro') return false;
    return !this.maquinasCatalogo().some(m => m.toLowerCase() === norm);
  }

  estadoDeRama(op: RamaOperacion): EstadoEtapa {
    if (op.estado === 'terminado' || op.completada) return 'terminado';
    if (op.estado === 'en_proceso') return 'en_proceso';
    return 'pendiente';
  }

  bloqueadoPorPlan = computed(() => !this.planService.tienePlanPago());
  tienePlanPago = computed(() => this.planService.tienePlanPago());

  topeCompanerosTexto = computed(() =>
    this.planService.tope(this.planService.maxCompanerosCorte())
  );

  /** Etapa abierta para editar (solo una a la vez, para no saturar la pantalla). */
  etapaAbiertaId = signal<string | null>(null);

  /** Cuánto de un corte ya se cobró (en R$). */
  private cobradoDe(c: CorteManual): number {
    const total = this.calcularTotalCorte(c);
    if (c.estado_pago === 'pagado') return total;
    if (c.estado_pago === 'parcial') return Math.min(total, Number(c.monto_pagado || 0));
    return 0;
  }

  private fechaSegunCriterio(c: CorteManual): string {
    if (this.criterioFecha() === 'cobro') {
      return c.fecha_corte_cobro || (c.pagado_en ? c.pagado_en.slice(0, 10) : '') || c.fecha_ingreso || c.fecha || '';
    }
    return c.fecha_ingreso || c.fecha || '';
  }

  private cortesDelMes = computed(() => {
    const mes = this.mesSeleccionado();
    const crit = this.criterioFecha();
    return this.cortes().filter(c => {
      if (crit === 'pendientes') return c.estado_pago !== 'pagado';
      return mes === 'todos' || this.fechaSegunCriterio(c).slice(0, 7) === mes;
    });
  });

  /** Tarjeta principal: lo que te deben, lo cobrado y el avance. */
  resumen = computed<ResumenCobros>(() => {
    const lista = this.cortesDelMes();
    const total = lista.reduce((a, c) => a + this.calcularTotalCorte(c), 0);
    const cobrado = lista.reduce((a, c) => a + this.cobradoDe(c), 0);
    const porCobrar = Math.max(0, total - cobrado);
    return {
      total: Number(total.toFixed(2)),
      cobrado: Number(cobrado.toFixed(2)),
      porCobrar: Number(porCobrar.toFixed(2)),
      pct: total > 0 ? Math.round((cobrado / total) * 100) : 0,
      cantidad: lista.length,
    };
  });

  /** Contadores para los atajos de filtro. */
  conteos = computed<Record<FiltroEstado, number>>(() => {
    const lista = this.cortesDelMes();
    return {
      todos: lista.length,
      en_proceso: lista.filter(c => c.estado_trabajo === 'en_proceso').length,
      acabado: lista.filter(c => c.estado_trabajo === 'acabado').length,
      en_espera_de_pago: lista.filter(c => c.estado_pago === 'en_espera_de_pago').length,
      parcial: lista.filter(c => c.estado_pago === 'parcial').length,
      pagado: lista.filter(c => c.estado_pago === 'pagado').length,
    };
  });

  mesesDisponibles = computed(() => {
    const mapa = new Map<string, { clave: string; etiqueta: string; cantidad: number }>();
    for (const c of this.cortes()) {
      const clave = this.fechaSegunCriterio(c).slice(0, 7);
      if (!clave) continue;
      const actual = mapa.get(clave);
      if (actual) {
        actual.cantidad += 1;
      } else {
        const etiqueta = etiquetaMesCorto(clave);
        mapa.set(clave, { clave, etiqueta, cantidad: 1 });
      }
    }
    return Array.from(mapa.values()).sort((a, b) => b.clave.localeCompare(a.clave));
  });

  cortesVistaFiltrados = computed<CorteVista[]>(() => {
    const mes = this.mesSeleccionado();
    const crit = this.criterioFecha();
    const estado = this.filtroEstado();
    const equipo = this.equipoConectado();
    const seguidosLista = this.seguidos();

    return this.cortes()
      .filter(c => {
        if (crit === 'pendientes') {
          if (c.estado_pago === 'pagado') return false;
        } else {
          const claveMes = this.fechaSegunCriterio(c).slice(0, 7);
          if (mes !== 'todos' && claveMes !== mes) return false;
        }

        if (estado === 'en_proceso' || estado === 'acabado') {
          return c.estado_trabajo === estado;
        }
        if (estado === 'en_espera_de_pago' || estado === 'parcial' || estado === 'pagado') {
          return c.estado_pago === estado;
        }
        return true;
      })
      .map(c => this.construirCorteVista(c, equipo, seguidosLista));
  });

  corteActivo = computed<CorteVista | null>(() => {
    const lista = this.cortesVistaFiltrados();
    if (!lista.length) return null;
    const id = this.corteSeleccionadoId();
    return lista.find(item => item.corte.id === id) ?? lista[0];
  });

  private filtrarOperacionesLista(lista: OperacionFinanciera[]): OperacionFinanciera[] {
    const mes = this.mesSeleccionado();
    const crit = this.criterioFecha();
    const estado = this.filtroEstado();

    return lista.filter(op => {
      if (crit === 'pendientes') {
        if (op.estado_pago === 'pagado') return false;
      } else {
        const fechaRef = crit === 'cobro'
          ? (op.fecha_corte_cobro || (op.pagado_en ? op.pagado_en.slice(0, 10) : '') || op.fecha_inicio)
          : op.fecha_inicio;
        if (mes !== 'todos' && fechaRef.slice(0, 7) !== mes) return false;
      }

      if (estado === 'en_espera_de_pago' || estado === 'parcial' || estado === 'pagado') {
        return op.estado_pago === estado;
      }
      return true;
    });
  }

  adjudicadosFiltrados = computed(() => this.filtrarOperacionesLista(this.operacionesAdjudicadas()));
  asignadosFiltrados = computed(() => this.filtrarOperacionesLista(this.cortesAsignados()));

  circunferenciaAnillo(radio = 22): number {
    return +(2 * Math.PI * radio).toFixed(2);
  }

  dashOffsetAnillo(pct: number, radio = 22): number {
    const circ = 2 * Math.PI * radio;
    const p = Math.max(0, Math.min(100, Number(pct || 0)));
    return +(circ * (1 - p / 100)).toFixed(2);
  }

  pctPagadoOp(op: OperacionFinanciera): number {
    if (!op.monto_total || op.monto_total <= 0) return op.estado_pago === 'pagado' ? 100 : 0;
    return Math.min(100, Math.round((op.monto_pagado / op.monto_total) * 100));
  }

  trackByCorteId(_i: number, item: CorteVista): string {
    return item.corte.id;
  }

  trackByOpId(_i: number, op: OperacionFinanciera): string {
    return op.id;
  }

  aplicarTarjetaResumen(tipo: 'manuales' | 'adjudicados' | 'asignados' | 'por_cobrar' | 'en_proceso' | 'acabado') {
    if (tipo === 'manuales') {
      this.vistaFinanzas.set('manuales');
      this.filtroEstado.set('todos');
    } else if (tipo === 'adjudicados') {
      this.vistaFinanzas.set('adjudicados');
      this.filtroEstado.set('todos');
    } else if (tipo === 'asignados') {
      this.vistaFinanzas.set('asignados');
      this.filtroEstado.set('todos');
    } else if (tipo === 'por_cobrar') {
      this.vistaFinanzas.set('manuales');
      this.filtroEstado.set('en_espera_de_pago');
    } else if (tipo === 'en_proceso') {
      this.vistaFinanzas.set('manuales');
      this.filtroEstado.set('en_proceso');
    } else if (tipo === 'acabado') {
      this.vistaFinanzas.set('manuales');
      this.filtroEstado.set('acabado');
    }
  }

  async ngOnInit() {
    this.vistaFinanzas.set(this.soloManuales ? 'manuales' : this.vistaInicial);
    await this.planService.cargar();
    this.inicializado = true;
    if (!this.uidCargado) {
      await this.cargarDatos();
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['soloManuales'] && this.soloManuales) {
      this.vistaFinanzas.set('manuales');
    }
    const cambioOficina = changes['oficinaId'];
    if (!this.inicializado || !cambioOficina || cambioOficina.currentValue === this.uidCargado) {
      return;
    }

    const oficinaId = cambioOficina.currentValue as string | null;
    queueMicrotask(() => {
      if (this.inicializado && oficinaId === this.oficinaId) {
        void this.cargarDatos(oficinaId ?? undefined);
      }
    });
  }

  private calcularSubtotalRama(op: RamaOperacion): number {
    const piezasValidas = Math.max(
      0,
      Number(op.cantidad_piezas || 0) - Number(op.piezas_defecto || 0)
    );
    return Number((piezasValidas * Number(op.pago_por_pieza || 0)).toFixed(2));
  }

  private calcularTotalCorte(corte: CorteManual): number {
    if (!corte.operaciones.length) return Number(corte.monto_total || 0);
    return Number(
      corte.operaciones.reduce((acc, op) => acc + this.calcularSubtotalRama(op), 0).toFixed(2)
    );
  }

  private construirCorteVista(
    corte: CorteManual,
    equipo: PersonaVinculada[],
    seguidosLista: PersonaVinculada[]
  ): CorteVista {
    const subtotalesRama: Record<string, number> = {};
    let montoTotalOps = 0;
    let montoHecho = 0;
    let ramasHechas = 0;

    for (const op of corte.operaciones) {
      const sub = this.calcularSubtotalRama(op);
      subtotalesRama[op.id] = sub;
      montoTotalOps += sub;
      if (op.completada) {
        ramasHechas += 1;
        montoHecho += sub;
      }
    }

    const total = corte.operaciones.length
      ? Number(montoTotalOps.toFixed(2))
      : Number(corte.monto_total || 0);

    const pct = corte.operaciones.length
      ? Math.round((ramasHechas / corte.operaciones.length) * 100)
      : corte.estado_trabajo === 'acabado'
        ? 100
        : 0;

    const montoListo = corte.operaciones.length
      ? Number(montoHecho.toFixed(2))
      : corte.estado_trabajo === 'acabado'
        ? total
        : 0;

    const companeros = (corte.divisiones ?? []).filter(d => !d.es_titular);
    const idsEnCorte = new Set(
      (corte.divisiones ?? []).map(d => d.participante_id).filter(Boolean)
    );
    const idsEquipo = new Set(equipo.map(p => p.id));

    const equipoDisponible = equipo.filter(p => !idsEnCorte.has(p.id));
    const sugeridosDisponibles = seguidosLista.filter(
      p => !idsEnCorte.has(p.id) && !idsEquipo.has(p.id)
    );

    const mapaAsignacion = new Map<string, PersonaVinculada>();
    for (const div of companeros) {
      if (div.participante_id) {
        mapaAsignacion.set(div.participante_id, {
          id: div.participante_id,
          nombre_completo: div.participante_nombre || div.participante_codigo || 'Compañero',
          codigo_invitacion: div.participante_codigo ?? null,
          origen: 'codigo',
        });
      }
    }
    for (const eq of equipo) {
      if (!mapaAsignacion.has(eq.id)) mapaAsignacion.set(eq.id, eq);
    }
    for (const seg of seguidosLista) {
      if (!mapaAsignacion.has(seg.id)) mapaAsignacion.set(seg.id, seg);
    }

    const permisoRequerido =
      companeros.length > 0 &&
      companeros.some(c => c.estado_aceptacion === 'aceptado' || !!c.participante_id || !c.es_titular);

    const totalDividido = (corte.divisiones ?? []).reduce(
      (acc, d) => acc + Number(d.monto_brl || 0),
      0
    );
    const restanteDividir = Math.max(0, Number((total - totalDividido).toFixed(2)));

    const etiquetaEstado = corte.estado_trabajo === 'acabado' ? 'Acabado' : 'En proceso';
    const etiquetaPago =
      corte.estado_pago === 'pagado'
        ? 'Pagado'
        : corte.estado_pago === 'parcial'
          ? 'Parcial'
          : 'Espera pago';

    const resumenLinea = `${corte.taller_nombre || 'Sin taller'} · ${corte.cantidad_piezas} pzs`;

    const cobrado = this.cobradoDe(corte);
    const pctCobro = total > 0 ? Math.min(100, Math.round((cobrado / total) * 100)) : 0;
    const siguienteEtapa = corte.operaciones.find(o => !o.completada) ?? null;

    return {
      corte,
      total,
      cobrado,
      pctCobro,
      faltan: corte.operaciones.length - ramasHechas,
      siguienteEtapa,
      pct,
      ramasHechas,
      ramasTotal: corte.operaciones.length,
      montoHecho: montoListo,
      etiquetaEstado,
      etiquetaPago,
      resumenLinea,
      companeros,
      equipoDisponible,
      sugeridosDisponibles,
      opcionesAsignacion: Array.from(mapaAsignacion.values()),
      permisoRequerido,
      restanteDividir,
      subtotalesRama,
    };
  }

  private async resolverUsuarioId(forzado?: string): Promise<string | null> {
    if (forzado) return forzado;
    if (this.oficinaId) return this.oficinaId;
    const desdeSesion = this.sesion.usuario()?.id;
    if (desdeSesion) return desdeSesion;
    const {
      data: { user },
    } = await this.db.auth.getUser();
    return user?.id ?? null;
  }

  private emitirTotalGlobal(lista: CorteManual[] = this.cortes()) {
    const suma = Number(
      lista.reduce((acc, c) => acc + this.calcularTotalCorte(c), 0).toFixed(2)
    );
    if (this.ultimoTotalEmitido === suma) return;
    this.ultimoTotalEmitido = suma;
    queueMicrotask(() => this.totalCambio.emit(suma));
  }

  async cargarDatos(uidForzado?: string) {
    this.cargando.set(true);
    try {
      const uid = await this.resolverUsuarioId(uidForzado);
      if (!uid) {
        this.cargando.set(false);
        return;
      }
      this.uidCargado = uid;
      this.usuarioIdSignal.set(uid);

      const [cortesRes, opsRes, divRes, empRes, segRes, pagosRes, histRes, asigRes, subRes, maqRes] = await Promise.all([
        this.db
          .from('cortes_manuales')
          .select('*')
          .eq('usuario_id', uid)
          .order('fecha_ingreso', { ascending: false }),
        this.db
          .from('cortes_manuales_operaciones')
          .select('*')
          .eq('usuario_id', uid)
          .order('created_at', { ascending: true }),
        this.db
          .from('cortes_manuales_divisiones')
          .select('*')
          .eq('creador_id', uid)
          .order('created_at', { ascending: true }),
        this.db
          .from('empleados')
          .select('funcionario_id, estado')
          .eq('empleador_id', uid)
          .eq('estado', 'Activo'),
        this.db
          .from('seguidores')
          .select('seguido_id')
          .eq('seguidor_id', uid),
        this.db
          .from('liquidaciones_pagos')
          .select('*')
          .in('referencia_tipo', ['corte_manual', 'historial_operacion', 'asignacion_funcionario', 'sub_corte'])
          .order('pagado_en', { ascending: false }),
        this.db
          .from('historial_operaciones')
          .select('*, tienda:tienda_id (id, nombre_completo), oficina:oficina_id (id, nombre_completo)')
          .or(`tienda_id.eq.${uid},oficina_id.eq.${uid}`)
          .eq('estado_final', 'Completado')
          .order('fecha_cierre', { ascending: false }),
        this.db
          .from('asignaciones_funcionarios')
          .select('*, empleador:empleador_id (id, nombre_completo), funcionario:funcionario_id (id, nombre_completo)')
          .or(`empleador_id.eq.${uid},funcionario_id.eq.${uid}`)
          .order('fecha_inicio', { ascending: false }),
        this.db
          .from('sub_cortes')
          .select('*, empleador:empleador_id (id, nombre_completo), funcionario:funcionario_id (id, nombre_completo)')
          .or(`empleador_id.eq.${uid},funcionario_id.eq.${uid}`)
          .order('created_at', { ascending: false }),
        this.db
          .from('maquinas_usuario')
          .select('id, nombre')
          .eq('usuario_id', uid)
          .order('nombre', { ascending: true }),
      ]);

      if (maqRes.error) {
        console.error('[CortesManuales.cargarDatos.maquinas_usuario]', {
          code: maqRes.error.code,
          message: maqRes.error.message,
          details: maqRes.error.details,
        });
      } else {
        this.maquinasPersonalizadas.set((maqRes.data ?? []) as { id: string; nombre: string }[]);
      }

      if (cortesRes.error) throw cortesRes.error;
      if (opsRes.error) throw opsRes.error;

      const idsEquipo = Array.from(
        new Set(((empRes.data ?? []) as any[]).map(e => e.funcionario_id).filter(Boolean))
      );
      const idsSeguidos = Array.from(
        new Set(((segRes.data ?? []) as any[]).map(s => s.seguido_id).filter(Boolean))
      );
      const idsParticipantesDiv = Array.from(
        new Set(((divRes.data ?? []) as any[]).map(d => d.participante_id).filter(Boolean))
      );
      const idsAsignadosOps = Array.from(
        new Set(((opsRes.data ?? []) as any[]).map(o => o.asignado_a_id).filter(Boolean))
      );

      const todosIdsPerfiles = Array.from(
        new Set([...idsEquipo, ...idsSeguidos, ...idsParticipantesDiv, ...idsAsignadosOps])
      );

      const perfilesMap = new Map<
        string,
        { nombre_completo: string; codigo_invitacion: string | null; rol?: string | null }
      >();
      if (todosIdsPerfiles.length > 0) {
        const { data: profs } = await this.db
          .from('perfiles')
          .select('id, nombre_completo, codigo_invitacion, rol')
          .in('id', todosIdsPerfiles);

        for (const p of (profs ?? []) as any[]) {
          perfilesMap.set(p.id, {
            nombre_completo: p.nombre_completo,
            codigo_invitacion: p.codigo_invitacion ?? null,
            rol: p.rol ?? null,
          });
        }
      }

      this.equipoConectado.set(
        idsEquipo.map(id => {
          const p = perfilesMap.get(id);
          return {
            id,
            nombre_completo: p?.nombre_completo || 'Funcionario',
            codigo_invitacion: p?.codigo_invitacion ?? null,
            rol: p?.rol ?? 'funcionario',
            origen: 'equipo' as const,
          };
        })
      );

      this.seguidos.set(
        idsSeguidos.map(id => {
          const p = perfilesMap.get(id);
          return {
            id,
            nombre_completo: p?.nombre_completo || 'Usuario seguido',
            codigo_invitacion: p?.codigo_invitacion ?? null,
            rol: p?.rol ?? null,
            origen: 'seguido' as const,
          };
        })
      );

      const opsPorCorte = new Map<string, RamaOperacion[]>();
      for (const rawOp of (opsRes.data ?? []) as any[]) {
        const asigProf = rawOp.asignado_a_id ? perfilesMap.get(rawOp.asignado_a_id) : undefined;
        const op: RamaOperacion = {
          ...rawOp,
          asignado_a_id: rawOp.asignado_a_id ?? null,
          asignado_nombre: asigProf?.nombre_completo ?? null,
          asignado_codigo: asigProf?.codigo_invitacion ?? null,
        };
        const arr = opsPorCorte.get(op.corte_id) ?? [];
        arr.push(op);
        opsPorCorte.set(op.corte_id, arr);
      }

      const divPorCorte = new Map<string, DivisionCompaneroBrl[]>();
      if (!divRes.error) {
        for (const d of (divRes.data ?? []) as DivisionCompaneroBrl[]) {
          const prof = d.participante_id ? perfilesMap.get(d.participante_id) : undefined;
          const arr = divPorCorte.get(d.corte_id) ?? [];
          arr.push({
            ...d,
            participante_nombre: d.participante_nombre || prof?.nombre_completo || null,
            participante_codigo: d.participante_codigo || prof?.codigo_invitacion || null,
          });
          divPorCorte.set(d.corte_id, arr);
        }
      }

      const pagosPorRef = new Map<string, LiquidacionPago[]>();
      if (!pagosRes.error) {
        for (const p of (pagosRes.data ?? []) as LiquidacionPago[]) {
          const k = `${p.referencia_tipo}:${p.referencia_id}`;
          const arr = pagosPorRef.get(k) ?? [];
          arr.push({ ...p, monto_brl: Number(p.monto_brl) });
          pagosPorRef.set(k, arr);
        }
      }

      const combinados: CorteManual[] = ((cortesRes.data ?? []) as any[]).map(row => {
        const abonos = pagosPorRef.get(`corte_manual:${row.id}`) ?? [];
        const sumaAbonos = abonos.reduce((s, a) => s + Number(a.monto_brl || 0), 0);
        return {
          id: row.id,
          codigo: row.codigo ?? null,
          usuario_id: row.usuario_id,
          moneda: row.moneda ?? 'BRL',
          descripcion: row.descripcion,
          taller_nombre: row.taller_nombre ?? null,
          cantidad_piezas: Number(row.cantidad_piezas ?? 0),
          monto_total: Number(row.monto_total ?? 0),
          fecha: row.fecha ?? (row.fecha_ingreso || new Date().toISOString().slice(0, 10)),
          fecha_ingreso: row.fecha_ingreso ?? row.fecha ?? new Date().toISOString().slice(0, 10),
          estado_trabajo: (row.estado_trabajo as EstadoTrabajo) || 'en_proceso',
          estado_pago: (row.estado_pago as EstadoPago) || 'en_espera_de_pago',
          pagado_en: row.pagado_en ?? null,
          monto_pagado: abonos.length > 0 ? sumaAbonos : (row.monto_pagado != null ? Number(row.monto_pagado) : 0),
          modalidad_pago: (row.modalidad_pago as ModalidadPago) || 'por_pieza',
          fecha_corte_cobro: row.fecha_corte_cobro ?? null,
          frecuencia_cobro: (row.frecuencia_cobro as FrecuenciaCobro) || 'libre',
          abonos,
          operaciones: opsPorCorte.get(row.id) ?? [],
          divisiones: divPorCorte.get(row.id) ?? [],
        };
      });

      this.cortes.set(combinados);
      this.emitirTotalGlobal(combinados);

      const adjLista: OperacionFinanciera[] = ((histRes.data ?? []) as any[]).map(h => {
        const abonos = pagosPorRef.get(`historial_operacion:${h.id}`) ?? [];
        const total = Number(h.monto_total ?? 0);
        const pagado = abonos.length > 0
          ? abonos.reduce((s, a) => s + Number(a.monto_brl || 0), 0)
          : Number(h.monto_pagado ?? 0);
        const { saldo, estado } = calcularEstadoYSaldo(total, pagado);
        const soyTienda = h.tienda_id === uid;
        const contraparte = soyTienda ? h.oficina : h.tienda;
        return {
          id: h.id,
          tabla: 'historial_operaciones',
          referenciaTipo: 'historial_operacion',
          codigo: h.codigo || 'LOTE',
          titulo: h.descripcion_corte || 'Lote adjudicado',
          contraparteNombre: contraparte?.nombre_completo || (soyTienda ? 'Taller' : 'Tienda'),
          contraparteRol: soyTienda ? 'oficina' : 'tienda',
          soyEmpleadorOTienda: soyTienda,
          cantidad_piezas: Number(h.cantidad_piezas ?? 0),
          pago_por_pieza: Number(h.pago_por_pieza ?? 0),
          monto_total: total,
          monto_pagado: pagado,
          saldo,
          estado_pago: (h.estado_pago as EstadoPago) || estado,
          fecha_inicio: String(h.fecha_inicio || h.fecha_cierre || new Date().toISOString()).slice(0, 10),
          fecha_corte_cobro: h.fecha_corte_cobro ?? null,
          frecuencia_cobro: (h.frecuencia_cobro as FrecuenciaCobro) || 'libre',
          pagado_en: h.pagado_en ?? null,
          modalidad_pago: 'por_pieza',
          abonos,
        };
      });
      this.operacionesAdjudicadas.set(adjLista);

      const mapAsig = (row: any, tabla: 'asignaciones_funcionarios' | 'sub_cortes', refTipo: ReferenciaTipoPago): OperacionFinanciera => {
        const abonos = pagosPorRef.get(`${refTipo}:${row.id}`) ?? [];
        const total = Number(row.monto_neto ?? row.monto_total ?? 0);
        const pagado = abonos.length > 0
          ? abonos.reduce((s, a) => s + Number(a.monto_brl || 0), 0)
          : Number(row.monto_pagado ?? 0);
        const { saldo, estado } = calcularEstadoYSaldo(total, pagado);
        const soyEmpleador = row.empleador_id === uid;
        const contraparte = soyEmpleador ? row.funcionario : row.empleador;
        return {
          id: row.id,
          tabla,
          referenciaTipo: refTipo,
          codigo: row.codigo || (tabla === 'sub_cortes' ? 'SUB' : 'CORTE'),
          titulo: row.descripcion_corte || row.operacion_maquina || 'Corte asignado',
          contraparteNombre: contraparte?.nombre_completo || (soyEmpleador ? 'Operario' : 'Empleador'),
          contraparteRol: soyEmpleador ? 'funcionario' : 'empleador',
          soyEmpleadorOTienda: soyEmpleador,
          cantidad_piezas: Number(row.cantidad_piezas ?? 0),
          pago_por_pieza: Number(row.pago_por_pieza ?? 0),
          monto_total: total,
          monto_pagado: pagado,
          saldo,
          estado_pago: (row.estado_pago as EstadoPago) || estado,
          fecha_inicio: String(row.fecha_inicio || row.created_at || new Date().toISOString()).slice(0, 10),
          fecha_corte_cobro: row.fecha_corte_cobro ?? null,
          frecuencia_cobro: (row.frecuencia_cobro as FrecuenciaCobro) || 'libre',
          pagado_en: row.fecha_cierre ?? row.fecha_liquidacion ?? null,
          modalidad_pago: (row.modalidad_pago as ModalidadPago) || 'por_pieza',
          abonos,
        };
      };

      this.cortesAsignados.set([
        ...((asigRes.data ?? []) as any[]).map(r => mapAsig(r, 'asignaciones_funcionarios', 'asignacion_funcionario')),
        ...((subRes.data ?? []) as any[]).map(r => mapAsig(r, 'sub_cortes', 'sub_corte')),
      ]);

      if (combinados.length && !this.corteSeleccionadoId()) {
        this.corteSeleccionadoId.set(combinados[0].id);
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar los cortes manuales.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  codigoManualDe(c: CorteManual): string {
    return codigoManual(c);
  }

  codigoSubcorteOp(op: RamaOperacion, c: CorteManual, idx: number): string {
    return codigoSubcorte(op, this.codigoManualDe(c), idx);
  }

  codigoDivision(div: DivisionCompaneroBrl, c: CorteManual, idx: number): string {
    return codigoSubcorte(div, this.codigoManualDe(c), idx);
  }

  async copiarCodigo(codigo: string, ev?: Event) {
    ev?.stopPropagation();
    const ok = await copiarTexto(codigo);
    this.notificar(ok ? `Código ${codigo} copiado.` : `No se pudo copiar ${codigo}.`, ok ? 'ok' : 'error');
  }

  async enviarComprobanteManual(item: CorteVista, ev?: Event) {
    ev?.stopPropagation();
    const res = await compartirComprobante({
      codigo: this.codigoManualDe(item.corte),
      titulo: item.corte.descripcion,
      piezas: item.corte.cantidad_piezas,
      bruto: item.total,
      neto: item.cobrado > 0 ? item.cobrado : item.total,
      contraparte: item.corte.taller_nombre || null,
      fecha: item.corte.fecha_ingreso,
    });
    if (res === 'copiado') this.notificar('Comprobante copiado para compartir por WhatsApp.');
    else if (res === 'error') this.notificar('No se pudo compartir el comprobante.', 'error');
  }

  seleccionarCorte(id: string, hacerScroll = false) {
    this.corteSeleccionadoId.set(id);
    this.editandoCorteId.set(null);
    this.etapaAbiertaId.set(null);
    this.verListaCortes.set(false);
    if (hacerScroll && typeof document !== 'undefined') {
      requestAnimationFrame(() => {
        document.getElementById('detalle-corte-activo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  alternarEtapaAbierta(id: string) {
    this.etapaAbiertaId.set(this.etapaAbiertaId() === id ? null : id);
  }

  /** Botón grande del sello: marca la próxima etapa pendiente como acabada. */
  async completarSiguienteEtapa(item: CorteVista) {
    if (!item.siguienteEtapa) return;
    await this.alternarCompletada(item.corte, item.siguienteEtapa);
  }

  nombreEtapa(op: RamaOperacion): string {
    return op.operacion?.trim() || op.maquina || 'Etapa';
  }

  private deslizarAFormNuevoCorte() {
    if (typeof document === 'undefined') return;
    setTimeout(() => {
      document.getElementById('form-nuevo-corte')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  }

  abrirNuevoCorte() {
    if (this.bloqueadoPorPlan()) return;
    this.partesModeloPendientes = [];
    this.operacionesModeloPendientes = [];
    this.guardarComoModelo = false;
    this.nombreModeloNuevo = '';
    this.mostrarFormNuevoCorte.set(true);
    this.deslizarAFormNuevoCorte();
  }

  aplicarPlantillaCorte(p: PlantillaRapida) {
    const d = p.datos ?? {};
    this.nuevoCorte.descripcion = String(d['descripcion'] || p.nombre_corto || '');
    this.nuevoCorte.taller_nombre = String(d['taller_nombre'] || '');
    this.partesModeloPendientes = Array.isArray(d['partes_desglose']) ? d['partes_desglose'].filter(Boolean) : [];
    const opsRaw = Array.isArray(d['operaciones']) ? d['operaciones'] : [];
    // Plantilla nunca fija operario, cantidad, estados ni saldos: todo nace en Pendiente
    this.operacionesModeloPendientes = opsRaw.map((op: any) => ({
      maquina: String(op?.maquina || 'Overlock').trim(),
      operacion: String(op?.operacion || '').trim(),
      partes_incluidas: Array.isArray(op?.partes_incluidas) ? op.partes_incluidas.filter(Boolean) : [],
      pasada: Math.max(1, Number(op?.pasada || 1)),
      pago_por_pieza: Math.max(0, Number(op?.pago_por_pieza || 0)),
    }));
    // Asegurar que máquinas personalizadas de la plantilla aparezcan disponibles en el catálogo local
    for (const op of this.operacionesModeloPendientes) {
      if (this.maquinaFueraDeCatalogo(op.maquina)) {
        this.maquinasPersonalizadas.update(prev => [...prev, { id: `tpl_${op.maquina}`, nombre: op.maquina }]);
      }
    }
    this.guardarComoModelo = false;
    this.mostrarFormNuevoCorte.set(true);
    this.deslizarAFormNuevoCorte();
    this.notificar(`Modelo "${p.nombre_corto}" cargado (${this.operacionesModeloPendientes.length} etapas). Ingresa prendas y asigna responsables.`);
  }

  agregarOperacionModelo() {
    this.operacionesModeloPendientes = [
      ...this.operacionesModeloPendientes,
      { maquina: 'Overlock', operacion: `Detalle ${this.operacionesModeloPendientes.length + 1}`, partes_incluidas: [], pasada: 1, pago_por_pieza: 0 },
    ];
  }

  quitarOperacionModelo(idx: number) {
    this.operacionesModeloPendientes = this.operacionesModeloPendientes.filter((_, i) => i !== idx);
  }

  duplicarCorteExistente(item: CorteVista) {
    if (!this.tienePlanPago()) {
      this.notificar('Renueva tu plan para duplicar estructuras y reactivar tus modelos guardados.', 'error');
      return;
    }
    this.nuevoCorte.descripcion = `${item.corte.descripcion} (copia)`.slice(0, 80);
    this.nuevoCorte.taller_nombre = item.corte.taller_nombre ?? '';
    this.partesModeloPendientes = Array.isArray(item.corte.partes_desglose) ? [...item.corte.partes_desglose] : [];
    this.operacionesModeloPendientes = (item.corte.operaciones ?? []).map(op => ({
      maquina: op.maquina,
      operacion: op.operacion || '',
      partes_incluidas: Array.isArray(op.partes_incluidas) ? [...op.partes_incluidas] : [],
      pasada: Math.max(1, Number(op.pasada || 1)),
      pago_por_pieza: Number(op.pago_por_pieza || 0),
    }));
    this.guardarComoModelo = false;
    this.mostrarFormNuevoCorte.set(true);
    this.deslizarAFormNuevoCorte();
    this.notificar('Estructura duplicada (sin operarios ni saldos). Ajusta prendas y confirma.');
  }

  guardarCorteComoModelo(item: CorteVista) {
    const snap = this.plantillas.snapshotCorteManual(item.corte);
    this.chipsCorte?.abrirGuardarModal(item.corte.descripcion, snap);
  }

  intentarEditarCorte(item: CorteVista) {
    if (this.bloqueadoPorPlan()) return;
    if (item.permisoRequerido) {
      this.notificar('Este corte ya tiene compañeros asignados. Pide permiso antes de editarlo.', 'error');
      return;
    }
    this.editandoCorteId.set(item.corte.id);
    this.borradorCorte = {
      descripcion: item.corte.descripcion,
      taller_nombre: item.corte.taller_nombre ?? '',
      cantidad_piezas: item.corte.cantidad_piezas,
    };
  }

  async guardarEdicionCorte(corte: CorteManual) {
    if (this.bloqueadoPorPlan()) return;
    const desc = this.borradorCorte.descripcion.trim();
    if (!desc) {
      this.notificar('La descripción no puede estar vacía.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const piezas = Math.max(1, Number(this.borradorCorte.cantidad_piezas || 1));
      const taller = this.borradorCorte.taller_nombre.trim() || null;
      const { error } = await this.db
        .from('cortes_manuales')
        .update({ descripcion: desc, taller_nombre: taller, cantidad_piezas: piezas })
        .eq('id', corte.id);

      if (error) throw error;

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, descripcion: desc, taller_nombre: taller, cantidad_piezas: piezas }
            : c
        )
      );
      for (const div of corte.divisiones) {
        if (div.participante_id && div.participante_id !== corte.usuario_id) {
          void this.notifs.emitir({
            receptorId: div.participante_id,
            ambito: 'produccion',
            seccion: 'cortes',
            entidadTipo: 'corte_manual',
            entidadId: corte.id,
            resumen: `Se movió o actualizó el corte "${desc}" (${piezas} pzas).`,
          });
        }
      }
      this.editandoCorteId.set(null);
      this.notificar('Corte actualizado.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo editar el corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async intentarEliminarCorte(item: CorteVista) {
    if (this.bloqueadoPorPlan()) return;
    if (item.permisoRequerido) {
      this.notificar('Este corte tiene compañeros. Solicita permiso antes de eliminarlo.', 'error');
      return;
    }

    if (!confirm(`¿Borrar "${item.corte.descripcion}"?`)) return;

    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales')
        .delete()
        .eq('id', item.corte.id);

      if (error) throw error;

      this.cortes.update(lista => {
        const filtrada = lista.filter(c => c.id !== item.corte.id);
        this.emitirTotalGlobal(filtrada);
        if (this.corteSeleccionadoId() === item.corte.id) {
          this.corteSeleccionadoId.set(filtrada[0]?.id ?? null);
        }
        return filtrada;
      });
      for (const div of item.corte.divisiones) {
        if (div.participante_id && div.participante_id !== item.corte.usuario_id) {
          void this.notifs.emitir({
            receptorId: div.participante_id,
            ambito: 'produccion',
            seccion: 'cortes',
            entidadTipo: 'corte_manual',
            entidadId: item.corte.id,
            resumen: `Se eliminó el corte "${item.corte.descripcion}".`,
          });
        }
      }
      this.notificar('Corte eliminado.', 'ok');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar el corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async solicitarPermisoCambioCorte(corte: CorteManual) {
    this.guardando.set(true);
    try {
      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? {
                ...c,
                divisiones: c.divisiones.map(d =>
                  d.es_titular ? d : { ...d, permiso_cambio_solicitado: true }
                ),
              }
            : c
        )
      );
      this.notificar('Permiso solicitado a los compañeros.');
    } finally {
      this.guardando.set(false);
    }
  }

  async agregarPersonaAlCorte(item: CorteVista, persona: PersonaVinculada) {
    const corte = item.corte;
    const cupo = this.planService.puedeAgregarCompaneroCorte(item.companeros.length);
    if (!cupo.ok) {
      this.notificar(cupo.motivo || 'Alcanzaste el límite de compañeros de tu plan.', 'error');
      return;
    }
    if (persona.id === corte.usuario_id) return;
    if (corte.divisiones.some(d => d.participante_id === persona.id)) {
      this.notificar('Ya está agregado en este corte.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const { data: insertada, error } = await this.db
        .from('cortes_manuales_divisiones')
        .insert({
          corte_id: corte.id,
          creador_id: corte.usuario_id,
          participante_id: persona.id,
          es_titular: false,
          piezas_asignadas: 0,
          monto_brl: 0,
          estado_pago: 'en_espera_de_pago' as EstadoPago,
          estado_trabajo: 'en_proceso' as EstadoTrabajo,
        })
        .select('*')
        .single();

      if (error) throw error;

      const registro: DivisionCompaneroBrl = {
        ...insertada,
        participante_nombre: persona.nombre_completo,
        participante_codigo: persona.codigo_invitacion,
        estado_aceptacion: 'pendiente',
      };

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id ? { ...c, divisiones: [...c.divisiones, registro] } : c
        )
      );
      void this.notifs.emitir({
        receptorId: persona.id,
        ambito: 'produccion',
        seccion: 'cortes',
        entidadTipo: 'division',
        entidadId: corte.id,
        resumen: `Te delegaron participación en el corte "${corte.descripcion}".`,
      });
      this.notificar(`${persona.nombre_completo} agregado al corte.`);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo agregar al corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async buscarCompaneroPorCodigo(item: CorteVista) {
    const codigo = this.codigoBusqueda.trim().toUpperCase();
    if (!codigo) {
      this.notificar('Ingresa el código ID (ej. PRT-XXXXXX).', 'error');
      return;
    }

    this.buscandoCodigo.set(true);
    try {
      const { data, error } = await this.db.rpc('buscar_perfil_por_codigo', { p_codigo: codigo });
      if (error) throw error;

      const perfil = Array.isArray(data) ? data[0] : data;
      if (!perfil?.id) {
        this.notificar('No se encontró un perfil con ese código ID.', 'error');
        return;
      }

      await this.agregarPersonaAlCorte(item, {
        id: perfil.id,
        nombre_completo: perfil.nombre_completo,
        codigo_invitacion: perfil.codigo_invitacion ?? null,
        origen: 'codigo',
      });
      this.codigoBusqueda = '';
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo buscar por código ID.'), 'error');
    } finally {
      this.buscandoCodigo.set(false);
    }
  }

  async copiarInvitacionSinCuenta(corte: CorteManual) {
    const texto = `¡Hola! Sumémonos al corte "${corte.descripcion}" en R$. Crea tu cuenta y pásame tu Código ID (PRT-XXXXXX).`;
    try {
      await navigator.clipboard.writeText(texto);
      this.notificar('Invitación copiada.');
    } catch {
      this.notificar('No se pudo copiar.', 'error');
    }
  }

  async guardarDivision(div: DivisionCompaneroBrl) {
    this.guardando.set(true);
    try {
      const piezas = Math.max(0, Number(div.piezas_asignadas || 0));
      const monto = Math.max(0, Number(div.monto_brl || 0));
      const { error } = await this.db
        .from('cortes_manuales_divisiones')
        .update({ piezas_asignadas: piezas, monto_brl: monto })
        .eq('id', div.id);

      if (error) throw error;
      this.notificar('Reparto en R$ guardado.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar el reparto.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async quitarDivision(corte: CorteManual, div: DivisionCompaneroBrl) {
    if (this.bloqueadoPorPlan()) return;
    // Misma regla que editar/eliminar el corte: con compañeros asignados
    // no se puede quitar a nadie sin permiso (si no, bastaría vaciar el
    // equipo para saltarse la protección y luego borrar el corte).
    const tieneCompaneros = corte.divisiones.some(d => !d.es_titular);
    if (tieneCompaneros && !div.es_titular) {
      this.notificar(
        'Este corte es compartido. Pide permiso antes de quitar a un compañero.',
        'error'
      );
      return;
    }
    if (div.es_titular) return;

    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales_divisiones')
        .delete()
        .eq('id', div.id);

      if (error) throw error;
      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, divisiones: c.divisiones.filter(x => x.id !== div.id) }
            : c
        )
      );
      this.notificar('Quitado del corte.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo quitar.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  alCambiarAsignadoRama(item: CorteVista, op: RamaOperacion, participanteId: string | null) {
    const persona = item.opcionesAsignacion.find(p => p.id === participanteId);
    op.asignado_a_id = participanteId;
    op.asignado_nombre = persona?.nombre_completo ?? null;
    op.asignado_codigo = persona?.codigo_invitacion ?? null;
  }

  cambiarModalidadNuevoCorte(m: ModalidadPago) {
    this.nuevoCorte.modalidad_pago = m;
    if (m === 'mensual_fijo') {
      this.nuevoCorte.frecuencia_cobro = '30_dias';
      this.nuevoCorte.fecha_corte_cobro = sugerirFechaCobro(this.nuevoCorte.fecha_ingreso, '30_dias');
    } else {
      this.nuevoCorte.frecuencia_cobro = 'libre';
      this.nuevoCorte.fecha_corte_cobro = '';
    }
  }

  cambiarFrecuenciaNuevoCorte(f: FrecuenciaCobro) {
    this.nuevoCorte.frecuencia_cobro = f;
    const sugerida = sugerirFechaCobro(this.nuevoCorte.fecha_ingreso, f);
    if (sugerida) this.nuevoCorte.fecha_corte_cobro = sugerida;
  }

  async crearCorte() {
    if (this.bloqueadoPorPlan()) return;
    const desc = this.nuevoCorte.descripcion.trim();
    if (!desc) {
      this.notificar('Escribe el nombre del corte.', 'error');
      return;
    }

    const esFijo = this.nuevoCorte.modalidad_pago === 'mensual_fijo';
    const montoInicial = esFijo ? Math.max(0, Number(this.nuevoCorte.monto_fijo || 0)) : 0;
    if (esFijo && montoInicial <= 0) {
      this.notificar('Ingresa el sueldo o monto fijo mensual mayor a cero.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const uid = await this.resolverUsuarioId();
      if (!uid) return;

      const payload = {
        usuario_id: uid,
        moneda: 'BRL',
        descripcion: desc,
        taller_nombre: this.nuevoCorte.taller_nombre.trim() || null,
        cantidad_piezas: esFijo
          ? Math.max(0, Number(this.nuevoCorte.cantidad_piezas || 0))
          : Math.max(1, Number(this.nuevoCorte.cantidad_piezas || 1)),
        monto_total: montoInicial,
        fecha: this.nuevoCorte.fecha_ingreso,
        fecha_ingreso: this.nuevoCorte.fecha_ingreso,
        modalidad_pago: this.nuevoCorte.modalidad_pago,
        frecuencia_cobro: this.nuevoCorte.frecuencia_cobro,
        fecha_corte_cobro: this.nuevoCorte.fecha_corte_cobro || null,
        partes_desglose: this.partesModeloPendientes,
        estado_trabajo: 'en_proceso' as EstadoTrabajo,
        estado_pago: 'en_espera_de_pago' as EstadoPago,
      };

      const { data, error } = await this.db
        .from('cortes_manuales')
        .insert(payload)
        .select('*')
        .single();

      if (error) throw error;

      const nuevo: CorteManual = {
        ...data,
        operaciones: [],
        divisiones: [],
      };

      if (this.operacionesModeloPendientes.length > 0) {
        const opsPayload = this.operacionesModeloPendientes.map(op => ({
          corte_id: nuevo.id,
          usuario_id: uid,
          asignado_a_id: null,
          maquina: (op.maquina || 'Overlock').trim(),
          operacion: (op.operacion || '').trim(),
          partes_incluidas: op.partes_incluidas ?? [],
          pasada: Math.max(1, Number(op.pasada || 1)),
          cantidad_piezas: nuevo.cantidad_piezas || 0,
          piezas_defecto: 0,
          pago_por_pieza: Math.max(0, Number(op.pago_por_pieza || 0)),
          estado: 'pendiente' as EstadoEtapa,
          completada: false,
          completada_en: null,
        }));
        const { data: opsInsertadas, error: errOps } = await this.db
          .from('cortes_manuales_operaciones')
          .insert(opsPayload)
          .select('*');
        if (errOps) {
          console.error('[CortesManuales.crearCorte.operaciones]', {
            code: errOps.code,
            message: errOps.message,
            details: errOps.details,
          });
          this.notificar(mensajeAmigable(errOps, 'El corte se creó, pero algunas etapas no se guardaron.'), 'error');
        } else if (Array.isArray(opsInsertadas)) {
          nuevo.operaciones = opsInsertadas as RamaOperacion[];
          const totOps = nuevo.operaciones.reduce((a, o) => a + (Number(o.cantidad_piezas || 0) * Number(o.pago_por_pieza || 0)), 0);
          if (totOps > 0) {
            nuevo.monto_total = Number(totOps.toFixed(2));
            await this.db.from('cortes_manuales').update({ monto_total: nuevo.monto_total }).eq('id', nuevo.id);
          }
        }
      }

      if (this.guardarComoModelo && this.tienePlanPago()) {
        const nombreModelo = (this.nombreModeloNuevo.trim() || desc).slice(0, 40);
        try {
          await this.plantillas.crear(
            'corte_manual',
            nombreModelo,
            this.plantillas.snapshotCorteManual({
              descripcion: desc,
              taller_nombre: payload.taller_nombre,
              cantidad_piezas: payload.cantidad_piezas,
              operaciones: nuevo.operaciones,
              monto_total: nuevo.monto_total,
            }),
            uid,
          );
        } catch (errMod: any) {
          console.error('[CortesManuales.crearCorte.plantilla]', {
            code: errMod?.code,
            message: errMod?.message,
            details: errMod?.details,
          });
          this.notificar(mensajeAmigable(errMod, 'El corte se creó, pero no se pudo guardar la plantilla.'), 'error');
        }
      }

      this.cortes.update(prev => {
        const actualizada = [nuevo, ...prev];
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });
      this.corteSeleccionadoId.set(nuevo.id);
      this.mostrarFormNuevoCorte.set(false);
      this.nuevoCorte.descripcion = '';
      this.nuevoCorte.taller_nombre = '';
      this.operacionesModeloPendientes = [];
      this.guardarComoModelo = false;
      this.nombreModeloNuevo = '';
      this.notificar(`Corte "${nuevo.descripcion}" creado.`);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo crear el corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async agregarRama(corte: CorteManual, preset?: PresetOperacion) {
    if (this.bloqueadoPorPlan()) return;
    this.guardando.set(true);
    try {
      const payload = {
        corte_id: corte.id,
        usuario_id: corte.usuario_id,
        maquina: preset?.maquina === 'Otro' ? 'Overlock' : (preset?.maquina ?? 'Overlock'),
        operacion: preset?.operacion ?? '',
        cantidad_piezas: corte.cantidad_piezas || 0,
        piezas_defecto: 0,
        pago_por_pieza: 0,
        estado: 'pendiente' as EstadoEtapa,
        completada: false,
        completada_en: null,
      };

      const { data, error } = await this.db
        .from('cortes_manuales_operaciones')
        .insert(payload)
        .select('*')
        .single();

      if (error) throw error;

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? {
                ...c,
                estado_trabajo: 'en_proceso',
                operaciones: [...c.operaciones, data as RamaOperacion],
              }
            : c
        )
      );
      await this.sincronizarTotalesCorte(corte.id);
      this.notificar('Rama agregada.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo agregar la rama.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async guardarMaquinaPersonalizada(op: RamaOperacion, nombreRaw?: string) {
    const limpio = String(nombreRaw ?? this.otraMaquinaInput[op.id] ?? '').trim().replace(/\s+/g, ' ');
    if (limpio.length < 2) {
      this.notificar('Escribe el nombre de la máquina u oficio (mínimo 2 caracteres).', 'error');
      return;
    }
    const existente = this.maquinasCatalogo().find(m => m.toLowerCase() === limpio.toLowerCase() && m !== 'Otro');
    if (existente) {
      op.maquina = existente;
      this.otraMaquinaInput[op.id] = '';
      this.notificar(`"${existente}" ya estaba en tu catálogo y fue seleccionada.`);
      return;
    }

    const uid = this.uidCargado || (await this.resolverUsuarioId());
    if (!uid) return;
    this.guardandoMaquina.set(true);
    try {
      const { data, error } = await this.db
        .from('maquinas_usuario')
        .insert({ usuario_id: uid, nombre: limpio })
        .select('id, nombre')
        .single();
      if (error) {
        console.error('[CortesManuales.guardarMaquinaPersonalizada]', {
          code: error.code,
          message: error.message,
          details: error.details,
        });
        throw error;
      }
      this.maquinasPersonalizadas.update(prev => [...prev, data as { id: string; nombre: string }]);
      op.maquina = (data as any).nombre;
      this.otraMaquinaInput[op.id] = '';
      this.notificar(`Máquina "${op.maquina}" guardada en tu catálogo.`);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar la máquina personalizada.'), 'error');
    } finally {
      this.guardandoMaquina.set(false);
    }
  }

  async cambiarEstadoRama(corte: CorteManual, op: RamaOperacion, nuevoEstadoEtapa: EstadoEtapa) {
    if (this.bloqueadoPorPlan()) return;
    const completada = nuevoEstadoEtapa === 'terminado';
    const completadaEn = completada ? (op.completada_en ?? new Date().toISOString()) : null;
    const nuevoEstadoCorte: EstadoTrabajo =
      completada && corte.operaciones.every(r => (r.id === op.id ? true : r.completada))
        ? 'acabado'
        : 'en_proceso';

    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales_operaciones')
        .update({ estado: nuevoEstadoEtapa, completada, completada_en: completadaEn })
        .eq('id', op.id);
      if (error) {
        console.error('[CortesManuales.cambiarEstadoRama]', {
          code: error.code,
          message: error.message,
          details: error.details,
        });
        throw error;
      }
      op.estado = nuevoEstadoEtapa;
      op.completada = completada;
      op.completada_en = completadaEn;

      let totalCalculado = 0;
      const subtotalOp = this.calcularSubtotalRama(op);
      this.cortes.update(lista => {
        const actualizada = lista.map(c => {
          if (c.id !== corte.id) return c;
          const operaciones = c.operaciones.map(r =>
            r.id === op.id ? { ...r, estado: nuevoEstadoEtapa, completada, completada_en: completadaEn } : r
          );
          totalCalculado = Number(
            operaciones.reduce((acc, r) => acc + this.calcularSubtotalRama(r), 0).toFixed(2)
          );
          return { ...c, operaciones, estado_trabajo: nuevoEstadoCorte, monto_total: totalCalculado };
        });
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });
      await this.db
        .from('cortes_manuales')
        .update({ estado_trabajo: nuevoEstadoCorte, monto_total: totalCalculado })
        .eq('id', corte.id);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar el estado de la etapa.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async guardarRama(corte: CorteManual, op: RamaOperacion) {
    if (this.bloqueadoPorPlan()) return;
    if (op.maquina === 'Otro' && this.otraMaquinaInput[op.id]?.trim()) {
      await this.guardarMaquinaPersonalizada(op, this.otraMaquinaInput[op.id]);
    }
    this.guardando.set(true);
    try {
      const est = this.estadoDeRama(op);
      const completada = est === 'terminado';
      const { error } = await this.db
        .from('cortes_manuales_operaciones')
        .update({
          maquina: op.maquina === 'Otro' ? 'Otro' : op.maquina.trim(),
          operacion: op.operacion.trim(),
          partes_incluidas: op.partes_incluidas ?? [],
          pasada: Math.max(1, Number(op.pasada || 1)),
          asignado_a_id: op.asignado_a_id ?? null,
          cantidad_piezas: Math.max(0, Number(op.cantidad_piezas || 0)),
          piezas_defecto: Math.max(0, Number(op.piezas_defecto || 0)),
          pago_por_pieza: Math.max(0, Number(op.pago_por_pieza || 0)),
          estado: est,
          completada,
        })
        .eq('id', op.id);

      if (error) {
        console.error('[CortesManuales.guardarRama]', {
          code: error.code,
          message: error.message,
          details: error.details,
        });
        throw error;
      }
      await this.sincronizarTotalesCorte(corte.id);
      if (op.asignado_a_id && op.asignado_a_id !== this.uidCargado) {
        void this.notifs.emitir({
          receptorId: op.asignado_a_id,
          ambito: 'produccion',
          seccion: 'cortes',
          entidadTipo: 'operacion',
          entidadId: op.id,
          resumen: `Sub-corte asignado en "${corte.descripcion}": ${op.operacion.trim() || op.maquina} (${op.cantidad_piezas || 0} pzas).`,
        });
      }
      this.notificar('Etapa guardada.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar la etapa.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async alternarCompletada(corte: CorteManual, op: RamaOperacion) {
    if (this.bloqueadoPorPlan()) return;
    const ibaACompletar = !op.completada;
    const nuevoEstadoEtapa: EstadoEtapa = ibaACompletar ? 'terminado' : 'pendiente';
    const nuevoEstado: EstadoTrabajo =
      ibaACompletar && corte.operaciones.every(r => (r.id === op.id ? true : r.completada))
        ? 'acabado'
        : 'en_proceso';

    this.guardando.set(true);
    try {
      const completadaEn = ibaACompletar ? new Date().toISOString() : null;
      const { error } = await this.db
        .from('cortes_manuales_operaciones')
        .update({ estado: nuevoEstadoEtapa, completada: ibaACompletar, completada_en: completadaEn })
        .eq('id', op.id);

      if (error) {
        console.error('[CortesManuales.alternarCompletada]', {
          code: error.code,
          message: error.message,
          details: error.details,
        });
        throw error;
      }

      let totalCalculado = 0;
      const subtotalOp = this.calcularSubtotalRama(op);

      this.cortes.update(lista => {
        const actualizada = lista.map(c => {
          if (c.id !== corte.id) return c;
          const operaciones = c.operaciones.map(r =>
            r.id === op.id ? { ...r, estado: nuevoEstadoEtapa, completada: ibaACompletar, completada_en: completadaEn } : r
          );
          totalCalculado = Number(
            operaciones.reduce((acc, r) => acc + this.calcularSubtotalRama(r), 0).toFixed(2)
          );
          return { ...c, operaciones, estado_trabajo: nuevoEstado, monto_total: totalCalculado };
        });
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });

      await this.db
        .from('cortes_manuales')
        .update({
          estado_trabajo: nuevoEstado,
          monto_total: totalCalculado,
        })
        .eq('id', corte.id);

      const destOp = op.asignado_a_id && op.asignado_a_id !== this.uidCargado
        ? op.asignado_a_id
        : (corte.usuario_id !== this.uidCargado ? corte.usuario_id : null);
      if (destOp) {
        void this.notifs.emitir({
          receptorId: destOp,
          ambito: 'produccion',
          seccion: 'cortes',
          entidadTipo: 'operacion',
          entidadId: op.id,
          resumen: ibaACompletar
            ? `Operación terminada en "${corte.descripcion}": ${op.operacion.trim() || op.maquina}.`
            : `Operación reabierta en "${corte.descripcion}": ${op.operacion.trim() || op.maquina}.`,
        });
      }

      if (ibaACompletar) {
        this.notificar(
          `"${op.operacion.trim() || op.maquina}" acabado (+R$ ${subtotalOp.toFixed(2)}).`,
          'ok'
        );
      } else {
        const extraPago = corte.estado_pago === 'pagado' ? ' (¡Corte figuraba como Pagado!)' : '';
        this.notificar(
          `"${op.operacion.trim() || op.maquina}" desmarcado${extraPago}.`,
          'error'
        );
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo cambiar el estado.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async eliminarRama(corte: CorteManual, op: RamaOperacion) {
    if (this.bloqueadoPorPlan()) return;
    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales_operaciones')
        .delete()
        .eq('id', op.id);

      if (error) throw error;

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, operaciones: c.operaciones.filter(r => r.id !== op.id) }
            : c
        )
      );
      await this.sincronizarTotalesCorte(corte.id);
      if (op.asignado_a_id && op.asignado_a_id !== this.uidCargado) {
        void this.notifs.emitir({
          receptorId: op.asignado_a_id,
          ambito: 'produccion',
          seccion: 'cortes',
          entidadTipo: 'operacion',
          entidadId: op.id,
          resumen: `Se eliminó la operación "${op.operacion.trim() || op.maquina}" en "${corte.descripcion}".`,
        });
      }
      this.notificar('Rama eliminada.', 'error');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar la rama.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async actualizarProgramacionCobro(corte: CorteManual, fechaCobro: string, frecuencia: FrecuenciaCobro) {
    if (this.bloqueadoPorPlan()) return;
    this.guardando.set(true);
    try {
      const fechaNorm = fechaCobro?.trim() || null;
      const { error } = await this.db
        .from('cortes_manuales')
        .update({ fecha_corte_cobro: fechaNorm, frecuencia_cobro: frecuencia })
        .eq('id', corte.id);
      if (error) throw error;

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id ? { ...c, fecha_corte_cobro: fechaNorm, frecuencia_cobro: frecuencia } : c
        )
      );
      this.notificar('Fecha y ciclo de cobro actualizados.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar la fecha de cobro.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async registrarAbono(corte: CorteManual, liquidarTotal = false) {
    if (this.bloqueadoPorPlan()) return;
    const total = this.calcularTotalCorte(corte);
    const yaPagado = Number(corte.monto_pagado || 0);
    const pendiente = Math.max(0, Number((total - yaPagado).toFixed(2)));
    const monto = liquidarTotal ? pendiente : Number(this.abonoForm.monto || 0);

    if (!(monto > 0)) {
      this.notificar(liquidarTotal ? 'No hay saldo pendiente por liquidar.' : 'Ingresa un monto mayor a cero.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const uid = await this.resolverUsuarioId();
      if (!uid) return;
      const fechaPago = this.abonoForm.pagado_en || new Date().toISOString().slice(0, 10);

      const { data: pagoRow, error: pagoErr } = await this.db
        .from('liquidaciones_pagos')
        .insert({
          usuario_id: uid,
          referencia_tipo: 'corte_manual',
          referencia_id: corte.id,
          monto_brl: monto,
          pagado_en: fechaPago,
          nota: this.abonoForm.nota.trim() || (liquidarTotal ? 'Liquidación total' : 'Abono parcial'),
        })
        .select('*')
        .single();
      if (pagoErr) throw pagoErr;

      const nuevosAbonos = [pagoRow as LiquidacionPago, ...(corte.abonos ?? [])];
      const suma = nuevosAbonos.reduce((s, a) => s + Number(a.monto_brl || 0), 0);
      const { pagado, estado } = calcularEstadoYSaldo(total, suma);
      const pagadoEn = estado === 'pagado' ? new Date().toISOString() : null;

      const { error: updErr } = await this.db
        .from('cortes_manuales')
        .update({ monto_pagado: pagado, estado_pago: estado, pagado_en: pagadoEn })
        .eq('id', corte.id);
      if (updErr) throw updErr;

      this.cortes.update(lista => {
        const actualizada = lista.map(c =>
          c.id === corte.id
            ? { ...c, abonos: nuevosAbonos, monto_pagado: pagado, estado_pago: estado, pagado_en: pagadoEn }
            : c
        );
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });

      this.abonoForm = { monto: 0, pagado_en: new Date().toISOString().slice(0, 10), nota: '' };
      this.notificar(estado === 'pagado' ? 'Liquidación total registrada.' : 'Abono parcial registrado.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo registrar el abono.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async actualizarFechaOperacion(op: OperacionFinanciera, fechaCobro: string, frecuencia: FrecuenciaCobro) {
    if (this.bloqueadoPorPlan()) return;
    this.guardando.set(true);
    try {
      const fechaNorm = fechaCobro?.trim() || null;
      const { error } = await this.db
        .from(op.tabla)
        .update({ fecha_corte_cobro: fechaNorm, frecuencia_cobro: frecuencia })
        .eq('id', op.id);
      if (error) throw error;

      const patch = (lista: OperacionFinanciera[]) =>
        lista.map(x => (x.id === op.id ? { ...x, fecha_corte_cobro: fechaNorm, frecuencia_cobro: frecuencia } : x));
      if (op.tabla === 'historial_operaciones') this.operacionesAdjudicadas.update(patch);
      else this.cortesAsignados.update(patch);

      this.notificar('Fecha y ciclo de cobro actualizados.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar la fecha de cobro.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async registrarAbonoOperacion(op: OperacionFinanciera, liquidarTotal = false) {
    if (this.bloqueadoPorPlan()) return;
    const monto = liquidarTotal ? op.saldo : Number(this.abonoForm.monto || 0);
    if (!(monto > 0)) {
      this.notificar(liquidarTotal ? 'No hay saldo pendiente por liquidar.' : 'Ingresa un monto mayor a cero.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const uid = await this.resolverUsuarioId();
      if (!uid) return;
      const fechaPago = this.abonoForm.pagado_en || new Date().toISOString().slice(0, 10);
      const ahora = new Date().toISOString();

      const { data: pagoRow, error: pagoErr } = await this.db
        .from('liquidaciones_pagos')
        .insert({
          usuario_id: uid,
          referencia_tipo: op.referenciaTipo,
          referencia_id: op.id,
          monto_brl: monto,
          pagado_en: fechaPago,
          nota: this.abonoForm.nota.trim() || (liquidarTotal ? 'Liquidación total' : 'Abono parcial'),
        })
        .select('*')
        .single();
      if (pagoErr) throw pagoErr;

      const nuevosAbonos = [pagoRow as LiquidacionPago, ...op.abonos];
      const suma = nuevosAbonos.reduce((s, a) => s + Number(a.monto_brl || 0), 0);
      const { pagado, saldo, estado } = calcularEstadoYSaldo(op.monto_total, suma);

      const upd: Record<string, unknown> = { monto_pagado: pagado, estado_pago: estado };
      if (op.tabla === 'historial_operaciones') {
        upd['pagado_en'] = estado === 'pagado' ? ahora : null;
      } else if (op.tabla === 'sub_cortes') {
        upd['fecha_liquidacion'] = estado === 'pagado' ? ahora : null;
      } else if (op.tabla === 'asignaciones_funcionarios' && estado === 'pagado') {
        upd['estado'] = 'Cerrado';
        upd['fecha_cierre'] = ahora;
      }

      const { error: updErr } = await this.db.from(op.tabla).update(upd).eq('id', op.id);
      if (updErr) throw updErr;

      const patch = (lista: OperacionFinanciera[]) =>
        lista.map(x =>
          x.id === op.id
            ? { ...x, abonos: nuevosAbonos, monto_pagado: pagado, saldo, estado_pago: estado }
            : x
        );
      if (op.tabla === 'historial_operaciones') this.operacionesAdjudicadas.update(patch);
      else this.cortesAsignados.update(patch);

      this.abonoForm = { monto: 0, pagado_en: new Date().toISOString().slice(0, 10), nota: '' };
      this.notificar(estado === 'pagado' ? 'Liquidación total registrada.' : 'Abono parcial registrado.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo registrar el pago.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async cambiarEstadoPago(corte: CorteManual, nuevoPago: EstadoPago) {
    if (this.bloqueadoPorPlan()) return;
    const anterior = corte.estado_pago;
    if (anterior === nuevoPago) return;

    this.guardando.set(true);
    try {
      const pagadoEn = nuevoPago === 'pagado' ? new Date().toISOString() : null;
      const { error } = await this.db
        .from('cortes_manuales')
        .update({ estado_pago: nuevoPago, pagado_en: pagadoEn })
        .eq('id', corte.id);

      if (error) throw error;

      const etiquetaNueva =
        nuevoPago === 'pagado' ? 'Pagado' : nuevoPago === 'parcial' ? 'Parcial' : 'Espera pago';

      for (const div of corte.divisiones) {
        if (div.participante_id && div.participante_id !== this.uidCargado) {
          void this.notifs.emitir({
            receptorId: div.participante_id,
            ambito: 'produccion',
            seccion: 'cortes',
            entidadTipo: 'corte_manual',
            entidadId: corte.id,
            resumen: `Estado de pago de "${corte.descripcion}" actualizado a ${etiquetaNueva}.`,
          });
        }
      }

      this.cortes.update(lista => {
        const actualizada = lista.map(c =>
          c.id === corte.id ? { ...c, estado_pago: nuevoPago, pagado_en: pagadoEn } : c
        );
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });

      if (anterior === 'pagado' && nuevoPago !== 'pagado') {
        this.notificar(
          `Quitaste "Pagado" de "${corte.descripcion}" -> "${etiquetaNueva}".`,
          'error'
        );
      } else {
        this.notificar(`Cobro: "${etiquetaNueva}".`, 'ok');
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar el cobro.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  private async sincronizarTotalesCorte(corteId: string) {
    const actual = this.cortes().find(c => c.id === corteId);
    if (!actual) return;

    const total = this.calcularTotalCorte(actual);
    const todasHechas =
      actual.operaciones.length > 0 && actual.operaciones.every(r => r.completada);
    const estadoTrabajo: EstadoTrabajo = todasHechas ? 'acabado' : 'en_proceso';

    this.cortes.update(lista => {
      const actualizada = lista.map(c =>
        c.id === corteId ? { ...c, monto_total: total, estado_trabajo: estadoTrabajo } : c
      );
      this.emitirTotalGlobal(actualizada);
      return actualizada;
    });

    await this.db
      .from('cortes_manuales')
      .update({ monto_total: total, estado_trabajo: estadoTrabajo })
      .eq('id', corteId);
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}