import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { PlanService } from '../../../core/services/plan.service';
import { PlantillaRapida, PlantillasService } from '../../../core/services/plantillas.service';
import { ROL_PANEL, mensajeAmigable } from '../../../core/utils/helpers';
import {
  BENEFICIOS_CONDICIONES, ESPECIALIDADES_TALLER, MAQUINARIA, OPCIONES_ALOJAMIENTO,
  OPCIONES_CONTRATACION, OPCIONES_LOGISTICA, OPCIONES_MODALIDAD_TRABAJO, OPCIONES_PAGO,
  OTRO, OpcionSegmento, POLOS_TEXTILES, PUESTOS_SIN_MAQUINA, PUESTOS_Y_OFICIOS,
  TIPOS_TEJIDO, ZONAS_CATALOGO, contieneEnlaceOTelefono, esMaquinaDelCatalogo,
  nombreMaquina, normalizarTextoBusqueda, pareceSpamOTextoBasura, validarTextoLibreCatalogo,
} from '../../../core/utils/catalogos';
import { IconComponent } from '../../../shared/components/icon.component';
import { ChipsPlantillasComponent } from '../../../shared/components/chips-plantillas/chips-plantillas.component';
import { comprimirImagen, validarImagen } from '../../../core/utils/imagenes';

// Compatibilidad: otros archivos importaban estos nombres desde este componente.
export { ESPECIALIDADES_TALLER, PUESTOS_Y_OFICIOS, TIPOS_TEJIDO } from '../../../core/utils/catalogos';
export type { ItemCatalogo } from '../../../core/utils/catalogos';

type Tipo = 'busco_oficina' | 'busco_corte' | 'busco_funcionario' | 'busco_trabajo';

interface Opcion { id: Tipo; titulo: string; ayuda: string; icono: string; }

/** Qué puede publicar cada perfil. */
const OPCIONES_POR_ROL: Record<string, Opcion[]> = {
  tienda: [
    { id: 'busco_oficina', titulo: 'Publicar un lote', ayuda: 'Un taller lo toma y lo confecciona.', icono: 'bag' },
    { id: 'busco_funcionario', titulo: 'Contratar personal', ayuda: 'Abre una vacante para tu equipo o taller.', icono: 'briefcase' },
  ],
  oficina: [
    { id: 'busco_corte', titulo: 'Ofrecer mi taller', ayuda: 'Las tiendas te envían propuestas.', icono: 'scissors' },
    { id: 'busco_funcionario', titulo: 'Contratar personal', ayuda: 'Abre una vacante para tu equipo o taller.', icono: 'briefcase' },
  ],
  funcionario: [
    { id: 'busco_trabajo', titulo: 'Ofrecer mi disponibilidad', ayuda: 'Talleres y tiendas te encuentran.', icono: 'user' },
  ],
};

type CampoPicker = 'zona' | 'especialidad' | 'tejido' | 'puesto';
interface GrupoPicker { titulo?: string; items: string[]; }

const MAX_MAQUINAS_PROPIAS = 5;
const DIAS_VIGENCIA = 7;

@Component({
  selector: 'app-crear-publicacion',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, ChipsPlantillasComponent],
  templateUrl: './crear-publicacion.component.html',
})
export class CrearPublicacionComponent implements OnInit {
  readonly zonas = ZONAS_CATALOGO;
  readonly polos = POLOS_TEXTILES;
  readonly especialidadesTaller = ESPECIALIDADES_TALLER;
  readonly tiposTejido = TIPOS_TEJIDO;
  readonly puestosYOficios = PUESTOS_Y_OFICIOS;
  readonly maquinaria = MAQUINARIA;
  readonly nombreMaquina = nombreMaquina;
  readonly otro = OTRO;
  readonly diasVigencia = DIAS_VIGENCIA;

  // Estilos compartidos del formulario (verde, bordes suaves, esquinas amplias)
  readonly inputCls = 'w-full rounded-2xl border border-emerald-100 bg-white px-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20';

  // Listas cortas compartidas desde core/utils/catalogos
  readonly opcModalidadTrabajo: OpcionSegmento[] = OPCIONES_MODALIDAD_TRABAJO;
  readonly opcLogistica: OpcionSegmento[] = OPCIONES_LOGISTICA;
  readonly opcAlojamiento: OpcionSegmento[] = OPCIONES_ALOJAMIENTO;
  readonly opcContratacion: OpcionSegmento[] = OPCIONES_CONTRATACION;
  readonly opcPago: OpcionSegmento[] = OPCIONES_PAGO;

  usuarioId = '';

  private _rolUsuario = signal<string>('');
  get rolUsuario(): string { return this._rolUsuario(); }
  set rolUsuario(v: string) { this._rolUsuario.set(v); }

  private _opciones = signal<Opcion[]>([]);
  get opciones(): Opcion[] { return this._opciones(); }
  set opciones(v: Opcion[]) { this._opciones.set(v); }

  cargando = signal(false);
  mensajeError = signal('');
  copiado = signal(false);
  idCreado = '';
  textoGenerado = '';
  maquinaPropia = '';
  guardarComoModelo = false;
  nombreModelo = '';
  avisoModelo = signal('');
  vipImagenArchivo = signal<File | null>(null);
  vipImagenPreview = signal('');
  vipSlot = signal<number | null>(null);

  readonly beneficios = BENEFICIOS_CONDICIONES;

  // Hoja inferior de selección
  picker = signal<CampoPicker | 'maquinas' | null>(null);
  busqueda = signal('');
  errorPicker = signal('');

  publicacion = this.nuevaPublicacion('busco_oficina');

  vipUsados = computed(() => this.plan.uso().vipUsadosMes);
  vipTope = computed<number | null>(() => {
    const t = this.plan.anunciosVipMes();
    return t === null ? null : (t ?? 0);
  });
  vipDisponible = computed(() => this.plan.puedeDestacarVip().ok);
  limiteAnuncios = computed(() => this.plan.puedePublicarAnuncio());
  puedeDestacar = computed(() => this.rolUsuario === 'tienda' || this.rolUsuario === 'oficina');
  tienePlanPago = computed(() => this.plan.tienePlanPago());
  readonly plantillas = inject(PlantillasService);

  constructor(
    private supabaseService: SupabaseService,
    private router: Router,
    readonly plan: PlanService,
  ) {}

  private get db() { return this.supabaseService.supabase; }

  async ngOnInit() {
    this.cargando.set(true);
    try {
      const { data: { session } } = await this.db.auth.getSession();
      const user = session?.user;
      if (!user) { this.router.navigate(['/login']); return; }
      this.usuarioId = user.id;

      const { data: miPerfil } = await this.db.from('perfiles')
        .select('id, rol, zona_ubicacion').eq('id', user.id).maybeSingle();
      if (!miPerfil) {
        this.mensajeError.set('No encontramos tu perfil. Intenta iniciar sesión nuevamente.');
        return;
      }

      const rol = miPerfil.rol || 'oficina';
      this.rolUsuario = rol;
      await Promise.all([this.plan.cargar(), this.plan.cargarUso(user.id)]);

      this.opciones = OPCIONES_POR_ROL[rol] ?? OPCIONES_POR_ROL['oficina'];
      this.publicacion = this.nuevaPublicacion(this.opciones[0]?.id ?? 'busco_oficina');
      this.aplicarZonaDePerfil(miPerfil.zona_ubicacion);

      if (typeof window !== 'undefined' && this.tienePlanPago()) {
        const st = window.history.state as any;
        if (st?.duplicarPublicacion) {
          this.precargarDesdeDatos(st.duplicarPublicacion, true);
        } else if (st?.plantillaPublicacion?.datos) {
          this.precargarDesdeDatos(st.plantillaPublicacion.datos, false);
        }
      }
    } catch (e) {
      console.error('Error cargando formulario de publicación:', e);
      this.mensajeError.set('No pudimos cargar los datos necesarios para publicar. Intenta de nuevo.');
    } finally {
      queueMicrotask(() => this.cargando.set(false));
    }
  }

  /** Si la zona del perfil no está en la lista (otra ciudad), se precarga como "Otra". */
  private aplicarZonaDePerfil(zona?: string | null) {
    if (!zona) return;
    if (this.zonas.includes(zona)) {
      this.publicacion.zona_ubicacion = zona;
    } else {
      this.publicacion.zona_ubicacion = OTRO;
      this.publicacion.zona_otra = zona;
    }
  }

  readonly tallasDisponibles = ['P', 'M', 'G', 'GG', 'XG', 'G1', 'G2', 'G3', 'Único'];
  tallasSeleccionadas: string[] = [];

  alternarTalla(talla: string) {
    const sufijoAnterior = this.tallasSeleccionadas.length ? ` ${this.tallasSeleccionadas.join('/')}` : '';
    let base = (this.publicacion.titulo || '').trim();
    if (sufijoAnterior && base.endsWith(sufijoAnterior.trim())) {
      base = base.slice(0, base.length - sufijoAnterior.trim().length).trim();
    }
    this.tallasSeleccionadas = this.tallasSeleccionadas.includes(talla)
      ? this.tallasSeleccionadas.filter(t => t !== talla)
      : [...this.tallasSeleccionadas, talla];
    const nuevoSufijo = this.tallasSeleccionadas.length ? ` ${this.tallasSeleccionadas.join('/')}` : '';
    this.publicacion.titulo = `${base}${nuevoSufijo}`.trim().slice(0, 100);
  }

  alternarParte(pt: string) {
    const actual = this.publicacion.partes_desglose ?? [];
    this.publicacion.partes_desglose = actual.includes(pt)
      ? actual.filter((x: string) => x !== pt)
      : [...actual, pt];
    if (this.publicacion.partes_desglose.length > 0) {
      this.publicacion.cantidad_partes = this.publicacion.partes_desglose.length;
    }
  }

  agregarPartePersonalizada(input: HTMLInputElement) {
    const limpio = input.value.trim().replace(/\s+/g, ' ');
    if (!limpio) return;
    const actual = this.publicacion.partes_desglose ?? [];
    if (!actual.some((x: string) => x.toLowerCase() === limpio.toLowerCase())) {
      this.publicacion.partes_desglose = [...actual, limpio];
      this.publicacion.cantidad_partes = this.publicacion.partes_desglose.length;
    }
    input.value = '';
  }

  private nuevaPublicacion(tipo: Tipo) {
    return {
      tipo_publicacion: tipo,
      titulo: '',
      descripcion: '',
      cantidad_partes: null as number | null,
      cantidad_piezas: null as number | null,
      pago_por_pieza: null as number | null,
      partes_desglose: [] as string[],
      maquinas_requeridas: [] as string[],
      zona_ubicacion: 'Brás',
      zona_otra: '',
      logistica_entrega: 'acuerdo_mutuo',

      // lote / taller libre
      especialidad_taller: ESPECIALIDADES_TALLER[0],
      especialidad_otro: '',
      tipo_tejido: TIPOS_TEJIDO[0],
      tejido_otro: '',
      modalidad_trabajo: 'Ambos',
      capacidad_produccion: '',

      // vacante / disponibilidad
      puesto_trabajo: PUESTOS_Y_OFICIOS[0],
      puesto_otro: '',
      modalidad_pago: 'por_pieza',
      modalidad_alojamiento: 'cama_fuera',
      modalidad_contratacion: 'individual',
      ofrece_alojamiento: false,
      ofrece_comida: false,
      ofrece_wifi: false,
      ofrece_banio_privado: false,
      cantidad_hijos_permitidos: 0,
      compartir_whatsapp: false,
      destacado: false,
    };
  }

  aplicarPlantilla(p: PlantillaRapida) {
    this.precargarDesdeDatos(p.datos ?? {}, false);
    this.avisoModelo.set(`Modelo "${p.nombre_corto}" aplicado. Ajusta piezas o pago si necesitas.`);
  }

  private precargarDesdeDatos(d: any, incluirCantidades: boolean) {
    const tipoPermitido = this.opciones.some(o => o.id === d?.tipo_publicacion)
      ? (d.tipo_publicacion as Tipo)
      : (this.opciones[0]?.id ?? this.publicacion.tipo_publicacion);

    const base = this.nuevaPublicacion(tipoPermitido);
    base.titulo = incluirCantidades && d?.titulo ? `${String(d.titulo).trim()} (copia)`.slice(0, 120) : String(d?.titulo ?? '');
    base.descripcion = String(d?.descripcion ?? '');
    base.logistica_entrega = d?.logistica_entrega || 'acuerdo_mutuo';
    base.modalidad_trabajo = d?.modalidad_trabajo || 'Ambos';
    base.capacidad_produccion = String(d?.capacidad_produccion ?? '');
    base.modalidad_pago = d?.modalidad_pago || 'por_pieza';
    base.modalidad_alojamiento = d?.modalidad_alojamiento || 'cama_fuera';
    base.modalidad_contratacion = d?.modalidad_contratacion || 'individual';
    base.ofrece_alojamiento = !!d?.ofrece_alojamiento;
    base.ofrece_comida = !!d?.ofrece_comida;
    base.ofrece_wifi = !!d?.ofrece_wifi;
    base.ofrece_banio_privado = !!d?.ofrece_banio_privado;
    base.cantidad_hijos_permitidos = Number(d?.cantidad_hijos_permitidos) || 0;
    base.compartir_whatsapp = !!d?.compartir_whatsapp;
    base.maquinas_requeridas = Array.isArray(d?.maquinas_requeridas) ? [...d.maquinas_requeridas] : [];

    if (incluirCantidades) {
      base.cantidad_piezas = d?.cantidad_piezas ? Number(d.cantidad_piezas) : null;
      base.pago_por_pieza = d?.pago_por_pieza ? Number(d.pago_por_pieza) : null;
    }

    this.publicacion = base;
    this.aplicarZonaDePerfil(d?.zona_ubicacion);

    if (d?.especialidad_taller) {
      if (this.especialidadesTaller.includes(d.especialidad_taller)) {
        this.publicacion.especialidad_taller = d.especialidad_taller;
      } else {
        this.publicacion.especialidad_taller = OTRO;
        this.publicacion.especialidad_otro = d.especialidad_taller;
      }
    }
    if (d?.tipo_tejido) {
      if (this.tiposTejido.includes(d.tipo_tejido)) {
        this.publicacion.tipo_tejido = d.tipo_tejido;
      } else {
        this.publicacion.tipo_tejido = OTRO;
        this.publicacion.tejido_otro = d.tipo_tejido;
      }
    }
    if (d?.puesto_trabajo) {
      if (this.puestosYOficios.includes(d.puesto_trabajo)) {
        this.publicacion.puesto_trabajo = d.puesto_trabajo;
      } else {
        this.publicacion.puesto_trabajo = OTRO;
        this.publicacion.puesto_otro = d.puesto_trabajo;
      }
    }
  }

  elegirTipo(id: Tipo) {
    const { zona_ubicacion, zona_otra, maquinas_requeridas } = this.publicacion;
    this.publicacion = { ...this.nuevaPublicacion(id), zona_ubicacion, zona_otra, maquinas_requeridas };
    this.mensajeError.set('');
  }

  get tipo(): Tipo { return this.publicacion.tipo_publicacion; }

  // ------------------------------------------------------------ valores finales
  private final(sel: string, otro: string): string { return sel === OTRO ? otro.trim() : sel; }
  get zonaFinal(): string { return this.final(this.publicacion.zona_ubicacion, this.publicacion.zona_otra); }
  get especialidadFinal(): string { return this.final(this.publicacion.especialidad_taller, this.publicacion.especialidad_otro); }
  get tejidoFinal(): string { return this.final(this.publicacion.tipo_tejido, this.publicacion.tejido_otro); }
  get puestoFinal(): string { return this.final(this.publicacion.puesto_trabajo, this.publicacion.puesto_otro); }

  // ------------------------------------------------------------ máquinas
  get etiquetaMaquinas(): string {
    const base = this.tipo === 'busco_trabajo' ? 'Máquinas o equipos que manejas' : 'Maquinaria o equipo requerido';
    return this.requiereMaquinas ? base : `${base} (opcional)`;
  }

  /** Cocineros, empacadores o encargados no necesitan una máquina. */
  get requiereMaquinas(): boolean {
    if (this.tipo === 'busco_oficina' || this.tipo === 'busco_corte') return true;
    const puesto = this.publicacion.puesto_trabajo;
    return puesto !== OTRO && !PUESTOS_SIN_MAQUINA.includes(puesto);
  }

  /** Máquinas escritas a mano que ya se agregaron. */
  get maquinasPropias(): string[] {
    return this.publicacion.maquinas_requeridas.filter(m => !esMaquinaDelCatalogo(m));
  }

  isMaquinaSelected(id: string) { return this.publicacion.maquinas_requeridas.includes(id); }

  toggleMaquina(id: string) {
    const lista = this.publicacion.maquinas_requeridas;
    this.publicacion.maquinas_requeridas = lista.includes(id) ? lista.filter(m => m !== id) : [...lista, id];
  }

  agregarMaquinaPropia() {
    const nombre = this.maquinaPropia.trim().replace(/\s+/g, ' ');
    if (!nombre) return;
    if (nombre.length < 2 || nombre.length > 30) { this.mensajeError.set('El nombre de la máquina debe tener entre 2 y 30 caracteres.'); return; }
    if (this.contieneEnlaceOTelefono(nombre) || this.pareceSpamOTextoBasura(nombre)) {
      this.mensajeError.set('Escribe solo el nombre de la máquina, sin enlaces ni teléfonos.'); return;
    }
    if (this.maquinasPropias.length >= MAX_MAQUINAS_PROPIAS) {
      this.mensajeError.set(`Puedes agregar hasta ${MAX_MAQUINAS_PROPIAS} máquinas propias.`); return;
    }
    const existe = this.publicacion.maquinas_requeridas.some(m => m.toLowerCase() === nombre.toLowerCase() || nombreMaquina(m).toLowerCase() === nombre.toLowerCase());
    if (!existe) this.publicacion.maquinas_requeridas = [...this.publicacion.maquinas_requeridas, nombre];
    this.maquinaPropia = '';
    this.mensajeError.set('');
  }


  // ============================================= SELECTORES EN HOJA INFERIOR
  @HostListener('document:keydown.escape')
  cerrarConEscape() { this.cerrarPicker(); }

  private norm(s: string): string {
    return normalizarTextoBusqueda(s);
  }

  private readonly etiquetaCampo: Record<CampoPicker, string> = {
    zona: 'la ciudad o zona', especialidad: 'tu rubro o servicio', tejido: 'el tipo de tejido', puesto: 'el puesto u oficio',
  };

  private gruposDe(c: CampoPicker): GrupoPicker[] {
    switch (c) {
      case 'zona': return [{ titulo: 'São Paulo', items: [...this.zonas] }, { titulo: 'Polos textiles de Brasil', items: this.polos }];
      case 'especialidad': return [{ items: this.especialidadesTaller }];
      case 'tejido': return [{ items: this.tiposTejido }];
      case 'puesto': return [{ items: this.puestosYOficios }];
    }
  }

  tituloPicker = computed(() => {
    switch (this.picker()) {
      case 'zona': return 'Zona o ciudad';
      case 'especialidad': return 'Especialidad o rubro';
      case 'tejido': return 'Tipo de tejido';
      case 'puesto': return this.tipo === 'busco_funcionario' ? 'Puesto requerido' : 'Tu oficio principal';
      case 'maquinas': return 'Maquinaria y equipos';
      default: return '';
    }
  });

  placeholderBusqueda = computed(() => this.picker() === 'maquinas' ? 'Busca o escribe otra máquina' : 'Busca o escribe el tuyo');

  gruposFiltrados = computed<GrupoPicker[]>(() => {
    const c = this.picker();
    if (!c || c === 'maquinas') return [];
    const q = this.norm(this.busqueda());
    return this.gruposDe(c)
      .map(g => ({ titulo: g.titulo, items: q ? g.items.filter(i => this.norm(i).includes(q)) : g.items }))
      .filter(g => g.items.length > 0);
  });

  /** Máquinas del catálogo y las escritas a mano, filtradas por la búsqueda. */
  listaMaquinas(): { id: string; nombre: string }[] {
    const q = this.norm(this.busqueda());
    const todas = [
      ...this.maquinasPropias.map(m => ({ id: m, nombre: m })),
      ...this.maquinaria.map(m => ({ id: m.id, nombre: m.nombre })),
    ];
    return q ? todas.filter(m => this.norm(m.nombre).includes(q)) : todas;
  }

  /** Muestra "Usar «texto»" cuando lo escrito no coincide con ninguna opción. */
  textoPropioDisponible(): string | null {
    const c = this.picker();
    const q = this.busqueda().trim().replace(/\s+/g, ' ');
    if (!c || q.length < 2) return null;
    const nq = this.norm(q);
    const existe = c === 'maquinas'
      ? this.listaMaquinas().some(m => this.norm(m.nombre) === nq)
      : this.gruposDe(c).some(g => g.items.some(i => this.norm(i) === nq));
    return existe ? null : q;
  }

  valorActual(c: CampoPicker): string {
    switch (c) {
      case 'zona': return this.zonaFinal;
      case 'especialidad': return this.especialidadFinal;
      case 'tejido': return this.tejidoFinal;
      case 'puesto': return this.puestoFinal;
    }
  }

  abrirPicker(c: CampoPicker | 'maquinas') {
    this.busqueda.set('');
    this.errorPicker.set('');
    this.picker.set(c);
  }

  cerrarPicker() {
    if (this.picker() === null) return;
    this.picker.set(null);
    this.busqueda.set('');
    this.errorPicker.set('');
  }

  private esDelCatalogo(c: CampoPicker, valor: string): boolean {
    switch (c) {
      case 'zona': return this.zonas.includes(valor);
      case 'especialidad': return this.especialidadesTaller.includes(valor);
      case 'tejido': return this.tiposTejido.includes(valor);
      case 'puesto': return this.puestosYOficios.includes(valor);
    }
  }

  private aplicarValor(c: CampoPicker, valor: string, delCatalogo: boolean) {
    const p = this.publicacion;
    const sel = delCatalogo ? valor : OTRO;
    const otro = delCatalogo ? '' : valor;
    switch (c) {
      case 'zona': p.zona_ubicacion = sel; p.zona_otra = otro; break;
      case 'especialidad': p.especialidad_taller = sel; p.especialidad_otro = otro; break;
      case 'tejido': p.tipo_tejido = sel; p.tejido_otro = otro; break;
      case 'puesto': p.puesto_trabajo = sel; p.puesto_otro = otro; break;
    }
  }

  elegirOpcion(valor: string) {
    const c = this.picker();
    if (!c || c === 'maquinas') return;
    this.aplicarValor(c, valor, this.esDelCatalogo(c, valor));
    this.mensajeError.set('');
    this.cerrarPicker();
  }

  usarTextoPropio() {
    const c = this.picker();
    const texto = this.textoPropioDisponible();
    if (!c || !texto) return;

    if (c === 'maquinas') {
      this.mensajeError.set('');
      this.maquinaPropia = texto;
      this.agregarMaquinaPropia();
      const err = this.mensajeError();
      if (err) { this.errorPicker.set(err); this.mensajeError.set(''); } else { this.busqueda.set(''); this.errorPicker.set(''); }
      return;
    }
    const error = this.validarLibre(texto, this.etiquetaCampo[c]);
    if (error) { this.errorPicker.set(error); return; }
    this.aplicarValor(c, texto, false);
    this.mensajeError.set('');
    this.cerrarPicker();
  }

  // ------------------------------------------------------------ controles pequeños
  fijar(campo: string, valor: string) { (this.publicacion as any)[campo] = valor; }

  cambiarHijos(delta: number) {
    const n = Math.min(6, Math.max(0, (Number(this.publicacion.cantidad_hijos_permitidos) || 0) + delta));
    this.publicacion.cantidad_hijos_permitidos = n;
  }

  alternarBeneficio(campo: 'ofrece_alojamiento' | 'ofrece_comida' | 'ofrece_wifi' | 'ofrece_banio_privado') {
    this.publicacion[campo] = !this.publicacion[campo];
  }

  get placeholderTitulo(): string {
    switch (this.tipo) {
      case 'busco_oficina': return 'Título: ej. Lote 2000 vestidos canelados';
      case 'busco_corte': return 'Título: ej. Taller de sublimación y costura';
      case 'busco_funcionario': return 'Título: ej. Ojalero o cocinero para turno';
      default: return 'Título: ej. Costurero con experiencia en malla y plana';
    }
  }

  get ayudaTipo(): string { return this.opciones.find(o => o.id === this.tipo)?.ayuda ?? ''; }

  async activarVip(el: Event) {
    const input = el.target as HTMLInputElement;
    this.publicacion.destacado = input.checked;
    if (!input.checked) {
      this.vaciarImagenVip();
      return;
    }
    if (!this.vipDisponible()) {
      this.publicacion.destacado = false;
      input.checked = false;
      return;
    }
    await this.reservarSlotVip();
  }

  private async reservarSlotVip(): Promise<void> {
    const cupo = Number(this.vipTope() ?? 0);
    if (cupo <= 0) {
      this.vipSlot.set(null);
      return;
    }
    const { data, error } = await this.db
      .from('vip_imagenes')
      .select('slot,publicacion_id')
      .eq('perfil_id', this.usuarioId)
      .order('slot', { ascending: true });
    if (error) {
      console.error(error);
      // La reserva final se valida al guardar. Si RLS impide leer la tabla, usamos
      // la primera casilla disponible y el upsert resolverá conflictos reales.
      this.vipSlot.set(1);
      return;
    }
    const ids = (data ?? []).map((r: any) => r.publicacion_id).filter(Boolean);
    const publicaciones = ids.length
      ? await this.db.from('publicaciones')
          .select('id,destacado,es_vip,destacado_en,estado')
          .in('id', ids)
      : { data: [], error: null };
    const publicacionesActivas = new Map(
      ((publicaciones.data ?? []) as any[]).map((p: any) => [p.id, p])
    );
    const ahora = Date.now();
    const usados = new Set((data ?? []).filter((r: any) => {
      const pub = publicacionesActivas.get(r.publicacion_id);
      if (!pub) return false;
      const vip = !!(pub.destacado || pub.es_vip);
      const desde = pub.destacado_en ? new Date(pub.destacado_en).getTime() : 0;
      return vip && desde >= ahora - 24 * 60 * 60 * 1000 &&
        ['Activo', 'Activa', 'activo', 'activa'].includes(pub.estado);
    }).map((r: any) => Number(r.slot)));
    for (let slot = 1; slot <= cupo; slot++) {
      if (!usados.has(slot)) {
        this.vipSlot.set(slot);
        return;
      }
    }
    this.vipSlot.set(null);
  }

  async elegirImagenVip(ev: Event) {
    const archivo = (ev.target as HTMLInputElement).files?.[0];
    if (!archivo) return;
    const errorArchivo = validarImagen(archivo, 8 * 1024 * 1024);
    if (errorArchivo) {
      this.mensajeError.set(errorArchivo);
      return;
    }
    try {
      const comprimida = await comprimirImagen(archivo, {
        maxAncho: 1280,
        maxAlto: 720,
        pesoObjetivo: 1024 * 1024,
        recortar: true,
      });
      this.vipImagenArchivo.set(comprimida);
      if (this.vipImagenPreview()) URL.revokeObjectURL(this.vipImagenPreview());
      this.vipImagenPreview.set(URL.createObjectURL(comprimida));
      this.mensajeError.set('');
    } catch {
      this.mensajeError.set('No se pudo preparar la imagen VIP.');
    }
  }

  vaciarImagenVip() {
    if (this.vipImagenPreview()) URL.revokeObjectURL(this.vipImagenPreview());
    this.vipImagenArchivo.set(null);
    this.vipImagenPreview.set('');
  }

  cancelarYVolver() { this.router.navigate([ROL_PANEL[this.rolUsuario] ?? '/feed']); }

  // ============================================= REGLAS DE CALIDAD Y ANTI-SPAM
  private contieneEnlaceOTelefono(texto: string): boolean {
    return contieneEnlaceOTelefono(texto);
  }

  private pareceSpamOTextoBasura(texto: string): boolean {
    return pareceSpamOTextoBasura(texto);
  }

  /** Valida un texto escrito a mano ("Otro"). Devuelve el mensaje o null. */
  private validarLibre(valor: string, etiqueta: string): string | null {
    return validarTextoLibreCatalogo(valor, etiqueta);
  }

  private async excesoPublicacionesRecientes(): Promise<boolean> {
    const haceDosHoras = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const { count, error } = await this.db.from('publicaciones')
      .select('id', { count: 'exact', head: true })
      .eq('creador_id', this.usuarioId).gte('created_at', haceDosHoras);
    if (error) return false;
    return (count ?? 0) >= 6;
  }

  /** Devuelve un mensaje claro para el usuario o null si todo está correcto. */
  private async validar(): Promise<string | null> {
    const p = this.publicacion;
    const titulo = p.titulo.trim();
    const descripcion = p.descripcion.trim();

    if (!titulo) return 'Escribe un título claro para tu anuncio.';
    if (titulo.length < 6) return 'El título es muy corto. Describe mejor el lote, taller o vacante (mínimo 6 caracteres).';
    if (titulo.length > 100) return 'El título es demasiado largo (máximo 100 caracteres).';
    if (descripcion.length > 1000) return 'La descripción es demasiado larga (máximo 1000 caracteres).';

    if (this.pareceSpamOTextoBasura(titulo) || this.pareceSpamOTextoBasura(descripcion)) {
      return 'Tu anuncio contiene texto repetitivo, todo en mayúsculas o frases no permitidas. Escríbelo de forma clara para el feed.';
    }
    if (this.contieneEnlaceOTelefono(titulo) || this.contieneEnlaceOTelefono(descripcion)) {
      return 'Por seguridad y orden en el feed, no incluyas enlaces externos ni números de teléfono en el título o descripción.';
    }

    // Textos escritos a mano
    if (p.zona_ubicacion === OTRO) { const e = this.validarLibre(p.zona_otra, 'la ciudad o zona'); if (e) return e; }
    if (this.tipo === 'busco_corte' && p.especialidad_taller === OTRO) { const e = this.validarLibre(p.especialidad_otro, 'tu rubro o servicio'); if (e) return e; }
    if ((this.tipo === 'busco_corte' || this.tipo === 'busco_oficina') && p.tipo_tejido === OTRO) { const e = this.validarLibre(p.tejido_otro, 'el tipo de tejido'); if (e) return e; }
    if ((this.tipo === 'busco_funcionario' || this.tipo === 'busco_trabajo') && p.puesto_trabajo === OTRO) { const e = this.validarLibre(p.puesto_otro, 'el puesto u oficio'); if (e) return e; }

    if (this.requiereMaquinas && p.maquinas_requeridas.length === 0) return 'Selecciona al menos una máquina o equipo, o escribe la tuya en "Otra máquina".';

    if (p.tipo_publicacion === 'busco_oficina') {
      if (!(Number(p.cantidad_piezas) > 0)) return 'Indica la cantidad de piezas del lote.';
      if (!(Number(p.pago_por_pieza) > 0)) return 'Indica el pago por pieza.';
    }

    if (p.tipo_publicacion === 'busco_funcionario' || p.tipo_publicacion === 'busco_trabajo') {
      if (!(Number(p.pago_por_pieza) > 0)) return 'Indica el pago estimado.';
      if (p.modalidad_pago === 'por_pieza' && Number(p.pago_por_pieza) > 50) {
        return 'Para trabajo por pieza, el valor máximo permitido es R$ 50. Si es pago semanal o mensual, cambia la modalidad de pago.';
      }
    }

    if (await this.excesoPublicacionesRecientes()) {
      return 'Publicaste varios anuncios en poco tiempo. Espera un momento antes de crear otro para mantener el feed ordenado.';
    }

    const checkActivos = this.plan.puedePublicarAnuncio();
    if (!checkActivos.ok) return checkActivos.motivo || 'Alcanzaste el límite de anuncios activos de tu plan.';

    // Verificación directa en BD para evitar desfases de caché (el servidor también la aplica).
    const { count: activosEnBd, error: errConteo } = await this.db.from('publicaciones')
      .select('id', { count: 'exact', head: true })
      .eq('creador_id', this.usuarioId)
      .in('estado', ['Activo', 'Activa', 'activo', 'activa']);

    const topeRaw = this.plan.anunciosActivosMax();
    const topeEfectivo = topeRaw === null ? null : (topeRaw ?? 3);
    if (!errConteo && topeEfectivo !== null && (activosEnBd ?? 0) >= topeEfectivo) {
      return `Alcanzaste el límite de ${topeEfectivo} anuncios activos de tu plan.`;
    }

    if (p.destacado) {
      if (!this.puedeDestacar()) { p.destacado = false; return 'Solo las cuentas de tienda u oficina pueden publicar anuncios VIP.'; }
      const checkVip = this.plan.puedeDestacarVip();
      if (!checkVip.ok) { p.destacado = false; return checkVip.motivo || 'Tu plan actual no incluye más anuncios VIP este mes.'; }
      if (!this.vipImagenArchivo()) return 'Los anuncios VIP requieren una imagen destacada.';
    }
    return null;
  }

  async onSubmit() {
    this.cargando.set(true);
    this.mensajeError.set('');
    try {
      const errorValidacion = await this.validar();
      if (errorValidacion) { this.mensajeError.set(errorValidacion); return; }

      const p = this.publicacion;
      const esVip = this.puedeDestacar() && !!p.destacado;
      const esCorte = p.tipo_publicacion === 'busco_corte';
      const esLote = p.tipo_publicacion === 'busco_oficina';
      const esVacante = p.tipo_publicacion === 'busco_funcionario';
      const esEmpleo = esVacante || p.tipo_publicacion === 'busco_trabajo';

      const payload: any = {
        creador_id: this.usuarioId,
        tipo_publicacion: p.tipo_publicacion,
        titulo: p.titulo.trim(),
        descripcion: p.descripcion.trim(),
        cantidad_partes: esLote ? (Number(p.cantidad_partes) || (p.partes_desglose?.length || null)) : null,
        cantidad_piezas: Number(p.cantidad_piezas) || 0,
        pago_por_pieza: Number(p.pago_por_pieza) || 0,
        partes_desglose: (esCorte || esLote) ? (p.partes_desglose ?? []) : [],
        maquinas_requeridas: p.maquinas_requeridas,
        zona_ubicacion: this.zonaFinal,
        logistica_entrega: p.logistica_entrega,
        estado: 'Activo',
        compartir_whatsapp: !!p.compartir_whatsapp,
        destacado: esVip,
        es_vip: esVip,
        // Sólo guardamos lo que aplica: así un lote ya no hereda el tejido por defecto de la base de datos.
        tipo_tejido: (esCorte || esLote) ? this.tejidoFinal : null,
        especialidad_taller: esCorte ? this.especialidadFinal : null,
        ...(esVip ? { destacado_en: new Date().toISOString() } : {}),
      };

      if (esCorte) {
        Object.assign(payload, {
          modalidad_trabajo: p.modalidad_trabajo,
          capacidad_produccion: p.capacidad_produccion.trim(),
        });
      }
      if (esEmpleo) {
        Object.assign(payload, {
          puesto_trabajo: this.puestoFinal,
          modalidad_pago: p.modalidad_pago,
          modalidad_alojamiento: p.modalidad_alojamiento,
          modalidad_contratacion: p.modalidad_contratacion,
          cantidad_hijos_permitidos: Number(p.cantidad_hijos_permitidos) || 0,
        });
      }
      if (esVacante) {
        Object.assign(payload, {
          ofrece_alojamiento: p.ofrece_alojamiento,
          ofrece_comida: p.ofrece_comida,
          ofrece_wifi: p.ofrece_wifi,
          ofrece_banio_privado: p.ofrece_banio_privado,
        });
      }

      const { data, error: err } = await this.db.from('publicaciones').insert([payload]).select('id').single();
      if (err) throw err;

      if (esVip && this.vipImagenArchivo()) {
        try {
          const { data: reserva, error: reservaError } = await this.db.rpc('reservar_slot_vip', {
            p_publicacion_id: data.id,
          });
          if (reservaError) throw reservaError;

          const slot = Number((reserva as any)?.slot);
          const ruta = String((reserva as any)?.ruta ?? '');
          const rutasLiberadas = (reserva as any)?.rutas_liberadas;
          if (!slot || !ruta) throw new Error('No se pudo reservar una casilla VIP.');

          if (Array.isArray(rutasLiberadas) && rutasLiberadas.length) {
            await this.db.storage.from('vip-anuncios').remove(rutasLiberadas);
          }

          const { error: uploadError } = await this.db.storage
            .from('vip-anuncios')
            .upload(ruta, this.vipImagenArchivo()!, {
              contentType: 'image/webp',
              upsert: true,
              cacheControl: '3600',
            });
          if (uploadError) throw uploadError;

          const { error: slotError } = await this.db
            .from('vip_imagenes')
            .update({ ruta })
            .eq('perfil_id', this.usuarioId)
            .eq('publicacion_id', data.id)
            .eq('slot', slot);
          if (slotError) throw slotError;
        } catch (errorVip) {
          const { data: vipFila } = await this.db
            .from('vip_imagenes')
            .select('ruta')
            .eq('publicacion_id', data.id)
            .maybeSingle();
          if (vipFila?.ruta) {
            await this.db.storage.from('vip-anuncios').remove([vipFila.ruta]);
          }
          await this.db.from('vip_imagenes').delete().eq('publicacion_id', data.id);
          await this.db.from('publicaciones').delete().eq('id', data.id).eq('creador_id', this.usuarioId);
          const raw = String((errorVip as any)?.message ?? errorVip);
          const permiso = /42501|permission denied|403|row-level security/i.test(raw);
          this.mensajeError.set(
            permiso
              ? 'El anuncio se creó, pero no se pudo subir la foto VIP por permisos de Storage. Revisa tu sesión e intenta nuevamente.'
              : `El anuncio se creó, pero falló la subida de la imagen VIP: ${raw}`
          );
          await Promise.all([this.plan.cargar(), this.plan.cargarUso(this.usuarioId)]);
          this.idCreado = '';
          return;
        }
      }

      if (this.guardarComoModelo && this.tienePlanPago()) {
        const nombre = (this.nombreModelo.trim() || p.titulo.trim()).slice(0, 40);
        try {
          await this.plantillas.crear(
            'publicacion',
            nombre,
            this.plantillas.snapshotPublicacion({
              ...p,
              zona_ubicacion: this.zonaFinal,
              especialidad_taller: this.especialidadFinal,
              tipo_tejido: this.tejidoFinal,
              puesto_trabajo: this.puestoFinal,
            }),
            this.usuarioId,
          );
        } catch (errMod: any) {
          console.warn('No se pudo guardar modelo de anuncio:', errMod?.message);
        }
      }

      this.idCreado = data.id;
      this.textoGenerado = this.generarTexto(data.id);
      await Promise.all([this.plan.cargar(), this.plan.cargarUso(this.usuarioId)]);
    } catch (e: any) {
      console.error('Error al crear publicación:', e);
      this.mensajeError.set(mensajeAmigable(e, 'No pudimos publicar tu anuncio en este momento. Revisa los datos e intenta de nuevo.'));
    } finally {
      queueMicrotask(() => this.cargando.set(false));
    }
  }

  private generarTexto(id: string): string {
    const p = this.publicacion;
    const zona = this.zonaFinal;
    const enlace = `${window.location.origin}/trabajo/${id}`;
    const maquinas = p.maquinas_requeridas.map(nombreMaquina).join(', ') || 'No especificado';
    const alojamiento = p.modalidad_alojamiento === 'cama_dentro' ? 'Cama dentro' : 'Cama fuera';

    switch (p.tipo_publicacion) {
      case 'busco_corte':
        return `TALLER DISPONIBLE (${zona})\nEspecialidad: ${this.especialidadFinal}\nTejido: ${this.tejidoFinal}\nModalidad: ${p.modalidad_trabajo}\nCapacidad: ${p.capacidad_produccion || 'A consultar'}\nMáquinas: ${maquinas}\n\nDetalles en CosturaPronta:\n${enlace}`;
      case 'busco_funcionario':
        return `VACANTE / OFICIO (${zona})\nPuesto: ${this.puestoFinal}\n${alojamiento}\nPago: R$ ${p.pago_por_pieza}\nMáquinas: ${maquinas}\n\nPostúlate aquí:\n${enlace}`;
      case 'busco_trabajo':
        return `DISPONIBILIDAD / OFICIO (${zona})\nEspecialidad: ${this.puestoFinal}\n${p.titulo}\n${alojamiento}\nMáquinas: ${maquinas}\n\nVer perfil en CosturaPronta:\n${enlace}`;
      default:
        return `LOTE DE CORTE DISPONIBLE (${zona})\nPrenda: ${p.titulo}\nTejido: ${this.tejidoFinal}\nCantidad: ${p.cantidad_piezas} piezas\nPago: R$ ${p.pago_por_pieza} por pieza\n\nVer detalles:\n${enlace}`;
    }
  }

  async copiar() {
    try {
      await navigator.clipboard.writeText(this.textoGenerado);
      this.copiado.set(true);
      setTimeout(() => this.copiado.set(false), 2500);
    } catch {
      this.mensajeError.set('No se pudo copiar el texto automáticamente. Puedes seleccionarlo y copiarlo a mano.');
    }
  }

  compartirWhatsApp() {
    window.open(`https://wa.me/?text=${encodeURIComponent(this.textoGenerado)}`, '_blank', 'noopener');
  }
}