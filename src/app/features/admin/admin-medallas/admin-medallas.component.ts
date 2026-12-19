import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../../core/services/supabase.service';
import { CatalogoService } from '../../../core/services/catalogo.service';
import { UI, mensajeAmigable } from '../../../core/utils/helpers';
import { CATEGORIAS, Categoria, LOGROS, METRICAS, Rol, metricaPorId } from '../../../core/utils/gamificacion';
import { ICONOS_DISPONIBLES, IconComponent } from '../../../shared/components/icon.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';

interface FilaMedalla {
  id: string;
  nombre: string;
  descripcion: string;
  icono: string;
  categoria: Categoria;
  roles: Rol[];
  xp: number;
  metrica: string;
  meta: number;
  decimal: boolean;
  activo: boolean;
  orden: number;
  esDefecto: boolean;
  nuevo: boolean;
}

const ID_VALIDO = /^[a-z][a-z0-9_]{1,40}$/;
const ROLES: { id: Rol; txt: string }[] = [
  { id: 'tienda', txt: 'Tiendas' }, { id: 'oficina', txt: 'Oficinas' }, { id: 'funcionario', txt: 'Funcionarios' },
];

/**
 * Admin de medallas. Cada una elige una MÉTRICA de la lista cerrada (METRICAS) y una meta:
 * medallas nuevas sobre métricas existentes no necesitan deploy. Una métrica nueva sí requiere código.
 */
@Component({
  selector: 'app-admin-medallas',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent, ToastComponent],
  templateUrl: './admin-medallas.component.html',
})
export class AdminMedallasComponent implements OnInit {
  readonly ui = UI;
  readonly categorias = CATEGORIAS;
  readonly metricas = METRICAS;
  readonly roles = ROLES;
  /** Íconos que se pueden usar en una medalla (sin las ilustraciones de avatar). */
  readonly iconos = Object.keys(ICONOS_DISPONIBLES).filter(k => !k.startsWith('avatar-'));

  guardando = signal(false);
  cargando = signal(true);
  aviso = signal<Aviso | null>(null);
  editando = signal<FilaMedalla | null>(null);

  /** Valores por defecto del código mezclados con la tabla `logros` (la tabla manda). */
  filas = computed<FilaMedalla[]>(() => {
    const deTabla = new Map<string, any>(this.catalogo.filasLogros().map(f => [f.id, f]));
    const out: FilaMedalla[] = [];
    LOGROS.forEach((d, i) => {
      const f = deTabla.get(d.id);
      out.push(f ? this.desdeFila(f, true) : {
        id: d.id, nombre: d.nombre, descripcion: d.descripcion, icono: d.icono, categoria: d.categoria,
        roles: [...d.roles], xp: d.xp, metrica: d.metrica ?? '', meta: d.meta, decimal: !!d.decimal,
        activo: true, orden: i + 1, esDefecto: true, nuevo: false,
      });
      deTabla.delete(d.id);
    });
    [...deTabla.values()].forEach(f => out.push(this.desdeFila(f, false)));
    return out.sort((a, b) => a.orden - b.orden);
  });

  grupos = computed(() =>
    this.categorias
      .map(c => ({ ...c, items: this.filas().filter(f => f.categoria === c.id) }))
      .filter(c => c.items.length > 0));

  constructor(private supabaseService: SupabaseService, readonly catalogo: CatalogoService) {}

  private get db() { return this.supabaseService.supabase; }

  async ngOnInit() {
    this.cargando.set(true);
    try {
      await this.catalogo.cargar(true, true);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar las medallas desde Supabase.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  private desdeFila(f: any, esDefecto: boolean): FilaMedalla {
    return {
      id: f.id, nombre: f.nombre, descripcion: f.descripcion ?? '', icono: f.icono || 'star', categoria: f.categoria,
      roles: (f.roles ?? []) as Rol[], xp: Number(f.xp) || 0, metrica: f.metrica, meta: Number(f.meta) || 1,
      decimal: !!f.decimal, activo: f.activo !== false, orden: Number(f.orden) || 0, esDefecto, nuevo: false,
    };
  }

  nueva() {
    const orden = Math.max(0, ...this.filas().map(f => f.orden)) + 1;
    this.editando.set({
      id: '', nombre: '', descripcion: '', icono: 'star', categoria: 'produccion',
      roles: ['tienda', 'oficina', 'funcionario'], xp: 100, metrica: METRICAS[0].id, meta: 1, decimal: false,
      activo: true, orden, esDefecto: false, nuevo: true,
    });
  }

  editar(f: FilaMedalla) { this.editando.set({ ...f, roles: [...f.roles] }); }
  cerrar() { this.editando.set(null); }

  tieneRol(f: FilaMedalla, r: Rol) { return f.roles.includes(r); }
  alternarRol(f: FilaMedalla, r: Rol) {
    f.roles = f.roles.includes(r) ? f.roles.filter(x => x !== r) : [...f.roles, r];
  }

  ayudaMetrica(f: FilaMedalla): string { return metricaPorId(f.metrica)?.ayuda ?? ''; }
  esDecimalMetrica(f: FilaMedalla): boolean { return !!metricaPorId(f.metrica)?.decimal; }

  alCambiarMetrica(f: FilaMedalla) {
    f.decimal = this.esDecimalMetrica(f);
    if (f.metrica === 'documento_verificado') {
      f.meta = 1;
    } else if (f.metrica === 'promedio_con_resenas') {
      f.meta = Math.min(5, Math.max(0.1, Number(f.meta) || 4.5));
    } else if (f.metrica === 'completitud_perfil') {
      f.meta = Math.min(100, Math.max(1, Math.round(Number(f.meta) || 80)));
    } else {
      f.meta = Math.max(1, Math.round(Number(f.meta) || 1));
    }
  }

  async guardar() {
    const f = this.editando();
    if (!f || this.guardando()) return;
    const id = f.id.trim();
    if (f.nuevo && !ID_VALIDO.test(id)) return this.notificar('El código sólo admite minúsculas, números y guion bajo (ej: diez_cortes).', 'error');
    if (f.nuevo && this.filas().some(x => x.id === id)) return this.notificar('Ya existe una medalla con ese código.', 'error');
    if (!f.nombre.trim()) return this.notificar('Ponle un nombre.', 'error');
    if (!metricaPorId(f.metrica)) return this.notificar('Elige qué mide la medalla.', 'error');
    if (!['confianza', 'produccion', 'comunidad', 'perfil'].includes(f.categoria)) return this.notificar('Categoría inválida.', 'error');
    if (!(Number(f.meta) > 0)) return this.notificar('La meta debe ser mayor que 0.', 'error');
    if (f.metrica === 'promedio_con_resenas' && Number(f.meta) > 5) return this.notificar('La meta de estrellas no puede superar 5.0.', 'error');
    if (f.metrica === 'completitud_perfil' && Number(f.meta) > 100) return this.notificar('El porcentaje de perfil completo no puede superar 100.', 'error');
    if (f.roles.length === 0) return this.notificar('Elige al menos un tipo de cuenta.', 'error');

    this.guardando.set(true);
    try {
      const esDecimal = this.esDecimalMetrica(f);
      const fila = {
        id, nombre: f.nombre.trim(), descripcion: f.descripcion.trim(), icono: f.icono, categoria: f.categoria,
        roles: f.roles, xp: Math.max(0, Math.floor(Number(f.xp) || 0)), metrica: f.metrica,
        meta: esDecimal ? Number(f.meta) : Math.max(1, Math.floor(Number(f.meta))),
        decimal: esDecimal, activo: f.activo, orden: Math.floor(Number(f.orden) || 0),
      };
      const { data, error } = await this.db
        .from('logros')
        .upsert(fila, { onConflict: 'id' })
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('No se pudo confirmar la escritura en public.logros.');
      await this.catalogo.cargar(true, true);
      this.notificar('Medalla guardada en Supabase. Ya cuenta para todos los perfiles.');
      this.cerrar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar la medalla.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  /** Quita la medalla del juego sin borrar el historial: nadie la verá ni sumará su XP. */
  async alternar(f: FilaMedalla) {
    try {
      const enTabla = this.catalogo.filasLogros().some(x => x.id === f.id);
      if (enTabla) {
        const { data, error } = await this.db
          .from('logros')
          .update({ activo: !f.activo })
          .eq('id', f.id)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('No se pudo confirmar el cambio de estado en logros.');
      } else {
        const fila = {
          id: f.id, nombre: f.nombre, descripcion: f.descripcion, icono: f.icono, categoria: f.categoria,
          roles: f.roles, xp: f.xp, metrica: f.metrica, meta: f.meta, decimal: f.decimal, activo: !f.activo, orden: f.orden,
        };
        const { data, error } = await this.db
          .from('logros')
          .upsert(fila, { onConflict: 'id' })
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('No se pudo confirmar el registro en logros.');
      }
      await this.catalogo.cargar(true, true);
      this.notificar(f.activo ? 'Medalla desactivada.' : 'Medalla activada.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo cambiar el estado.'), 'error');
    }
  }

  async eliminar(f: FilaMedalla) {
    if (f.esDefecto) return;
    if (!confirm(`Eliminar la medalla "${f.nombre}"? Los niveles de quienes la tenían pueden bajar. Si dudas, desactívala.`)) return;
    try {
      const { data, error } = await this.db
        .from('logros')
        .delete()
        .eq('id', f.id)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('No se encontró la medalla o RLS impidió eliminarla.');
      await this.catalogo.cargar(true, true);
      this.notificar('Medalla eliminada.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar.'), 'error');
    }
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4000);
  }
}
