import { Component, EventEmitter, HostListener, Input, OnChanges, Output, SimpleChanges, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  BENEFICIOS_CONDICIONES,
  CampoBeneficioCondicion,
  ESPECIALIDADES_TALLER,
  MAQUINARIA,
  OPCIONES_ALOJAMIENTO,
  OPCIONES_CONTRATACION,
  OPCIONES_LOGISTICA,
  OPCIONES_MODALIDAD_TRABAJO,
  OPCIONES_PAGO,
  OPCIONES_TURNO,
  OTRO,
  PUESTOS_Y_OFICIOS,
  TIPOS_TEJIDO,
  ZONAS_CATALOGO,
  contieneEnlaceOTelefono,
  esMaquinaDelCatalogo,
  nombreMaquina,
  normalizarTextoBusqueda,
  pareceSpamOTextoBasura,
  validarTextoLibreCatalogo,
} from '../../../core/utils/catalogos';
import { UI, mensajeAmigable, moneda } from '../../../core/utils/helpers';
import { CondicionesPropuesta, TipoPropuesta, extraerCondicionesDesdePublicacion } from '../../../core/utils/propuestas';
import { PropuestasService } from '../../../core/services/propuestas.service';
import { PlanService } from '../../../core/services/plan.service';
import { IconComponent } from '../icon.component';

@Component({
  selector: 'app-modal-propuesta',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './modal-propuesta.component.html',
})
export class ModalPropuestaComponent implements OnChanges {
  readonly ui = UI;
  readonly moneda = moneda;
  readonly nombreMaquina = nombreMaquina;
  readonly puestos = PUESTOS_Y_OFICIOS;
  readonly especialidades = ESPECIALIDADES_TALLER;
  readonly tejidos = TIPOS_TEJIDO;
  readonly zonas = ZONAS_CATALOGO;
  readonly maquinaria = MAQUINARIA;
  readonly otro = OTRO;

  readonly opcPago = OPCIONES_PAGO;
  readonly opcAlojamiento = OPCIONES_ALOJAMIENTO;
  readonly opcContratacion = OPCIONES_CONTRATACION;
  readonly opcTurno = OPCIONES_TURNO;
  readonly opcLogistica = OPCIONES_LOGISTICA;
  readonly opcModalidadTrabajo = OPCIONES_MODALIDAD_TRABAJO;
  readonly beneficios = BENEFICIOS_CONDICIONES;

  @Input() abierto = false;
  @Input() tipo: TipoPropuesta = 'empleo';
  @Input() emisorId = '';
  @Input() receptorId = '';
  @Input() receptorNombre = '';
  @Input() publicacionId: string | null = null;
  @Input() publicacionBase: any = null;
  @Input() propuestaEditarId: string | null = null;
  @Input() condicionesIniciales: CondicionesPropuesta | null = null;
  @Input() mensajeInicial = '';

  @Output() cerrar = new EventEmitter<void>();
  @Output() enviada = new EventEmitter<any>();

  cargandoAuto = signal(false);
  enviando = signal(false);
  errorMsg = signal('');
  infoAuto = signal('');
  busquedaMaquina = signal('');
  mostrarMaquinas = signal(false);

  form = {
    puesto_trabajo: PUESTOS_Y_OFICIOS[0],
    puesto_otro: '',
    descripcion_corte: '',
    especialidad_taller: ESPECIALIDADES_TALLER[0],
    tipo_tejido: TIPOS_TEJIDO[0],
    cantidad_piezas: null as number | null,
    pago_por_pieza: null as number | null,
    modalidad_pago: 'por_pieza',
    modalidad_alojamiento: 'cama_fuera',
    modalidad_contratacion: 'individual',
    modalidad_trabajo: 'Ambos',
    logistica_entrega: 'acuerdo_mutuo',
    turno: 'Diurno',
    zona_ubicacion: ZONAS_CATALOGO[0],
    zona_otra: '',
    maquinas_requeridas: [] as string[],
    ofrece_alojamiento: false,
    ofrece_comida: false,
    ofrece_wifi: false,
    ofrece_banio_privado: false,
    cantidad_hijos_permitidos: 0,
    mensaje: '',
  };

  maquinasFiltradas = computed(() => {
    const q = normalizarTextoBusqueda(this.busquedaMaquina());
    const propias = this.form.maquinas_requeridas
      .filter(m => !esMaquinaDelCatalogo(m))
      .map(m => ({ id: m, nombre: m }));
    const todas = [...propias, ...this.maquinaria];
    return q ? todas.filter(m => normalizarTextoBusqueda(m.nombre).includes(q)) : todas;
  });

  tituloModal = computed(() => {
    if (this.propuestaEditarId) return 'Actualizar condiciones de propuesta';
    switch (this.tipo) {
      case 'empleo': return 'Ofertar trabajo';
      case 'lote': return 'Enviar propuesta de lote';
      case 'corte': return 'Proponer acuerdo de corte';
    }
  });

  subtituloModal = computed(() => {
    const dest = this.receptorNombre ? ` para ${this.receptorNombre}` : '';
    switch (this.tipo) {
      case 'empleo': return `Define las condiciones claras del puesto${dest}.`;
      case 'lote': return `Detalla piezas, tarifa y logística del lote${dest}.`;
      case 'corte': return `Acuerda las condiciones de colaboración en el corte${dest}.`;
    }
  });

  constructor(
    private propuestasService: PropuestasService,
    private planService: PlanService,
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['abierto']?.currentValue === true) {
      this.inicializarFormulario();
    }
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.abierto && !this.enviando()) {
      this.cerrar.emit();
    }
  }

  private inicializarFormulario() {
    this.errorMsg.set('');
    this.infoAuto.set('');
    this.mostrarMaquinas.set(false);
    this.busquedaMaquina.set('');

    const base = this.condicionesIniciales
      ?? (this.publicacionBase ? extraerCondicionesDesdePublicacion(this.publicacionBase, this.tipo) : {});

    this.aplicarCondicionesAlForm(base);
    this.form.mensaje = this.mensajeInicial || '';
  }

  private aplicarCondicionesAlForm(c: CondicionesPropuesta) {
    const puesto = c.puesto_trabajo ?? PUESTOS_Y_OFICIOS[0];
    const puestoEnCat = this.puestos.includes(puesto);
    const zona = c.zona_ubicacion ?? ZONAS_CATALOGO[0];
    const zonaEnCat = this.zonas.includes(zona);

    this.form.puesto_trabajo = puestoEnCat ? puesto : OTRO;
    this.form.puesto_otro = puestoEnCat ? '' : puesto;
    this.form.descripcion_corte = c.descripcion_corte ?? c.titulo ?? '';
    this.form.especialidad_taller = c.especialidad_taller ?? ESPECIALIDADES_TALLER[0];
    this.form.tipo_tejido = c.tipo_tejido ?? TIPOS_TEJIDO[0];
    this.form.cantidad_piezas = c.cantidad_piezas ?? (this.tipo === 'lote' ? 300 : null);
    this.form.pago_por_pieza = c.pago_por_pieza ?? null;
    this.form.modalidad_pago = c.modalidad_pago ?? 'por_pieza';
    this.form.modalidad_alojamiento = c.modalidad_alojamiento ?? (c.cama_dentro ? 'cama_dentro' : 'cama_fuera');
    this.form.modalidad_contratacion = c.modalidad_contratacion ?? (c.casal ? 'casal' : 'individual');
    this.form.modalidad_trabajo = c.modalidad_trabajo ?? 'Ambos';
    this.form.logistica_entrega = c.logistica_entrega ?? 'acuerdo_mutuo';
    this.form.turno = c.turno ?? 'Diurno';
    this.form.zona_ubicacion = zonaEnCat ? zona : OTRO;
    this.form.zona_otra = zonaEnCat ? '' : zona;
    this.form.maquinas_requeridas = Array.isArray(c.maquinas_requeridas) ? [...c.maquinas_requeridas] : [];
    this.form.ofrece_alojamiento = !!c.ofrece_alojamiento || this.form.modalidad_alojamiento === 'cama_dentro';
    this.form.ofrece_comida = !!c.ofrece_comida;
    this.form.ofrece_wifi = !!c.ofrece_wifi;
    this.form.ofrece_banio_privado = !!c.ofrece_banio_privado;
    this.form.cantidad_hijos_permitidos = Number(c.cantidad_hijos_permitidos) || 0;
  }

  async autocompletarDesdeUltimoAnuncio() {
    if (!this.emisorId || this.cargandoAuto()) return;
    this.cargandoAuto.set(true);
    this.errorMsg.set('');
    this.infoAuto.set('');
    try {
      const tiposPreferidos =
        this.tipo === 'empleo'
          ? ['busco_funcionario']
          : this.tipo === 'lote'
            ? ['busco_oficina']
            : ['busco_corte', 'busco_oficina', 'busco_funcionario', 'busco_trabajo'];

      let anuncio = await this.propuestasService.obtenerUltimoAnuncio(this.emisorId, tiposPreferidos);
      if (!anuncio) {
        anuncio = await this.propuestasService.obtenerUltimoAnuncio(this.emisorId);
      }
      if (!anuncio) {
        this.infoAuto.set('Aún no tienes anuncios publicados para autocompletar.');
        return;
      }

      const snapshot = extraerCondicionesDesdePublicacion(anuncio, this.tipo);
      this.aplicarCondicionesAlForm(snapshot);
      this.infoAuto.set(`Condiciones cargadas desde "${anuncio.titulo}".`);
    } catch (e: any) {
      this.errorMsg.set(mensajeAmigable(e, 'No se pudo cargar tu último anuncio.'));
    } finally {
      this.cargandoAuto.set(false);
    }
  }

  toggleMaquina(id: string) {
    const lista = this.form.maquinas_requeridas;
    this.form.maquinas_requeridas = lista.includes(id)
      ? lista.filter(m => m !== id)
      : [...lista, id];
  }

  tieneMaquina(id: string): boolean {
    return this.form.maquinas_requeridas.includes(id);
  }

  alternarBeneficio(campo: CampoBeneficioCondicion) {
    this.form[campo] = !this.form[campo];
  }

  cambiarHijos(delta: number) {
    this.form.cantidad_hijos_permitidos = Math.min(6, Math.max(0, (Number(this.form.cantidad_hijos_permitidos) || 0) + delta));
  }

  private get puestoFinal(): string {
    return this.form.puesto_trabajo === OTRO ? this.form.puesto_otro.trim() : this.form.puesto_trabajo;
  }

  private get zonaFinal(): string {
    return this.form.zona_ubicacion === OTRO ? this.form.zona_otra.trim() : this.form.zona_ubicacion;
  }

  private validar(): string | null {
    if (this.tipo === 'empleo') {
      if (this.form.puesto_trabajo === OTRO) {
        const e = validarTextoLibreCatalogo(this.form.puesto_otro, 'el puesto');
        if (e) return e;
      }
      if (!(Number(this.form.pago_por_pieza) > 0)) {
        return 'Indica un monto de pago válido mayor a cero.';
      }
      if (this.form.modalidad_pago === 'por_pieza' && Number(this.form.pago_por_pieza) > 50) {
        return 'Para pago por pieza el máximo permitido es R$ 50. Si es semanal o mensual, cambia la modalidad.';
      }
    }

    if (this.tipo === 'lote') {
      if (!this.form.descripcion_corte.trim() || this.form.descripcion_corte.trim().length < 4) {
        return 'Describe brevemente el lote o prenda (mínimo 4 caracteres).';
      }
      if (!(Number(this.form.cantidad_piezas) > 0)) {
        return 'Indica la cantidad de piezas del lote.';
      }
      if (!(Number(this.form.pago_por_pieza) > 0)) {
        return 'Indica el pago por pieza.';
      }
    }

    if (this.form.zona_ubicacion === OTRO) {
      const e = validarTextoLibreCatalogo(this.form.zona_otra, 'la zona o ciudad');
      if (e) return e;
    }

    const msg = this.form.mensaje.trim();
    if (msg.length > 1000) return 'El mensaje es demasiado largo (máximo 1000 caracteres).';
    if (msg && (contieneEnlaceOTelefono(msg) || pareceSpamOTextoBasura(msg))) {
      return 'Por seguridad, no incluyas enlaces externos ni teléfonos en el mensaje de la propuesta.';
    }
    return null;
  }

  private construirCondiciones(): CondicionesPropuesta {
    const pago = Number(this.form.pago_por_pieza) || 0;
    const piezas = Number(this.form.cantidad_piezas) || 0;
    const camaDentro = this.form.modalidad_alojamiento === 'cama_dentro';
    const casal = this.form.modalidad_contratacion === 'casal';

    const base: CondicionesPropuesta = {
      zona_ubicacion: this.zonaFinal,
      turno: this.form.turno,
      maquinas_requeridas: [...this.form.maquinas_requeridas],
    };

    if (this.tipo === 'empleo') {
      return {
        ...base,
        puesto_trabajo: this.puestoFinal,
        pago_por_pieza: pago,
        modalidad_pago: this.form.modalidad_pago,
        modalidad_alojamiento: this.form.modalidad_alojamiento,
        modalidad_contratacion: this.form.modalidad_contratacion,
        cama_dentro: camaDentro,
        casal,
        ofrece_alojamiento: this.form.ofrece_alojamiento || camaDentro,
        ofrece_comida: this.form.ofrece_comida,
        ofrece_wifi: this.form.ofrece_wifi,
        ofrece_banio_privado: this.form.ofrece_banio_privado,
        cantidad_hijos_permitidos: Number(this.form.cantidad_hijos_permitidos) || 0,
      };
    }

    if (this.tipo === 'lote') {
      return {
        ...base,
        descripcion_corte: this.form.descripcion_corte.trim(),
        tipo_tejido: this.form.tipo_tejido,
        cantidad_piezas: piezas,
        pago_por_pieza: pago,
        modalidad_pago: 'por_pieza',
        logistica_entrega: this.form.logistica_entrega,
      };
    }

    return {
      ...base,
      descripcion_corte: this.form.descripcion_corte.trim() || null,
      especialidad_taller: this.form.especialidad_taller,
      tipo_tejido: this.form.tipo_tejido,
      cantidad_piezas: piezas > 0 ? piezas : null,
      pago_por_pieza: pago > 0 ? pago : null,
      modalidad_trabajo: this.form.modalidad_trabajo,
      modalidad_contratacion: this.form.modalidad_contratacion,
      casal,
    };
  }

  async enviar() {
    if (this.enviando()) return;
    const err = this.validar();
    if (err) {
      this.errorMsg.set(err);
      return;
    }
    this.enviando.set(true);
    this.errorMsg.set('');
    try {
      const condiciones = this.construirCondiciones();
      if (this.propuestaEditarId) {
        await this.propuestasService.actualizarCondiciones(
          this.propuestaEditarId,
          condiciones,
          this.form.mensaje,
          this.receptorId,
        );
        this.enviada.emit({ id: this.propuestaEditarId, condiciones, actualizacion: true });
      } else {
        if (!this.planService.cargado()) {
          await this.planService.cargar();
        }
        await this.planService.cargarUso(this.emisorId);
        const cupo = this.planService.puedePostularse();
        if (!cupo.ok) {
          this.errorMsg.set(cupo.motivo || 'Alcanzaste el límite de envíos diarios de tu plan.');
          return;
        }
        const creada = await this.propuestasService.crear({
          tipo: this.tipo,
          emisorId: this.emisorId,
          receptorId: this.receptorId,
          publicacionId: this.publicacionId,
          condiciones,
          mensaje: this.form.mensaje,
        });
        void this.planService.cargarUso(this.emisorId);
        this.enviada.emit(creada);
      }
    } catch (e: any) {
      this.errorMsg.set(mensajeAmigable(e, 'No pudimos enviar la propuesta. Intenta nuevamente.'));
    } finally {
      this.enviando.set(false);
    }
  }
}
