import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { SupabaseService } from '../../../core/services/supabase.service';
import { EstadoVinculo, SocialService } from '../../../core/services/social.service';
import { RedService, TipoLista } from '../../../core/services/red.service';
import { ROL_ETIQUETA, ROL_PANEL, TIPO_PUBLICACION, UI, abrirWhatsApp, mensajeAmigable, moneda, uno } from '../../../core/utils/helpers';
import { calcularGamificacion, estiloPortada } from '../../../core/utils/gamificacion';
import { maxCompanerosCorteDePlan, nombreDePlan, planVigente } from '../../../core/utils/planes';

import { GamificacionComponent } from '../../../shared/components/gamificacion/gamificacion.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';
import { TabItem, TabsComponent } from '../../../shared/components/tabs.component';
import { AvatarComponent } from '../../../shared/components/avatar.component';
import { IconComponent } from '../../../shared/components/icon.component';
import { ListaPersonasComponent } from '../../../shared/components/lista-personas.component';
import { ModalConfirmacionComponent } from '../../../shared/components/modal-confirmacion/modal-confirmacion';

type Seccion = 'resumen' | 'insignias' | 'anuncios' | 'resenas' | 'red';
export type EstadoAmistad = 'ninguno' | 'enviada' | 'recibida' | 'amigos';

export interface IndicadorResumen {
  clave: string;
  etiqueta: string;
  promedio: number;
  pct: number;
  votos: number;
}

const MOTIVOS_DENUNCIA = [
  'Insultos, acoso o falta de respeto',
  'Spam, cuentas falsas o estafa',
  'Incumplimiento grave o retención indebida',
  'Contenido inapropiado o engañoso',
];

/** Sólo campos públicos: nunca documento, cnpj, cep ni correo. */
const CAMPOS_PUBLICOS = `id, nombre_completo, rol, verificado, zona_ubicacion, especialidad_principal, bio_taller, lema,
  color_portada, patron_portada, avatar_svg_id, avatar_icono, avatar_color, avatar_marco, insignias_destacadas, created_at,
  promedio_estrellas, total_evaluaciones, operaciones_cerradas, operaciones_sin_defectos, piezas_totales,
  seguidores_count, conexiones_count, equipo_count, cantidad_maquinas, cantidad_operarios, tipo_tienda,
  estado_laboral, maquinas_maneja, tiene_vehiculo, trabaja_en_casal, busca_alojamiento, alojamiento_propio,
  modalidad_trabajo, visibilidad_whatsapp, plan, plan_vigente_hasta, codigo_invitacion`;

const INDICADORES_BASE: { clave: string; etiqueta: string }[] = [
  { clave: 'puntualidad', etiqueta: 'Puntualidad' },
  { clave: 'higiene', etiqueta: 'Higiene y orden' },
  { clave: 'calidad', etiqueta: 'Calidad y acabado' },
  { clave: 'compromiso', etiqueta: 'Compromiso' },
  { clave: 'comunicacion', etiqueta: 'Comunicación' },
];

@Component({
  selector: 'app-vista-perfil',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent, TabsComponent, ToastComponent, GamificacionComponent, ListaPersonasComponent, ModalConfirmacionComponent],
  templateUrl: './vista-perfil.component.html',
})
export class VistaPerfilComponent implements OnInit, OnDestroy {
  readonly ui = UI;
  readonly roles = ROL_ETIQUETA;
  readonly tipos = TIPO_PUBLICACION;
  readonly moneda = moneda;
  readonly estiloPortada = estiloPortada;
  readonly nombreDePlan = nombreDePlan;
  readonly motivosDenuncia = MOTIVOS_DENUNCIA;

  private sub?: Subscription;
  private _yoId = signal<string>('');
  get yoId(): string { return this._yoId(); }
  set yoId(v: string) { this._yoId.set(v); }
  private _perfilId = signal<string>('');
  get perfilId(): string { return this._perfilId(); }
  set perfilId(v: string) { this._perfilId.set(v); }

  cargando = signal(true);
  noEncontrado = signal(false);
  aviso = signal<Aviso | null>(null);
  seccion = signal<Seccion>('resumen');
  listaTipo = signal<TipoLista | null>(null);

  perfil = signal<any>(null);
  stats = signal({ seguidores: 0, siguiendo: 0 });
  anuncios = signal<any[]>([]);
  resenas = signal<any[]>([]);
  conexiones = signal<any[]>([]);
  telefono = signal<string | null>(null);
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

  // Solicitudes de amistad recibidas (para el modal dentro de Conexiones)
  mostrarModalAmistades = signal(false);
  solicitudesAmistad = signal<any[]>([]);
  cargandoAmistades = signal(false);

  // Estado del modal de denuncia de cuenta
  mostrarModalDenuncia = signal(false);
  motivoDenuncia = signal(MOTIVOS_DENUNCIA[0]);
  detalleDenuncia = signal('');
  enviandoDenuncia = signal(false);

  esMio = computed(() => !!this.yoId && this.yoId === this.perfilId);
  esAmigo = computed(() => this.amistad().estado === 'amigos');
  g = computed(() => (this.perfil() ? calcularGamificacion(this.perfil()) : null));

  /** Conexiones visibles públicamente sólo si es tu perfil o si son amigos. */
  puedeVerConexionesPublicas = computed<boolean>(() => this.esMio() || this.esAmigo());

  /** Amistad aceptada, equipo de trabajo activo o casal aceptado. */
  relacionCercanaValida = computed<boolean>(() => {
    if (this.esMio()) return true;
    return this.esAmigo() || this.enEquipo() || this.esCasal();
  });

  puedeVerRedSocial = computed<boolean>(() => {
    if (this.esMio()) return true;
    return this.esAmigo() || this.vinculo().estado === 'conectado';
  });

  /** Muestra WhatsApp y datos sensibles de contacto/ubicación solo si hay relación válida. */
  puedeVerContactoSeguro = computed<boolean>(() => {
    if (this.esMio()) return true;
    if (!this.esAmigo() && this.vinculo().estado !== 'conectado') return false;
    return (this.perfil()?.visibilidad_whatsapp ?? 'conectados') !== 'privado';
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
    if (max === null) return 'Sin cupo configurado (R$)';
    if (p.rol === 'funcionario' && max === 1) return 'Hasta 1 compañero (casal · R$)';
    return `Hasta ${max} compañeros (R$)`;
  });

  mensajeInvitacion = computed<string>(() => {
    const p = this.perfil();
    const nombre = p?.nombre_completo ?? 'un compañero';
    const codigo = this.codigoJugador();
    return `¡Hola! Soy ${nombre} y registramos nuestros cortes y pagos en R$ en la plataforma. Crea tu cuenta y pásame tu Código de Jugador / ID para sumarte a la división del corte (mi ID es ${codigo}).`;
  });

  /** Hasta 3 insignias a la vista: las elegidas por el dueño, o las de más valor si no eligió. */
  destacadas = computed(() => {
    const x = this.g();
    if (!x) return [];
    const ganadas = x.logros.filter(l => l.desbloqueada);
    const elegidas = (this.perfil()?.insignias_destacadas ?? []) as string[];
    const sel = ganadas.filter(l => elegidas.includes(l.id));
    return (sel.length ? sel : [...ganadas].sort((a, b) => b.xp - a.xp)).slice(0, 3);
  });

  /** Indicadores tipo Google Maps / Shopee extraídos de etiquetas `clave:1..5`. */
  indicadores = computed<IndicadorResumen[]>(() => {
    const lista = this.resenas();
    return INDICADORES_BASE.map(ind => {
      const valores: number[] = [];
      for (const r of lista) {
        const tags: string[] = Array.isArray(r.etiquetas) ? r.etiquetas : [];
        for (const t of tags) {
          const match = String(t).toLowerCase().match(new RegExp(`^${ind.clave}:([1-5])$`));
          if (match) valores.push(Number(match[1]));
        }
      }
      if (!valores.length) {
        const baseEstrellas = Number(this.perfil()?.promedio_estrellas) || 0;
        const promBase = baseEstrellas > 0 ? Number(baseEstrellas.toFixed(1)) : 0;
        return {
          clave: ind.clave,
          etiqueta: ind.etiqueta,
          promedio: promBase,
          pct: Math.round((promBase / 5) * 100),
          votos: 0,
        };
      }
      const suma = valores.reduce((acc, n) => acc + n, 0);
      const prom = Number((suma / valores.length).toFixed(1));
      return {
        clave: ind.clave,
        etiqueta: ind.etiqueta,
        promedio: prom,
        pct: Math.round((prom / 5) * 100),
        votos: valores.length,
      };
    });
  });

  /** Distribución de estrellas para el resumen de reseñas. */
  distribucion = computed(() => {
    const lista = this.resenas();
    return [5, 4, 3, 2, 1].map(n => {
      const count = lista.filter(r => r.estrellas === n).length;
      return { n, count, pct: lista.length ? Math.round((count / lista.length) * 100) : 0 };
    });
  });

  tabs = computed<TabItem[]>(() => [
    ...(this.esMio()
      ? [{ id: 'resumen', txt: 'Resumen', icono: 'user' } as TabItem]
      : []),
    { id: 'insignias', txt: 'Insignias', icono: 'verified', n: this.g()?.desbloqueados ?? 0 },
    { id: 'anuncios', txt: 'Anuncios', icono: 'megaphone', n: this.anuncios().length },
    { id: 'resenas', txt: 'Reseñas', icono: 'star', n: this.resenas().length },
    { id: 'red', txt: 'Conexiones', icono: 'users', n: this.puedeVerConexionesPublicas() ? this.conexiones().length : 0 },
  ] as TabItem[]);

  /** Ficha técnica según el tipo de perfil. */
  ficha = computed(() => {
    const p = this.perfil();
    if (!p) return [] as { etq: string; val: string }[];
    const f: { etq: string; val: string }[] = [];
    if (p.especialidad_principal) f.push({ etq: 'Especialidad', val: p.especialidad_principal });
    if (p.zona_ubicacion) f.push({ etq: 'Zona', val: p.zona_ubicacion });
    f.push({ etq: 'División de cortes (R$)', val: this.cupoCorteTexto() });
    if (p.rol === 'tienda' && p.tipo_tienda) f.push({ etq: 'Tipo de tienda', val: p.tipo_tienda === 'ferinha' ? 'Feirinha' : 'Firma' });
    if (p.rol === 'oficina') {
      if (p.cantidad_maquinas) f.push({ etq: 'Máquinas', val: String(p.cantidad_maquinas) });
      if (p.cantidad_operarios) f.push({ etq: 'Operarios', val: String(p.cantidad_operarios) });
    }
    if (p.rol === 'funcionario') {
      f.push({ etq: 'Disponibilidad', val: p.estado_laboral ?? 'Disponible' });
      f.push({ etq: 'Modalidad', val: p.trabaja_en_casal ? 'Casal (pareja)' : (p.modalidad_trabajo ?? 'Individual') });
      f.push({ etq: 'Alojamiento', val: p.alojamiento_propio ? 'Tiene alojamiento propio' : (p.busca_alojamiento ? 'Busca cama dentro' : 'No necesita') });
      if (p.tiene_vehiculo) f.push({ etq: 'Vehículo', val: 'Sí' });
    }
    return f;
  });

  /** Cifras de trayectoria, comunes a los tres perfiles. */
  trayectoria = computed(() => {
    const p = this.perfil();
    if (!p) return [] as { etq: string; val: string }[];
    return [
      { etq: 'Trabajos cerrados', val: Number(p.operaciones_cerradas || 0).toLocaleString('pt-BR') },
      { etq: 'Piezas producidas', val: Number(p.piezas_totales || 0).toLocaleString('pt-BR') },
      { etq: p.rol === 'funcionario' ? 'Empleadores' : 'Equipo activo', val: String(p.equipo_count || 0) },
      { etq: 'En la plataforma desde', val: p.created_at ? new Date(p.created_at).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }) : '-' },
    ];
  });

  constructor(
    private route: ActivatedRoute, private router: Router,
    private supabaseService: SupabaseService, private social: SocialService,
    private red: RedService,
  ) {}

  private get db() { return this.supabaseService.supabase; }

  abrirLista(tipo: TipoLista): void {
    if (!this.esMio() && (tipo === 'seguidores' || tipo === 'siguiendo' || tipo === 'conexiones')) {
      if (!this.puedeVerRedSocial()) {
        this.listaTipo.set(null);
        this.notificar('Debes estar conectado o ser amigo de este usuario para ver su red social.', 'error');
        return;
      }
    }
    this.listaTipo.set(tipo);
  }

  cerrarLista(): void {
    this.listaTipo.set(null);
  }

  trackConexion(_index: number, item: any): string {
    return item?.perfil?.id ?? item?.usuario_id ?? item?.conectado_id ?? item?.id ?? String(_index);
  }

  etiquetasVisibles(etiquetas: string[] | null | undefined): string[] {
    if (!Array.isArray(etiquetas)) return [];
    return etiquetas.filter(e => !/^(puntualidad|higiene|calidad|compromiso|comunicacion):[1-5]$/i.test(String(e)));
  }

  indicadoresDeResena(etiquetas: string[] | null | undefined): { label: string; nota: string }[] {
    if (!Array.isArray(etiquetas)) return [];
    const mapa: Record<string, string> = {
      puntualidad: 'Puntualidad',
      higiene: 'Higiene',
      calidad: 'Calidad',
      compromiso: 'Compromiso',
      comunicacion: 'Comunicación',
    };
    const out: { label: string; nota: string }[] = [];
    for (const tag of etiquetas) {
      const m = String(tag).toLowerCase().match(/^(puntualidad|higiene|calidad|compromiso|comunicacion):([1-5])$/);
      if (m) out.push({ label: mapa[m[1]] ?? m[1], nota: `${m[2]}/5` });
    }
    return out;
  }

  async copiarCodigo() {
    try {
      await navigator.clipboard.writeText(this.codigoJugador());
      this.copiadoCodigo.set(true);
      this.notificar('Código de jugador copiado.');
      setTimeout(() => this.copiadoCodigo.set(false), 1800);
    } catch {
      this.notificar('No se pudo copiar el código.', 'error');
    }
  }

  async copiarInvitacion() {
    try {
      await navigator.clipboard.writeText(this.mensajeInvitacion());
      this.copiadoInvitacion.set(true);
      this.notificar('Mensaje de invitación copiado.');
      setTimeout(() => this.copiadoInvitacion.set(false), 1800);
    } catch {
      this.notificar('No se pudo copiar la invitación.', 'error');
    }
  }

  async ngOnInit() {
    const { data: { session } } = await this.db.auth.getSession();
    this.yoId = session?.user?.id ?? '';
    this.sub = this.route.paramMap.subscribe(p => this.cargar(p.get('id') ?? ''));
  }

  ngOnDestroy() { this.sub?.unsubscribe(); }

  async cargar(id: string) {
    if (!id) { this.noEncontrado.set(true); this.cargando.set(false); return; }
    this.perfilId = id;
    this.cargando.set(true);
    this.noEncontrado.set(false);
    this.perfil.set(null);
    this.listaTipo.set(null);
    this.anuncios.set([]);
    this.resenas.set([]);
    this.conexiones.set([]);
    this.stats.set({ seguidores: 0, siguiendo: 0 });
    this.seccion.set(this.esMio() ? 'resumen' : 'insignias');
    this.telefono.set(null);
    this.enEquipo.set(false);
    this.esCasal.set(false);
    this.amistad.set({ estado: 'ninguno' });
    this.puedoEvaluar.set(false);
    this.vinculo.set({ estado: 'ninguno' });
    this.siguiendo.set(false);
    this.solicitudesAmistad.set([]);

    try {
      const [perf, anuncios, resenas, stats, conex] = await Promise.all([
        this.db.from('perfiles').select(CAMPOS_PUBLICOS).eq('id', id).maybeSingle(),
        this.db.from('publicaciones').select('id, tipo_publicacion, titulo, zona_ubicacion, cantidad_piezas, pago_por_pieza')
          .eq('creador_id', id).eq('estado', 'Activo').order('created_at', { ascending: false }),
        this.db.from('evaluaciones').select('id, estrellas, comentario, etiquetas, created_at, evaluador:evaluador_id (id, nombre_completo)')
          .eq('evaluado_id', id).order('created_at', { ascending: false }).limit(50),
        this.social.contar(id),
        this.social.misVinculos(id).catch(() => []),
      ]);

      if (!perf.data) { this.noEncontrado.set(true); return; }
      this.perfil.set(perf.data);
      this.seccion.set(this.esMio() ? 'resumen' : 'insignias');
      this.anuncios.set(anuncios.data ?? []);
      this.resenas.set((resenas.data ?? []).map((r: any) => ({ ...r, evaluador: uno(r.evaluador) })));
      this.stats.set(stats);

      const vistos = new Set<string>();
      const conexionesUnicas = (conex ?? []).filter((item: any) => {
        const refId = item?.perfil?.id ?? item?.usuario_id ?? item?.conectado_id ?? item?.id;
        if (!refId || refId === id || vistos.has(refId)) return false;
        vistos.add(refId);
        return true;
      });
      this.conexiones.set(conexionesUnicas);

      if (this.yoId && !this.esMio()) {
        const [v, s, ev] = await Promise.all([
          this.social.estadoVinculo(id),
          this.social.estaSiguiendo(id),
          this.db.rpc('puede_evaluar', { p_evaluador_id: this.yoId, p_evaluado_id: id }),
        ]);
        this.vinculo.set(v);
        this.siguiendo.set(s);
        this.puedoEvaluar.set(ev.data === true);
        await this.cargarRelacionYContacto();
      } else if (this.yoId && this.esMio()) {
        await this.cargarSolicitudesAmistad();
      }
    } catch (e) {
      console.error(e);
      this.noEncontrado.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  /** Verifica amistad aceptada, equipo activo o casal y sólo entonces consulta teléfono. */
  private async cargarRelacionYContacto() {
    if (!this.yoId || this.esMio()) return;

    const [amistadRes, equipoRes, casalRes] = await Promise.all([
      this.db.from('amistades')
        .select('id, estado, solicitante_id, created_at')
        .or(`and(solicitante_id.eq.${this.yoId},destinatario_id.eq.${this.perfilId}),and(solicitante_id.eq.${this.perfilId},destinatario_id.eq.${this.yoId})`)
        .in('estado', ['Pendiente', 'Aceptada'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      this.db.from('empleados')
        .select('id')
        .eq('estado', 'Activo')
        .or(`and(empleador_id.eq.${this.yoId},funcionario_id.eq.${this.perfilId}),and(empleador_id.eq.${this.perfilId},funcionario_id.eq.${this.yoId})`)
        .limit(1),
      this.db.from('casales')
        .select('id')
        .eq('estado', 'Aceptado')
        .or(`and(solicitante_id.eq.${this.yoId},pareja_id.eq.${this.perfilId}),and(solicitante_id.eq.${this.perfilId},pareja_id.eq.${this.yoId})`)
        .limit(1),
    ]);

    const filaAmistad = amistadRes.data;
    if (!filaAmistad) {
      this.amistad.set({ estado: 'ninguno' });
    } else if (filaAmistad.estado === 'Aceptada') {
      this.amistad.set({ estado: 'amigos', id: filaAmistad.id });
    } else {
      this.amistad.set({
        estado: filaAmistad.solicitante_id === this.yoId ? 'enviada' : 'recibida',
        id: filaAmistad.id,
      });
    }

    this.enEquipo.set((equipoRes.data?.length ?? 0) > 0);
    this.esCasal.set((casalRes.data?.length ?? 0) > 0);

    if (!this.puedeVerContactoSeguro()) {
      this.telefono.set(null);
      return;
    }

    const { data } = await this.db.from('perfiles').select('telefono').eq('id', this.perfilId).maybeSingle();
    this.telefono.set(data?.telefono ?? null);
  }

  async cargarSolicitudesAmistad() {
    if (!this.yoId) return;
    this.cargandoAmistades.set(true);
    try {
      const { data, error } = await this.db.from('amistades')
        .select('id, created_at, solicitante:solicitante_id (id, nombre_completo, rol, zona_ubicacion, verificado, avatar_svg_id, avatar_icono, avatar_color, avatar_marco)')
        .eq('destinatario_id', this.yoId)
        .eq('estado', 'Pendiente')
        .order('created_at', { ascending: false });
      if (error) throw error;
      this.solicitudesAmistad.set((data ?? []).map((item: any) => ({
        ...item,
        solicitante: uno(item.solicitante),
      })));
    } catch (e) {
      console.error(e);
    } finally {
      this.cargandoAmistades.set(false);
    }
  }

  abrirModalAmistades() {
    if (!this.exigirSesion()) return;
    this.mostrarModalAmistades.set(true);
    this.cargarSolicitudesAmistad();
  }

  cerrarModalAmistades() {
    this.mostrarModalAmistades.set(false);
  }

  // ================================================================== ACCIONES
  private exigirSesion(): boolean {
    if (this.yoId) return true;
    this.router.navigate(['/login']);
    return false;
  }

  abrirDenuncia() {
    if (!this.exigirSesion() || this.esMio()) return;
    this.motivoDenuncia.set(MOTIVOS_DENUNCIA[0]);
    this.detalleDenuncia.set('');
    this.mostrarModalDenuncia.set(true);
  }

  cerrarDenuncia() {
    if (this.enviandoDenuncia()) return;
    this.mostrarModalDenuncia.set(false);
  }

  async enviarDenuncia() {
    if (!this.exigirSesion() || this.esMio() || this.enviandoDenuncia()) return;
    this.enviandoDenuncia.set(true);
    try {
      const { error } = await this.db.from('denuncias').insert({
        denunciador_id: this.yoId,
        denunciado_id: this.perfilId,
        motivo: this.motivoDenuncia(),
        detalle: this.detalleDenuncia().trim() || null,
        estado: 'pendiente',
      });
      if (error) throw error;
      this.mostrarModalDenuncia.set(false);
      this.notificar('Denuncia enviada. Será revisada por moderación.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo enviar la denuncia.'), 'error');
    } finally {
      this.enviandoDenuncia.set(false);
    }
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

  private async ejecutarAlternarSeguir() {
    this.procesando.set(true);
    try {
      const antes = this.siguiendo();
      if (antes) await this.social.dejarDeSeguir(this.perfilId); else await this.social.seguir(this.perfilId);
      const delta = antes ? -1 : 1;
      this.siguiendo.set(!antes);
      this.stats.update(s => ({ ...s, seguidores: Math.max(0, s.seguidores + delta) }));
      this.perfil.update(p => ({ ...p, seguidores_count: Math.max(0, (p.seguidores_count || 0) + delta) }));
      const stats = await this.social.contar(this.perfilId).catch(() => null);
      if (stats) this.stats.set(stats);
    } catch (e: any) { this.notificar(mensajeAmigable(e, 'No se pudo actualizar.'), 'error'); }
    finally { this.procesando.set(false); }
  }

  async solicitarAmistad() {
    if (!this.exigirSesion() || this.esMio()) return;
    const actual = await this.social.estadoAmistad(this.perfilId);
    if (actual.estado !== 'ninguno') {
      this.amistad.set(actual);
      this.notificar(actual.estado === 'enviada' ? 'La solicitud de amistad ya fue enviada.' : 'Ya son amigos.');
      return;
    }
    this.procesando.set(true);
    try {
      const { data, error } = await this.db.from('amistades')
        .insert({ solicitante_id: this.yoId, destinatario_id: this.perfilId, estado: 'Pendiente' })
        .select('id')
        .single();
      if (error) throw error;
      this.amistad.set({ estado: 'enviada', id: data?.id });
      this.notificar('Solicitud de amistad enviada.');
    } catch (e: any) {
      const actualizada = await this.social.estadoAmistad(this.perfilId).catch(() => null);
      if (actualizada && actualizada.estado !== 'ninguno') {
        this.amistad.set(actualizada);
        this.notificar(actualizada.estado === 'enviada' ? 'La solicitud ya fue enviada.' : 'Ya son amigos.');
      } else {
        this.notificar(mensajeAmigable(e, 'No se pudo enviar la solicitud de amistad.'), 'error');
      }
    } finally {
      this.procesando.set(false);
    }
  }

  async responderAmistad(aceptar: boolean, amistadId?: string) {
    const id = amistadId ?? this.amistad().id;
    if (!id) return;
    this.procesando.set(true);
    try {
      const { error } = await this.db.from('amistades')
        .update({
          estado: aceptar ? 'Aceptada' : 'Rechazada',
          respondido_en: new Date().toISOString(),
        })
        .eq('id', id);
      if (error) throw error;
      this.notificar(aceptar ? 'Ahora son amigos.' : 'Solicitud de amistad rechazada.');
      if (this.esMio()) {
        await this.cargarSolicitudesAmistad();
      } else {
        await this.cargarRelacionYContacto();
        const actual = await this.social.estadoAmistad(this.perfilId).catch(() => null);
        if (actual) this.amistad.set(actual);
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo responder la solicitud.'), 'error');
    } finally {
      this.procesando.set(false);
    }
  }

  async quitarAmistad() {
    const id = this.amistad().id;
    if (!id) return;
    this.abrirConfirmacion(
      '¿Eliminar esta amistad?',
      `Esta acción quitará la conexión de amistad con ${this.perfil()?.nombre_completo || 'este usuario'}.`,
      'Eliminar',
      () => this.ejecutarQuitarAmistad(id),
    );
  }

  private async ejecutarQuitarAmistad(id: string) {
    this.procesando.set(true);
    try {
      const { error } = await this.db.from('amistades').delete().eq('id', id);
      if (error) throw error;
      this.amistad.set({ estado: 'ninguno' });
      await this.cargarRelacionYContacto();
      this.notificar('Amistad actualizada.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar la amistad.'), 'error');
    } finally {
      this.procesando.set(false);
    }
  }

  async conectar() {
    if (!this.exigirSesion()) return;
    const actual = await this.social.estadoVinculo(this.perfilId);
    if (actual.estado !== 'ninguno') {
      this.vinculo.set(actual);
      this.notificar(actual.estado === 'enviado' ? 'La solicitud ya fue enviada.' : 'Ya existe una conexión con este usuario.');
      return;
    }
    this.procesando.set(true);
    try {
      await this.social.solicitarVinculo(this.perfilId);
      this.vinculo.set(await this.social.estadoVinculo(this.perfilId));
      this.notificar('Solicitud de conexión enviada.');
    } catch (e: any) {
      const actualizada = await this.social.estadoVinculo(this.perfilId).catch(() => null);
      if (actualizada) this.vinculo.set(actualizada);
      if (actualizada && actualizada.estado !== 'ninguno') {
        this.notificar(actualizada.estado === 'enviado' ? 'La solicitud ya fue enviada.' : 'Ya existe una conexión con este usuario.');
      } else {
        this.notificar(mensajeAmigable(e, 'No se pudo enviar.'), 'error');
      }
    }
    finally { this.procesando.set(false); }
  }

  async responder(aceptar: boolean) {
    const id = this.vinculo().id;
    if (!id) return;
    try {
      await this.social.responderVinculo(id, aceptar);
      this.vinculo.set(aceptar ? { estado: 'conectado', id } : { estado: 'ninguno' });
      await this.cargar(this.perfilId);
      this.notificar(aceptar ? 'Ahora están conectados.' : 'Solicitud rechazada.');
    } catch (e: any) { this.notificar(mensajeAmigable(e, 'No se pudo responder.'), 'error'); }
  }

  /** Cancela una solicitud enviada o elimina una conexión existente. */
  async quitarVinculo() {
    const id = this.vinculo().id;
    if (!id) return;
    const conectado = this.vinculo().estado === 'conectado';
    this.abrirConfirmacion(
      conectado ? '¿Desconectar trabajo?' : '¿Cancelar solicitud?',
      conectado
        ? `Se eliminará la conexión laboral con ${this.perfil()?.nombre_completo || 'este usuario'}`
        : 'Se cancelará la solicitud de conexión laboral enviada.',
      conectado ? 'Desconectar' : 'Cancelar solicitud',
      () => this.ejecutarQuitarVinculo(id),
    );
  }

  private async ejecutarQuitarVinculo(id: string) {
    try {
      await this.social.eliminarVinculo(id);
      await this.cargar(this.perfilId);
    } catch (e: any) { this.notificar(mensajeAmigable(e, 'No se pudo actualizar.'), 'error'); }
  }

  whatsapp() {
    if (!this.puedeVerContactoSeguro() || !this.telefono()) {
      this.notificar('El contacto directo no está disponible según la privacidad configurada.', 'error');
      return;
    }
    const p = this.perfil();
    if (!abrirWhatsApp(this.telefono(), p?.nombre_completo ?? '', 'conectar en ProntoYA')) {
      this.notificar('Este perfil no comparte su teléfono.', 'error');
    }
  }

  irAMiPanel() { this.router.navigate([ROL_PANEL[this.perfil()?.rol] ?? '/feed']); }

  irAtras() {
    if (window.history.length > 1) window.history.back();
    else this.router.navigate(['/feed']);
  }

  abrirConfirmacion(
    titulo: string,
    mensaje: string,
    texto: string,
    accion: () => void | Promise<void>,
  ) {
    this.confirmacion.set({ titulo, mensaje, texto, accion });
  }

  cancelarConfirmacion() {
    this.confirmacion.set(null);
  }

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