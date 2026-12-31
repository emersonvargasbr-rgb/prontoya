import {
  Component, ElementRef, HostListener, OnDestroy, OnInit, PLATFORM_ID, ViewChild, afterNextRender, computed, inject, signal,
} from '@angular/core';
import { CommonModule, DOCUMENT, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { PlanService } from '../../../core/services/plan.service';
import { TIPO_PUBLICACION, UI, uno } from '../../../core/utils/helpers';
import {
  ESPECIALIDADES_TALLER, MAQUINARIA, OTRO, PUESTOS_Y_OFICIOS, ZONA_OTRAS, ZONAS_CATALOGO,
  esMaquinaDelCatalogo, esZonaDelCatalogo,
} from '../../../core/utils/catalogos';
import { IconComponent } from '../../../shared/components/icon.component';
import { AvatarComponent } from '../../../shared/components/avatar.component';

import { TarjetaTrabajoComponent } from '../../../shared/components/tarjeta-trabajo/tarjeta-trabajo.component';
import { FeedCacheService } from '../../../core/services/feed-cache.service';
import { BannerPatrocinado, BannersService } from '../../../core/services/banners.service';
import { MarqueeBannersComponent } from '../../../shared/components/marquee-banners.component';
import { VipSlideComponent } from './vip-slide.component';


/** Qué anuncios le sirven a cada perfil. Un invitado ve todo en modo lectura. */
const TIPOS_POR_ROL: Record<string, string[]> = {
  funcionario: ['busco_funcionario'],
  tienda:      ['busco_corte', 'busco_trabajo'],
  oficina:     ['busco_oficina', 'busco_trabajo'],
};
const TODOS = ['busco_oficina', 'busco_corte', 'busco_funcionario', 'busco_trabajo'];
const TAMANO_PAGINA = 20;
const DIAS_VIGENCIA = 7;
const MAX_VIP = 6;
const AUTOPLAY_MS = 4500;
const PAUSA_TRAS_TOQUE_MS = 8000;
const GAP_SLIDES = 8; // = gap-2 del carrusel
interface FeedItem {
  id: string;
  creador_id?: string;
  tipo_publicacion?: string;
  titulo?: string;
  descripcion?: string;
  zona?: string;
  zona_ubicacion?: string;
  rubro?: string;
  puesto_trabajo?: string;
  tipo_tejido?: string;
  maquinas_requeridas?: string[];
  created_at?: string;
  destacado_en?: string;
  es_vip?: boolean;
  destacado?: boolean;
  vip?: boolean;
  imagenUrl?: string | null;
  empresa?: string;
  es_aspirante?: boolean;
  especialidad_creador?: string | null;
  verificado?: boolean;
  rating?: number;
  icono?: string | null;
  svgId?: string | null;
  color?: string | null;
  marco?: string | null;
  es_promo?: boolean;
  [clave: string]: unknown;
}

interface PerfilNuevo {
  id: string;
  nombre_completo: string;
  apodo?: string | null;
  rol: 'oficina' | 'funcionario';
  es_aspirante?: boolean;
  especialidad_principal?: string | null;
  pais_origen?: string | null;
  pais_residencia?: string | null;
  zona_ubicacion?: string | null;
  modalidad_trabajo?: string | null;
  trabaja_en_casal?: boolean;
  tiene_vehiculo?: boolean;
  busca_alojamiento?: boolean;
  alojamiento_propio?: boolean;
  maquinas_maneja?: string[] | null;
  created_at: string;
  verificado?: boolean;
  avatar_svg_id?: string | null;
  avatar_icono?: string | null;
  avatar_color?: string | null;
  avatar_marco?: string | null;
}

const CAMPOS = `id, creador_id, tipo_publicacion, titulo, descripcion, cantidad_partes, cantidad_piezas, pago_por_pieza,
  modalidad_pago, maquinas_requeridas, partes_desglose, especialidad_taller, tipo_tejido, modalidad_alojamiento,
  modalidad_contratacion, ofrece_alojamiento, ofrece_comida, ofrece_wifi, ofrece_banio_privado,
  cantidad_hijos_permitidos, modalidad_trabajo, capacidad_produccion, logistica_entrega, compartir_whatsapp,
  puesto_trabajo, zona_ubicacion, created_at, es_vip, destacado, destacado_en,
  vip_imagen:vip_imagenes(publicacion_id,ruta),
  creador:creador_id (id, nombre_completo, verificado, es_aspirante, especialidad_principal, zona_ubicacion, promedio_estrellas, maquinas_maneja, trabaja_en_casal, busca_alojamiento, plan, plan_vigente_hasta, seguidores_count, avatar_svg_id, avatar_icono, avatar_color, avatar_marco)`;

@Component({
  selector: 'app-feed-trabajos',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent,
    TarjetaTrabajoComponent, VipSlideComponent, MarqueeBannersComponent,
  ],
  templateUrl: './feed-trabajos.component.html',
})
export class FeedTrabajosComponent implements OnInit, OnDestroy {
  readonly ui = UI;
  readonly zonas = ZONAS_CATALOGO;
  readonly maquinas = MAQUINARIA;
  readonly tipos = TIPO_PUBLICACION;
  readonly tamanoPagina = TAMANO_PAGINA;
  readonly diasVigencia = DIAS_VIGENCIA;
  readonly rubrosTaller = ESPECIALIDADES_TALLER;
  readonly rubrosPuesto = PUESTOS_Y_OFICIOS;
  readonly otro = OTRO;
  readonly zonaOtras = ZONA_OTRAS;

  mostrarFiltros = signal(false);
  cargando = signal(true);
  cargandoSegunda = signal(false);
  error = signal(false);
  lista = signal<FeedItem[]>([]);
  vips = signal<FeedItem[]>([]);
  visibles = signal<FeedItem[]>([]);
  vipsVisibles = signal<FeedItem[]>([]);
  paginaActual = signal(1);
  mostrarModalInvitado = signal(false);
  mostrarNuevos = signal(false);
  perfilesNuevos = signal<PerfilNuevo[]>([]);
  cargandoNuevos = signal(false);
  errorNuevos = signal('');
  private filtroNuevosNoAutorizado = signal(false);

  @ViewChild('carruselVip') carruselVip?: ElementRef<HTMLElement>;

  slideActual = signal(0);
  private intervaloCarrusel?: ReturnType<typeof setInterval>;
  private reanudarCarrusel?: ReturnType<typeof setTimeout>;
  private debounceBusqueda?: ReturnType<typeof setTimeout>;
  private carruselPausado = false;

  /** Estado reactivo con signals para evitar NG0100 en modo zoneless. */
  private logueado = signal(false);
  private rol = signal('');
  readonly tieneSuscripcionPaga = computed(() => {
    const estado = this.planService.estado();
    const planId = String(estado?.plan_id ?? '').toLowerCase().replace(/á/g, 'a');
    const esPlanGratuito = /^(free|gratis|gratuito|basico|basic)([_-]|$)/.test(planId);
    const vence = estado?.vigente_hasta ? new Date(estado.vigente_hasta).getTime() : null;
    return this.logueado() && !this.filtroNuevosNoAutorizado() &&
      estado?.estado === 'activo' && !!planId &&
      !esPlanGratuito && (vence === null || vence > Date.now());
  });
  get usuarioLogueado(): boolean { return this.logueado(); }
  get rolUsuario(): string { return this.rol(); }

  usuarioId = '';
  seguidos = new Set<string>();
  mensajeInvitado = '';

  busquedaTexto = '';
  filtroZona = '';
  filtroTipo = '';
  filtroRubro = '';
  filtroMaquina = '';
  soloSeguidos = false;

  tiposDisponibles = computed(() => {
    const ids = this.logueado() ? (TIPOS_POR_ROL[this.rol()] ?? TODOS) : TODOS;
    return ids.map(id => ({ id, ...TIPO_PUBLICACION[id] }));
  });

  /** Ciudades que existen hoy en el feed y no están en la lista fija (Americana, Caruaru...). */
  zonasExtra = computed(() => {
    const set = new Set<string>();
    [...this.lista(), ...this.vips()].forEach(t => { if (t.zona && !esZonaDelCatalogo(t.zona)) set.add(t.zona); });
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  });

  totalPaginas = computed(() => Math.max(1, Math.ceil(this.visibles().length / TAMANO_PAGINA)));

  anunciosPagina = computed(() => {
    const pag = Math.min(Math.max(1, this.paginaActual()), this.totalPaginas());
    const inicio = (pag - 1) * TAMANO_PAGINA;
    return this.visibles().slice(inicio, inicio + TAMANO_PAGINA);
  });

  itemsPaginacion = computed<(number | 'dots')[]>(() => {
    const total = this.totalPaginas();
    const actual = Math.min(Math.max(1, this.paginaActual()), total);
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const items: (number | 'dots')[] = [1];
    const start = Math.max(2, actual - 1);
    const end = Math.min(total - 1, actual + 1);
    if (start > 2) items.push('dots');
    for (let i = start; i <= end; i++) items.push(i);
    if (end < total - 1) items.push('dots');
    items.push(total);
    return items;
  });

  /** Sólo quien puede pagar un VIP (tienda/oficina) o un invitado ve el espacio promocional. */
  private puedeVerPromo = computed(() => !this.logueado() || ['tienda', 'oficina'].includes(this.rol()));

  destacados = computed<FeedItem[]>(() => {
    const v = this.vipsVisibles();
    if (v.length > 0) return v;
    if (!this.puedeVerPromo()) return [];
    return [{
      id: 'promo-vip', es_promo: true,
      titulo: 'Destaca tu',
      empresa: 'Tu anuncio fijo arriba del feed',
      zona: 'Para tu negocio',
    }];
  });

  private readonly platformId = inject(PLATFORM_ID);
  private readonly feedCache = inject(FeedCacheService);
  private readonly bannersService = inject(BannersService);
  bannersPatrocinados = signal<BannerPatrocinado[]>([]);
  private authSubscription?: { unsubscribe: () => void };

  constructor(
    private supabaseService: SupabaseService,
    private planService: PlanService,
    public router: Router,
  ) {
    if (isPlatformBrowser(this.platformId)) {
      this.authSubscription = this.db.auth.onAuthStateChange(event => {
        if (event === 'SIGNED_OUT') this.feedCache.clear();
      }).data.subscription;
      void this.inicializarDatos();
      afterNextRender(() => {
        this.iniciarAutoPlay();
      });
    }
  }

  private doc = inject(DOCUMENT);

  ngOnInit(): void {
    let link = this.doc.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!link) {
      link = this.doc.createElement('link');
      link.setAttribute('rel', 'canonical');
      this.doc.head.appendChild(link);
    }
    link.setAttribute('href', 'https://prontoya-liard.vercel.app/feed');
    // La carga inicial se inicia desde el constructor con afterNextRender
    // para respetar el contexto de inyección de Angular y evitar NG0203.
  }

  ngOnDestroy(): void {
    this.detenerAutoPlay();
    this.authSubscription?.unsubscribe();
    if (this.debounceBusqueda) clearTimeout(this.debounceBusqueda);
  }

  @HostListener('document:keydown.escape')
  cerrarConEscape() { this.mostrarFiltros.set(false); }

  private get db() { return this.supabaseService.supabase; }

  private async inicializarDatos() {
    void this.bannersService.listarVigentes().then(b => this.bannersPatrocinados.set(b));
    try {
      const { data: { session }, error: sessionError } = await this.db.auth.getSession();
      if (sessionError || !session?.user) {
        this.limpiarSesionLocal();
        await this.cargarDesdeCacheYRefrescar();
        return;
      }

      this.usuarioId = session.user.id;
      const rolCacheado = sessionStorage.getItem(`rol:${this.usuarioId}`) ?? '';
      if (rolCacheado) this.rol.set(rolCacheado);
      this.logueado.set(true);
      void this.planService.cargar().catch(error => {
        console.error('No se pudo verificar el plan para el filtro Nuevos:', error);
      });

      await this.cargarDesdeCacheYRefrescar(!!rolCacheado);

      if (!rolCacheado) {
        await this.cargarContextoUsuario();
      } else {
        void this.cargarContextoUsuario();
      }
    } catch {
      this.limpiarSesionLocal();
      await this.cargarDesdeCacheYRefrescar();
    }
  }

  private limpiarSesionLocal() {
    this.feedCache.clear();
    this.usuarioId = '';
    this.seguidos.clear();
    this.rol.set('');
    this.logueado.set(false);
    this.mostrarNuevos.set(false);
    this.perfilesNuevos.set([]);
    this.filtroNuevosNoAutorizado.set(false);
  }

  private async cargarContextoUsuario(): Promise<void> {
    const [perfil, seg] = await Promise.all([
      this.db.from('perfiles').select('rol').eq('id', this.usuarioId).maybeSingle(),
      this.db.from('seguidores').select('seguido_id').eq('seguidor_id', this.usuarioId),
    ]);
    if (perfil.error) console.error('No se pudo cargar el rol del perfil:', perfil.error);
    if (seg.error) console.error('No se pudo cargar la lista de seguidos:', seg.error);
    this.seguidos = new Set((seg.data ?? []).map((s: { seguido_id: string }) => s.seguido_id));

    const rolRecibido = perfil.data?.rol ?? '';
    const rolAnterior = this.rol();
    this.rol.set(rolRecibido);
    if (rolRecibido) sessionStorage.setItem(`rol:${this.usuarioId}`, rolRecibido);
    this.logueado.set(true);

    if (rolRecibido && rolAnterior !== rolRecibido) {
      await this.cargarFeed(true);
    } else if (!rolRecibido && this.lista().length === 0) {
      await this.cargarFeed(false);
    }
  }

  private mapear(pub: any): FeedItem {
    const c = uno(pub.creador) as any;
    const vipImagen = uno(pub.vip_imagen) as any;
    const esEmpleo = pub.tipo_publicacion === 'busco_funcionario' || pub.tipo_publicacion === 'busco_trabajo';
    const inicioVip = pub.destacado_en ? new Date(pub.destacado_en).getTime() : 0;
    const vipActivo = !!(pub.es_vip || pub.destacado) &&
      (!!inicioVip && inicioVip >= Date.now() - 24 * 60 * 60 * 1000);
    return {
      ...pub,
      zona: pub.zona_ubicacion || c?.zona_ubicacion || 'Sin zona',
      rubro: esEmpleo ? pub.puesto_trabajo : (pub.tipo_publicacion === 'busco_corte' ? pub.especialidad_taller : null),
      empresa: c?.nombre_completo || 'Anunciante',
      es_aspirante: !!c?.es_aspirante,
      especialidad_creador: c?.especialidad_principal ?? null,
      maquinas_creador: Array.isArray(c?.maquinas_maneja) ? c.maquinas_maneja : [],
      trabaja_en_casal: !!c?.trabaja_en_casal,
      busca_alojamiento: !!c?.busca_alojamiento,
      verificado: !!c?.verificado,
      rating: c?.promedio_estrellas ?? 0,
      icono: c?.avatar_icono || c?.avatar_svg_id || null,
      svgId: c?.avatar_svg_id ?? null,
      color: c?.avatar_color ?? null,
      marco: c?.avatar_marco ?? null,
      vip: vipActivo,
      imagenUrl: vipImagen?.ruta
        ? this.db.storage.from('vip-anuncios').getPublicUrl(vipImagen.ruta).data.publicUrl
        : null,
    } as FeedItem;
  }

  private claveCache(): string {
    return `${this.usuarioId || 'guest'}:${this.rol()}`;
  }

  private async cargarDesdeCacheYRefrescar(tieneRolCacheado = false): Promise<void> {
    const clave = this.claveCache();
    const cache = this.feedCache.get<FeedItem>(clave);
    if (cache) {
      this.lista.set(cache.lista);
      this.vips.set(cache.vips);
      this.aplicarFiltros(true);
      this.cargando.set(false);
      if (Date.now() - cache.t > 30_000) await this.cargarFeed(true);
      return;
    }

    if (this.logueado() && !tieneRolCacheado) {
      return;
    }
    await this.cargarFeed(false);
  }

  private firmaLista(lista: FeedItem[], vips: FeedItem[]): string {
    const general = lista.map(t => `${t.id}:${t.created_at ?? ''}`).join('|');
    const vip = vips.map(t => `${t.id}:${t.created_at ?? ''}:${t['destacado_en'] ?? ''}`).join('|');
    return `${general}#${vip}`;
  }

  buscarConDebounce(): void {
    if (this.debounceBusqueda) clearTimeout(this.debounceBusqueda);
    this.debounceBusqueda = setTimeout(() => this.aplicarFiltros(true), 150);
  }

  trackTarjeta(_indice: number, item: FeedItem): string {
    return item.id;
  }

  trackVip(_indice: number, item: FeedItem): string {
    return item.id;
  }

  trackPerfilNuevo(_indice: number, perfil: PerfilNuevo): string {
    return perfil.id;
  }

  async alternarNuevos(): Promise<void> {
    if (this.mostrarNuevos()) {
      this.mostrarNuevos.set(false);
      return;
    }
    if (!this.tieneSuscripcionPaga()) return;

    this.mostrarNuevos.set(true);
    if (this.perfilesNuevos().length || this.cargandoNuevos()) return;
    await this.cargarPerfilesNuevos();
  }

  async reintentarNuevos(): Promise<void> {
    if (!this.tieneSuscripcionPaga()) return;
    this.mostrarNuevos.set(true);
    await this.cargarPerfilesNuevos();
  }

  private async cargarPerfilesNuevos(): Promise<void> {
    this.cargandoNuevos.set(true);
    this.errorNuevos.set('');
    try {
      const { data, error } = await this.db.rpc('perfiles_nuevos_feed');
      if (error) {
        if (error.code === '42501') {
          this.errorNuevos.set('El filtro Nuevos requiere una suscripción de pago activa.');
          this.filtroNuevosNoAutorizado.set(true);
          await this.planService.cargar();
          return;
        }
        throw error;
      }
      this.filtroNuevosNoAutorizado.set(false);
      this.perfilesNuevos.set(Array.isArray(data) ? data as PerfilNuevo[] : []);
    } catch (error) {
      console.error('Error cargando perfiles nuevos:', error);
      this.errorNuevos.set('No se pudieron cargar los perfiles nuevos. Intenta de nuevo.');
    } finally {
      this.cargandoNuevos.set(false);
    }
  }

  perfilesNuevosFiltrados(): PerfilNuevo[] {
    const texto = this.busquedaTexto.toLocaleLowerCase().trim();
    return this.perfilesNuevos().filter(perfil => {
      if (this.filtroZona && perfil.zona_ubicacion !== this.filtroZona) return false;
      if (!texto) return true;
      const campos = [
        perfil.nombre_completo, perfil.apodo, perfil.especialidad_principal,
        perfil.pais_origen, perfil.pais_residencia, perfil.zona_ubicacion,
      ];
      return campos.some(valor => String(valor ?? '').toLocaleLowerCase().includes(texto));
    });
  }

  async cargarFeed(silencioso = false) {
    if (!silencioso) this.cargando.set(true);
    this.error.set(false);
    try {
      const limiteVigencia = new Date(Date.now() - DIAS_VIGENCIA * 24 * 60 * 60 * 1000).toISOString();
      const limiteVip = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

      const base = () => {
        let q: any = this.db.from('publicaciones').select(CAMPOS)
          // TODO: pasar a .eq('estado','activo') cuando todos los datos estén normalizados.
          .in('estado', ['Activo', 'Activa', 'activo', 'activa'])
          .gte('created_at', limiteVigencia);
        if (this.logueado()) {
          const permitidos = TIPOS_POR_ROL[this.rol()];
          if (permitidos) q = q.in('tipo_publicacion', permitidos);
          if (this.usuarioId) q = q.neq('creador_id', this.usuarioId);
        }
        return q;
      };

      const [general, destacados] = await Promise.all([
        base().order('created_at', { ascending: false }).range(0, 23),
        base()
          .or('es_vip.eq.true,destacado.eq.true')
          .gte('destacado_en', limiteVip)
          .order('destacado_en', { ascending: false })
          .range(0, MAX_VIP * 2 - 1),
      ]);
      if (general.error) throw general.error;

      const lista = (general.data ?? []).map((p: FeedItem) => this.mapear(p));
      const vipLista = destacados.error
        ? lista.filter((p: FeedItem) => p.vip)
        : (destacados.data ?? []).map((p: FeedItem) => this.mapear(p));

      if (silencioso && this.firmaLista(this.lista(), this.vips()) === this.firmaLista(lista, vipLista)) {
        return;
      }

      this.lista.set(lista);
      this.vips.set(vipLista);
      this.aplicarFiltros(true);
      this.feedCache.set(this.claveCache(), lista, vipLista);

      this.cargandoSegunda.set(true);
      void this.cargarResto(lista, vipLista);
    } catch (e) {
      console.error(e);
      this.error.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  private async cargarResto(listaInicial: FeedItem[], vipInicial: FeedItem[]): Promise<void> {
    try {
      const limiteVigencia = new Date(Date.now() - DIAS_VIGENCIA * 24 * 60 * 60 * 1000).toISOString();
      let q: any = this.db.from('publicaciones').select(CAMPOS)
        // TODO: pasar a .eq('estado','activo') cuando todos los datos estén normalizados.
        .in('estado', ['Activo', 'Activa', 'activo', 'activa'])
        .gte('created_at', limiteVigencia);
      if (this.logueado()) {
        const permitidos = TIPOS_POR_ROL[this.rol()];
        if (permitidos) q = q.in('tipo_publicacion', permitidos);
        if (this.usuarioId) q = q.neq('creador_id', this.usuarioId);
      }

      const { data, error } = await q
        .order('created_at', { ascending: false })
        .range(24, 199);
      if (error) throw error;

      const resto = (data ?? []).map((p: FeedItem) => this.mapear(p));
      const porId = new Map<string, FeedItem>();
      [...listaInicial, ...resto].forEach(t => porId.set(t.id, t));
      const listaCompleta = [...porId.values()].sort((a, b) =>
        String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))
      );

      if (this.firmaLista(listaCompleta, this.vips()) !== this.firmaLista(this.lista(), this.vips())) {
        this.lista.set(listaCompleta);
        this.aplicarFiltros(true);
        this.feedCache.set(this.claveCache(), listaCompleta, vipInicial);
      }
    } catch (e) {
      console.error(e);
    } finally {
      this.cargandoSegunda.set(false);
    }
  }

  // ================================================================= FILTROS
  private pasaFiltros(t: FeedItem): boolean {
    const q = this.busquedaTexto.toLowerCase().trim();
    if (q && ![t.titulo, t.empresa, t.descripcion, t.puesto_trabajo, t.zona, t.rubro, t.tipo_tejido]
      .some(v => (v ?? '').toLowerCase().includes(q))) return false;

    if (this.filtroZona) {
      const zona = t.zona ?? '';
      if (this.filtroZona === ZONA_OTRAS ? esZonaDelCatalogo(zona) : zona !== this.filtroZona) return false;
    }
    if (this.filtroTipo && t.tipo_publicacion !== this.filtroTipo) return false;

    if (this.filtroRubro) {
      const rubro = t.rubro ?? '';
      const enLista = ESPECIALIDADES_TALLER.includes(rubro) || PUESTOS_Y_OFICIOS.includes(rubro);
      if (this.filtroRubro === OTRO ? !(rubro && !enLista) : rubro !== this.filtroRubro) return false;
    }
    if (this.filtroMaquina) {
      const maq: string[] = t.maquinas_requeridas ?? [];
      if (this.filtroMaquina === OTRO ? !maq.some(m => !esMaquinaDelCatalogo(m)) : !maq.includes(this.filtroMaquina)) return false;
    }
    if (this.soloSeguidos && (!t.creador_id || !this.seguidos.has(t.creador_id))) return false;
    return true;
  }

  aplicarFiltros(resetPagina = true) {
    this.visibles.set(this.lista().filter(t => this.pasaFiltros(t)));
    this.vipsVisibles.set(this.vips().filter(t => this.pasaFiltros(t)).slice(0, MAX_VIP));
    this.slideActual.set(0);
    this.carruselVip?.nativeElement.scrollTo({ left: 0 });

    if (resetPagina) this.paginaActual.set(1);
    else if (this.paginaActual() > this.totalPaginas()) this.paginaActual.set(this.totalPaginas());
  }

  elegirTipoRapido(id: string) {
    this.filtroTipo = id;
    this.aplicarFiltros(true);
  }

  limpiarFiltros() {
    this.busquedaTexto = this.filtroZona = this.filtroTipo = this.filtroRubro = this.filtroMaquina = '';
    this.soloSeguidos = false;
    this.aplicarFiltros(true);
  }

  /** Filtros activos dentro del panel (el buscador y los chips de tipo se ven en pantalla). */
  get numFiltros(): number {
    return [this.filtroZona, this.filtroRubro, this.filtroMaquina, this.soloSeguidos ? '1' : ''].filter(Boolean).length;
  }

  get hayFiltros(): boolean {
    return !!(this.busquedaTexto || this.filtroTipo || this.numFiltros);
  }

  irAPagina(pagina: number) {
    const destino = Math.min(Math.max(1, pagina), this.totalPaginas());
    if (destino === this.paginaActual()) return;
    this.paginaActual.set(destino);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ================================================================= BANNER INTERMEDIO
  /** Posición del banner dentro de la lista: después de la 4.ª tarjeta (o al final si hay menos). */
  indiceBanner = computed(() => Math.min(3, this.anunciosPagina().length - 1));

  bannerInline = computed(() => {
    if (!this.logueado()) return { titulo: 'Publica gratis tu anuncio', texto: 'Crea tu cuenta y llega a talleres y tiendas de todo Brasil.' };
    switch (this.rol()) {
      case 'tienda':      return { titulo: 'Publica tu lote', texto: 'Un taller lo toma y lo confecciona.' };
      case 'oficina':     return { titulo: 'Ofrece tu taller', texto: 'Las tiendas te envían propuestas.' };
      case 'funcionario': return { titulo: 'Ofrece tu disponibilidad', texto: 'Talleres y tiendas te encuentran.' };
      default:            return { titulo: 'Publica tu anuncio', texto: 'Llega a todo el rubro textil de Brasil.' };
    }
  });

  // ================================================================= CARRUSEL VIP
  private iniciarAutoPlay(): void {
    this.detenerAutoPlay();
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    this.intervaloCarrusel = setInterval(() => {
      if (this.carruselPausado || document.hidden) return;
      const total = this.destacados().length;
      if (total <= 1) return;
      this.irASlide((this.slideActual() + 1) % total);
    }, AUTOPLAY_MS);
  }

  private detenerAutoPlay(): void {
    if (this.intervaloCarrusel) clearInterval(this.intervaloCarrusel);
    if (this.reanudarCarrusel) clearTimeout(this.reanudarCarrusel);
  }

  /** Si la persona toca o desliza, el autoplay espera unos segundos antes de seguir. */
  pausarCarrusel(): void {
    this.carruselPausado = true;
    if (this.reanudarCarrusel) clearTimeout(this.reanudarCarrusel);
    this.reanudarCarrusel = setTimeout(() => { this.carruselPausado = false; }, PAUSA_TRAS_TOQUE_MS);
  }

  /** Ratón encima: pausa mientras esté ahí. */
  mantenerPausa(valor: boolean): void {
    if (this.reanudarCarrusel) clearTimeout(this.reanudarCarrusel);
    this.carruselPausado = valor;
  }

  private pasoSlide(el: HTMLElement): number {
    const primero = el.children[0] as HTMLElement | undefined;
    return (primero?.offsetWidth ?? el.clientWidth) + GAP_SLIDES;
  }

  irASlide(indice: number): void {
    this.slideActual.set(indice);
    const el = this.carruselVip?.nativeElement;
    if (el) el.scrollTo({ left: this.pasoSlide(el) * indice, behavior: 'smooth' });
  }

  onScrollCarrusel(): void {
    const el = this.carruselVip?.nativeElement;
    if (!el) return;
    const i = Math.round(el.scrollLeft / this.pasoSlide(el));
    if (i !== this.slideActual()) this.slideActual.set(i);
  }

  // ================================================================= NAVEGACIÓN
  abrirPublicacion(id: string) {
    if (id === 'promo-vip') { this.publicar(); return; }
    if (!this.usuarioLogueado) {
      this.solicitarAccionInvitado('Crea una cuenta gratuita para ver los detalles y contactar al anunciante.');
      return;
    }
    this.router.navigate(['/trabajo', id]);
  }

  publicar() {
    if (this.usuarioLogueado) this.router.navigate(['/crear-publicacion']);
    else this.solicitarAccionInvitado('Regístrate para publicar tu oferta o vacante.');
  }

  solicitarAccionInvitado(mensaje: string) {
    this.mensajeInvitado = mensaje;
    this.mostrarModalInvitado.set(true);
  }

  irAlLogin() { this.router.navigate(['/login']); }
  irAlRegistro() { this.router.navigate(['/registro']); }
}