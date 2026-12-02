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

/** Con quién se conecta cada tipo de cuenta, y cómo se llama cada grupo. */
const GRUPOS_POR_ROL: Record<string, { rol: string; titulo: string; vacio: string }[]> = {
  tienda: [
    { rol: 'oficina',     titulo: 'Talleres y oficinas', vacio: 'Conéctate con talleres para producir tus lotes.' },
    { rol: 'funcionario', titulo: 'Operarios',           vacio: 'Conéctate con operarios para sumarlos a tu equipo.' },
  ],
  oficina: [
    { rol: 'tienda',      titulo: 'Tiendas',  vacio: 'Conéctate con tiendas para recibir lotes.' },
    { rol: 'funcionario', titulo: 'Personal', vacio: 'Conéctate con operarios para sumarlos a tu taller.' },
  ],
  funcionario: [
    { rol: 'tienda',  titulo: 'Tiendas',             vacio: 'Conéctate con tiendas que busquen operarios.' },
    { rol: 'oficina', titulo: 'Talleres y oficinas', vacio: 'Conéctate con talleres donde quieras trabajar.' },
  ],
};

interface Grupo { id: string; titulo: string; vacio: string; personas: PersonaRed[]; equipo: boolean; }

/**
 * Red de contactos de un panel:
 *  - tienda y taller: su equipo contratado + las conexiones que corresponden (talleres/tiendas y operarios)
 *  - operario: los talleres y tiendas para los que trabaja + sus conexiones
 *
 *   <app-red-personas [perfilId]="usuarioId" [rol]="'tienda'" (cambio)="cargar()" />
 */
@Component({
  selector: 'app-red-personas',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent, ToastComponent],
  template: `
    <app-toast [aviso]="aviso()" />

    <div class="space-y-5">

      <!-- Resumen -->
      <div class="grid grid-cols-2 gap-3">
        <div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <p class="text-xs text-slate-500">Conexiones</p>
          <p class="mt-1 text-2xl font-bold tracking-tight">{{ conexiones().length }}</p>
        </div>
        <div class="rounded-2xl border border-teal-200 bg-teal-50/60 p-4 shadow-sm">
          <p class="text-xs text-teal-800">{{ esEmpleador ? 'En tu equipo' : 'Para quién trabajas' }}</p>
          <p class="mt-1 text-2xl font-bold tracking-tight text-teal-900">{{ equipo().length }}</p>
        </div>
      </div>

      <div *ngIf="totalPersonas() > 6" class="relative">
        <app-icon nombre="search" clase="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" placeholder="Buscar en tu red" aria-label="Buscar en tu red"
               class="w-full rounded-xl border border-stone-300 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20">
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
        <section *ngFor="let g of gruposVisibles()" [attr.aria-label]="g.titulo">
          <div class="mb-2.5 flex items-baseline justify-between">
            <h2 class="flex items-center gap-2 text-sm font-bold">
              <app-icon [nombre]="g.equipo ? 'users' : 'user-plus'" clase="w-4 h-4 text-teal-700" /> {{ g.titulo }}
            </h2>
            <span class="text-xs text-slate-500">{{ g.personas.length }}</span>
          </div>

          <div *ngIf="g.personas.length === 0" class="rounded-2xl border border-dashed border-stone-300 bg-white p-5 text-center">
            <p class="text-sm text-slate-500">{{ g.vacio }}</p>
            <a routerLink="/feed" class="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"><app-icon nombre="search" clase="w-3.5 h-3.5" /> Explorar el feed</a>
          </div>

          <ul *ngIf="g.personas.length" class="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
            <li *ngFor="let p of g.personas" class="flex flex-wrap items-center gap-3 px-4 py-3.5">
              <a [routerLink]="[rutaPerfil, p.id]" class="flex min-w-0 flex-1 items-center gap-3 focus-visible:outline-none" [attr.aria-label]="'Ver perfil de ' + p.nombre_completo">
                <app-avatar [nombre]="p.nombre_completo" [verificado]="p.verificado" [icono]="p.avatar_icono" [color]="p.avatar_color" [marco]="p.avatar_marco" />
                <span class="min-w-0">
                  <span class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span class="truncate text-sm font-semibold hover:underline">{{ p.nombre_completo }}</span>
                    <span *ngIf="enEquipo(p.id)" class="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">{{ esEmpleador ? 'En tu equipo' : 'Tu empleador' }}</span>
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
        </section>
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
  procesando = signal<string | null>(null);

  conexiones = signal<PersonaRed[]>([]);
  equipo = signal<PersonaRed[]>([]);

  get esEmpleador(): boolean { return this.rolSig() !== 'funcionario'; }

  private equipoIds = computed(() => new Set(this.equipo().map(p => p.id)));
  enEquipo(id: string): boolean { return this.equipoIds().has(id); }

  totalPersonas = computed(() => this.conexiones().length + this.equipo().length);

  private coincide(p: PersonaRed, q: string) { return !q || p.nombre_completo.toLowerCase().includes(q); }

  private grupos = computed<Grupo[]>(() => {
    const rol = this.rolSig();
    const ids = this.equipoIds();
    const empleador = rol !== 'funcionario';
    const lista: Grupo[] = [{
      id: 'equipo',
      titulo: empleador ? 'Tu equipo contratado' : 'Tus empleadores',
      vacio: empleador ? 'Todavía no tienes operarios. Publica una vacante o suma a tus conexiones.' : 'Todavía no trabajas para ningún taller o tienda.',
      personas: this.equipo(),
      equipo: true,
    }];
    for (const g of GRUPOS_POR_ROL[rol] ?? []) {
      lista.push({
        id: g.rol, titulo: g.titulo + ' conectados', vacio: g.vacio, equipo: false,
        // quien ya está en el equipo se muestra arriba, no se repite
        personas: this.conexiones().filter(p => p.rol === g.rol && !ids.has(p.id)),
      });
    }
    return lista;
  });

  gruposVisibles = computed(() => {
    const q = this.busqueda().toLowerCase().trim();
    return this.grupos().map(g => ({ ...g, personas: g.personas.filter(p => this.coincide(p, q)) }))
      .filter(g => !q || g.personas.length > 0);
  });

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
