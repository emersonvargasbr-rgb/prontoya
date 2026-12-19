import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import {
  OPCIONES_ALOJAMIENTO,
  OPCIONES_PAGO,
  OPCIONES_TURNO,
  nombreMaquina,
} from '../../../core/utils/catalogos';
import { UI, abrirWhatsApp, mensajeAmigable, moneda } from '../../../core/utils/helpers';
import {
  ContraofertaPropuesta,
  TipoPropuesta,
  beneficiosCondiciones,
  calcularCoincidencias,
  claseEstadoPropuesta,
  etiquetaEstadoPropuesta,
  resumenCondiciones,
  resumenWhatsappPropuesta,
  urgenciaVencimientoPropuesta,
} from '../../../core/utils/propuestas';
import { PropuestaItem, PropuestasService, WhatsappPropuestaInfo } from '../../../core/services/propuestas.service';
import { AvatarComponent } from '../avatar.component';
import { IconComponent } from '../icon.component';
import { Aviso, ToastComponent } from '../toast.component';
import { ModalPropuestaComponent } from '../modal-propuesta/modal-propuesta.component';

type FiltroTipo = 'todas' | TipoPropuesta;
type FiltroEstado = 'recibidas' | 'enviadas' | 'aceptadas' | 'historial';

const MOTIVOS_REPORTE = [
  'Condiciones engañosas o falsas',
  'Insultos, acoso o falta de respeto',
  'Spam o intento de estafa',
  'Incumplimiento grave de acuerdo',
];

@Component({
  selector: 'app-bandeja-propuestas',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    AvatarComponent,
    IconComponent,
    ToastComponent,
    ModalPropuestaComponent,
  ],
  templateUrl: './bandeja-propuestas.component.html',
})
export class BandejaPropuestasComponent implements OnInit, OnChanges {
  readonly ui = UI;
  readonly moneda = moneda;
  readonly nombreMaquina = nombreMaquina;
  readonly opcPago = OPCIONES_PAGO;
  readonly opcAlojamiento = OPCIONES_ALOJAMIENTO;
  readonly opcTurno = OPCIONES_TURNO;
  readonly motivosReporte = MOTIVOS_REPORTE;

  readonly claseEstadoPropuesta = claseEstadoPropuesta;
  readonly etiquetaEstadoPropuesta = etiquetaEstadoPropuesta;

  private perfilSig = signal<any>(null);
  @Input() usuarioId = '';
  @Input() set perfil(v: any) { this.perfilSig.set(v ?? null); }
  get perfil(): any { return this.perfilSig(); }
  @Input() extraRecibidasCount = 0;
  @Input() extraEnviadasCount = 0;
  @Output() cambio = new EventEmitter<void>();
  @Output() pendientesCambio = new EventEmitter<number>();

  cargando = signal(true);
  procesandoId = signal<string | null>(null);
  aviso = signal<Aviso | null>(null);
  propuestas = signal<PropuestaItem[]>([]);
  whatsappCache = signal<Record<string, WhatsappPropuestaInfo>>({});

  filtroTipo = signal<FiltroTipo>('todas');
  filtroEstado = signal<FiltroEstado>('recibidas');

  // Modales de acción
  propuestaAceptar = signal<PropuestaItem | null>(null);
  pausarAnuncioAlAceptar = signal(true);

  propuestaAjuste = signal<PropuestaItem | null>(null);
  formAjuste = {
    pago_por_pieza: null as number | null,
    cantidad_piezas: null as number | null,
    modalidad_pago: 'por_pieza',
    modalidad_alojamiento: 'cama_fuera',
    turno: 'Diurno',
    nota: '',
  };

  propuestaEditar = signal<PropuestaItem | null>(null);

  propuestaReportar = signal<PropuestaItem | null>(null);
  motivoReporte = signal(MOTIVOS_REPORTE[0]);
  detalleReporte = signal('');

  // ============================================================== DERIVADOS
  rolActual = computed(() => String(this.perfilSig()?.rol || ''));
  esFuncionario = computed(() => this.rolActual() === 'funcionario');

  private esPendienteVigente(p: PropuestaItem): boolean {
    return p.estado === 'pendiente' && new Date(p.expira_en).getTime() > Date.now();
  }

  private enHistorial(p: PropuestaItem): boolean {
    if (p.estado === 'pendiente') {
      return new Date(p.expira_en).getTime() <= Date.now();
    }
    return p.estado !== 'aceptada';
  }

  private tipoEfectivo = computed<FiltroTipo>(() =>
    this.esFuncionario() ? 'empleo' : this.filtroTipo(),
  );

  contadoresTipo = computed(() => {
    const vig = this.propuestas().filter(p => this.esPendienteVigente(p));
    return {
      todas: vig.length,
      empleo: vig.filter(p => p.tipo === 'empleo').length,
      lote: vig.filter(p => p.tipo === 'lote').length,
      corte: vig.filter(p => p.tipo === 'corte').length,
    };
  });

  mostrarTabCorte = computed(() => !this.esFuncionario() && this.contadoresTipo().corte > 0);

  pendientesRecibidasCount = computed(() =>
    this.propuestas().filter(p => !p.soyEmisor && this.esPendienteVigente(p)).length
  );

  porVencer24h = computed(() => {
    const urgentes = this.propuestas().filter(
      p => this.esPendienteVigente(p) && urgenciaVencimientoPropuesta(p.expira_en, p.estado)?.porVencer,
    );
    return {
      total: urgentes.length,
      recibidas: urgentes.filter(p => !p.soyEmisor).length,
      enviadas: urgentes.filter(p => p.soyEmisor).length,
    };
  });

  contadoresEstado = computed(() => {
    const tipo = this.tipoEfectivo();
    const base = tipo === 'todas' ? this.propuestas() : this.propuestas().filter(p => p.tipo === tipo);
    return {
      recibidas: base.filter(p => !p.soyEmisor && this.esPendienteVigente(p)).length,
      enviadas: base.filter(p => p.soyEmisor && this.esPendienteVigente(p)).length,
      aceptadas: base.filter(p => p.estado === 'aceptada').length,
      historial: base.filter(p => this.enHistorial(p)).length,
    };
  });

  listaFiltrada = computed(() => {
    const tipo = this.tipoEfectivo();
    const estado = this.filtroEstado();
    return this.propuestas().filter(p => {
      if (tipo !== 'todas' && p.tipo !== tipo) return false;
      if (estado === 'recibidas') return !p.soyEmisor && this.esPendienteVigente(p);
      if (estado === 'enviadas') return p.soyEmisor && this.esPendienteVigente(p);
      if (estado === 'aceptadas') return p.estado === 'aceptada';
      return this.enHistorial(p);
    });
  });

  sinContenidoEnPestana = computed(() => {
    if (this.listaFiltrada().length > 0) return false;
    if (this.filtroEstado() === 'recibidas' && this.extraRecibidasCount > 0) return false;
    if (this.filtroEstado() === 'enviadas' && this.extraEnviadasCount > 0) return false;
    return true;
  });

  otrasPendientesMismoTipo = computed(() => {
    const objetivo = this.propuestaAceptar();
    if (!objetivo) return 0;
    return this.propuestas().filter(
      p => !p.soyEmisor
        && p.id !== objetivo.id
        && p.tipo === objetivo.tipo
        && this.esPendienteVigente(p),
    ).length;
  });

  constructor(private propuestasService: PropuestasService) {}

  ngOnInit(): void {
    if (this.usuarioId) void this.cargar();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['usuarioId'] && this.usuarioId && !changes['usuarioId'].firstChange) {
      void this.cargar();
    }
  }

  async cargar() {
    if (!this.usuarioId) return;
    this.cargando.set(true);
    try {
      const lista = await this.propuestasService.listar(this.usuarioId);
      this.propuestas.set(lista);
      this.pendientesCambio.emit(this.pendientesRecibidasCount());
      await this.precargarWhatsappVisibles(lista);
    } catch (e: any) {
      console.error('Error cargando propuestas:', e);
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar las propuestas.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  private async precargarWhatsappVisibles(lista: PropuestaItem[]) {
    const relevantes = lista.filter(
      p => p.estado === 'aceptada' || (this.esPendienteVigente(p) && p.whatsapp_habilitado_receptor),
    );
    if (!relevantes.length) return;
    const entradas = await Promise.all(
      relevantes.slice(0, 20).map(async p => {
        try {
          const info = await this.propuestasService.obtenerWhatsapp(p.id);
          return [p.id, info] as const;
        } catch {
          return null;
        }
      }),
    );
    const mapa: Record<string, WhatsappPropuestaInfo> = {};
    for (const item of entradas) {
      if (item) mapa[item[0]] = item[1];
    }
    this.whatsappCache.set(mapa);
  }

  // =============================================================== PRESENTACIÓN
  etiquetaTipo(tipo: TipoPropuesta): string {
    return tipo === 'empleo' ? 'Empleo' : tipo === 'lote' ? 'Lote' : 'Corte';
  }

  claseTipo(tipo: TipoPropuesta): string {
    return tipo === 'empleo'
      ? 'bg-violet-50 text-violet-800'
      : tipo === 'lote'
        ? 'bg-sky-50 text-sky-800'
        : 'bg-teal-50 text-teal-800';
  }

  coincidenciasDe(p: PropuestaItem) {
    return calcularCoincidencias(p, this.perfil);
  }

  resumenDe(p: PropuestaItem) {
    return resumenCondiciones(p.condiciones, p.tipo);
  }

  beneficiosDe(p: PropuestaItem) {
    return beneficiosCondiciones(p.condiciones);
  }

  estadoVisual(p: PropuestaItem): string {
    if (p.estado === 'pendiente' && new Date(p.expira_en).getTime() <= Date.now()) {
      return 'expirada';
    }
    return p.estado;
  }

  urgenciaDe(p: PropuestaItem) {
    return urgenciaVencimientoPropuesta(p.expira_en, this.estadoVisual(p));
  }

  whatsappDisponible(p: PropuestaItem): boolean {
    const cache = this.whatsappCache()[p.id];
    if (cache) return cache.habilitado;
    return p.whatsapp_habilitado_receptor || p.estado === 'aceptada';
  }

  // =================================================================== ACCIONES
  async toggleWhatsapp(p: PropuestaItem) {
    if (p.soyEmisor || this.procesandoId()) return;
    const nuevoValor = !p.whatsapp_habilitado_receptor;
    this.procesandoId.set(p.id);
    try {
      await this.propuestasService.toggleWhatsappReceptor(p.id, nuevoValor);
      this.propuestas.update(lista =>
        lista.map(item =>
          item.id === p.id
            ? {
                ...item,
                whatsapp_habilitado_receptor: nuevoValor,
                whatsapp_habilitado_en: nuevoValor ? new Date().toISOString() : null,
              }
            : item,
        ),
      );
      if (nuevoValor) {
        const info = await this.propuestasService.obtenerWhatsapp(p.id).catch(() => null);
        if (info) this.whatsappCache.update(c => ({ ...c, [p.id]: info }));
      } else {
        this.whatsappCache.update(c => {
          const copia = { ...c };
          delete copia[p.id];
          return copia;
        });
      }
      this.notificar(
        nuevoValor
          ? 'WhatsApp habilitado para esta propuesta. Ya pueden conversar antes de aceptar.'
          : 'WhatsApp revocado para esta propuesta.',
      );
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar el permiso de WhatsApp.'), 'error');
    } finally {
      this.procesandoId.set(null);
    }
  }

  async abrirWhatsapp(p: PropuestaItem) {
    if (this.procesandoId()) return;
    this.procesandoId.set(p.id);
    try {
      const info = await this.propuestasService.obtenerWhatsapp(p.id);
      this.whatsappCache.update(c => ({ ...c, [p.id]: info }));
      if (!info.habilitado || !info.telefono) {
        this.notificar(info.motivo || 'El contacto por WhatsApp aún no está habilitado.', 'error');
        return;
      }
      const concepto = resumenWhatsappPropuesta(p);
      if (!abrirWhatsApp(info.telefono, info.nombre ?? p.contraparte?.nombre_completo ?? '', concepto)) {
        this.notificar('La contraparte no tiene un número válido registrado.', 'error');
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo abrir WhatsApp.'), 'error');
    } finally {
      this.procesandoId.set(null);
    }
  }

  abrirPedirAjuste(p: PropuestaItem) {
    const c = p.condiciones ?? {};
    this.formAjuste = {
      pago_por_pieza: c.pago_por_pieza ?? null,
      cantidad_piezas: c.cantidad_piezas ?? null,
      modalidad_pago: c.modalidad_pago ?? 'por_pieza',
      modalidad_alojamiento: c.modalidad_alojamiento ?? 'cama_fuera',
      turno: c.turno ?? 'Diurno',
      nota: p.contraoferta?.nota ?? '',
    };
    this.propuestaAjuste.set(p);
  }

  async enviarAjuste() {
    const p = this.propuestaAjuste();
    if (!p || this.procesandoId()) return;
    if (!this.formAjuste.nota.trim() && !(Number(this.formAjuste.pago_por_pieza) > 0)) {
      this.notificar('Indica el ajuste solicitado o un nuevo valor de pago.', 'error');
      return;
    }

    this.procesandoId.set(p.id);
    try {
      const contraoferta: ContraofertaPropuesta = {
        pago_por_pieza: Number(this.formAjuste.pago_por_pieza) > 0 ? Number(this.formAjuste.pago_por_pieza) : null,
        cantidad_piezas: Number(this.formAjuste.cantidad_piezas) > 0 ? Number(this.formAjuste.cantidad_piezas) : null,
        modalidad_pago: this.formAjuste.modalidad_pago,
        modalidad_alojamiento: this.formAjuste.modalidad_alojamiento,
        turno: this.formAjuste.turno,
        nota: this.formAjuste.nota.trim() || null,
        solicitado_por: this.usuarioId,
      };
      await this.propuestasService.pedirAjuste(p.id, contraoferta);
      this.propuestaAjuste.set(null);
      this.notificar('Solicitud de ajuste enviada al emisor.');
      await this.cargar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo enviar la solicitud de ajuste.'), 'error');
    } finally {
      this.procesandoId.set(null);
    }
  }

  abrirEditarEmisor(p: PropuestaItem) {
    this.propuestaEditar.set(p);
  }

  async onPropuestaActualizada() {
    this.propuestaEditar.set(null);
    this.notificar('Condiciones de la propuesta actualizadas.');
    await this.cargar();
    this.cambio.emit();
  }

  async retirar(p: PropuestaItem) {
    if (!confirm('¿Retirar esta propuesta pendiente?')) return;
    this.procesandoId.set(p.id);
    try {
      await this.propuestasService.retirar(p.id);
      this.notificar('Propuesta retirada.');
      await this.cargar();
      this.cambio.emit();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo retirar la propuesta.'), 'error');
    } finally {
      this.procesandoId.set(null);
    }
  }

  abrirConfirmacionAceptar(p: PropuestaItem) {
    this.pausarAnuncioAlAceptar.set(p.tipo === 'empleo');
    this.propuestaAceptar.set(p);
  }

  async confirmarAceptar() {
    const p = this.propuestaAceptar();
    if (!p || this.procesandoId()) return;
    this.procesandoId.set(p.id);
    try {
      const res = await this.propuestasService.aceptar(
        p.id,
        p.tipo === 'empleo' ? this.pausarAnuncioAlAceptar() : false,
      );
      this.propuestaAceptar.set(null);
      const cerradas = Number(res?.cerradas ?? 0);
      const extra = cerradas > 0 ? ` (${cerradas} pendiente(s) cerradas automáticamente)` : '';
      this.notificar(`Propuesta aceptada correctamente.${extra}`);
      await this.cargar();
      this.cambio.emit();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No pudimos aceptar la propuesta.'), 'error');
    } finally {
      this.procesandoId.set(null);
    }
  }

  async rechazar(p: PropuestaItem) {
    if (!confirm('¿Rechazar esta propuesta?')) return;
    this.procesandoId.set(p.id);
    try {
      await this.propuestasService.rechazar(p.id);
      this.notificar('Propuesta rechazada.');
      await this.cargar();
      this.cambio.emit();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo rechazar la propuesta.'), 'error');
    } finally {
      this.procesandoId.set(null);
    }
  }

  abrirReportar(p: PropuestaItem) {
    this.motivoReporte.set(MOTIVOS_REPORTE[0]);
    this.detalleReporte.set('');
    this.propuestaReportar.set(p);
  }

  async enviarReporte() {
    const p = this.propuestaReportar();
    if (!p || !p.contraparte?.id || this.procesandoId()) return;
    this.procesandoId.set(p.id);
    try {
      await this.propuestasService.reportar({
        denunciadorId: this.usuarioId,
        denunciadoId: p.contraparte.id,
        publicacionId: p.publicacion_id,
        motivo: this.motivoReporte(),
        detalle: this.detalleReporte(),
      });
      this.propuestaReportar.set(null);
      this.notificar('Reporte enviado al equipo de moderación.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo enviar el reporte.'), 'error');
    } finally {
      this.procesandoId.set(null);
    }
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3800);
  }
}
