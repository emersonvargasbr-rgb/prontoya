import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { UI, mensajeAmigable, uno } from '../../../core/utils/helpers';
import { IconComponent } from '../../../shared/components/icon.component';
import { AvatarComponent } from '../../../shared/components/avatar.component';
import { TabItem, TabsComponent } from '../../../shared/components/tabs.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';

type PestanaDenuncias = 'alertas' | 'pendientes' | 'resueltas';

export interface DenunciaItem {
  id: string;
  denunciador_id: string;
  denunciado_id: string;
  publicacion_id?: string | null;
  motivo: string;
  detalle?: string | null;
  estado: 'pendiente' | 'revisada' | 'desestimada' | 'sancionada' | string;
  nota_admin?: string | null;
  revisado_en?: string | null;
  created_at: string;
  denunciador?: any;
  denunciado?: any;
  publicacion?: any;
  total_denuncias_cuenta?: number;
}

@Component({
  selector: 'app-admin-denuncias',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent, TabsComponent, ToastComponent],
  templateUrl: './admin-denuncias.component.html',
})
export class AdminDenunciasComponent implements OnInit {
  readonly ui = UI;

  /** Umbrales de moderación: alerta preventiva y bloqueo automático */
  readonly umbralAlerta = 50;
  readonly umbralBloqueo = 100;

  cargando = signal(true);
  aviso = signal<Aviso | null>(null);
  pestana = signal<PestanaDenuncias>('alertas');
  busqueda = signal('');
  lista = signal<DenunciaItem[]>([]);
  procesando = signal<string | null>(null);
  notaResolucion = signal<Record<string, string>>({});

  /** Conteo de denuncias por cuenta denunciada */
  conteoPorCuenta = computed(() => {
    const mapa = new Map<string, number>();
    for (const d of this.lista()) {
      if (!d.denunciado_id) continue;
      mapa.set(d.denunciado_id, (mapa.get(d.denunciado_id) ?? 0) + 1);
    }
    return mapa;
  });

  enriquecidas = computed(() => {
    const mapa = this.conteoPorCuenta();
    return this.lista().map(d => ({
      ...d,
      total_denuncias_cuenta: d.denunciado?.total_denuncias ?? mapa.get(d.denunciado_id) ?? 1,
    }));
  });

  filtradas = computed(() => {
    const q = this.busqueda().toLowerCase().trim();
    if (!q) return this.enriquecidas();
    return this.enriquecidas().filter(d =>
      [
        d.denunciado?.nombre_completo,
        d.denunciador?.nombre_completo,
        d.motivo,
        d.detalle,
        d.denunciado?.telefono,
      ].some(v => (v ?? '').toLowerCase().includes(q))
    );
  });

  /** Cuentas con alerta activa (>= 50 denuncias o ya suspendidas/restringidas) */
  cuentasEnAlerta = computed(() => {
    const agrupado = new Map<string, { perfil: any; total: number; motivos: string[]; ultimaFecha: string }>();

    for (const d of this.enriquecidas()) {
      const total = d.total_denuncias_cuenta ?? 1;
      const cuentaBloqueada = d.denunciado?.estado_cuenta === 'suspendida' || d.denunciado?.estado_cuenta === 'restringida';
      if (total < this.umbralAlerta && !cuentaBloqueada) continue;

      const actual = agrupado.get(d.denunciado_id);
      if (!actual) {
        agrupado.set(d.denunciado_id, {
          perfil: d.denunciado,
          total,
          motivos: d.motivo ? [d.motivo] : [],
          ultimaFecha: d.created_at,
        });
      } else {
        actual.total = Math.max(actual.total, total);
        if (d.motivo && !actual.motivos.includes(d.motivo)) actual.motivos.push(d.motivo);
        if (d.created_at > actual.ultimaFecha) actual.ultimaFecha = d.created_at;
      }
    }

    return Array.from(agrupado.entries())
      .map(([id, info]) => ({ id, ...info }))
      .sort((a, b) => b.total - a.total);
  });

  pendientes = computed(() =>
    this.filtradas().filter(d => d.estado === 'pendiente')
  );

  resueltas = computed(() =>
    this.filtradas().filter(d => d.estado !== 'pendiente')
  );

  tabs = computed<TabItem[]>(() => [
    { id: 'alertas',    txt: 'Cuentas en alerta', icono: 'alert',  n: this.cuentasEnAlerta().length, alerta: true },
    { id: 'pendientes', txt: 'Por revisar',       icono: 'inbox',  n: this.pendientes().length },
    { id: 'resueltas',  txt: 'Resueltas',         icono: 'check',  n: this.resueltas().length },
  ]);

  constructor(private supabaseService: SupabaseService) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  async ngOnInit() {
    await this.cargar();
  }

  async cargar() {
    this.cargando.set(true);
    try {
      const { data, error } = await this.db
        .from('denuncias')
        .select(`
          id, denunciador_id, denunciado_id, publicacion_id, motivo, detalle, estado, nota_admin, revisado_en, created_at,
          denunciador:denunciador_id (id, nombre_completo, rol, zona_ubicacion, verificado),
          denunciado:denunciado_id (id, nombre_completo, rol, telefono, zona_ubicacion, verificado, estado_cuenta, total_denuncias, avatar_svg_id, avatar_icono, avatar_color, avatar_marco),
          publicacion:publicacion_id (id, titulo, tipo_publicacion)
        `)
        .order('created_at', { ascending: false })
        .limit(400);

      if (error) throw error;

      this.lista.set(
        (data ?? []).map((d: any) => ({
          ...d,
          denunciador: uno(d.denunciador),
          denunciado: uno(d.denunciado),
          publicacion: uno(d.publicacion),
        }))
      );
    } catch (e: any) {
      console.error(e);
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar las denuncias.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  setNota(id: string, valor: string) {
    this.notaResolucion.update(m => ({ ...m, [id]: valor }));
  }

  async cambiarEstadoDenuncia(d: DenunciaItem, nuevoEstado: 'revisada' | 'desestimada' | 'sancionada') {
    if (this.procesando()) return;
    this.procesando.set(d.id);
    try {
      const nota = (this.notaResolucion()[d.id] ?? '').trim() || null;
      const { data, error } = await this.db
        .from('denuncias')
        .update({ estado: nuevoEstado, nota_admin: nota, revisado_en: new Date().toISOString() })
        .eq('id', d.id)
        .select('id')
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error('No se encontró la denuncia o RLS rechazó la actualización.');
      this.notificar(`Denuncia marcada como ${nuevoEstado}.`);
      await this.cargar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar la denuncia.'), 'error');
    } finally {
      this.procesando.set(null);
    }
  }

  async actualizarEstadoCuenta(perfilId: string, nuevoEstado: 'activa' | 'restringida' | 'suspendida') {
    if (this.procesando()) return;
    if (!confirm(`¿Cambiar el estado de esta cuenta a "${nuevoEstado}"?`)) return;

    this.procesando.set(perfilId);
    try {
      const { data, error } = await this.db
        .from('perfiles')
        .update({
          estado_cuenta: nuevoEstado,
          desactivada_en: nuevoEstado === 'activa' ? null : new Date().toISOString(),
        })
        .eq('id', perfilId)
        .select('id')
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error('No se pudo confirmar la actualización de la cuenta.');
      this.notificar(`Estado de cuenta actualizado a ${nuevoEstado}.`);
      await this.cargar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo cambiar el estado de la cuenta.'), 'error');
    } finally {
      this.procesando.set(null);
    }
  }

  claseEstadoDenuncia(estado: string): string {
    switch (estado) {
      case 'sancionada':  return 'bg-rose-50 text-rose-700';
      case 'revisada':    return 'bg-teal-50 text-teal-800';
      case 'desestimada': return 'bg-slate-100 text-slate-600';
      default:            return 'bg-amber-50 text-amber-800';
    }
  }

  claseEstadoCuenta(estado?: string): string {
    switch (estado) {
      case 'suspendida':  return 'bg-rose-600 text-white';
      case 'restringida': return 'bg-amber-500 text-slate-950';
      default:            return 'bg-teal-700 text-white';
    }
  }
obtenerNota(id: string): string {
  return this.notaResolucion()[id] ?? '';
}
  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4000);
  }
}