import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { PlanService } from '../../../core/services/plan.service';
import { ROL_PANEL, UI, ZONAS, mensajeAmigable } from '../../../core/utils/helpers';
import {
  ESPECIALIDADES_TALLER, MAQUINARIA, OTRO, POLOS_TEXTILES, PUESTOS_SIN_MAQUINA, PUESTOS_Y_OFICIOS,
  TIPOS_TEJIDO, esMaquinaDelCatalogo, nombreMaquina,
} from '../../../core/utils/catalogos';
import { IconComponent } from '../../../shared/components/icon.component';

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

const MAX_MAQUINAS_PROPIAS = 5;
const DIAS_VIGENCIA = 7;

@Component({
  selector: 'app-crear-publicacion',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent],
  templateUrl: './crear-publicacion.component.html',
})
export class CrearPublicacionComponent implements OnInit {
  readonly ui = UI;
  readonly zonas = ZONAS;
  readonly polos = POLOS_TEXTILES;
  readonly especialidadesTaller = ESPECIALIDADES_TALLER;
  readonly tiposTejido = TIPOS_TEJIDO;
  readonly puestosYOficios = PUESTOS_Y_OFICIOS;
  readonly maquinaria = MAQUINARIA;
  readonly nombreMaquina = nombreMaquina;
  readonly otro = OTRO;
  readonly diasVigencia = DIAS_VIGENCIA;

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

  publicacion = this.nuevaPublicacion('busco_oficina');

  vipUsados = computed(() => this.plan.uso().vipUsadosMes);
  vipTope = computed<number | null>(() => {
    const t = this.plan.anunciosVipMes();
    return t === null ? null : (t ?? 0);
  });
  vipDisponible = computed(() => this.plan.puedeDestacarVip().ok);
  limiteAnuncios = computed(() => this.plan.puedePublicarAnuncio());
  puedeDestacar = computed(() => this.rolUsuario === 'tienda' || this.rolUsuario === 'oficina');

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

  private nuevaPublicacion(tipo: Tipo) {
    return {
      tipo_publicacion: tipo,
      titulo: '',
      descripcion: '',
      cantidad_piezas: null as number | null,
      pago_por_pieza: null as number | null,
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
      destacado: false,
    };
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

  cancelarYVolver() { this.router.navigate([ROL_PANEL[this.rolUsuario] ?? '/feed']); }

  // ============================================= REGLAS DE CALIDAD Y ANTI-SPAM
  private contieneEnlaceOTelefono(texto: string): boolean {
    const tieneUrl = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|com\.br|net|org|io|app|me|ly|gg|xyz|shop|store)(\/|\s|$))/i.test(texto);
    const digitos = texto.replace(/\D/g, '');
    return tieneUrl || digitos.length >= 8;
  }

  private pareceSpamOTextoBasura(texto: string): boolean {
    const limpio = texto.trim();
    if (!limpio) return false;
    if (/(.)\1{3,}/i.test(limpio)) return true;
    if (/(gana dinero rápido|cripto|casino|apuestas|préstamo fácil|prestamo facil|sigueme|sígueme|whatsapp\.com|t\.me\/)/i.test(limpio)) return true;
    const letras = limpio.replace(/[^a-zA-ZÀ-ÿ]/g, '');
    if (letras.length >= 12) {
      const mayusculas = letras.replace(/[^A-ZÀ-Ÿ]/g, '').length;
      if (mayusculas / letras.length > 0.75) return true;
    }
    return false;
  }

  /** Valida un texto escrito a mano ("Otro"). Devuelve el mensaje o null. */
  private validarLibre(valor: string, etiqueta: string): string | null {
    const v = valor.trim();
    if (v.length < 3) return `Escribe ${etiqueta} (mínimo 3 caracteres).`;
    if (v.length > 60) return `${etiqueta[0].toUpperCase()}${etiqueta.slice(1)} es demasiado largo (máximo 60 caracteres).`;
    if (this.pareceSpamOTextoBasura(v) || this.contieneEnlaceOTelefono(v)) {
      return `Revisa ${etiqueta}: no uses enlaces, teléfonos ni texto repetitivo.`;
    }
    return null;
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
        cantidad_piezas: Number(p.cantidad_piezas) || 0,
        pago_por_pieza: Number(p.pago_por_pieza) || 0,
        maquinas_requeridas: p.maquinas_requeridas,
        zona_ubicacion: this.zonaFinal,
        logistica_entrega: p.logistica_entrega,
        estado: 'Activo',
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

      this.idCreado = data.id;
      this.textoGenerado = this.generarTexto(data.id);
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