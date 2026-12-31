import { Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TipoLista } from '../../core/services/red.service';
import { PuntoSerie } from '../../core/utils/series';
import { UI } from '../../core/utils/helpers';
import { IconComponent } from './icon.component';
import { AvatarComponent } from './avatar.component';
import { MiniGraficoComponent } from './mini-grafico.component';
import { AgregarPerfilComponent } from './agregar-perfil.component';

export interface AccionRapida { icono: string; txt: string; ruta?: any[]; evento?: string; badge?: number; destacada?: boolean; }
export interface TileResumen { etq: string; valor: string; icono: string; delta?: number | null; nota?: string; evento?: string; }
export interface ItemActividad { icono: string; titulo: string; sub: string; monto?: string; tono?: 'pos' | 'neg' | 'neutro'; ruta?: any[]; }
export interface PlanResumen { nombre: string; pago: boolean; vence?: string | null; }
export interface DesgloseContraparte {
  id: string;
  nombre: string;
  subtitulo?: string;
  estadoVinculo?: 'activo' | 'cerrado_con_saldo' | 'liquidado';
  monto: number;
  puedeLiquidarSalida?: boolean;
}

/**
 * Pantalla de inicio de los paneles: saludo, tarjeta de perfil, acciones rápidas,
 * resumen del mes, gráfico y actividad reciente. Es el mismo diseño para tienda, taller y operario;
 * cada panel sólo le pasa SUS datos.
 */
@Component({
  selector: 'app-panel-inicio',
  standalone: true,
  imports: [CommonModule, RouterModule, IconComponent, AvatarComponent, MiniGraficoComponent, AgregarPerfilComponent],
  template: `
    <div class="space-y-5">

      <!-- Saludo + Acciones superiores -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-sm text-slate-500">{{ saludo }},</p>
          <h1 class="truncate text-2xl font-bold tracking-tight">{{ primerNombre }}</h1>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" (click)="buscadorAbierto.set(true)"
                  class="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 shadow-sm transition hover:bg-teal-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600">
            <app-icon nombre="user-plus" clase="w-3.5 h-3.5" />Agregar
          </button>
          <a [routerLink]="perfil?.id ? ['/perfil-usuario', perfil.id] : '/feed'"
             class="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-stone-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600">
            <app-icon nombre="pencil" clase="w-3.5 h-3.5" />Ver perfil
          </a>
        </div>
      </div>

      <!-- Tarjeta de perfil -->
      <section class="relative overflow-hidden rounded-3xl bg-gradient-to-br from-teal-900 via-teal-800 to-teal-600 p-4 text-white shadow-lg shadow-teal-900/20 sm:p-6"
               [ngClass]="heroEnEscritorio ? '' : 'lg:hidden'" aria-label="Resumen de tu cuenta">
        <svg class="pointer-events-none absolute -right-14 -top-14 h-60 w-60 text-white/10" viewBox="0 0 200 200" fill="none" aria-hidden="true">
          <circle cx="100" cy="100" r="95" stroke="currentColor" stroke-width="2" /><circle cx="100" cy="100" r="68" stroke="currentColor" stroke-width="2" /><circle cx="100" cy="100" r="40" stroke="currentColor" stroke-width="2" />
        </svg>

        <div class="relative">
          <div class="flex items-center gap-3">
            <span class="rounded-full ring-2 ring-white/40">
              <app-avatar [perfil]="perfil" [nombre]="perfil?.nombre_completo" tamano="md" [verificado]="!!perfil?.verificado" [icono]="perfil?.avatar_icono" [color]="perfil?.avatar_color" [marco]="perfil?.avatar_marco" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-semibold">{{ perfil?.nombre_completo }}</p>
              <p class="truncate text-xs text-teal-100">{{ rolTxt }}<span *ngIf="perfil?.zona_ubicacion"> · {{ perfil.zona_ubicacion }}</span></p>
            </div>
            <a *ngIf="plan" routerLink="/planes" class="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm transition hover:bg-white/25">
              <app-icon [nombre]="plan.pago ? 'verified' : 'star'" clase="w-3.5 h-3.5" /> {{ plan.pago ? plan.nombre : 'Mejorar plan' }}
            </a>
          </div>

          <div class="mt-6">
            <p class="text-xs text-teal-100">{{ principal.etq }}</p>
            <p class="mt-1 text-4xl font-bold tracking-tight">{{ principal.valor }}</p>
            <p *ngIf="principal.sub" class="mt-1 text-xs text-teal-100">{{ principal.sub }}</p>
            <div *ngIf="secundario" class="mt-2.5 inline-flex flex-wrap items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white backdrop-blur-xs">
              <span class="text-teal-100">{{ secundario.etq }}:</span>
              <span class="font-extrabold">{{ secundario.valor }}</span>
            </div>
          </div>

          <div class="mt-5 grid grid-cols-2 divide-x divide-white/15 overflow-hidden rounded-2xl bg-white/10 backdrop-blur-sm" role="group" aria-label="Red laboral">
            <button type="button" (click)="abrirLista.emit('conexiones')" class="px-2 py-3 text-center transition hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none">
              <span class="block text-lg font-bold">{{ stats.conexiones }}</span><span class="block text-[11px] text-teal-100">Conexiones laborales</span>
            </button>
            <button type="button" (click)="accion.emit('equipo')" class="px-2 py-3 text-center transition hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none">
              <span class="block text-lg font-bold">{{ equipoResumen ?? 0 }}</span><span class="block text-[11px] text-teal-100">{{ rolTxt === 'Operario de confección' ? 'Empleadores' : 'Equipo activo' }}</span>
            </button>
          </div>

          <!-- Desglose compacto por contraparte (acordeón N:N) -->
          <div *ngIf="desgloseContrapartes.length > 0" class="mt-3 rounded-2xl bg-black/15 px-3 py-2">
            <button type="button" (click)="mostrarDesglose.set(!mostrarDesglose())"
                    [attr.aria-expanded]="mostrarDesglose()"
                    class="flex w-full items-center justify-between gap-2 text-left text-xs font-bold text-teal-50">
              <span>Desglose por contraparte ({{ desgloseContrapartes.length }})</span>
              <app-icon nombre="chevron-down" clase="h-4 w-4 transition-transform" [class.rotate-180]="mostrarDesglose()" />
            </button>
            <ul *ngIf="mostrarDesglose()" class="mt-2 divide-y divide-white/10 border-t border-white/10 pt-1.5">
              <li *ngFor="let c of desgloseContrapartes" class="flex items-center justify-between gap-2 py-2 text-xs">
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="truncate font-bold text-white">{{ c.nombre }}</span>
                    <span *ngIf="c.estadoVinculo"
                          class="rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase"
                          [ngClass]="c.estadoVinculo === 'cerrado_con_saldo'
                            ? 'bg-amber-300 text-amber-950'
                            : c.estadoVinculo === 'liquidado'
                              ? 'bg-white/20 text-teal-100'
                              : 'bg-emerald-400/30 text-white'">
                      {{ c.estadoVinculo === 'cerrado_con_saldo' ? 'Cerrado c/ saldo' : c.estadoVinculo === 'liquidado' ? 'Liquidado' : 'Activo' }}
                    </span>
                  </div>
                  <p *ngIf="c.subtitulo" class="truncate text-[10px] text-teal-100/85">{{ c.subtitulo }}</p>
                </div>
                <div class="flex shrink-0 items-center gap-2">
                  <span class="font-extrabold text-white">R$ {{ c.monto | number:'1.2-2' }}</span>
                  <button *ngIf="c.puedeLiquidarSalida && c.monto > 0" type="button"
                          (click)="liquidarSalida.emit(c)"
                          class="rounded-lg bg-white px-2 py-1 text-[10px] font-extrabold text-emerald-900 shadow-2xs hover:bg-emerald-50">
                    Abonar
                  </button>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <!-- Acciones rápidas -->
      <nav *ngIf="acciones.length" aria-label="Acciones rápidas"
           class="flex items-center justify-center gap-2 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm sm:gap-5 sm:p-4">
        <ng-container *ngFor="let a of acciones">
          <a *ngIf="a.ruta" [routerLink]="a.ruta" [attr.aria-label]="a.txt" [attr.title]="a.txt"
             class="group flex shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl py-0.5 text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600">
            <ng-container *ngTemplateOutlet="contenidoAccion; context: { $implicit: a }" />
          </a>
          <button *ngIf="!a.ruta" type="button" (click)="accion.emit(a.evento ?? '')" [attr.aria-label]="a.txt" [attr.title]="a.txt"
                  class="group flex shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl py-0.5 text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600">
            <ng-container *ngTemplateOutlet="contenidoAccion; context: { $implicit: a }" />
          </button>
        </ng-container>
      </nav>

      <ng-template #contenidoAccion let-a>
        <span class="relative flex h-12 w-12 items-center justify-center rounded-full transition group-active:scale-95 sm:h-14 sm:w-14"
              [ngClass]="a.destacada ? 'bg-teal-600 text-white shadow-md shadow-teal-600/30' : 'bg-teal-50 text-teal-800 group-hover:bg-teal-100'">
          <app-icon [nombre]="a.icono" clase="w-5 h-5 sm:w-6 sm:h-6" />
          <span *ngIf="a.badge" class="absolute -right-1 -top-1 min-w-[1.1rem] rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-[1.1rem] text-white ring-2 ring-white">{{ a.badge > 9 ? '9+' : a.badge }}</span>
        </span>
      </ng-template>

      <!-- Resumen del mes -->
      <section *ngIf="tiles.length" aria-labelledby="titulo-resumen">
        <div class="mb-2.5 flex items-baseline justify-between">
          <h2 id="titulo-resumen" class="text-sm font-bold">Resumen rápido</h2>
          <span class="text-xs text-slate-500">Este mes</span>
        </div>
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <ng-container *ngFor="let t of tiles">
            <button *ngIf="t.evento; else tileEstatico" type="button" (click)="accion.emit(t.evento!)" class="rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-sm transition hover:border-stone-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600">
              <ng-container *ngTemplateOutlet="contenidoTile; context: { $implicit: t }" />
            </button>
            <ng-template #tileEstatico>
              <div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"><ng-container *ngTemplateOutlet="contenidoTile; context: { $implicit: t }" /></div>
            </ng-template>
          </ng-container>
        </div>
      </section>

      <ng-template #contenidoTile let-t>
        <div class="flex items-center justify-between">
          <p class="text-xs text-slate-500">{{ t.etq }}</p>
          <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-teal-700"><app-icon [nombre]="t.icono" clase="w-4 h-4" /></span>
        </div>
        <p class="mt-2 text-xl font-bold tracking-tight">{{ t.valor }}</p>
        <p *ngIf="t.delta !== null && t.delta !== undefined" class="mt-1 inline-flex items-center gap-0.5 text-xs font-semibold" [ngClass]="t.delta >= 0 ? 'text-teal-700' : 'text-rose-600'">
          <app-icon [nombre]="t.delta >= 0 ? 'arrow-up' : 'arrow-down'" clase="w-3 h-3" /> {{ t.delta < 0 ? -t.delta : t.delta }}% <span class="font-normal text-slate-400">vs. mes anterior</span>
        </p>
        <p *ngIf="t.nota" class="mt-1 text-[11px] text-slate-400">{{ t.nota }}</p>
      </ng-template>

      <!-- Gráfico -->
      <section *ngIf="grafico.length" class="overflow-hidden rounded-3xl bg-gradient-to-b from-white to-teal-50/60 p-5 shadow-sm ring-1 ring-stone-200" aria-labelledby="titulo-grafico">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 id="titulo-grafico" class="text-sm font-bold">{{ graficoTitulo }}</h2>
            <p class="mt-1 text-2xl font-bold tracking-tight">{{ graficoValor }}</p>
          </div>
          <div class="text-right">
            <span class="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-stone-200">Últimos 6 meses</span>
            <p *ngIf="graficoDelta !== null && graficoDelta !== undefined" class="mt-2 inline-flex items-center gap-0.5 text-xs font-semibold" [ngClass]="graficoDelta >= 0 ? 'text-teal-700' : 'text-rose-600'">
              <app-icon [nombre]="graficoDelta >= 0 ? 'arrow-up' : 'arrow-down'" clase="w-3 h-3" /> {{ graficoDelta < 0 ? -graficoDelta : graficoDelta }}%
            </p>
          </div>
        </div>
        <div class="mt-3"><app-mini-grafico [datos]="grafico" [formato]="graficoFormato" /></div>
      </section>

      <!-- Actividad reciente -->
      <section aria-labelledby="titulo-actividad">
        <div class="mb-2.5 flex items-baseline justify-between">
          <h2 id="titulo-actividad" class="text-sm font-bold">{{ actividadTitulo }}</h2>
          <button *ngIf="actividadEvento && actividad.length" type="button" (click)="accion.emit(actividadEvento)" class="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline">
            Ver todo <app-icon nombre="chevron-right" clase="w-3.5 h-3.5" />
          </button>
        </div>

        <div *ngIf="!actividad.length" class="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center">
          <app-icon nombre="archive" clase="mx-auto h-7 w-7 text-stone-300" />
          <p class="mt-2 text-sm text-slate-500">{{ actividadVacia }}</p>
        </div>

        <ul *ngIf="actividad.length" class="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
          <li *ngFor="let i of actividad">
            <a [routerLink]="i.ruta ?? null" class="flex items-center gap-3 px-4 py-3.5 transition" [ngClass]="i.ruta ? 'hover:bg-stone-50' : 'cursor-default'">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                    [ngClass]="i.tono === 'neg' ? 'bg-rose-50 text-rose-600' : 'bg-teal-50 text-teal-700'"><app-icon [nombre]="i.icono" clase="w-5 h-5" /></span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-semibold">{{ i.titulo }}</span>
                <span class="block truncate text-xs text-slate-500">{{ i.sub }}</span>
              </span>
              <span *ngIf="i.monto" class="shrink-0 text-sm font-bold" [ngClass]="i.tono === 'neg' ? 'text-rose-600' : (i.tono === 'pos' ? 'text-teal-700' : 'text-slate-700')">{{ i.monto }}</span>
            </a>
          </li>
        </ul>
      </section>

      <ng-content />
    </div>

    <!-- Modal de búsqueda por código / ID -->
    <div *ngIf="buscadorAbierto()" class="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:items-center sm:p-4" (click)="buscadorAbierto.set(false)">
      <div class="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl" (click)="$event.stopPropagation()">
        <button type="button" (click)="buscadorAbierto.set(false)" aria-label="Cerrar buscador"
                class="absolute right-4 top-4 z-10 rounded-full bg-stone-100 p-1.5 text-slate-500 transition hover:bg-stone-200 hover:text-slate-800">
          <app-icon nombre="x" clase="w-4 h-4" />
        </button>
        <app-agregar-perfil
          [soloTrabajo]="true"
          [perfilId]="perfil?.id"
          [rol]="perfil?.rol"
          [codigoInvitacion]="perfil?.codigo_invitacion"
          (cambio)="redActualizada.emit()" />
      </div>
    </div>
  `,
})
export class PanelInicioComponent {
  readonly ui = UI;

  @Input() perfil: any = null;
  @Input() rolTxt = '';
  @Input() plan: PlanResumen | null = null;
  @Input() principal: { etq: string; valor: string; sub?: string } = { etq: '', valor: '' };
  @Input() secundario: { etq: string; valor: string } | null = null;
  @Input() desgloseContrapartes: DesgloseContraparte[] = [];
  @Input() stats: { seguidores?: number; siguiendo?: number; conexiones: number; amigos?: number } = {
    conexiones: 0,
  };
  @Input() equipoResumen: number | null = null;
  /** En escritorio la tarjeta de perfil ya está en la columna lateral; por defecto se oculta ahí. */
  @Input() heroEnEscritorio = false;

  @Input() acciones: AccionRapida[] = [];
  @Input() tiles: TileResumen[] = [];

  @Input() graficoTitulo = '';
  @Input() graficoValor = '';
  @Input() graficoDelta: number | null = null;
  @Input() grafico: PuntoSerie[] = [];
  @Input() graficoFormato: 'moneda' | 'numero' = 'moneda';

  @Input() actividadTitulo = 'Actividad reciente';
  @Input() actividadVacia = 'Todavía no hay movimientos.';
  @Input() actividadEvento = '';
  @Input() actividad: ItemActividad[] = [];

  @Output() abrirLista = new EventEmitter<TipoLista>();
  /** Acciones y tiles sin ruta: el panel decide qué hacer (normalmente cambiar de pestaña). */
  @Output() accion = new EventEmitter<string>();
  /** Emite cuando se sigue, conecta o agrega a alguien desde el buscador por código. */
  @Output() redActualizada = new EventEmitter<void>();
  @Output() liquidarSalida = new EventEmitter<DesgloseContraparte>();

  buscadorAbierto = signal(false);
  mostrarDesglose = signal(false);

  get saludo(): string {
    const h = new Date().getHours();
    return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
  }

  get primerNombre(): string {
    return (this.perfil?.nombre_completo ?? '').trim().split(/\s+/)[0] || 'Bienvenido';
  }
}