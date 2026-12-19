import { Component, EventEmitter, Input, OnInit, Output, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { PersonaRed, RedService } from '../../core/services/red.service';
import { NotificacionesService } from '../../core/services/notificaciones.service';
import { ROL_ETIQUETA, UI, abrirWhatsApp } from '../../core/utils/helpers';
import { IconComponent } from './icon.component';
import { AvatarComponent } from './avatar.component';
import { Aviso, ToastComponent } from './toast.component';

/** Ruta del perfil público. */
const RUTA_PERFIL = '/perfil-usuario';

type FiltroRed = 'todos' | 'equipo' | 'oficina' | 'funcionario' | 'tienda' | 'vinculados';

/**
 * Vista unificada de Equipo y Contactos laborales del Panel:
 *  - Encabezado compacto con contadores reales en una línea y una sola fila de acciones principales
 *  - Chips en una sola fila deslizable (`overflow-x-auto`)
 *  - Lista única deduplicada (`empleados` activos + `vinculos` aceptados) sin tarjetas repetidas
 *  - Único estado vacío compacto sin repetir botones del encabezado
 */
@Component({
  selector: 'app-red-personas',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent, ToastComponent],
  template: `
    <app-toast [aviso]="aviso()" />

    <div class="space-y-3.5 max-sm:space-y-2.5">

      <!-- Encabezado compacto: contadores en una línea + una sola fila de acciones principales -->
      <div class="space-y-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-3 sm:space-y-0 sm:p-4">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm">
            <span class="inline-flex items-center gap-1.5 font-semibold text-teal-900">
              <span class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-teal-100 px-1.5 text-[11px] font-extrabold text-teal-800">{{ equipo().length }}</span>
              <span>{{ esEmpleador ? 'En tu equipo' : 'Empleadores' }}</span>
            </span>
            <span class="text-stone-300" aria-hidden="true">·</span>
            <span class="inline-flex items-center gap-1.5 font-semibold text-slate-700">
              <span class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-stone-100 px-1.5 text-[11px] font-extrabold text-slate-800">{{ conexiones().length }}</span>
              <span>Vinculados</span>
            </span>
          </div>
        </div>

        <div class="flex items-center gap-2 sm:shrink-0">
          <ng-container *ngIf="esEmpleador; else ctaOperario">
            <a routerLink="/crear-publicacion" [ngClass]="ui.btnOscuro" class="h-9 flex-1 justify-center !px-3 !py-1.5 !text-xs sm:flex-initial">
              <app-icon nombre="plus" clase="w-3.5 h-3.5 shrink-0" />
              <span class="truncate">Publicar vacante</span>
            </a>
            <a routerLink="/feed" [ngClass]="ui.btnSecundario" class="h-9 flex-1 justify-center !px-3 !py-1.5 !text-xs sm:flex-initial">
              <app-icon nombre="briefcase" clase="w-3.5 h-3.5 shrink-0" />
              <span class="truncate">Ofertar</span>
            </a>
          </ng-container>
          <ng-template #ctaOperario>
            <a routerLink="/crear-publicacion" [ngClass]="ui.btnOscuro" class="h-9 flex-1 justify-center !px-3 !py-1.5 !text-xs sm:flex-initial">
              <app-icon nombre="plus" clase="w-3.5 h-3.5 shrink-0" />
              <span class="truncate">Disponibilidad</span>
            </a>
            <a routerLink="/feed" [ngClass]="ui.btnSecundario" class="h-9 flex-1 justify-center !px-3 !py-1.5 !text-xs sm:flex-initial">
              <app-icon nombre="search" clase="w-3.5 h-3.5 shrink-0" />
              <span class="truncate">Buscar empleos</span>
            </a>
          </ng-template>
        </div>
      </div>

      <!-- Chips en una sola fila deslizable + buscador compacto -->
      <div class="space-y-2 sm:flex sm:items-center sm:justify-between sm:gap-2.5 sm:space-y-0">
        <div
          class="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="tablist"
          aria-label="Filtrar equipo y contactos"
        >
          <button
            *ngFor="let c of chipsVisibles()"
            type="button"
            (click)="filtro.set(c.id)"
            [class]="filtro() === c.id
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-stone-300 hover:bg-stone-50'"
            class="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors"
          >
            <span>{{ c.label }}</span>
            <span
              class="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
              [class]="filtro() === c.id ? 'bg-white/20 text-white' : 'bg-stone-100 text-slate-600'"
            >
              {{ c.count }}
            </span>
          </button>
        </div>

        <div *ngIf="todasPersonas().length > 4" class="relative min-w-0 sm:w-60 sm:shrink-0">
          <app-icon nombre="search" clase="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            [ngModel]="busqueda()"
            (ngModelChange)="busqueda.set($event)"
            placeholder="Buscar persona"
            aria-label="Buscar en equipo y contactos"
            class="w-full rounded-xl border border-stone-300 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
          />
        </div>
      </div>

      <div *ngIf="cargando()" class="space-y-2.5" aria-busy="true">
        <div class="h-20 animate-pulse rounded-2xl bg-stone-200/70"></div>
        <div class="h-20 animate-pulse rounded-2xl bg-stone-200/70"></div>
      </div>

      <p *ngIf="!cargando() && error()" role="alert" class="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
        <app-icon nombre="alert" clase="w-4 h-4 shrink-0" /> {{ error() }}
        <button type="button" (click)="cargar()" class="ml-auto font-semibold underline">Reintentar</button>
      </p>

      <ng-container *ngIf="!cargando() && !error()">
        <!-- Único estado vacío compacto (sin repetir + Publicar vacante del encabezado) -->
        <div *ngIf="personasFiltradas().length === 0" class="rounded-2xl border border-dashed border-stone-300 bg-white px-4 py-6 text-center">
          <div class="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-stone-100 text-slate-500">
            <app-icon nombre="users" clase="w-4 h-4" />
          </div>
          <p class="text-sm font-semibold text-slate-800">{{ mensajeVacio() }}</p>
          <p class="mt-0.5 text-xs text-slate-500">
            {{ filtro() === 'todos' && !busqueda()
              ? 'Tus operarios activos y contactos vinculados aparecerán aquí en una sola lista.'
              : 'Prueba otro filtro para ver el resto de tus contactos.' }}
          </p>
          <button
            *ngIf="filtro() !== 'todos' || busqueda()"
            type="button"
            (click)="filtro.set('todos'); busqueda.set('')"
            [ngClass]="ui.btnSecundario"
            class="mt-3 !px-3 !py-1.5 !text-xs"
          >
            Ver todos
          </button>
        </div>

        <!-- Lista única deduplicada -->
        <ul *ngIf="personasFiltradas().length" class="divide-y divide-stone-100 overflow-visible rounded-2xl border border-stone-200 bg-white shadow-sm">
          <li *ngFor="let p of personasFiltradas()" class="space-y-2.5 px-3.5 py-3 sm:flex sm:items-center sm:justify-between sm:gap-3 sm:space-y-0 sm:px-4 sm:py-3.5">
            <a [routerLink]="[rutaPerfil, p.id]" class="flex min-w-0 flex-1 items-center gap-3 focus-visible:outline-none" [attr.aria-label]="'Ver perfil de ' + p.nombre_completo">
              <app-avatar [nombre]="p.nombre_completo" [verificado]="p.verificado" [icono]="p.avatar_icono" [svgId]="p.avatar_svg_id" [color]="p.avatar_color" [marco]="p.avatar_marco" />
              <span class="min-w-0 flex-1">
                <span class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span class="truncate text-sm font-bold text-slate-900 hover:underline">{{ p.nombre_completo }}</span>
                  <span *ngIf="enEquipo(p.id)" class="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">{{ esEmpleador ? 'En tu equipo' : 'Tu empleador' }}</span>
                  <span *ngIf="esVinculado(p.id)" class="rounded-md bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">Vinculado</span>
                </span>
                <span class="block truncate text-xs text-slate-500">
                  {{ roles[p.rol]?.txt }}<span *ngIf="p.zona_ubicacion"> · {{ p.zona_ubicacion }}</span>
                </span>
              </span>
              <span *ngIf="p.promedio_estrellas" class="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-amber-700">
                <app-icon nombre="star" [relleno]="true" clase="w-3.5 h-3.5" /> {{ p.promedio_estrellas }}
              </span>
            </a>

            <div class="relative flex items-center gap-2 sm:shrink-0">
              <a
                [routerLink]="[rutaPerfil, p.id]"
                class="flex h-8 min-w-0 flex-1 items-center justify-center rounded-xl border border-stone-200 px-3 text-xs font-semibold text-slate-700 hover:bg-stone-50 sm:flex-initial"
              >
                Ver perfil
              </a>

              <button
                *ngIf="esEmpleador && enEquipo(p.id) && p.telefono"
                type="button"
                (click)="contactarWhatsapp(p)"
                class="flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 sm:flex-initial"
              >
                <app-icon nombre="chat" clase="w-3.5 h-3.5 shrink-0" />
                <span>WhatsApp</span>
              </button>

              <button
                *ngIf="puedeSumar(p)"
                type="button"
                (click)="sumar(p)"
                [disabled]="procesando() === p.id"
                [ngClass]="ui.btnPrimario"
                class="!h-8 flex-1 justify-center !px-3 !py-1 !text-xs sm:flex-initial"
              >
                <app-icon nombre="user-plus" clase="w-3.5 h-3.5 shrink-0" />
                <span>{{ procesando() === p.id ? 'Sumando...' : 'Sumar al equipo' }}</span>
              </button>

              <ng-container *ngIf="esEmpleador && enEquipo(p.id)">
                <button
                  type="button"
                  (click)="menuId.set(menuId() === p.id ? null : p.id)"
                  [attr.aria-expanded]="menuId() === p.id"
                  aria-label="Más acciones del operario"
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-slate-700 hover:bg-stone-100"
                >
                  <app-icon nombre="dots" clase="w-4 h-4" />
                </button>
                <div
                  *ngIf="menuId() === p.id"
                  class="absolute bottom-9 right-0 z-20 w-44 rounded-2xl border border-stone-200 bg-white p-1.5 shadow-xl"
                >
                  <button
                    type="button"
                    (click)="quitar(p)"
                    [disabled]="procesando() === p.id"
                    class="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-rose-700 hover:bg-rose-50"
                  >
                    <app-icon nombre="user-minus" clase="w-3.5 h-3.5 shrink-0" />
                    <span>Quitar del equipo</span>
                  </button>
                </div>
              </ng-container>
            </div>
          </li>
        </ul>
      </ng-container>

      <ng-content />
    </div>
  `,
})
export class RedPersonasComponent implements OnInit {
  readonly ui = UI;
  readonly roles = ROL_ETIQUETA;
  readonly rutaPerfil = RUTA_PERFIL;

  private perfilIdSig = signal('');
  private rolSig = signal('');
  private nombreEmisorSig = signal('');
  @Input() set perfilId(v: string | null | undefined) { this.perfilIdSig.set(v ?? ''); }
  @Input() set rol(v: string | null | undefined) { this.rolSig.set(v ?? ''); }
  @Input() set nombreEmisor(v: string | null | undefined) { this.nombreEmisorSig.set(v ?? ''); }
  /** Avisa cuando cambia el equipo para que el panel refresque contadores y selects. */
  @Output() cambio = new EventEmitter<void>();

  cargando = signal(true);
  error = signal('');
  aviso = signal<Aviso | null>(null);
  busqueda = signal('');
  filtro = signal<FiltroRed>('todos');
  procesando = signal<string | null>(null);
  menuId = signal<string | null>(null);

  conexiones = signal<PersonaRed[]>([]);
  equipo = signal<PersonaRed[]>([]);

  get esEmpleador(): boolean { return this.rolSig() !== 'funcionario'; }

  private equipoIds = computed(() => new Set(this.equipo().map(p => p.id)));
  private vinculoIds = computed(() => new Set(this.conexiones().map(p => p.id)));
  enEquipo(id: string): boolean { return this.equipoIds().has(id); }
  esVinculado(id: string): boolean { return this.vinculoIds().has(id); }

  todasPersonas = computed<PersonaRed[]>(() => {
    const mapa = new Map<string, PersonaRed>();
    for (const p of this.equipo()) mapa.set(p.id, p);
    for (const p of this.conexiones()) {
      const previo = mapa.get(p.id);
      if (!previo) mapa.set(p.id, p);
    }
    return Array.from(mapa.values());
  });

  chipsVisibles = computed(() => {
    const lista = this.todasPersonas();
    const rol = this.rolSig();
    const vinc = this.vinculoIds();
    const eq = this.equipoIds();
    const base: { id: FiltroRed; label: string; count: number }[] = [
      { id: 'todos', label: 'Todos', count: lista.length },
      { id: 'equipo', label: this.esEmpleador ? 'Mi equipo' : 'Empleadores', count: lista.filter(p => eq.has(p.id)).length },
      { id: 'oficina', label: 'Talleres y oficinas', count: lista.filter(p => p.rol === 'oficina').length },
      { id: 'funcionario', label: 'Operarios', count: lista.filter(p => p.rol === 'funcionario').length },
      { id: 'vinculados', label: 'Vinculados', count: lista.filter(p => vinc.has(p.id)).length },
    ];
    if (rol !== 'tienda') {
      base.splice(2, 0, { id: 'tienda', label: 'Tiendas', count: lista.filter(p => p.rol === 'tienda').length });
    }
    return base;
  });

  personasFiltradas = computed(() => {
    const q = this.busqueda().toLowerCase().trim();
    const f = this.filtro();
    const vinc = this.vinculoIds();
    const eq = this.equipoIds();
    return this.todasPersonas().filter(p => {
      if (f === 'equipo' && !eq.has(p.id)) return false;
      if (f === 'vinculados' && !vinc.has(p.id)) return false;
      if ((f === 'oficina' || f === 'funcionario' || f === 'tienda') && p.rol !== f) return false;
      return !q || p.nombre_completo.toLowerCase().includes(q);
    });
  });

  mensajeVacio(): string {
    if (this.busqueda().trim()) return 'No encontramos personas con esa búsqueda.';
    switch (this.filtro()) {
      case 'equipo': return this.esEmpleador ? 'Tu equipo todavía está vacío.' : 'Aún no tienes empleadores activos.';
      case 'oficina': return 'Aún no tienes talleres ni oficinas.';
      case 'funcionario': return 'Aún no tienes operarios en tu lista.';
      case 'tienda': return 'Aún no tienes tiendas vinculadas.';
      case 'vinculados': return 'Aún no tienes vínculos activos.';
      default: return 'Todavía no tienes contactos ni equipo.';
    }
  }

  constructor(private red: RedService, private notifs: NotificacionesService) {}

  async ngOnInit() { await this.cargar(); }

  async cargar() {
    const id = this.perfilIdSig();
    if (!id) { this.cargando.set(false); return; }
    this.cargando.set(true);
    this.error.set('');
    try {
      const [con, eq] = await Promise.all([this.red.conexiones(id), this.red.equipo(id, this.rolSig())]);
      this.conexiones.set(con);
      this.equipo.set(eq);
    } catch (e) {
      console.error(e);
      this.error.set('No se pudo cargar tu equipo y contactos.');
    } finally {
      this.cargando.set(false);
    }
  }

  puedeSumar(p: PersonaRed): boolean {
    return this.esEmpleador && p.rol === 'funcionario' && !this.enEquipo(p.id);
  }

  async sumar(p: PersonaRed) {
    if (this.procesando()) return;
    if (!confirm(`¿Sumar a ${p.nombre_completo} a tu equipo?`)) return;
    this.procesando.set(p.id);
    try {
      await this.red.sumarAlEquipo(this.perfilIdSig(), p.id);
      this.notificar(`${p.nombre_completo} ya forma parte de tu equipo.`);
      await this.cargar();
      this.cambio.emit();
    } catch (e: any) {
      this.notificar(e?.message ?? 'No se pudo sumar al equipo.', 'error');
    } finally {
      this.procesando.set(null);
    }
  }

  async quitar(p: PersonaRed) {
    if (this.procesando()) return;
    if (!confirm(`¿Quitar a ${p.nombre_completo} de tu equipo activo?`)) return;
    this.menuId.set(null);
    this.procesando.set(p.id);
    try {
      await this.red.quitarDelEquipo(this.perfilIdSig(), p.id);
      this.notificar(`${p.nombre_completo} fue retirado de tu equipo.`);
      void this.notifs.emitir({
        receptorId: p.id,
        ambito: 'trabajo',
        seccion: 'contactos',
        entidadTipo: 'empleado',
        entidadId: p.id,
        resumen: `Tu vínculo laboral con ${this.nombreEmisorSig() || 'tu empleador'} pasó a inactivo.`,
      });
      await this.cargar();
      this.cambio.emit();
    } catch (e: any) {
      this.notificar(e?.message ?? 'No se pudo retirar del equipo.', 'error');
    } finally {
      this.procesando.set(null);
    }
  }

  contactarWhatsapp(p: PersonaRed) {
    if (!abrirWhatsApp(p.telefono, p.nombre_completo, 'trabajo en equipo')) {
      this.notificar('Este operario no tiene teléfono visible en este momento.', 'error');
    }
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}
