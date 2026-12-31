import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { SupabaseService } from './supabase.service';
import { AuthService } from './auth.service';
import { ROL_PANEL } from '../utils/helpers';
import { calcularGamificacion } from '../utils/gamificacion';
import { FeedCacheService } from './feed-cache.service';
import { NotificacionesService } from './notificaciones.service';
import { CatalogoService } from './catalogo.service';

const CAMPOS = `id, nombre_completo, rol, verificado, avatar_svg_id, avatar_icono, avatar_color, avatar_marco, bio_taller, lema, zona_ubicacion,
  especialidad_principal, maquinas_maneja, modalidad_trabajo, modalidad_comercial, apodo, es_aspirante,
  pais_origen, pais_residencia, tiene_vehiculo, trabaja_en_casal, busca_alojamiento, alojamiento_propio,
  cantidad_maquinas, cantidad_operarios, tipo_tienda,
  operaciones_cerradas, operaciones_sin_defectos, piezas_totales, promedio_estrellas, total_evaluaciones,
  seguidores_count, conexiones_count, equipo_count, created_at, plan, plan_vigente_hasta`;

@Injectable({ providedIn: 'root' })
export class SesionService {
  private supabaseService = inject(SupabaseService);
  private authService = inject(AuthService);
  private feedCache = inject(FeedCacheService);
  private notifs = inject(NotificacionesService);
  private catalogo = inject(CatalogoService);
  private router = inject(Router);
  private navegador = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly cargandoInterno = signal(true);
  readonly cargando = computed(() => !this.authService.sesionHidratada() || this.cargandoInterno());
  readonly usuario = signal<any>(null);
  readonly usuarioEfectivo = computed(() => {
    const u = this.usuario();
    if (u) return u;
    const p = this.authService.perfilActual();
    if (p) return p;
    const authUser = this.authService.usuarioActual();
    if (!authUser) return null;
    const meta = (authUser.user_metadata ?? {}) as Record<string, any>;
    return {
      id: authUser.id,
      nombre_completo: meta['nombre_completo'] || meta['full_name'] || meta['name'] || 'Usuario',
      rol: this.rolCache() || meta['rol'] || 'funcionario',
    };
  });
  readonly pendientes = signal(0);
  readonly esAdmin = signal(false);
  private readonly rolCache = signal('');

  readonly logueado = computed(() => this.authService.estaAutenticado() || !!this.usuario());
  readonly rol = computed(() => this.usuarioEfectivo()?.rol ?? this.rolCache());
  readonly rutaPanel = computed(() => ROL_PANEL[this.rol()] ?? '/feed');
  readonly g = computed(() => (this.usuario() ? calcularGamificacion(this.usuario(), this.catalogo.logros()) : null));

  private iniciado = false;
  private userId = '';
  private promesaInicial: Promise<void> | null = null;

  private get db() { return this.supabaseService.supabase; }

  iniciar(): Promise<void> {
    if (this.promesaInicial) return this.promesaInicial;
    this.iniciado = true;

    if (!this.navegador) {
      this.cargandoInterno.set(false);
      this.promesaInicial = Promise.resolve();
      return this.promesaInicial;
    }

    this.rolCache.set(localStorage.getItem('rol_usuario') ?? '');

    this.db.auth.onAuthStateChange((evento, session) => {
      const id = session?.user?.id ?? '';
      if (evento === 'SIGNED_OUT') {
        this.limpiar();
        this.cargandoInterno.set(false);
        return;
      }
      if (!id) return;
      if (id !== this.userId || evento === 'SIGNED_IN' || evento === 'INITIAL_SESSION' || evento === 'TOKEN_REFRESHED') {
        this.userId = id;
        setTimeout(() => void this.recargar(), 0);
      }
    });

    this.router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(() => {
      if (this.userId) void this.cargarPendientes();
    });

    this.promesaInicial = Promise.resolve();
    void this.authService.esperarSesionHidratada().then(() => this.recargar());
    return this.promesaInicial;
  }

  async recargar() {
    this.cargandoInterno.set(true);
    try {
      await this.authService.esperarSesionHidratada();
      const { data: { session }, error: sessionError } = await this.db.auth.getSession();
      if (sessionError) {
        console.warn('Error leyendo sesión en SesionService:', sessionError.message);
        return;
      }
      if (!session?.user) {
        this.limpiar();
        return;
      }

      this.userId = session.user.id;
      const { data, error: perfilError } = await this.db.from('perfiles').select(CAMPOS).eq('id', this.userId).maybeSingle();
      if (perfilError) {
        console.warn('Error cargando perfil en SesionService (no se cierra sesión):', perfilError.message);
      } else if (data) {
        this.usuario.set(data);
        this.rolCache.set(data.rol);
        localStorage.setItem('rol_usuario', data.rol);
      }
      const [, , admRes] = await Promise.all([
        this.cargarPendientes().catch(() => null),
        this.catalogo.cargar().catch(() => null),
        this.db.rpc('es_admin'),
      ]);
      this.esAdmin.set(admRes?.data === true);
    } catch (e) {
      console.warn('Error secundario en SesionService.recargar():', e);
    } finally {
      this.cargandoInterno.set(false);
    }
  }

  async cargarPendientes() {
    const id = this.userId;
    if (!id) return;
    const [post, vinc, prop] = await Promise.all([
      this.db.from('postulaciones_lotes').select('id', { count: 'exact', head: true }).eq('receptor_id', id).eq('estado', 'Pendiente'),
      this.db.from('vinculos').select('id', { count: 'exact', head: true }).eq('destinatario_id', id).eq('estado', 'Pendiente'),
      this.db.from('propuestas').select('id', { count: 'exact', head: true }).eq('receptor_id', id).eq('estado', 'pendiente').gt('expira_en', new Date().toISOString()),
      this.notifs.cargar(id),
    ]);
    this.pendientes.set((post.count ?? 0) + (vinc.count ?? 0) + (prop.count ?? 0));
  }

  actualizarUsuarioLocal(parcial: Record<string, any>): void {
    const actual = this.usuario();
    const siguiente = actual ? { ...actual, ...parcial } : parcial;
    this.usuario.set(siguiente);
    if (siguiente?.['rol']) {
      this.rolCache.set(siguiente['rol']);
      if (this.navegador) localStorage.setItem('rol_usuario', siguiente['rol']);
    }
  }

  async cerrarSesion() {
    await this.db.auth.signOut();
    this.limpiar();
    this.cargandoInterno.set(false);
  }

  private limpiar() {
    this.userId = '';
    this.usuario.set(null);
    this.rolCache.set('');
    this.pendientes.set(0);
    this.esAdmin.set(false);
    this.notifs.limpiar();
    this.feedCache.clear();
    if (this.navegador) localStorage.removeItem('rol_usuario');
  }
}