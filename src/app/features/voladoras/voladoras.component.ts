import { Component, OnInit, ViewChild, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { SupabaseService } from '../../core/services/supabase.service';
import { PlanService } from '../../core/services/plan.service';
import { NotificacionesService } from '../../core/services/notificaciones.service';
import { PlantillaRapida, PlantillasService } from '../../core/services/plantillas.service';
import { UI, abrirWhatsApp, mensajeAmigable, moneda, uno } from '../../core/utils/helpers';
import { AvatarComponent } from '../../shared/components/avatar.component';
import { IconComponent } from '../../shared/components/icon.component';
import { Aviso, ToastComponent } from '../../shared/components/toast.component';
import { ChipsPlantillasComponent } from '../../shared/components/chips-plantillas/chips-plantillas.component';

export interface VoladoraItem {
  id: string;
  creador_id: string;
  titulo: string;
  rubro: string;
  descripcion: string;
  dias_disponibles: string[];
  horario: string;
  pago_monto: number;
  modalidad_pago: string;
  pago_en_el_acto: boolean;
  incluye_transporte: boolean;
  tipo_lugar: string;
  cep: string;
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
  numero?: string;
  punto_referencia: string;
  estado: string;
  vence_en: string;
  created_at: string;
  vacantes: number;
  cupos_ocupados: number;
  urgente: boolean;
}

export interface PostulacionRecibida {
  id: string;
  voladora_id: string;
  postulante_id: string;
  estado: 'Pendiente' | 'Aceptado' | 'Rechazado';
  created_at: string;
  respondida_en?: string | null;
  asistencia_confirmada: boolean;
  pago_confirmado: boolean;
  postulante?: {
    id: string;
    nombre_completo: string;
    telefono?: string | null;
    zona_ubicacion?: string | null;
    verificado?: boolean;
    promedio_estrellas?: number | null;
    avatar_svg_id?: string | null;
    avatar_icono?: string | null;
    avatar_color?: string | null;
    avatar_marco?: string | null;
  } | null;
}

export interface MiPostulacionVoladora {
  id: string;
  voladora_id: string;
  estado: 'Pendiente' | 'Aceptado' | 'Rechazado';
  asistencia_confirmada: boolean;
  pago_confirmado: boolean;
  created_at: string;
  voladora?: VoladoraItem | null;
}

export interface ContactoAceptado {
  nombre: string;
  telefono: string | null;
  cep: string;
  logradouro: string;
  numero: string;
  punto_referencia: string;
  bairro: string;
  cidade: string;
  uf: string;
}

export interface ReputacionVoladora {
  asistencias_verificadas: number;
  pagos_verificados: number;
}

/** El número exacto del local NO se descarga en el listado público: se libera solo al ser aceptado. */
const COLUMNAS_PUBLICAS =
  'id, creador_id, titulo, rubro, descripcion, dias_disponibles, horario, pago_monto, modalidad_pago, ' +
  'pago_en_el_acto, incluye_transporte, tipo_lugar, cep, logradouro, bairro, cidade, uf, punto_referencia, ' +
  'estado, vence_en, created_at, vacantes, cupos_ocupados, urgente';

const COLUMNAS_PROPIAS = `${COLUMNAS_PUBLICAS}, numero`;

const ICONO_RUBRO: Record<string, string> = {
  'Acabados y limpieza': 'check',
  'Corte temporal': 'scissors',
  'Armado y empaque': 'bag',
  'Apoyo de costura': 'layers',
  'Mesero / mozo': 'users',
  'Bar / eventos': 'star',
  'Cocina / apoyo': 'home',
  'Recepción': 'user',
  'Limpieza general': 'shield',
  'Carga y descarga': 'archive',
};

const ETIQUETA_DIA: Record<string, string> = {
  hoy_urgente: 'Hoy · Urgente',
  viernes: 'Viernes',
  sabado_tarde: 'Sáb tarde',
  domingo: 'Domingo',
  feriado: 'Feriado',
};

type FiltroDia = 'todos' | 'hoy_urgente' | 'viernes' | 'sabado_tarde' | 'domingo' | 'feriado';
type VistaVoladoras = 'disponibles' | 'mis_turnos' | 'mis_postulaciones';
type VigenciaTurno = '12h' | '24h' | '5d';

@Component({
  selector: 'app-voladoras',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent, ToastComponent, ChipsPlantillasComponent],
  templateUrl: './voladoras.component.html',
})
export class VoladorasComponent implements OnInit {
  readonly ui = UI;
  readonly moneda = moneda;

  vista = signal<VistaVoladoras>('disponibles');
  voladoras = signal<VoladoraItem[]>([]);
  misVoladoras = signal<VoladoraItem[]>([]);
  misPostulaciones = signal<MiPostulacionVoladora[]>([]);
  postulantesPorVoladora = signal<Record<string, PostulacionRecibida[]>>({});
  reputaciones = signal<Record<string, ReputacionVoladora>>({});
  contactosAceptados = signal<Record<string, ContactoAceptado>>({});

  cargando = signal(true);
  mostrarFormulario = signal(false);
  guardando = signal(false);
  buscandoCep = signal(false);
  errorCep = signal('');
  aviso = signal<Aviso | null>(null);

  postulandoId = signal<string | null>(null);
  eliminandoId = signal<string | null>(null);
  respondiendoId = signal<string | null>(null);
  confirmandoId = signal<string | null>(null);
  cargandoContactoId = signal<string | null>(null);
  bandejaAbiertaId = signal<string | null>(null);

  filtroDia = signal<FiltroDia>('todos');
  filtroRubro = signal('');
  filtroBarrio = signal('');

  readonly filtrosDiaOpciones: { id: FiltroDia; label: string }[] = [
    { id: 'todos', label: 'Todos' },
    { id: 'hoy_urgente', label: 'Urgente hoy' },
    { id: 'viernes', label: 'Viernes' },
    { id: 'sabado_tarde', label: 'Sáb tarde' },
    { id: 'domingo', label: 'Domingo' },
    { id: 'feriado', label: 'Feriado' },
  ];

  // Días del formulario (multi-selección)
  diasForm: Record<Exclude<FiltroDia, 'todos'>, boolean> = {
    hoy_urgente: false,
    viernes: false,
    sabado_tarde: true,
    domingo: true,
    feriado: false,
  };
  vigenciaForm: VigenciaTurno = '5d';
  usuarioId = '';

  readonly rubrosDisponibles = Object.keys(ICONO_RUBRO);

  voladora = this.nuevaVoladora();
  guardarComoModelo = false;
  nombreModelo = '';
  @ViewChild('chipsVoladora') chipsVoladora?: ChipsPlantillasComponent;

  // --------------------------------------------------------------- reglas del plan
  tienePlanPago = computed(() => this.plan.tienePlanPago());
  limitePostular = computed(() => this.plan.puedePostularse());
  limitePublicar = computed(() => this.plan.puedePublicarVoladora());
  medidorPostulaciones = computed(() => this.plan.medidores().find(m => m.id === 'postulaciones') ?? null);

  miPostulacionPorVoladora = computed(() => {
    const mapa: Record<string, MiPostulacionVoladora> = {};
    for (const p of this.misPostulaciones()) {
      mapa[p.voladora_id] = p;
    }
    return mapa;
  });

  barriosDisponibles = computed(() => {
    const set = new Set<string>();
    for (const v of this.voladoras()) {
      const b = (v.bairro || '').trim();
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  });

  voladorasFiltradas = computed(() => {
    const dia = this.filtroDia();
    const rubro = this.filtroRubro();
    const barrio = this.filtroBarrio().toLowerCase().trim();
    return this.voladoras().filter(v => {
      const coincideDia =
        dia === 'todos' ||
        v.dias_disponibles?.includes(dia) ||
        (dia === 'hoy_urgente' && v.urgente);
      const coincideRubro = !rubro || v.rubro === rubro;
      const coincideBarrio = !barrio || (v.bairro || '').toLowerCase() === barrio;
      return coincideDia && coincideRubro && coincideBarrio;
    });
  });

  totalPendientesRecibidas = computed(() =>
    Object.values(this.postulantesPorVoladora())
      .flat()
      .filter(p => p.estado === 'Pendiente').length,
  );

  constructor(
    private supabaseService: SupabaseService,
    readonly plan: PlanService,
    private notifs: NotificacionesService,
    readonly plantillas: PlantillasService,
  ) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  async ngOnInit() {
    const { data: { session } } = await this.db.auth.getSession();
    this.usuarioId = session?.user?.id ?? '';

    await Promise.all([
      this.plan.cargar(),
      this.plan.cargarUso(this.usuarioId || undefined),
      this.cargarTodo(),
    ]);
  }

  private nuevaVoladora() {
    return {
      titulo: '',
      rubro: 'Acabados y limpieza',
      descripcion: '',
      horario: 'Sáb 13h–19h / Dom 08h–17h',
      pago_monto: null as number | null,
      modalidad_pago: 'por_dia',
      pago_en_el_acto: true,
      incluye_transporte: false,
      tipo_lugar: 'local_comercial',
      cep: '',
      logradouro: '',
      bairro: '',
      cidade: 'São Paulo',
      uf: 'SP',
      numero: '',
      punto_referencia: '',
      vacantes: 1,
    };
  }

  // ------------------------------------------------------------------ carga
  async cargarTodo() {
    this.cargando.set(true);
    try {
      const reqPublicas = this.db
        .from('voladoras')
        .select(COLUMNAS_PUBLICAS)
        .eq('estado', 'Activo')
        .gt('vence_en', new Date().toISOString())
        .order('urgente', { ascending: false })
        .order('created_at', { ascending: false });

      if (!this.usuarioId) {
        const { data, error } = await reqPublicas;
        if (error) throw error;
        const lista = (data ?? []) as unknown as VoladoraItem[];
        this.voladoras.set(lista);
        await this.cargarReputaciones(lista.map(v => v.creador_id));
        return;
      }

      const [pubRes, miasRes, postRes] = await Promise.all([
        reqPublicas,
        this.db
          .from('voladoras')
          .select(COLUMNAS_PROPIAS)
          .eq('creador_id', this.usuarioId)
          .order('created_at', { ascending: false })
          .limit(40),
        this.db
          .from('voladora_postulaciones')
          .select(`id, voladora_id, estado, asistencia_confirmada, pago_confirmado, created_at,
            voladora:voladora_id (${COLUMNAS_PUBLICAS})`)
          .eq('postulante_id', this.usuarioId)
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      if (pubRes.error) throw pubRes.error;
      if (miasRes.error) throw miasRes.error;

      const publicas = (pubRes.data ?? []) as unknown as VoladoraItem[];
      const propias = (miasRes.data ?? []) as unknown as VoladoraItem[];
      const misPosts = ((postRes.data ?? []) as any[]).map(r => ({
        ...r,
        voladora: uno(r.voladora) as VoladoraItem | null,
      })) as MiPostulacionVoladora[];

      this.voladoras.set(publicas);
      this.misVoladoras.set(propias);
      this.misPostulaciones.set(misPosts);

      // Carga postulantes recibidos en mis turnos
      const idsPropias = propias.map(v => v.id);
      const idsPerfilesRep = new Set<string>(publicas.map(v => v.creador_id));
      for (const mp of misPosts) {
        if (mp.voladora?.creador_id) idsPerfilesRep.add(mp.voladora.creador_id);
      }

      if (idsPropias.length > 0) {
        const { data: recData, error: recErr } = await this.db
          .from('voladora_postulaciones')
          .select(`id, voladora_id, postulante_id, estado, created_at, respondida_en, asistencia_confirmada, pago_confirmado,
            postulante:postulante_id (id, nombre_completo, telefono, zona_ubicacion, verificado, promedio_estrellas, avatar_svg_id, avatar_icono, avatar_color, avatar_marco)`)
          .in('voladora_id', idsPropias)
          .order('created_at', { ascending: false });

        if (!recErr) {
          const agrupado: Record<string, PostulacionRecibida[]> = {};
          for (const raw of (recData ?? []) as any[]) {
            const p = { ...raw, postulante: uno(raw.postulante) } as PostulacionRecibida;
            if (!agrupado[p.voladora_id]) agrupado[p.voladora_id] = [];
            agrupado[p.voladora_id].push(p);
            if (p.postulante_id) idsPerfilesRep.add(p.postulante_id);
          }
          this.postulantesPorVoladora.set(agrupado);
        }
      } else {
        this.postulantesPorVoladora.set({});
      }

      await this.cargarReputaciones(Array.from(idsPerfilesRep));
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar las voladoras.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  private async cargarReputaciones(perfilIds: string[]): Promise<void> {
    const ids = Array.from(new Set(perfilIds.filter(Boolean)));
    if (!ids.length) return;
    try {
      const { data, error } = await this.db.rpc('reputacion_voladoras', { p_perfil_ids: ids });
      if (error) return;
      const mapa: Record<string, ReputacionVoladora> = {};
      for (const r of (data ?? []) as any[]) {
        mapa[r.perfil_id] = {
          asistencias_verificadas: Number(r.asistencias_verificadas) || 0,
          pagos_verificados: Number(r.pagos_verificados) || 0,
        };
      }
      this.reputaciones.set(mapa);
    } catch {
      // No bloquea si la métrica falla
    }
  }

  // ------------------------------------------------------------- presentación
  icono(rubro: string): string { return ICONO_RUBRO[rubro] ?? 'briefcase'; }

  etiquetaDia(d: string): string { return ETIQUETA_DIA[d] ?? d; }

  diasParaVencer(v: VoladoraItem): number {
    return Math.max(0, Math.ceil((new Date(v.vence_en).getTime() - Date.now()) / 86_400_000));
  }

  horasParaVencer(v: VoladoraItem): number {
    return Math.max(0, Math.ceil((new Date(v.vence_en).getTime() - Date.now()) / 3_600_000));
  }

  textoVence(v: VoladoraItem): string {
    const ms = new Date(v.vence_en).getTime() - Date.now();
    if (ms <= 0) return 'Vencida';
    const hrs = Math.ceil(ms / 3_600_000);
    if (hrs <= 24) return `Vence en ${hrs} h`;
    const d = Math.ceil(ms / 86_400_000);
    return d === 1 ? 'Vence mañana' : `Vence en ${d} días`;
  }

  estaVencida(v: VoladoraItem): boolean {
    return new Date(v.vence_en).getTime() <= Date.now();
  }

  cuposRestantes(v: VoladoraItem): number {
    return Math.max(0, (v.vacantes || 1) - (v.cupos_ocupados || 0));
  }

  estaCubierta(v: VoladoraItem): boolean {
    return v.estado === 'Cubierta' || (v.cupos_ocupados || 0) >= (v.vacantes || 1);
  }

  reputacionDe(perfilId: string | null | undefined): ReputacionVoladora | null {
    if (!perfilId) return null;
    return this.reputaciones()[perfilId] ?? null;
  }

  miPostulacionDe(voladoraId: string): MiPostulacionVoladora | null {
    return this.miPostulacionPorVoladora()[voladoraId] ?? null;
  }

  postulantesDe(voladoraId: string): PostulacionRecibida[] {
    return this.postulantesPorVoladora()[voladoraId] ?? [];
  }

  pendientesDe(voladoraId: string): number {
    return this.postulantesDe(voladoraId).filter(p => p.estado === 'Pendiente').length;
  }

  formatearCep(cep: string): string {
    const limpio = (cep || '').replace(/\D/g, '');
    return limpio.length === 8 ? `${limpio.slice(0, 5)}-${limpio.slice(5)}` : cep;
  }

  // ---------------------------------------------------------------------- CEP
  onCepInput(valor: string) {
    const limpio = (valor || '').replace(/\D/g, '').slice(0, 8);
    this.voladora.cep = limpio;
    if (limpio.length === 8) this.buscarPorCep(limpio);
    else this.errorCep.set('');
  }

  async buscarPorCep(cepRaw: string) {
    const cepLimpio = (cepRaw || '').replace(/\D/g, '');
    this.voladora.cep = cepLimpio;
    this.errorCep.set('');

    if (cepLimpio.length !== 8) {
      if (cepLimpio.length > 0) this.errorCep.set('El CEP tiene 8 dígitos');
      return;
    }

    this.buscandoCep.set(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cepLimpio}/json/`);
      const data = await res.json();
      if (data?.erro) {
        this.errorCep.set('CEP no encontrado');
        return;
      }
      this.voladora.logradouro = data.logradouro || '';
      this.voladora.bairro = data.bairro || '';
      this.voladora.cidade = data.localidade || 'São Paulo';
      this.voladora.uf = data.uf || 'SP';
    } catch {
      this.errorCep.set('No se pudo consultar el CEP');
    } finally {
      this.buscandoCep.set(false);
    }
  }

  // ------------------------------------------------------------------ acciones
  abrirFormulario() {
    this.mostrarFormulario.update(v => !v);
  }

  seleccionarUrgenteEnForm(esUrgente: boolean) {
    this.diasForm.hoy_urgente = esUrgente;
    if (esUrgente && this.vigenciaForm === '5d') {
      this.vigenciaForm = '24h';
    }
  }

  repetirTurno(origen: VoladoraItem) {
    if (!this.tienePlanPago()) {
      this.notificar('Renueva tu plan para duplicar turnos y reactivar tus modelos guardados.', 'error');
      return;
    }
    this.voladora = {
      titulo: origen.titulo,
      rubro: origen.rubro || 'Acabados y limpieza',
      descripcion: origen.descripcion || '',
      horario: origen.horario || '',
      pago_monto: Number(origen.pago_monto) || null,
      modalidad_pago: origen.modalidad_pago || 'por_dia',
      pago_en_el_acto: origen.pago_en_el_acto,
      incluye_transporte: origen.incluye_transporte,
      tipo_lugar: origen.tipo_lugar || 'local_comercial',
      cep: origen.cep || '',
      logradouro: origen.logradouro || '',
      bairro: origen.bairro || '',
      cidade: origen.cidade || 'São Paulo',
      uf: origen.uf || 'SP',
      numero: origen.numero || '',
      punto_referencia: origen.punto_referencia || '',
      vacantes: origen.vacantes || 1,
    };

    const diasSet = new Set(origen.dias_disponibles ?? []);
    this.diasForm = {
      hoy_urgente: diasSet.has('hoy_urgente') || !!origen.urgente,
      viernes: diasSet.has('viernes'),
      sabado_tarde: diasSet.has('sabado_tarde'),
      domingo: diasSet.has('domingo'),
      feriado: diasSet.has('feriado'),
    };
    this.vigenciaForm = this.diasForm.hoy_urgente ? '24h' : '5d';
    this.mostrarFormulario.set(true);
    this.notificar('Datos del turno cargados. Revisa y pulsa Publicar en 1 toque.');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  aplicarPlantillaVoladora(p: PlantillaRapida) {
    const d = p.datos ?? {};
    this.voladora = {
      titulo: String(d['titulo'] || ''),
      rubro: String(d['rubro'] || 'Acabados y limpieza'),
      descripcion: String(d['descripcion'] || ''),
      horario: String(d['horario'] || 'Sáb 13h–19h / Dom 08h–17h'),
      pago_monto: d['pago_monto'] != null ? Number(d['pago_monto']) : null,
      modalidad_pago: String(d['modalidad_pago'] || 'por_dia'),
      pago_en_el_acto: d['pago_en_el_acto'] !== false,
      incluye_transporte: !!d['incluye_transporte'],
      tipo_lugar: String(d['tipo_lugar'] || 'local_comercial'),
      cep: String(d['cep'] || ''),
      logradouro: String(d['logradouro'] || ''),
      bairro: String(d['bairro'] || ''),
      cidade: String(d['cidade'] || 'São Paulo'),
      uf: String(d['uf'] || 'SP'),
      numero: String(d['numero'] || ''),
      punto_referencia: String(d['punto_referencia'] || ''),
      vacantes: Math.max(1, Number(d['vacantes'] || 1)),
    };
    const diasArr: string[] = Array.isArray(d['dias_disponibles']) ? d['dias_disponibles'] : ['sabado_tarde', 'domingo'];
    const diasSet = new Set(diasArr);
    this.diasForm = {
      hoy_urgente: diasSet.has('hoy_urgente'),
      viernes: diasSet.has('viernes'),
      sabado_tarde: diasSet.has('sabado_tarde'),
      domingo: diasSet.has('domingo'),
      feriado: diasSet.has('feriado'),
    };
    this.vigenciaForm = (d['vigencia'] as VigenciaTurno) || '5d';
    this.mostrarFormulario.set(true);
    this.notificar(`Modelo "${p.nombre_corto}" aplicado. Ajusta fecha o pago si necesitas y publica.`);
  }

  guardarVoladoraComoModelo(item: VoladoraItem) {
    const snap = this.plantillas.snapshotVoladora(item, item.dias_disponibles, item.urgente ? '24h' : '5d');
    this.chipsVoladora?.abrirGuardarModal(item.titulo, snap);
  }

  async crearVoladora() {
    if (!this.usuarioId) return this.notificar('Inicia sesión para publicar.', 'error');

    const limite = this.plan.puedePublicarVoladora();
    if (!limite.ok) return this.notificar(limite.motivo!, 'error');

    const dias = (Object.keys(this.diasForm) as Exclude<FiltroDia, 'todos'>[])
      .filter(k => this.diasForm[k]);
    if (dias.length === 0) return this.notificar('Elige al menos un día o "Hoy · Urgente".', 'error');

    const cepLimpio = this.voladora.cep.replace(/\D/g, '');
    if (cepLimpio.length !== 8) return this.notificar('El CEP debe tener 8 dígitos.', 'error');

    if (this.voladora.titulo.trim().length < 6) return this.notificar('Escribe un título claro (mínimo 6 caracteres).', 'error');
    if (!this.voladora.pago_monto || Number(this.voladora.pago_monto) <= 0) return this.notificar('Indica cuánto pagas (en R$).', 'error');

    const vacantes = Math.min(50, Math.max(1, Math.round(Number(this.voladora.vacantes) || 1)));
    const urgente = !!this.diasForm.hoy_urgente || this.vigenciaForm !== '5d';
    const horasVigencia = this.vigenciaForm === '12h' ? 12 : this.vigenciaForm === '24h' ? 24 : 5 * 24;
    const venceEn = new Date(Date.now() + horasVigencia * 3_600_000).toISOString();

    this.guardando.set(true);
    try {
      const v = this.voladora;
      const { error } = await this.db.from('voladoras').insert([{
        creador_id: this.usuarioId,
        titulo: v.titulo.trim(),
        rubro: v.rubro,
        descripcion: v.descripcion.trim(),
        dias_disponibles: dias,
        horario: v.horario.trim(),
        pago_monto: Number(v.pago_monto),
        modalidad_pago: v.modalidad_pago,
        pago_en_el_acto: v.pago_en_el_acto,
        incluye_transporte: v.incluye_transporte,
        tipo_lugar: v.tipo_lugar,
        cep: cepLimpio,
        logradouro: v.logradouro.trim(),
        bairro: v.bairro.trim(),
        cidade: v.cidade.trim() || 'São Paulo',
        uf: v.uf.trim() || 'SP',
        numero: v.numero.trim(),
        punto_referencia: v.punto_referencia.trim(),
        vacantes,
        cupos_ocupados: 0,
        urgente,
        vence_en: venceEn,
        estado: 'Activo',
      }]);
      if (error) throw error;

      if (this.guardarComoModelo && this.tienePlanPago()) {
        const nombre = (this.nombreModelo.trim() || v.titulo.trim()).slice(0, 40);
        try {
          await this.plantillas.crear(
            'voladora',
            nombre,
            this.plantillas.snapshotVoladora(v, dias, this.vigenciaForm),
            this.usuarioId,
          );
        } catch (errMod: any) {
          console.warn('No se pudo guardar el modelo de voladora:', errMod?.message);
        }
      }

      this.notificar(`Voladora publicada (${vacantes} ${vacantes === 1 ? 'cupo' : 'cupos'}).`);
      this.mostrarFormulario.set(false);
      this.guardarComoModelo = false;
      this.nombreModelo = '';
      this.voladora = this.nuevaVoladora();
      this.diasForm = { hoy_urgente: false, viernes: false, sabado_tarde: true, domingo: true, feriado: false };
      this.vigenciaForm = '5d';
      this.errorCep.set('');
      await Promise.all([this.cargarTodo(), this.plan.cargarUso(this.usuarioId)]);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo publicar la voladora.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async eliminarVoladora(item: VoladoraItem) {
    if (!this.usuarioId || item.creador_id !== this.usuarioId) return;
    if (!confirm(`¿Eliminar "${item.titulo}"?`)) return;

    this.eliminandoId.set(item.id);
    try {
      const { error } = await this.db.from('voladoras').delete().eq('id', item.id).eq('creador_id', this.usuarioId);
      if (error) throw error;
      this.voladoras.update(l => l.filter(v => v.id !== item.id));
      this.misVoladoras.update(l => l.filter(v => v.id !== item.id));
      this.notificar('Voladora eliminada.');
      await this.plan.cargarUso(this.usuarioId);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar la voladora.'), 'error');
    } finally {
      this.eliminandoId.set(null);
    }
  }

  async postularVoladora(item: VoladoraItem) {
    if (!this.usuarioId) return this.notificar('Inicia sesión para postular.', 'error');
    if (item.creador_id === this.usuarioId) return;
    if (this.miPostulacionDe(item.id) || this.estaCubierta(item)) return;

    await this.plan.cargarUso(this.usuarioId);
    const limite = this.plan.puedePostularse();
    if (!limite.ok) return this.notificar(limite.motivo!, 'error');

    this.postulandoId.set(item.id);
    try {
      const { error } = await this.db.from('voladora_postulaciones').insert([{
        voladora_id: item.id,
        postulante_id: this.usuarioId,
        estado: 'Pendiente',
      }]);
      if (error) throw error;

      void this.notifs.emitir({
        receptorId: item.creador_id,
        ambito: 'trabajo',
        seccion: 'voladoras',
        entidadTipo: 'voladora',
        entidadId: item.id,
        resumen: `Alguien se postuló a tu voladora "${item.titulo}".`,
      });

      await Promise.all([this.cargarTodo(), this.plan.cargarUso(this.usuarioId)]);

      const m = this.medidorPostulaciones();
      if (m && m.nivel === 'agotado' && m.tope !== null && m.tope > 0) {
        this.notificar('Postulación enviada. Era tu último cupo: mejora tu plan para seguir postulando.');
      } else if (m && m.nivel === 'aviso') {
        this.notificar(`Postulación enviada. ${m.mensaje}.`);
      } else {
        this.notificar('Postulación enviada. El comercio te avisará si quedas aceptado.');
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo enviar la postulación.'), 'error');
    } finally {
      this.postulandoId.set(null);
    }
  }

  async responderPostulacion(post: PostulacionRecibida, accion: 'Aceptado' | 'Rechazado', voladora: VoladoraItem) {
    if (this.respondiendoId()) return;
    this.respondiendoId.set(post.id);
    try {
      const { data, error } = await this.db.rpc('responder_postulacion_voladora', {
        p_postulacion_id: post.id,
        p_accion: accion,
      });
      if (error) throw error;

      const res = data as any;
      if (post.postulante_id) {
        void this.notifs.emitir({
          receptorId: post.postulante_id,
          ambito: 'trabajo',
          seccion: 'voladoras',
          entidadTipo: 'voladora',
          entidadId: voladora.id,
          resumen: accion === 'Aceptado'
            ? `¡Te aceptaron en "${voladora.titulo}"! Ya puedes ver la dirección exacta y el WhatsApp.`
            : `No fuiste seleccionado para "${voladora.titulo}".`,
        });
      }

      this.notificar(
        accion === 'Aceptado'
          ? `Postulante aceptado (${res?.cupos_ocupados ?? 1}/${res?.vacantes ?? voladora.vacantes} cupos).`
          : 'Postulación rechazada.',
      );
      await this.cargarTodo();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo responder la postulación.'), 'error');
    } finally {
      this.respondiendoId.set(null);
    }
  }

  async confirmarCumplimiento(postId: string, tipo: 'asistencia' | 'pago', receptorId?: string | null) {
    if (this.confirmandoId()) return;
    this.confirmandoId.set(postId);
    try {
      const { data, error } = await this.db.rpc('confirmar_cumplimiento_voladora', {
        p_postulacion_id: postId,
        p_tipo: tipo,
      });
      if (error) throw error;

      const dest = receptorId || (tipo === 'asistencia' ? (data as any)?.postulante_id : (data as any)?.creador_id);
      if (dest && dest !== this.usuarioId) {
        void this.notifs.emitir({
          receptorId: dest,
          ambito: 'trabajo',
          seccion: 'voladoras',
          entidadTipo: 'voladora',
          entidadId: postId,
          resumen: tipo === 'asistencia'
            ? 'Confirmaron tu asistencia verificada en Voladoras.'
            : 'Confirmaron el pago puntual del turno en Voladoras.',
        });
      }

      this.notificar(
        tipo === 'asistencia'
          ? 'Asistencia confirmada. Suma reputación de Cero plantones.'
          : 'Pago puntual confirmado.',
      );
      await this.cargarTodo();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo registrar la confirmación.'), 'error');
    } finally {
      this.confirmandoId.set(null);
    }
  }

  async revelarContactoAceptado(voladoraId: string) {
    if (this.contactosAceptados()[voladoraId]) return;
    this.cargandoContactoId.set(voladoraId);
    try {
      const { data, error } = await this.db.rpc('voladora_contacto_aceptado', {
        p_voladora_id: voladoraId,
      });
      if (error) throw error;
      if (!data) {
        this.notificar('La dirección exacta y WhatsApp se liberan solo al ser aceptado.', 'error');
        return;
      }
      this.contactosAceptados.update(prev => ({
        ...prev,
        [voladoraId]: data as ContactoAceptado,
      }));
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo cargar la dirección exacta.'), 'error');
    } finally {
      this.cargandoContactoId.set(null);
    }
  }

  contactarPostulanteWhatsApp(post: PostulacionRecibida, titulo: string) {
    if (!abrirWhatsApp(post.postulante?.telefono, post.postulante?.nombre_completo ?? 'Compañero', `Voladora: ${titulo}`)) {
      this.notificar('Este postulante no tiene WhatsApp disponible.', 'error');
    }
  }

  contactarCreadorWhatsApp(c: ContactoAceptado, titulo: string) {
    if (!abrirWhatsApp(c.telefono, c.nombre, `Voladora aceptada: ${titulo}`)) {
      this.notificar('El comercio no tiene WhatsApp disponible.', 'error');
    }
  }

  compartirTurnoWhatsApp(item: VoladoraItem) {
    const dias = item.dias_disponibles.map(d => this.etiquetaDia(d)).join(' y ');
    const texto = [
      `Voladora: ${item.titulo} (${item.rubro})`,
      `Días: ${dias}${item.horario ? ' · ' + item.horario : ''}`,
      `Cupos: ${item.cupos_ocupados}/${item.vacantes}`,
      `Pago: ${moneda(item.pago_monto)}${item.pago_en_el_acto ? ' en el acto' : ''}`,
      `Zona: ${item.bairro || item.cidade} · CEP ${this.formatearCep(item.cep)}`,
      item.punto_referencia ? `Ref: ${item.punto_referencia}` : '',
    ].filter(Boolean).join('\n');

    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4200);
  }
}
