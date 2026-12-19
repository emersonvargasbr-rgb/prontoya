import { Component, EventEmitter, Input, OnInit, Output, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { PersonaRed, RedService } from '../../core/services/red.service';
import { ROL_ETIQUETA, UI } from '../../core/utils/helpers';
import { IconComponent } from './icon.component';
import { AvatarComponent } from './avatar.component';
import { Aviso, ToastComponent } from './toast.component';

/** Ruta del perfil público. Si la tuya se llama distinto, cámbiala aquí. */
const RUTA_PERFIL = '/perfil-usuario';

type FiltroRed = 'todos' | 'oficina' | 'funcionario' | 'tienda' | 'vinculados';

/**
 * Red unificada de contactos y equipo de un panel:
 *  - una sola lista deduplicada con chips de filtro y un único estado vacío
 *  - soporta proyecciones (<ng-content />) para solicitudes de conexión pendientes
 */
@Component({
  selector: 'app-red-personas',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent, ToastComponent],
  template: `
    <app-toast [aviso]="aviso()" />

    <div class="space-y-4">

      <!-- Resumen -->
      <div class="grid grid-cols-2 gap-3">
        <div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <p class="text-xs text-slate-500">Vinculados</p>
          <p class="mt-1 text-2xl font-bold tracking-tight">{{ conexiones().length }}</p>
        </div>
        <div class="rounded-2xl border border-teal-200 bg-teal-50/60 p-4 shadow-sm">
          <p class="text-xs text-teal-800">{{ esEmpleador ? 'En tu equipo' : 'Para quién trabajas' }}</p>
          <p class="mt-1 text-2xl font-bold tracking-tight text-teal-900">{{ equipo().length }}</p>
        </div>
      </div>

      <ng-content />

      <!-- Chips de filtro + buscador -->
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap gap-1.5" role="tablist" aria-label="Filtrar red">
          <button
            *ngFor="let c of chipsVisibles()"
            type="button"
            (click)="filtro.set(c.id)"
            [class]="filtro() === c.id
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-stone-300 hover:bg-stone-50'"
            class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors">
            <span>{{ c.label }}</span>
            <span
              class="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
              [class]="filtro() === c.id ? 'bg-white/20 text-white' : 'bg-stone-100 text-slate-600'">
              {{ c.count }}
            </span>
          </button>
        </div>

        <div *ngIf="todasPersonas().length > 4" class="relative min-w-[210px] flex-1 sm:max-w-xs">
          <app-icon nombre="search" clase="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" placeholder="Buscar en tu red" aria-label="Buscar en tu red"
                 class="w-full rounded-xl border border-stone-300 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20">
        </div>
      </div>

      <div *ngIf="cargando()" class="space-y-3" aria-busy="true">
        <div class="h-20 animate-pulse rounded-2xl bg-stone-200/70"></div>
        <div class="h-20 animate-pulse rounded-2xl bg-stone-200/70"></div>
      </div>

      <p *ngIf="!cargando() && error()" role="alert" class="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
        <app-icon nombre="alert" clase="w-4 h-4 shrink-0" /> {{ error() }}
        <button type="button" (click)="cargar()" class="ml-auto font-semibold underline">Reintentar</button>
      </p>

      <ng-container *ngIf="!cargando() && !error()">
        <!-- Único estado vacío -->
        <div *ngIf="personasFiltradas().length === 0" class="rounded-2xl border border-dashed border-stone-300 bg-white p-7 text-center">
          <div class="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-stone-100 text-slate-500">
            <app-icon nombre="users" clase="w-5 h-5" />
          </div>
          <p class="text-sm font-semibold text-slate-800">{{ mensajeVacio() }}</p>
          <p class="mt-1 text-xs text-slate-500">Explora el directorio o anuncios para conectar con contrapartes verificadas.</p>
          <div class="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button *ngIf="filtro() !== 'todos' || busqueda()" type="button" (click)="filtro.set('todos'); busqueda.set('')" [ngClass]="ui.btnSecundario" class="!px-3 !py-1.5 !text-xs">
              Ver toda mi red
            </button>
            <a routerLink="/feed" [ngClass]="ui.btnPrimario" class="!px-3.5 !py-1.5 !text-xs">
              <app-icon nombre="search" clase="w-3.5 h-3.5" /> Explorar feed
            </a>
          </div>
        </div>

        <!-- Lista unificada -->
        <ul *ngIf="personasFiltradas().length" class="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
          <li *ngFor="let p of personasFiltradas()" class="flex flex-wrap items-center gap-3 px-4 py-3.5">
            <a [routerLink]="[rutaPerfil, p.id]" class="flex min-w-0 flex-1 items-center gap-3 focus-visible:outline-none" [attr.aria-label]="'Ver perfil de ' + p.nombre_completo">
              <app-avatar [nombre]="p.nombre_completo" [verificado]="p.verificado" [icono]="p.avatar_icono" [color]="p.avatar_color" [marco]="p.avatar_marco" />
              <span class="min-w-0">
                <span class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span class="truncate text-sm font-semibold hover:underline">{{ p.nombre_completo }}</span>
                  <span *ngIf="enEquipo(p.id)" class="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">{{ esEmpleador ? 'En tu equipo' : 'Tu empleador' }}</span>
                  <span *ngIf="esVinculado(p.id)" class="rounded-md bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">Vinculado</span>
                </span>
                <span class="block truncate text-xs text-slate-500">{{ roles[p.rol]?.txt }}<span *ngIf="p.zona_ubicacion"> · {{ p.zona_ubicacion }}</span></span>
              </span>
            </a>

            <span *ngIf="p.promedio_estrellas" class="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-amber-700">
              <app-icon nombre="star" [relleno]="true" clase="w-3.5 h-3.5" /> {{ p.promedio_estrellas }}
            </span>

            <button *ngIf="puedeSumar(p)" type="button" (click)="sumar(p)" [disabled]="procesando() === p.id" [ngClass]="ui.btnPrimario" class="!px-3 !py-1.5 !text-xs">
              <app-icon nombre="user-plus" clase="w-3.5 h-3.5" /> {{ procesando() === p.id ? 'Sumando...' : 'Sumar al equipo' }}
            </button>
          </li>
        </ul>
      </ng-container>
    </div>
  `,
})
export class RedPersonasComponent implements OnInit {
  readonly ui = UI;
  readonly roles = ROL_ETIQUETA;
  readonly rutaPerfil = RUTA_PERFIL;

  private perfilIdSig = signal('');
  private rolSig = signal('');
  @Input() set perfilId(v: string | null | undefined) { this.perfilIdSig.set(v ?? ''); }
  @Input() set rol(v: string | null | undefined) { this.rolSig.set(v ?? ''); }
  /** Avisa cuando se suma a alguien al equipo, para que el panel refresque sus contadores. */
  @Output() cambio = new EventEmitter<void>();

  cargando = signal(true);
  error = signal('');
  aviso = signal<Aviso | null>(null);
  busqueda = signal('');
  filtro = signal<FiltroRed>('todos');
  procesando = signal<string | null>(null);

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
      if (!mapa.has(p.id)) mapa.set(p.id, p);
    }
    return Array.from(mapa.values());
  });

  chipsVisibles = computed(() => {
    const lista = this.todasPersonas();
    const rol = this.rolSig();
    const vinc = this.vinculoIds();
    const base: { id: FiltroRed; label: string; count: number }[] = [
      { id: 'todos', label: 'Todos', count: lista.length },
      { id: 'oficina', label: 'Talleres y oficinas', count: lista.filter(p => p.rol === 'oficina').length },
      { id: 'funcionario', label: 'Operarios', count: lista.filter(p => p.rol === 'funcionario').length },
      { id: 'vinculados', label: 'Vinculados', count: lista.filter(p => vinc.has(p.id)).length },
    ];
    if (rol !== 'tienda') {
      base.splice(1, 0, { id: 'tienda', label: 'Tiendas', count: lista.filter(p => p.rol === 'tienda').length });
    }
    return base;
  });

  personasFiltradas = computed(() => {
    const q = this.busqueda().toLowerCase().trim();
    const f = this.filtro();
    const vinc = this.vinculoIds();
    return this.todasPersonas().filter(p => {
      if (f === 'vinculados' && !vinc.has(p.id)) return false;
      if ((f === 'oficina' || f === 'funcionario' || f === 'tienda') && p.rol !== f) return false;
      return !q || p.nombre_completo.toLowerCase().includes(q);
    });
  });

  mensajeVacio(): string {
    if (this.busqueda().trim()) return 'No encontramos personas con esa búsqueda.';
    switch (this.filtro()) {
      case 'oficina': return 'Aún no tienes talleres ni oficinas en tu red.';
      case 'funcionario': return 'Aún no tienes operarios en tu red.';
      case 'tienda': return 'Aún no tienes tiendas en tu red.';
      case 'vinculados': return 'Aún no tienes vínculos activos.';
      default: return 'Todavía no tienes contactos ni equipo en tu red.';
    }
  }

  constructor(private red: RedService) {}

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
      this.error.set('No se pudo cargar tu red.');
    } finally {
      this.cargando.set(false);
    }
  }

  /** Sólo tiendas y talleres suman operarios, y sólo a quien todavía no está en su equipo. */
  puedeSumar(p: PersonaRed): boolean {
    return this.esEmpleador && p.rol === 'funcionario' && !this.enEquipo(p.id);
  }

  async sumar(p: PersonaRed) {
    if (this.procesando()) return;
    if (!confirm(`Sumar a ${p.nombre_completo} a tu equipo?`)) return;
    this.procesando.set(p.id);
    try {
      await this.red.sumarAlEquipo(this.perfilIdSig(), p.id);
      this.notificar(`${p.nombre_completo} ya forma parte de tu equipo.`);
      await this.cargar();
      this.cambio.emit();
    } catch (e: any) {
      // el servidor rechaza con un mensaje claro si el plan no permite más operarios
      this.notificar(e?.message ?? 'No se pudo sumar al equipo.', 'error');
    } finally {
      this.procesando.set(null);
    }
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}
