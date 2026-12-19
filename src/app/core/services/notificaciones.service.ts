import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';

export type AmbitoNotificacion = 'trabajo' | 'produccion' | 'social';

export interface NotificacionItem {
  id: string;
  receptor_id: string;
  actor_id: string | null;
  ambito: AmbitoNotificacion;
  seccion: string;
  entidad_tipo: string;
  entidad_id: string | null;
  resumen: string;
  dedupe_clave: string | null;
  leida_en: string | null;
  created_at: string;
}

export interface EmitirNotificacionParams {
  receptorId: string;
  ambito: AmbitoNotificacion;
  seccion: string;
  entidadTipo: string;
  entidadId?: string | null;
  resumen: string;
  actorId?: string | null;
  dedupeClave?: string | null;
}

@Injectable({ providedIn: 'root' })
export class NotificacionesService {
  private supabaseService = inject(SupabaseService);
  private platformId = inject(PLATFORM_ID);
  private inicializado = false;
  private ultimoUsuarioId = '';
  private idsConocidos = new Set<string>();

  private get db() {
    return this.supabaseService.supabase;
  }

  readonly lista = signal<NotificacionItem[]>([]);
  readonly cargando = signal(false);
  readonly permisoNavegador = signal<NotificationPermission | 'unsupported'>(
    this.detectarPermisoNavegador(),
  );

  readonly noLeidas = computed(() => this.lista().filter(n => !n.leida_en));
  readonly totalNoLeidas = computed(() => this.noLeidas().length);
  readonly noLeidasSocial = computed(() =>
    this.noLeidas().filter(n => n.ambito === 'social').length,
  );

  readonly noLeidasPorSeccion = computed<Record<string, number>>(() => {
    const mapa: Record<string, number> = {};
    for (const n of this.noLeidas()) {
      if (n.ambito === 'social') continue;
      mapa[n.seccion] = (mapa[n.seccion] ?? 0) + 1;
    }
    return mapa;
  });

  porSeccion(seccion: string): number {
    return this.noLeidasPorSeccion()[seccion] ?? 0;
  }

  async cargar(usuarioId?: string): Promise<void> {
    let uid = usuarioId;
    if (!uid) {
      const { data: { user } } = await this.db.auth.getUser();
      uid = user?.id ?? '';
    }
    if (!uid) {
      this.lista.set([]);
      return;
    }

    this.cargando.set(true);
    try {
      const { data, error } = await this.db
        .from('notificaciones')
        .select('id, receptor_id, actor_id, ambito, seccion, entidad_tipo, entidad_id, resumen, dedupe_clave, leida_en, created_at')
        .eq('receptor_id', uid)
        .order('created_at', { ascending: false })
        .limit(40);
      if (error) throw error;
      const items = (data ?? []) as NotificacionItem[];
      if (this.ultimoUsuarioId !== uid) {
        this.ultimoUsuarioId = uid;
        this.inicializado = false;
        this.idsConocidos.clear();
      }
      if (this.inicializado) {
        const nuevas = items.filter(
          n => !n.leida_en && !this.idsConocidos.has(n.id) && n.actor_id !== uid,
        );
        if (nuevas.length > 0 && this.permisoNavegador() === 'granted') {
          void this.mostrarAlertaNavegador(nuevas[0]);
        }
      }
      for (const item of items) {
        this.idsConocidos.add(item.id);
      }
      this.inicializado = true;
      this.lista.set(items);
    } catch (e) {
      console.error('Error cargando notificaciones:', e);
    } finally {
      this.cargando.set(false);
    }
  }

  async emitir(params: EmitirNotificacionParams): Promise<void> {
    if (!params.receptorId || !params.resumen?.trim()) return;
    try {
      let actorId = params.actorId ?? null;
      if (!actorId) {
        const { data: { user } } = await this.db.auth.getUser();
        actorId = user?.id ?? null;
      }
      if (!actorId && params.receptorId) return;

      const payload = {
        receptor_id: params.receptorId,
        actor_id: actorId,
        ambito: params.ambito,
        seccion: params.seccion || 'inicio',
        entidad_tipo: params.entidadTipo,
        entidad_id: params.entidadId ?? null,
        resumen: params.resumen.trim().slice(0, 290),
        dedupe_clave: params.dedupeClave ?? null,
      };

      const { data, error } = await this.db
        .from('notificaciones')
        .insert(payload)
        .select('*')
        .maybeSingle();

      if (error) {
        if (error.code === '23505') return; // dedupe_clave ya notificada
        console.warn('No se pudo registrar notificación:', error.message);
        return;
      }

      if (data && data.receptor_id === actorId) {
        this.lista.update(curr => [data as NotificacionItem, ...curr].slice(0, 40));
      }
    } catch (e) {
      console.warn('Error emitiendo notificación:', e);
    }
  }

  async sincronizarPropuestasPorVencer(
    usuarioId: string,
    propuestas: { id: string; estado: string; expira_en: string; contraparte?: { nombre_completo?: string } }[],
  ): Promise<void> {
    if (!usuarioId || !propuestas.length) return;
    const ahora = Date.now();
    const limite = ahora + 24 * 3600_000;
    const urgentes = propuestas.filter(p => {
      if (p.estado !== 'pendiente' || !p.expira_en) return false;
      const ms = new Date(p.expira_en).getTime();
      return Number.isFinite(ms) && ms > ahora && ms <= limite;
    });
    if (!urgentes.length) return;

    const existentes = new Set(
      this.lista()
        .map(n => n.dedupe_clave)
        .filter((k): k is string => !!k),
    );

    await Promise.all(
      urgentes.slice(0, 5).map(p => {
        const clave = `prop_vence_${p.id}`;
        if (existentes.has(clave)) return Promise.resolve();
        const nombre = p.contraparte?.nombre_completo ? ` con ${p.contraparte.nombre_completo}` : '';
        return this.emitir({
          receptorId: usuarioId,
          actorId: usuarioId,
          ambito: 'trabajo',
          seccion: 'propuestas',
          entidadTipo: 'propuesta',
          entidadId: p.id,
          resumen: `Tu propuesta pendiente${nombre} vence en menos de 24 h.`,
          dedupeClave: clave,
        });
      }),
    );
  }

  async marcarLeida(id: string): Promise<void> {
    const item = this.lista().find(n => n.id === id);
    if (!item || item.leida_en) return;
    const ahora = new Date().toISOString();
    this.lista.update(curr => curr.map(n => (n.id === id ? { ...n, leida_en: ahora } : n)));
    const { error } = await this.db
      .from('notificaciones')
      .update({ leida_en: ahora })
      .eq('id', id)
      .is('leida_en', null);
    if (error) console.warn('Error marcando notificación como leída:', error.message);
  }

  async marcarSeccionLeida(seccion: string, ambito?: AmbitoNotificacion): Promise<void> {
    const coinciden = this.noLeidas().filter(n =>
      ambito ? n.ambito === ambito : (n.seccion === seccion && n.ambito !== 'social'),
    );
    if (!coinciden.length) return;

    const ids = coinciden.map(n => n.id);
    const ahora = new Date().toISOString();
    const setIds = new Set(ids);
    this.lista.update(curr => curr.map(n => (setIds.has(n.id) ? { ...n, leida_en: ahora } : n)));

    const { error } = await this.db
      .from('notificaciones')
      .update({ leida_en: ahora })
      .in('id', ids)
      .is('leida_en', null);
    if (error) console.warn('Error limpiando sección de notificaciones:', error.message);
  }

  async marcarTodasLeidas(): Promise<void> {
    const ids = this.noLeidas().map(n => n.id);
    if (!ids.length) return;
    const ahora = new Date().toISOString();
    this.lista.update(curr => curr.map(n => (n.leida_en ? n : { ...n, leida_en: ahora })));
    const { error } = await this.db
      .from('notificaciones')
      .update({ leida_en: ahora })
      .in('id', ids)
      .is('leida_en', null);
    if (error) console.warn('Error marcando todas las notificaciones:', error.message);
  }

  limpiar(): void {
    this.inicializado = false;
    this.ultimoUsuarioId = '';
    this.idsConocidos.clear();
    this.lista.set([]);
  }

  private detectarPermisoNavegador(): NotificationPermission | 'unsupported' {
    if (!isPlatformBrowser(this.platformId) || typeof Notification === 'undefined') {
      return 'unsupported';
    }
    return Notification.permission;
  }

  async activarAlertasNavegador(): Promise<boolean> {
    if (!isPlatformBrowser(this.platformId) || typeof Notification === 'undefined') {
      this.permisoNavegador.set('unsupported');
      return false;
    }
    try {
      const res = await Notification.requestPermission();
      this.permisoNavegador.set(res);
      if (res === 'granted') {
        await this.notificarNativo(
          'ProntoYA',
          'Alertas activadas. Te avisaremos sobre lotes, propuestas y cortes.',
          '/feed',
        );
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  private async mostrarAlertaNavegador(n: NotificacionItem): Promise<void> {
    if (this.permisoNavegador() !== 'granted') return;
    const url = n.entidad_tipo === 'voladora' || n.seccion === 'voladoras' ? '/voladoras' : '/feed';
    await this.notificarNativo('ProntoYA', n.resumen, url);
  }

  private async notificarNativo(titulo: string, body: string, url: string): Promise<void> {
    if (!isPlatformBrowser(this.platformId) || typeof Notification === 'undefined') return;
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        if (reg && 'showNotification' in reg) {
          await reg.showNotification(titulo, {
            body,
            icon: '/icon-192x192.png',
            badge: '/icon-192x192.png',
            data: { url },
          });
          return;
        }
      }
      new Notification(titulo, { body, icon: '/icon-192x192.png' });
    } catch {
      // Ignora restricciones del navegador en primer plano o permisos revocados.
    }
  }
}
