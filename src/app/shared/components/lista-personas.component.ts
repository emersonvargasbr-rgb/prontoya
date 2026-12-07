import { Component, EventEmitter, HostListener, Input, Output, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { PersonaRed, RedService, TipoLista } from '../../core/services/red.service';
import { ROL_ETIQUETA, UI } from '../../core/utils/helpers';
import { IconComponent } from './icon.component';
import { AvatarComponent } from './avatar.component';

/** Ruta del perfil público. Si la tuya se llama distinto, cámbiala aquí. */
const RUTA_PERFIL = '/perfil-usuario';

const TITULOS: Record<TipoLista, string> = {
  seguidores: 'Seguidores',
  siguiendo: 'Siguiendo',
  conexiones: 'Conexiones',
  amigos: 'Amigos',
};

const VACIOS: Record<TipoLista, string> = {
  seguidores: 'Todavía nadie te sigue.',
  siguiendo: 'Aún no sigues a nadie.',
  conexiones: 'Todavía no tienes conexiones.',
  amigos: 'Todavía no tienes amigos.',
};

/**
 * Hoja con la lista de personas. Pulsar una persona abre su perfil.
 *
 *   <app-lista-personas [perfilId]="usuarioId" [tipo]="listaTipo()" (cerrar)="listaTipo.set(null)" />
 *
 * Con `tipo` en null está cerrada; al ponerle 'seguidores' | 'siguiendo' | 'conexiones' se abre y carga sola.
 */
@Component({
  selector: 'app-lista-personas',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent],
  template: `
    <div *ngIf="tipoActual() as t" class="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="titulo-lista-personas">
      <button type="button" class="absolute inset-0 bg-slate-900/50" (click)="cerrar.emit()" aria-label="Cerrar la lista" tabindex="-1"></button>

      <div class="relative flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl">

        <header class="flex items-center justify-between gap-3 border-b border-stone-200 px-5 py-4">
          <div>
            <h2 id="titulo-lista-personas" class="text-base font-bold">{{ titulos[t] }}</h2>
            <p *ngIf="!cargando()" class="text-xs text-slate-500">{{ personas().length }} {{ personas().length === 1 ? 'persona' : 'personas' }}</p>
          </div>
          <button type="button" (click)="cerrar.emit()" aria-label="Cerrar" class="rounded-lg p-2 text-slate-500 hover:bg-stone-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600">
            <app-icon nombre="x" clase="w-5 h-5" />
          </button>
        </header>

        <div *ngIf="personas().length > 6" class="border-b border-stone-100 px-5 py-3">
          <div class="relative">
            <app-icon nombre="search" clase="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" placeholder="Buscar por nombre" aria-label="Buscar por nombre"
                   class="w-full rounded-lg border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20">
          </div>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">

          <div *ngIf="cargando()" class="space-y-3 p-5" aria-busy="true">
            <div *ngFor="let n of [1,2,3,4]" class="flex items-center gap-3"><div class="h-10 w-10 animate-pulse rounded-full bg-stone-200"></div><div class="h-4 flex-1 animate-pulse rounded bg-stone-200"></div></div>
          </div>

          <div *ngIf="!cargando() && error()" class="p-8 text-center">
            <app-icon nombre="alert" clase="mx-auto h-8 w-8 text-rose-400" />
            <p class="mt-3 text-sm font-semibold">{{ error() }}</p>
            <button type="button" (click)="cargar()" [ngClass]="ui.btnOscuro" class="mt-4">Reintentar</button>
          </div>

          <div *ngIf="!cargando() && !error() && personas().length === 0" class="p-10 text-center">
            <app-icon nombre="users" clase="mx-auto h-8 w-8 text-stone-300" />
            <p class="mt-3 text-sm text-slate-500">{{ vacios[t] }}</p>
          </div>

          <p *ngIf="!cargando() && personas().length > 0 && filtradas().length === 0" class="p-8 text-center text-sm text-slate-500">Ninguna coincidencia.</p>

          <ul *ngIf="!cargando() && filtradas().length > 0" class="divide-y divide-stone-100">
            <li *ngFor="let p of filtradas()">
              <a [routerLink]="[rutaPerfil, p.id]" (click)="cerrar.emit()"
                 class="flex items-center gap-3 px-5 py-3 transition hover:bg-stone-50 focus-visible:bg-stone-50 focus-visible:outline-none">
                <app-avatar [nombre]="p.nombre_completo" [verificado]="p.verificado" [icono]="p.avatar_icono" [color]="p.avatar_color" [marco]="p.avatar_marco" />
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-semibold">{{ p.nombre_completo }}</p>
                  <p class="truncate text-xs text-slate-500">{{ roles[p.rol]?.txt }}<span *ngIf="p.zona_ubicacion"> · {{ p.zona_ubicacion }}</span></p>
                </div>
                <span *ngIf="p.promedio_estrellas" class="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-amber-700">
                  <app-icon nombre="star" [relleno]="true" clase="w-3.5 h-3.5" /> {{ p.promedio_estrellas }}
                </span>
                <app-icon nombre="chevron-right" clase="h-4 w-4 shrink-0 text-slate-300" />
              </a>
            </li>
          </ul>
        </div>
      </div>
    </div>
  `,
})
export class ListaPersonasComponent {
  readonly ui = UI;
  readonly roles = ROL_ETIQUETA;
  readonly titulos = TITULOS;
  readonly vacios = VACIOS;
  readonly rutaPerfil = RUTA_PERFIL;

  tipoActual = signal<TipoLista | null>(null);
  personas = signal<PersonaRed[]>([]);
  cargando = signal(false);
  error = signal('');
  busqueda = signal('');
  private perfilIdSig = '';
  private ronda = 0;      // descarta respuestas viejas si se abre otra lista antes de terminar la anterior

  @Input() set perfilId(v: string | null | undefined) { this.perfilIdSig = v ?? ''; }
  @Input() set tipo(v: TipoLista | null | undefined) {
    this.tipoActual.set(v ?? null);
    if (v) { this.busqueda.set(''); this.cargar(); }
  }
  @Output() cerrar = new EventEmitter<void>();

  filtradas = computed(() => {
    const q = this.busqueda().toLowerCase().trim();
    return q ? this.personas().filter(p => p.nombre_completo.toLowerCase().includes(q)) : this.personas();
  });

  constructor(private red: RedService) {}

  @HostListener('document:keydown.escape')
  cerrarConEscape() { if (this.tipoActual()) this.cerrar.emit(); }

 async cargar() {
    const tipo = this.tipoActual();
    if (!tipo || !this.perfilIdSig) return;
    const mia = ++this.ronda;
    this.cargando.set(true);
    this.error.set('');
    this.personas.set([]);
    try {
      const lista =
        tipo === 'seguidores' ? await this.red.seguidores(this.perfilIdSig) :
        tipo === 'siguiendo'  ? await this.red.siguiendo(this.perfilIdSig) :
        tipo === 'amigos'     ? await this.red.amigos(this.perfilIdSig) :
                                await this.red.conexiones(this.perfilIdSig);
      if (mia === this.ronda) this.personas.set(lista);
    } catch (e) {
      console.error(e);
      if (mia === this.ronda) this.error.set('No se pudo cargar la lista.');
    } finally {
      if (mia === this.ronda) this.cargando.set(false);
    }
  }
}
