import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgClass, NgStyle } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { SupabaseService } from '../../../core/services/supabase.service';
import { EstadoVinculo, SocialService } from '../../../core/services/social.service';
import { RedService, TipoLista } from '../../../core/services/red.service';
import { SesionService } from '../../../core/services/sesion.service';
import { CatalogoService } from '../../../core/services/catalogo.service';
import { NotificacionesService } from '../../../core/services/notificaciones.service';
import { ROL_ETIQUETA, ROL_PANEL, TIPO_PUBLICACION, abrirWhatsApp, mensajeAmigable, moneda, uno } from '../../../core/utils/helpers';
import { nombreMaquina } from '../../../core/utils/catalogos';
import { calcularGamificacion, estiloPortada } from '../../../core/utils/gamificacion';
import { maxCompanerosCorteDePlan, nombreDePlan, planVigente } from '../../../core/utils/planes';
import { CAMPOS_PERFIL_PUBLICO, cacheContextos, cachePerfiles } from '../../../core/utils/cache-perfil';

import { GamificacionComponent } from '../../../shared/components/gamificacion/gamificacion.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';
import { TabItem, TabsComponent } from '../../../shared/components/tabs.component';
import { AvatarComponent } from '../../../shared/components/avatar.component';
import { IconComponent } from '../../../shared/components/icon.component';
import { ListaPersonasComponent } from '../../../shared/components/lista-personas.component';
import { ModalConfirmacionComponent } from '../../../shared/components/modal-confirmacion/modal-confirmacion';
import { ModalDenunciaComponent } from '../../../shared/components/modal-denuncia.component';

type Seccion = 'resumen' | 'info' | 'insignias' | 'anuncios' | 'resenas' | 'red';
export type EstadoAmistad = 'ninguno' | 'enviada' | 'recibida' | 'amigos';

export interface IndicadorResumen {
  clave: string;
  etiqueta: string;
  promedio: number;
  pct: number;
  votos: number;
}

interface ResenaVM {
  id: string;
  estrellas: number;
  comentario: string | null;
  created_at: string;
  evaluador: { id: string; nombre_completo: string } | null;
  criterios: { clave: string; label: string; n: number }[];
  etiquetas: string[];
}

/** Lo que devuelve `perfil_contexto()` (o el respaldo equivalente si la función aún no existe). */
interface ContextoPerfil {
  siguiendo_count: number;
  anuncios_activos: number;
  comparte_whatsapp: boolean;
  indicadores: { clave: string; promedio: number; votos: number }[] | null;
  distribucion: Record<string, number> | null;
  vinculo: { estado: EstadoVinculo; id?: string };
  amistad: { estado: EstadoAmistad; id?: string };
  siguiendo: boolean;
  en_equipo: boolean;
  es_casal: boolean;
  puede_evaluar: boolean;
  telefono: string | null;
  solicitudes_pendientes: number;
}

const INDICADORES_BASE: { clave: string; etiqueta: string }[] = [
  { clave: 'puntualidad', etiqueta: 'Puntualidad' },
  { clave: 'higiene', etiqueta: 'Higiene y orden' },
  { clave: 'calidad', etiqueta: 'Calidad y acabado' },
  { clave: 'compromiso', etiqueta: 'Compromiso' },
  { clave: 'comunicacion', etiqueta: 'Comunicación' },
];

const RE_CRITERIO = /^(puntualidad|higiene|calidad|compromiso|comunicacion):([1-5])$/i;
const NOMBRE_CRITERIO: Record<string, string> = {
  puntualidad: 'Puntualidad', higiene: 'Higiene', calidad: 'Calidad', compromiso: 'Compromiso', comunicacion: 'Comunicación',
};
const PAGINA_RESENAS = 15;

@Component({
  selector: 'app-vista-perfil',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgClass, NgStyle, DecimalPipe, DatePipe, FormsModule, RouterModule,
    IconComponent, AvatarComponent, TabsComponent, ToastComponent,
    GamificacionComponent, ListaPersonasComponent, ModalConfirmacionComponent, ModalDenunciaComponent,
  ],
  templateUrl: './vista-perfil.component.html',
})
export class VistaPerfilComponent implements OnInit, OnDestroy {
  readonly roles = ROL_ETIQUETA;
  readonly tipos = TIPO_PUBLICACION;
  readonly moneda = moneda;
  readonly nombreMaquina = nombreMaquina;
  readonly nombreDePlan = nombreDePlan;
  readonly planVigente = planVigente;
  readonly esqueleto = [1, 2, 3];

  private sub?: Subscription;
  /** Se resuelve con la sesión local (casi instantáneo); el perfil se pide sin esperarla. */
  private sesionLista: Promise<void> = Promise.resolve();
  /** Evita que una respuesta tardía de otro perfil pise la pantalla actual. */
  private tokenCarga = 0;

  private _yoId = signal<string>('');
  get yoId(): string { return this._yoId(); }
  set yoId(v: string) { this._yoId.set(v); }
  private _perfilId = signal<string>('');
  get perfilId(): string { return this._perfilId(); }
  set perfilId(v: string) { this._perfilId.set(v); }

  // --- estado de pantalla
  cargando = signal(true);
  noEncontrado = signal(false);
  contextoListo = signal(false);
  aviso = signal<Aviso | null>(null);
  seccion = signal<Seccion>('info');
  listaTipo = signal<TipoLista | null>(null);
  menuAcciones = signal(false);
  bioAbierta = signal(false);
  fichaAbierta = signal(false);
  maquinasAbiertas = signal(false);

  // --- datos
  perfil = signal<any>(null);
  siguiendoCount = signal(0);
  anuncios = signal<any[]>([]);
  resenas = signal<ResenaVM[]>([]);
  conexiones = signal<any[]>([]);
  telefono = signal<string | null>(null);
  comparteWhatsappEnAnuncio = signal(false);
  anunciosActivos = signal(0);
  indicadoresSrv = signal<ContextoPerfil['indicadores']>(null);
  distribucionSrv = signal<Record<string, number> | null>(null);

  // --- carga perezosa por pestaña
  anunciosCargados = signal(false);
  cargandoAnuncios = signal(false);
  resenasCargadas = signal(false);
  cargandoResenas = signal(false);
  hayMasResenas = signal(false);
  conexionesCargadas = signal(false);
  cargandoConexiones = signal(false);

  // --- relación con quien mira
  puedoEvaluar = signal(false);
  copiadoCodigo = signal(false);
  copiadoInvitacion = signal(false);
  siguiendo = signal(false);
  enEquipo = signal(false);
  esCasal = signal(false);
  vinculo = signal<{ estado: EstadoVinculo; id?: string }>({ estado: 'ninguno' });
  amistad = signal<{ estado: EstadoAmistad; id?: string }>({ estado: 'ninguno' });
  procesando = signal(false);
  confirmacion = signal<{ titulo: string; mensaje: string; texto: string; accion: () => void | Promise<void> } | null>(null);

  // --- modales
  mostrarModalAmistades = signal(false);
  solicitudesAmistad = signal<any[]>([]);
  solicitudesPendientes = signal(0);
  cargandoAmistades = signal(false);
  mostrarModalDenuncia = signal(false);
  trialDiasRestantes = signal<number | null>(null);

  // ============================================================ DERIVADOS
  esMio = computed(() => !!this.yoId && this.yoId === this.perfilId);
  esAmigo = computed(() => this.amistad().estado === 'amigos');
  yoRol = computed<string>(() => this.sesion.usuario()?.rol ?? '');
  puedeGestionarEquipo = computed<boolean>(() =>
    !this.esMio() && !!this.yoId && ['tienda', 'oficina'].includes(this.yoRol()) && this.perfil()?.rol === 'funcionario'
  );
  g = computed(() => (this.perfil() ? calcularGamificacion(this.perfil(), this.catalogo.logros()) : null));
  portada = computed(() => {
    const p = this.perfil();
    if (!p) return {};
    const eff = this.catalogo.portadaEfectiva(p);
    return estiloPortada(eff.color, eff.patron);
  });

  /** Seguidores sale de la fila del perfil (ya cargada); sólo "siguiendo" viene del contexto. */
  stats = computed(() => ({ seguidores: this.perfil()?.seguidores_count ?? 0, siguiendo: this.siguiendoCount() }));

  puedeVerConexionesPublicas = computed<boolean>(() => this.esMio() || this.esAmigo());
  puedeVerRedSocial = computed<boolean>(() => this.esMio() || this.esAmigo() || this.vinculo().estado === 'conectado');

  puedeVerContactoSeguro = computed<boolean>(() => {
    if (this.esMio()) return true;
    if (!this.esAmigo() && this.vinculo().estado !== 'conectado') return false;
    if (!this.comparteWhatsappEnAnuncio()) return false;
    return (this.perfil()?.visibilidad_whatsapp ?? 'conectados') !== 'privado';
  });

  whatsappEstado = computed<{ habilitado: boolean; motivo: string | null }>(() => {
    if (this.esMio()) return { habilitado: false, motivo: 'Es tu propio perfil' };
    if (!this.yoId) return { habilitado: false, motivo: 'Inicia sesión para contactar por WhatsApp' };
    if (!this.contextoListo()) return { habilitado: false, motivo: 'Comprobando permisos de contacto...' };
    const vis = this.perfil()?.visibilidad_whatsapp ?? 'conectados';
    if (vis === 'privado') return { habilitado: false, motivo: 'El usuario configuró su WhatsApp como privado' };
    if (!this.esAmigo() && this.vinculo().estado !== 'conectado') {
      return { habilitado: false, motivo: 'Disponible cuando conecten o sean amigos' };
    }
    if (!this.comparteWhatsappEnAnuncio()) {
      return { habilitado: false, motivo: 'WhatsApp no habilitado en anuncios activos' };
    }
    if (!this.telefono()) {
      return { habilitado: false, motivo: 'Este perfil no registró número de WhatsApp' };
    }
    return { habilitado: true, motivo: null };
  });

  insigniaDocumento = computed<string | null>(() => {
    const p = this.perfil();
    if (!p || !(p.documento_verificado || p.verificado)) return null;
    const tipo = String(p.documento_tipo ?? (p.rol === 'funcionario' ? 'cpf' : 'cnpj')).toLowerCase();
    return tipo === 'cpf' ? 'CPF verificado' : tipo === 'cnpj' ? 'CNPJ verificado' : null;
  });

  codigoJugador = computed<string>(() => {
    const p = this.perfil();
    if (!p) return '';
    if (p.codigo_invitacion) return String(p.codigo_invitacion).toUpperCase();
    const limpio = String(p.id ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    return `PRT-${limpio.slice(0, 6).padEnd(6, 'X')}`;
  });

 cupoCorteTexto = computed<string>(() => {
  const p = this.perfil();
  if (!p) return '1 compañero';
  const vigente = planVigente(p.plan, p.plan_vigente_hasta);
  const max = maxCompanerosCorteDePlan(p.rol, vigente);
  if (max === null) return 'Sin cupo configurado';
  if (p.rol === 'funcionario' && max === 1) return 'Hasta 1 compañero (casal)';
  return max === 1 ? 'Hasta 1 compañero' : `Hasta ${max} compañeros`;
});

  mensajeInvitacion = computed<string>(() => {
    const nombre = this.perfil()?.nombre_completo ?? 'un compañero';
    return `¡Hola! Soy ${nombre} y registramos nuestros cortes y pagos en R$ en la plataforma. Crea tu cuenta y pásame tu Código de Jugador / ID para sumarte a la división del corte (mi ID es ${this.codigoJugador()}).`;
  });

  /** Hasta 3 insignias a la vista: las elegidas por el dueño, o las de más valor. */
  destacadas = computed(() => {
    const x = this.g();
    if (!x) return [];
    const ganadas = x.logros.filter(l => l.desbloqueada);
    const elegidas = (this.perfil()?.insignias_destacadas ?? []) as string[];
    const sel = ganadas.filter(l => elegidas.includes(l.id));
    return (sel.length ? sel : [...ganadas].sort((a, b) => b.xp - a.xp)).slice(0, 3);
  });

  /** Indicadores: del servidor si hay; si no, de las reseñas cargadas. Una sola pasada, sin crear RegExp en bucle. */
  indicadores = computed<IndicadorResumen[]>(() => {
    const base = Number(this.perfil()?.promedio_estrellas) || 0;
    const promBase = base > 0 ? Number(base.toFixed(1)) : 0;
    const srv = this.indicadoresSrv();
    const acum = new Map<string, { suma: number; n: number }>();

    if (srv) {
      for (const i of srv) acum.set(String(i.clave).toLowerCase(), { suma: Number(i.promedio) * Number(i.votos), n: Number(i.votos) });
    } else {
      for (const r of this.resenas()) {
        for (const c of r.criterios) {
          const a = acum.get(c.clave) ?? { suma: 0, n: 0 };
          a.suma += c.n; a.n += 1;
          acum.set(c.clave, a);
        }
      }
    }
    return INDICADORES_BASE.map(ind => {
      const a = acum.get(ind.clave);
      if (!a || a.n === 0) return { clave: ind.clave, etiqueta: ind.etiqueta, promedio: promBase, pct: Math.round((promBase / 5) * 100), votos: 0 };
      const prom = Number((a.suma / a.n).toFixed(1));
      return { clave: ind.clave, etiqueta: ind.etiqueta, promedio: prom, pct: Math.round((prom / 5) * 100), votos: a.n };
    });
  });

  distribucion = computed(() => {
    const srv = this.distribucionSrv();
    const conteo: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    if (srv) for (const k of Object.keys(srv)) conteo[Number(k)] = Number(srv[k]);
    else for (const r of this.resenas()) conteo[r.estrellas] = (conteo[r.estrellas] ?? 0) + 1;
    const total = [5, 4, 3, 2, 1].reduce((s, n) => s + (conteo[n] ?? 0), 0);
    return [5, 4, 3, 2, 1].map(n => ({ n, count: conteo[n] ?? 0, pct: total ? Math.round(((conteo[n] ?? 0) / total) * 100) : 0 }));
  });

  tabs = computed<TabItem[]>(() => [
    ...(this.esMio() ? [{ id: 'resumen', txt: 'Resumen', icono: 'user' } as TabItem] : []),
    { id: 'info', txt: 'Perfil', icono: 'briefcase' },
    { id: 'insignias', txt: 'Insignias', icono: 'verified', n: this.g()?.desbloqueados ?? 0 },
    { id: 'anuncios', txt: 'Anuncios', icono: 'megaphone', n: this.anunciosCargados() ? this.anuncios().length : this.anunciosActivos() },
    { id: 'resenas', txt: 'Reseñas', icono: 'star', n: this.perfil()?.total_evaluaciones ?? 0 },
    {
      id: 'red',
      txt: 'Conexiones',
      icono: 'users',
      n: this.esMio() && this.notifs.noLeidasSocial() > 0
        ? this.notifs.noLeidasSocial()
        : (this.puedeVerConexionesPublicas() ? (this.perfil()?.conexiones_count ?? 0) : 0),
      alerta: this.esMio() && this.notifs.noLeidasSocial() > 0,
    },
  ] as TabItem[]);

  /** Ficha técnica según el tipo de perfil. */
  ficha = computed(() => {
    const p = this.perfil();
    if (!p) return [] as { etq: string; val: string }[];
    const f: { etq: string; val: string }[] = [];
    if (p.especialidad_principal) f.push({ etq: 'Especialidad', val: p.especialidad_principal });
    if (p.zona_ubicacion) f.push({ etq: 'Zona', val: p.zona_ubicacion });
    f.push({ etq: 'División de cortes', val: this.cupoCorteTexto() });
    const tipoTienda = String(p.tipo_tienda ?? '').toLowerCase();
    const modalidadComercial = p.modalidad_comercial ??
      (['ferinha', 'feirinha'].includes(tipoTienda) ? 'Feirinha' : tipoTienda === 'firma' ? 'Firma' : null);
    if (['tienda', 'oficina'].includes(p.rol) && modalidadComercial) f.push({ etq: 'Modalidad comercial', val: modalidadComercial });
    if (p.rol === 'oficina') {
      if (p.cantidad_maquinas) f.push({ etq: 'Máquinas', val: String(p.cantidad_maquinas) });
      if (p.cantidad_operarios) f.push({ etq: 'Operarios', val: String(p.cantidad_operarios) });
    }
    if (p.rol === 'funcionario') {
      f.push({ etq: 'Disponibilidad', val: p.estado_laboral ?? 'Disponible' });
      f.push({ etq: 'Modalidad', val: p.trabaja_en_casal ? 'Pareja / casal' : (p.modalidad_trabajo ?? 'Individual') });
      if (p.pais_origen) f.push({ etq: 'País de origen', val: p.pais_origen });
      if (p.pais_residencia) f.push({ etq: 'País de residencia', val: p.pais_residencia });
      if (p.es_aspirante) f.push({ etq: 'Perfil', val: 'Aspirante / Aprendiz' });
      if (p.tiene_vehiculo) f.push({ etq: 'Condición', val: 'Tengo vehículo' });
      if (p.busca_alojamiento) f.push({ etq: 'Condición', val: 'Busco cama dentro' });
      if (p.alojamiento_propio) f.push({ etq: 'Condición', val: 'Tengo alojamiento propio' });
    }
    return f;
  });
  fichaVisible = computed(() => (this.fichaAbierta() ? this.ficha() : this.ficha().slice(0, 4)));

  maquinasVisibles = computed<string[]>(() => {
    const m: string[] = this.perfil()?.maquinas_maneja ?? [];
    return this.maquinasAbiertas() ? m : m.slice(0, 6);
  });

  /** Cifras de trayectoria, comunes a los tres perfiles. */
  trayectoria = computed(() => {
    const p = this.perfil();
    if (!p) return [] as { etq: string; val: string }[];
    const anio = p.created_at ? new Date(p.created_at).getFullYear() : NaN;
    return [
      { etq: 'Trabajos', val: Number(p.operaciones_cerradas || 0).toLocaleString('pt-BR') },
      { etq: 'Piezas', val: Number(p.piezas_totales || 0).toLocaleString('pt-BR') },
      { etq: p.rol === 'funcionario' ? 'Empleadores' : 'Equipo', val: String(p.equipo_count || 0) },
      { etq: 'Desde', val: Number.isFinite(anio) ? String(anio) : '-' },
    ];
  });

  constructor(
    private route: ActivatedRoute, private router: Router,
    private supabaseService: SupabaseService, private social: SocialService,
    private red: RedService, private sesion: SesionService, private catalogo: CatalogoService,
    private notifs: NotificacionesService,
  ) {}

  private get db() { return this.supabaseService.supabase; }

  // ============================================================ CICLO DE VIDA
  ngOnInit() {
    void this.catalogo.cargar();
    // La sesión está en el dispositivo: se lee en paralelo con la petición del perfil, no antes.
    this.sesionLista = this.db.auth.getSession()
      .then(({ data: { session } }) => { this.yoId = session?.user?.id ?? ''; })
      .catch(() => { this.yoId = ''; });
    this.sub = this.route.paramMap.subscribe(p => { void this.cargar(p.get('id') ?? ''); });
  }

  ngOnDestroy() { this.sub?.unsubscribe(); }

  // ============================================================ CARGA POR FASES
  /**
   * Fase 1 (bloquea el pintado): usa caché si es completo y reciente; si es parcial o viejo revalida en segundo plano.
   * Fase 2 (no bloquea): `perfil_contexto()` en una sola llamada.
   * Fase 3 (bajo demanda): anuncios, reseñas y conexiones al abrir su pestaña.
   */
  async cargar(id: string) {
    if (!id) { this.noEncontrado.set(true); this.cargando.set(false); return; }
    const token = ++this.tokenCarga;

    const lectura = cachePerfiles.leerDetalle(id);
    const enCache = lectura?.valor;
    const perfilP = (lectura?.completo && lectura.fresco)
      ? Promise.resolve(enCache)
      : this.traerPerfil(id);
    perfilP.catch(() => {});                // si se descarta, no queda como error sin capturar
    await this.sesionLista;
    if (token !== this.tokenCarga) return;

    this.reiniciar(id, !!enCache);
    if (enCache) { this.perfil.set(enCache); this.cargando.set(false); }
    this.seccion.set(this.esMio() ? 'resumen' : 'info');

    void this.cargarContexto(id, token);     // en paralelo con la fila del perfil

    try {
      const fresco = await perfilP;
      if (token !== this.tokenCarga) return;
      if (!fresco) { this.perfil.set(null); this.noEncontrado.set(true); return; }
      cachePerfiles.set(id, fresco, true);
      this.perfil.set(fresco);
    } catch (e) {
      if (token !== this.tokenCarga) return;
      console.error(e);
      if (!enCache) this.noEncontrado.set(true);
    } finally {
      if (token === this.tokenCarga) this.cargando.set(false);
    }
  }

  private async traerPerfil(id: string) {
    const { data, error } = await this.db.from('perfiles_publicos').select(CAMPOS_PERFIL_PUBLICO).eq('id', id).maybeSingle();
    if (error) throw error;
    return data;
  }

  private reiniciar(id: string, hayCache: boolean) {
    this.perfilId = id;
    this.noEncontrado.set(false);
    this.cargando.set(!hayCache);
    if (!hayCache) this.perfil.set(null);
    this.listaTipo.set(null);
    this.menuAcciones.set(false);
    this.bioAbierta.set(false); this.fichaAbierta.set(false); this.maquinasAbiertas.set(false);

    this.anuncios.set([]); this.anunciosCargados.set(false); this.anunciosActivos.set(0);
    this.resenas.set([]); this.resenasCargadas.set(false); this.hayMasResenas.set(false);
    this.conexiones.set([]); this.conexionesCargadas.set(false);
    this.solicitudesAmistad.set([]); this.solicitudesPendientes.set(0);
    this.indicadoresSrv.set(null); this.distribucionSrv.set(null);

    this.contextoListo.set(false);
    this.siguiendoCount.set(0);
    this.telefono.set(null);
    this.comparteWhatsappEnAnuncio.set(false);
    this.enEquipo.set(false); this.esCasal.set(false);
    this.amistad.set({ estado: 'ninguno' });
    this.vinculo.set({ estado: 'ninguno' });
    this.siguiendo.set(false);
    this.puedoEvaluar.set(false);

    this.seccion.set(this.esMio() ? 'resumen' : 'info');
    if (this.esMio()) {
      void this.cargarTrialActivo(this.perfilId);
    } else {
      this.trialDiasRestantes.set(null);
    }
  }

  private async cargarTrialActivo(id: string) {
    const { data } = await this.db
      .from('suscripciones')
      .select('expira_el')
      .eq('perfil_id', id)
      .eq('metodo_pago', 'trial_verificacion')
      .eq('estado', 'Activa')
      .gt('expira_el', new Date().toISOString())
      .order('expira_el', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (data?.expira_el) {
      const diffMs = new Date(data.expira_el).getTime() - Date.now();
      this.trialDiasRestantes.set(Math.max(1, Math.ceil(diffMs / 86_400_000)));
    } else {
      this.trialDiasRestantes.set(null);
    }
  }

  // ------------------------------------------------------------ contexto
  private async cargarContexto(id: string, token: number, silencioso = false) {
    const clave = `${this.yoId || 'anon'}|${id}`;
    const previo = cacheContextos.get(clave) as ContextoPerfil | undefined;
    if (previo && !silencioso) this.aplicarContexto(previo);

    try {
      const { data, error } = await this.db.rpc('perfil_contexto', { p_objetivo: id });
      // Sin la función en la base (aún no ejecutaste el SQL) se usa el respaldo en paralelo.
      const ctx: ContextoPerfil = (error || !data) ? await this.contextoRespaldo(id) : (data as ContextoPerfil);
      if (token !== this.tokenCarga) return;
      cacheContextos.set(clave, ctx);
      this.aplicarContexto(ctx);
    } catch (e) {
      console.error(e);
      if (token === this.tokenCarga) this.contextoListo.set(true);
    }
  }

  private aplicarContexto(c: ContextoPerfil) {
    this.siguiendoCount.set(c.siguiendo_count ?? 0);
    this.anunciosActivos.set(c.anuncios_activos ?? 0);
    this.comparteWhatsappEnAnuncio.set(!!c.comparte_whatsapp);
    this.indicadoresSrv.set(c.indicadores ?? null);
    this.distribucionSrv.set(c.distribucion ?? null);
    this.vinculo.set(c.vinculo ?? { estado: 'ninguno' });
    this.amistad.set(c.amistad ?? { estado: 'ninguno' });
    this.siguiendo.set(!!c.siguiendo);
    this.enEquipo.set(!!c.en_equipo);
    this.esCasal.set(!!c.es_casal);
    this.puedoEvaluar.set(!!c.puede_evaluar);
    this.telefono.set(c.telefono ?? null);
    this.solicitudesPendientes.set(c.solicitudes_pendientes ?? 0);
    this.contextoListo.set(true);

    // Sin indicadores del servidor se calculan con las reseñas: se piden cuando el navegador está libre.
    if (!c.indicadores && !this.resenasCargadas()) this.enReposo(() => { void this.cargarResenas(); });
    if (this.seccion() === 'red') void this.cargarRed();
  }

  private enReposo(fn: () => void) {
    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(fn, { timeout: 1500 });
    else setTimeout(fn, 400);
  }

  /** Mismo resultado que la función SQL, pero con consultas sueltas (todas en paralelo). */
  private async contextoRespaldo(id: string): Promise<ContextoPerfil> {
    const yo = this.yoId;
    const mio = yo === id;
    const [stats, anuncios] = await Promise.all([
      this.social.contar(id).catch(() => ({ seguidores: 0, siguiendo: 0 })),
      this.db.from('publicaciones').select('compartir_whatsapp').eq('creador_id', id).eq('estado', 'Activo'),
    ]);
    const filas = (anuncios.data ?? []) as { compartir_whatsapp?: boolean }[];
    const ctx: ContextoPerfil = {
      siguiendo_count: stats.siguiendo,
      anuncios_activos: filas.length,
      comparte_whatsapp: filas.some(a => a.compartir_whatsapp === true),
      indicadores: null, distribucion: null,
      vinculo: { estado: 'ninguno' }, amistad: { estado: 'ninguno' }, siguiendo: false,
      en_equipo: false, es_casal: false, puede_evaluar: false, telefono: null, solicitudes_pendientes: 0,
    };
    if (!yo || mio) {
      if (mio) {
        const { count } = await this.db.from('amistades').select('id', { count: 'exact', head: true }).eq('destinatario_id', yo).eq('estado', 'Pendiente');
        ctx.solicitudes_pendientes = count ?? 0;
      }
      return ctx;
    }

    const par = (a: string, b: string) => `and(${a}.eq.${yo},${b}.eq.${id}),and(${a}.eq.${id},${b}.eq.${yo})`;
    const [v, s, ev, ami, emp, cas] = await Promise.all([
      this.social.estadoVinculo(id),
      this.social.estaSiguiendo(id),
      this.db.rpc('puede_evaluar', { p_evaluador_id: yo, p_evaluado_id: id }),
      this.db.from('amistades').select('id, estado, solicitante_id').or(par('solicitante_id', 'destinatario_id'))
        .in('estado', ['Pendiente', 'Aceptada']).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      this.db.from('empleados').select('id').eq('estado', 'Activo').or(par('empleador_id', 'funcionario_id')).limit(1),
      this.db.from('casales').select('id').eq('estado', 'Aceptado').or(par('solicitante_id', 'pareja_id')).limit(1),
    ]);
    ctx.vinculo = v; ctx.siguiendo = s; ctx.puede_evaluar = ev.data === true;
    ctx.en_equipo = (emp.data?.length ?? 0) > 0;
    ctx.es_casal = (cas.data?.length ?? 0) > 0;
    const fa = ami.data;
    if (fa) ctx.amistad = fa.estado === 'Aceptada' ? { estado: 'amigos', id: fa.id } : { estado: fa.solicitante_id === yo ? 'enviada' : 'recibida', id: fa.id };

    const cercano = ctx.amistad.estado === 'amigos' || v.estado === 'conectado';
    const vis = this.perfil()?.visibilidad_whatsapp ?? cachePerfiles.get(id)?.visibilidad_whatsapp ?? 'conectados';
    if (cercano && ctx.comparte_whatsapp && vis !== 'privado') {
      const { data } = await this.db.from('perfiles').select('telefono').eq('id', id).maybeSingle();
      ctx.telefono = data?.telefono ?? null;
    }
    return ctx;
  }

  /** Vuelve a pedir sólo la relación (sin pantalla de carga) tras una acción. */
  private refrescarContexto() {
    cacheContextos.delete(`${this.yoId || 'anon'}|${this.perfilId}`);
    void this.cargarContexto(this.perfilId, this.tokenCarga, true);
  }

  // ============================================================ PESTAÑAS PEREZOSAS
  cambiarSeccion(id: string) {
    const s = id as Seccion;
    this.seccion.set(s);
    if (s === 'anuncios') void this.cargarAnuncios();
    else if (s === 'resenas') void this.cargarResenas();
    else if (s === 'red') {
      void this.cargarRed();
      if (this.esMio()) void this.notifs.marcarSeccionLeida('perfil', 'social');
    }
  }

  async cargarAnuncios() {
    if (this.anunciosCargados() || this.cargandoAnuncios()) return;
    const id = this.perfilId;
    this.cargandoAnuncios.set(true);
    try {
      const { data, error } = await this.db.from('publicaciones')
        .select('id, tipo_publicacion, titulo, zona_ubicacion, cantidad_piezas, pago_por_pieza')
        .eq('creador_id', id).eq('estado', 'Activo').order('created_at', { ascending: false }).limit(30);
      if (error) throw error;
      if (id !== this.perfilId) return;
      this.anuncios.set(data ?? []);
      this.anunciosCargados.set(true);
    } catch (e) { console.error(e); }
    finally { this.cargandoAnuncios.set(false); }
  }

  private construirResena(r: any): ResenaVM {
    const etiquetas: string[] = Array.isArray(r.etiquetas) ? r.etiquetas : [];
    const criterios: ResenaVM['criterios'] = [];
    const visibles: string[] = [];
    for (const t of etiquetas) {
      const m = RE_CRITERIO.exec(String(t));
      if (m) { const clave = m[1].toLowerCase(); criterios.push({ clave, label: NOMBRE_CRITERIO[clave] ?? clave, n: Number(m[2]) }); }
      else visibles.push(String(t));
    }
    return {
      id: r.id, estrellas: r.estrellas, comentario: r.comentario ?? null, created_at: r.created_at,
      evaluador: uno(r.evaluador) as any, criterios, etiquetas: visibles,
    };
  }

  async cargarResenas(mas = false) {
    if (this.cargandoResenas() || (!mas && this.resenasCargadas())) return;
    const id = this.perfilId;
    const desde = mas ? this.resenas().length : 0;
    this.cargandoResenas.set(true);
    try {
      const { data, error } = await this.db.from('evaluaciones')
        .select('id, estrellas, comentario, etiquetas, created_at, evaluador:evaluador_id (id, nombre_completo)')
        .eq('evaluado_id', id).order('created_at', { ascending: false })
        .range(desde, desde + PAGINA_RESENAS);          // pide una de más para saber si hay otra página
      if (error) throw error;
      if (id !== this.perfilId) return;
      const filas = data ?? [];
      this.hayMasResenas.set(filas.length > PAGINA_RESENAS);
      const nuevas = filas.slice(0, PAGINA_RESENAS).map(r => this.construirResena(r));
      this.resenas.update(a => (mas ? [...a, ...nuevas] : nuevas));
      this.resenasCargadas.set(true);
    } catch (e) { console.error(e); }
    finally { this.cargandoResenas.set(false); }
  }

  async cargarRed() {
    if (this.esMio() && this.solicitudesAmistad().length === 0) void this.cargarSolicitudesAmistad();
    if (!this.puedeVerConexionesPublicas() || this.conexionesCargadas() || this.cargandoConexiones()) return;
    const id = this.perfilId;
    this.cargandoConexiones.set(true);
    try {
      const conex = await this.social.misVinculos(id).catch(() => []);
      if (id !== this.perfilId) return;
      const vistos = new Set<string>();
      this.conexiones.set((conex ?? []).filter((item: any) => {
        const refId = item?.perfil?.id ?? item?.usuario_id ?? item?.conectado_id ?? item?.id;
        if (!refId || refId === id || vistos.has(refId)) return false;
        vistos.add(refId);
        return true;
      }));
      this.conexionesCargadas.set(true);
    } finally { this.cargandoConexiones.set(false); }
  }

  abrirLista(tipo: TipoLista): void {
    if (!this.esMio() && (tipo === 'seguidores' || tipo === 'siguiendo' || tipo === 'conexiones') && !this.puedeVerRedSocial()) {
      this.listaTipo.set(null);
      this.notificar('Debes estar conectado o ser amigo de este usuario para ver su red social.', 'error');
      return;
    }
    this.listaTipo.set(tipo);
  }
  cerrarLista(): void { this.listaTipo.set(null); }

  // ============================================================ COPIAR
  async copiarCodigo() {
    try {
      await navigator.clipboard.writeText(this.codigoJugador());
      this.copiadoCodigo.set(true);
      this.notificar('Código de jugador copiado.');
      setTimeout(() => this.copiadoCodigo.set(false), 1800);
    } catch { this.notificar('No se pudo copiar el código.', 'error'); }
  }

  async copiarInvitacion() {
    try {
      await navigator.clipboard.writeText(this.mensajeInvitacion());
      this.copiadoInvitacion.set(true);
      this.notificar('Mensaje de invitación copiado.');
      setTimeout(() => this.copiadoInvitacion.set(false), 1800);
    } catch { this.notificar('No se pudo copiar la invitación.', 'error'); }
  }

  // ============================================================ AMISTADES
  async cargarSolicitudesAmistad() {
    if (!this.yoId) return;
    this.cargandoAmistades.set(true);
    try {
      const { data, error } = await this.db.from('amistades')
        .select('id, created_at, solicitante:solicitante_id (id, nombre_completo, rol, zona_ubicacion, verificado, avatar_svg_id, avatar_icono, avatar_color, avatar_marco)')
        .eq('destinatario_id', this.yoId).eq('estado', 'Pendiente').order('created_at', { ascending: false });
      if (error) throw error;
      const lista = (data ?? []).map((item: any) => ({ ...item, solicitante: uno(item.solicitante) }));
      this.solicitudesAmistad.set(lista);
      this.solicitudesPendientes.set(lista.length);
    } catch (e) { console.error(e); }
    finally { this.cargandoAmistades.set(false); }
  }

  abrirModalAmistades() {
    if (!this.exigirSesion()) return;
    this.mostrarModalAmistades.set(true);
    void this.cargarSolicitudesAmistad();
    if (this.esMio()) void this.notifs.marcarSeccionLeida('perfil', 'social');
  }
  cerrarModalAmistades() { this.mostrarModalAmistades.set(false); }

  // ============================================================ ACCIONES
  private exigirSesion(): boolean {
    if (this.yoId) return true;
    this.router.navigate(['/login']);
    return false;
  }

  abrirDenuncia() {
    this.menuAcciones.set(false);
    if (!this.exigirSesion() || this.esMio()) return;
    this.mostrarModalDenuncia.set(true);
  }
  cerrarDenuncia() { this.mostrarModalDenuncia.set(false); }

  onDenunciaEnviada(msg: string) {
    this.mostrarModalDenuncia.set(false);
    this.notificar(msg);
  }

  onDenunciaError(msg: string) {
    this.notificar(msg, 'error');
  }

  async alternarSeguir() {
    if (!this.exigirSesion()) return;
    if (this.siguiendo()) {
      this.abrirConfirmacion(
        '¿Dejar de seguir?',
        `Dejarás de seguir a ${this.perfil()?.nombre_completo || 'este usuario'}. Podrás volver a hacerlo después.`,
        'Dejar de seguir',
        () => this.ejecutarAlternarSeguir(),
      );
      return;
    }
    await this.ejecutarAlternarSeguir();
  }

  /** Optimista: la pantalla cambia al instante y se revierte si el servidor falla. */
  private async ejecutarAlternarSeguir() {
    const antes = this.siguiendo();
    const delta = antes ? -1 : 1;
    const aplicar = (d: number, valor: boolean) => {
      this.siguiendo.set(valor);
      this.perfil.update(p => ({ ...p, seguidores_count: Math.max(0, (p.seguidores_count || 0) + d) }));
    };
    aplicar(delta, !antes);
    try {
      if (antes) await this.social.dejarDeSeguir(this.perfilId); else await this.social.seguir(this.perfilId);
      cachePerfiles.delete(this.perfilId);
    } catch (e: any) {
      aplicar(-delta, antes);
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar.'), 'error');
    }
  }

  async solicitarAmistad() {
    this.menuAcciones.set(false);
    if (!this.exigirSesion() || this.esMio() || this.procesando()) return;
    this.procesando.set(true);
    this.amistad.set({ estado: 'enviada' });                 // optimista
    try {
      const { data, error } = await this.db.from('amistades')
        .insert({ solicitante_id: this.yoId, destinatario_id: this.perfilId, estado: 'Pendiente' })
        .select('id').single();
      if (error) throw error;
      this.amistad.set({ estado: 'enviada', id: data?.id });
      const nombreYo = this.sesion.usuario()?.nombre_completo || 'Alguien';
      void this.notifs.emitir({
        receptorId: this.perfilId,
        actorId: this.yoId,
        ambito: 'social',
        seccion: 'perfil',
        entidadTipo: 'amistad',
        entidadId: data?.id ?? null,
        resumen: `${nombreYo} te envió una solicitud de amistad.`,
      });
      this.notificar('Solicitud de amistad enviada.');
    } catch (e: any) {
      const actual = await this.social.estadoAmistad(this.perfilId).catch(() => null);
      if (actual && actual.estado !== 'ninguno') {
        this.amistad.set(actual);
        this.notificar(actual.estado === 'enviada' ? 'La solicitud ya fue enviada.' : 'Ya son amigos.');
      } else {
        this.amistad.set({ estado: 'ninguno' });
        this.notificar(mensajeAmigable(e, 'No se pudo enviar la solicitud de amistad.'), 'error');
      }
    } finally { this.procesando.set(false); }
  }

  async responderAmistad(aceptar: boolean, amistadId?: string) {
    const id = amistadId ?? this.amistad().id;
    if (!id || this.procesando()) return;
    this.procesando.set(true);
    try {
      const { error } = await this.db.from('amistades')
        .update({ estado: aceptar ? 'Aceptada' : 'Rechazada', respondido_en: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
      const sol = this.solicitudesAmistad().find(s => s.id === id);
      const receptorAmistad = this.esMio() ? sol?.solicitante?.id : this.perfilId;
      this.notificar(aceptar ? 'Ahora son amigos.' : 'Solicitud de amistad rechazada.');
      if (aceptar && receptorAmistad) {
        const nombreYo = this.sesion.usuario()?.nombre_completo || 'Tu contacto';
        void this.notifs.emitir({
          receptorId: receptorAmistad,
          actorId: this.yoId,
          ambito: 'social',
          seccion: 'perfil',
          entidadTipo: 'amistad',
          entidadId: id,
          resumen: `${nombreYo} aceptó tu solicitud de amistad.`,
        });
      }
      if (this.esMio()) {
        this.solicitudesAmistad.update(l => l.filter(s => s.id !== id));
        this.solicitudesPendientes.set(this.solicitudesAmistad().length);
        void this.notifs.marcarSeccionLeida('perfil', 'social');
      } else {
        this.amistad.set(aceptar ? { estado: 'amigos', id } : { estado: 'ninguno' });
        this.refrescarContexto();                             // por si ahora se puede ver el teléfono
      }
    } catch (e: any) { this.notificar(mensajeAmigable(e, 'No se pudo responder la solicitud.'), 'error'); }
    finally { this.procesando.set(false); }
  }

  quitarAmistad() {
    this.menuAcciones.set(false);
    const id = this.amistad().id;
    if (!id) return;
    const pendiente = this.amistad().estado === 'enviada';
    this.abrirConfirmacion(
      pendiente ? '¿Cancelar la solicitud?' : '¿Eliminar esta amistad?',
      pendiente ? 'Se cancelará la solicitud de amistad enviada.'
        : `Esta acción quitará la conexión de amistad con ${this.perfil()?.nombre_completo || 'este usuario'}.`,
      pendiente ? 'Cancelar solicitud' : 'Eliminar',
      () => this.ejecutarQuitarAmistad(id),
    );
  }

  private async ejecutarQuitarAmistad(id: string) {
    this.procesando.set(true);
    const previa = this.amistad();
    this.amistad.set({ estado: 'ninguno' });
    try {
      const { error } = await this.db.from('amistades').delete().eq('id', id);
      if (error) throw error;
      this.telefono.set(null);
      this.refrescarContexto();
      this.notificar('Amistad actualizada.');
    } catch (e: any) {
      this.amistad.set(previa);
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar la amistad.'), 'error');
    } finally { this.procesando.set(false); }
  }

  // ============================================================ VÍNCULO LABORAL
  async conectar() {
    if (!this.exigirSesion() || this.procesando()) return;
    this.procesando.set(true);
    this.vinculo.set({ estado: 'enviado' });                  // optimista
    try {
      await this.social.solicitarVinculo(this.perfilId);
      const estadoV = await this.social.estadoVinculo(this.perfilId);
      this.vinculo.set(estadoV);
      const nombreYo = this.sesion.usuario()?.nombre_completo || 'Alguien';
      void this.notifs.emitir({
        receptorId: this.perfilId,
        actorId: this.yoId,
        ambito: 'trabajo',
        seccion: 'propuestas',
        entidadTipo: 'vinculo',
        entidadId: estadoV.id ?? null,
        resumen: `${nombreYo} te envió una solicitud de conexión laboral.`,
      });
      this.notificar('Solicitud de conexión enviada.');
    } catch (e: any) {
      const actual = await this.social.estadoVinculo(this.perfilId).catch(() => null);
      this.vinculo.set(actual ?? { estado: 'ninguno' });
      if (actual && actual.estado !== 'ninguno') {
        this.notificar(actual.estado === 'enviado' ? 'La solicitud ya fue enviada.' : 'Ya existe una conexión con este usuario.');
      } else {
        this.notificar(mensajeAmigable(e, 'No se pudo enviar.'), 'error');
      }
    } finally { this.procesando.set(false); }
  }

  async responder(aceptar: boolean) {
    const id = this.vinculo().id;
    if (!id) return;
    const previo = this.vinculo();
    this.vinculo.set(aceptar ? { estado: 'conectado', id } : { estado: 'ninguno' });
    try {
      await this.social.responderVinculo(id, aceptar);
      if (aceptar) {
        this.perfil.update(p => ({ ...p, conexiones_count: (p.conexiones_count || 0) + 1 }));
        const nombreYo = this.sesion.usuario()?.nombre_completo || 'Tu contacto';
        void this.notifs.emitir({
          receptorId: this.perfilId,
          actorId: this.yoId,
          ambito: 'trabajo',
          seccion: 'red',
          entidadTipo: 'vinculo',
          entidadId: id,
          resumen: `${nombreYo} aceptó tu conexión laboral.`,
        });
      }
      cachePerfiles.delete(this.perfilId);
      this.refrescarContexto();                               // sin recargar toda la pantalla
      this.notificar(aceptar ? 'Ahora están conectados.' : 'Solicitud rechazada.');
    } catch (e: any) {
      this.vinculo.set(previo);
      this.notificar(mensajeAmigable(e, 'No se pudo responder.'), 'error');
    }
  }

  /** Cancela una solicitud enviada o elimina una conexión existente. */
  quitarVinculo() {
    const id = this.vinculo().id;
    if (!id) return;
    const conectado = this.vinculo().estado === 'conectado';
    this.abrirConfirmacion(
      conectado ? '¿Desconectar trabajo?' : '¿Cancelar solicitud?',
      conectado
        ? `Se eliminará la conexión laboral con ${this.perfil()?.nombre_completo || 'este usuario'}`
        : 'Se cancelará la solicitud de conexión laboral enviada.',
      conectado ? 'Desconectar' : 'Cancelar solicitud',
      () => this.ejecutarQuitarVinculo(id, conectado),
    );
  }

  private async ejecutarQuitarVinculo(id: string, eraConexion: boolean) {
    const previo = this.vinculo();
    this.vinculo.set({ estado: 'ninguno' });
    try {
      await this.social.eliminarVinculo(id);
      if (eraConexion) this.perfil.update(p => ({ ...p, conexiones_count: Math.max(0, (p.conexiones_count || 0) - 1) }));
      this.telefono.set(null);
      this.conexionesCargadas.set(false);
      cachePerfiles.delete(this.perfilId);
      this.refrescarContexto();
    } catch (e: any) {
      this.vinculo.set(previo);
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar.'), 'error');
    }
  }

  // ============================================================ VARIOS
  abrirMenuAcciones() {
    this.menuAcciones.set(true);
  }

  async copiarEnlacePerfil() {
    const id = this.perfil()?.id ?? this.perfilId;
    const url = `${window.location.origin}/perfil-usuario/${id}`;
    this.menuAcciones.set(false);
    try {
      await navigator.clipboard.writeText(url);
      this.notificar('Enlace del perfil copiado.');
    } catch {
      this.notificar('No se pudo copiar el enlace.', 'error');
    }
  }

  async sumarAEquipo() {
    this.menuAcciones.set(false);
    if (!this.exigirSesion() || !this.puedeGestionarEquipo() || this.procesando()) return;
    this.procesando.set(true);
    try {
      await this.red.sumarAlEquipo(this.yoId, this.perfilId);
      this.enEquipo.set(true);
      this.perfil.update(p => p ? ({ ...p, equipo_count: (p.equipo_count || 0) + 1 }) : p);
      cachePerfiles.delete(this.perfilId);
      this.refrescarContexto();
      this.notificar('Operario sumado a tu equipo.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo sumar al equipo.'), 'error');
    } finally {
      this.procesando.set(false);
    }
  }

  quitarDeEquipo() {
    this.menuAcciones.set(false);
    if (!this.exigirSesion() || !this.puedeGestionarEquipo()) return;
    this.abrirConfirmacion(
      '¿Retirar del equipo?',
      `${this.perfil()?.nombre_completo || 'Este operario'} pasará a estado inactivo en tu equipo.`,
      'Retirar',
      () => this.ejecutarQuitarDeEquipo(),
    );
  }

  private async ejecutarQuitarDeEquipo() {
    if (this.procesando()) return;
    this.procesando.set(true);
    try {
      const { error } = await this.db
        .from('empleados')
        .update({ estado: 'Inactivo', fecha_salida: new Date().toISOString() })
        .eq('empleador_id', this.yoId)
        .eq('funcionario_id', this.perfilId)
        .eq('estado', 'Activo');
      if (error) throw error;
      this.enEquipo.set(false);
      this.perfil.update(p => p ? ({ ...p, equipo_count: Math.max(0, (p.equipo_count || 0) - 1) }) : p);
      cachePerfiles.delete(this.perfilId);
      this.refrescarContexto();
      this.notificar('Operario retirado de tu equipo.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar el equipo.'), 'error');
    } finally {
      this.procesando.set(false);
    }
  }

  whatsapp() {
    const est = this.whatsappEstado();
    if (!est.habilitado || !this.telefono()) {
      this.notificar(est.motivo || 'El contacto directo no está disponible según la privacidad configurada.', 'error');
      return;
    }
    const p = this.perfil();
    if (!abrirWhatsApp(this.telefono(), p?.nombre_completo ?? '', 'conectar en ProntoYA')) {
      this.notificar('Este perfil no comparte su teléfono.', 'error');
    }
  }

  irAMiPanel() { this.router.navigate([ROL_PANEL[this.perfil()?.rol] ?? '/feed']); }
  irAGestionEquipo() {
    this.menuAcciones.set(false);
    this.router.navigate([ROL_PANEL[this.yoRol()] ?? '/feed']);
  }

  irAtras() {
    if (window.history.length > 1) window.history.back();
    else this.router.navigate(['/feed']);
  }

  abrirConfirmacion(titulo: string, mensaje: string, texto: string, accion: () => void | Promise<void>) {
    this.menuAcciones.set(false);
    this.confirmacion.set({ titulo, mensaje, texto, accion });
  }
  cancelarConfirmacion() { this.confirmacion.set(null); }

  async confirmarAccion() {
    const accion = this.confirmacion();
    if (!accion) return;
    this.confirmacion.set(null);
    await accion.accion();
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}