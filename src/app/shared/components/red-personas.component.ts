import { Component, EventEmitter, Input, OnInit, Output, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { PersonaRed, RedService } from '../../core/services/red.service';
import { SupabaseService } from '../../core/services/supabase.service';
import { NotificacionesService } from '../../core/services/notificaciones.service';
import { ROL_ETIQUETA, UI, abrirWhatsApp, mensajeAmigable, moneda } from '../../core/utils/helpers';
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
          <li *ngFor="let p of personasFiltradas()" class="flex flex-col gap-3 px-3.5 py-3 sm:px-4 sm:py-3.5">
            <div class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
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

              <div class="relative flex flex-wrap items-center gap-1.5 sm:shrink-0 sm:flex-nowrap sm:gap-2">
                <a
                  [routerLink]="[rutaPerfil, p.id]"
                  class="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-xl border border-stone-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-stone-50"
                >
                  Ver perfil
                </a>

                <button
                  *ngIf="esEmpleador && enEquipo(p.id)"
                  type="button"
                  (click)="toggleGestion(p)"
                  class="inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-2.5 text-xs font-bold transition"
                  [ngClass]="gestionId() === p.id ? 'border-emerald-800 bg-emerald-800 text-white' : 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'"
                >
                  <app-icon nombre="wallet" clase="w-3.5 h-3.5 shrink-0" />
                  <span>Pagos</span>
                </button>

                <button
                  *ngIf="esEmpleador && enEquipo(p.id) && p.telefono"
                  type="button"
                  (click)="contactarWhatsapp(p)"
                  class="inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700"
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
                  class="!h-8 justify-center whitespace-nowrap !px-3 !py-1 !text-xs"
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
                    class="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-slate-700 hover:bg-stone-100 sm:ml-0"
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
            </div>

            <!-- Ficha Pro estilo Cortes Manuales: Modalidad, Grilla 2 cols, Vales/Bonos y Liquidación -->
            <div *ngIf="esEmpleador && enEquipo(p.id) && gestionId() === p.id"
                 class="w-full min-w-0 space-y-3 overflow-hidden rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3 text-xs">
              <div *ngIf="cargandoGestion()" class="h-28 animate-pulse rounded-2xl bg-stone-200/70"></div>

              <ng-container *ngIf="!cargandoGestion()">
                <!-- Hero Esmeralda estilo Cortes Manuales -->
                <div class="rounded-2xl bg-gradient-to-br from-emerald-900 via-emerald-800 to-teal-800 p-3.5 text-white shadow-sm">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                      {{ contratoForm.modalidad_pago === 'mensual_fijo' ? 'Ciclo mensual fijo' : 'Por pieza · Liquidación' }}
                    </span>
                    <span *ngIf="fichaFinanzas().proximoPago"
                          class="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-50">
                      {{ fichaFinanzas().proximoPago }}
                    </span>
                  </div>
                  <div class="mt-1.5 flex items-baseline justify-between gap-2">
                    <span class="text-2xl font-black tracking-tight">
                      {{ moneda(contratoForm.modalidad_pago === 'mensual_fijo' ? fichaFinanzas().neto : resumenPiezaSeleccionado().neto) }}
                    </span>
                    <span class="text-[11px] font-semibold text-emerald-100">
                      {{ contratoForm.modalidad_pago === 'mensual_fijo' ? 'Neto del ciclo' : 'Neto a pagar' }}
                    </span>
                  </div>
                  <div class="mt-2.5 grid gap-1.5" [ngClass]="contratoForm.modalidad_pago === 'mensual_fijo' ? 'grid-cols-3' : 'grid-cols-2'">
                    <div class="min-w-0 rounded-xl bg-white/10 px-2.5 py-1.5">
                      <span class="block truncate text-[10px] text-emerald-100">
                        {{ contratoForm.modalidad_pago === 'mensual_fijo' ? 'Sueldo base' : 'Seleccionado' }}
                      </span>
                      <span class="block truncate text-xs font-extrabold">
                        {{ moneda(contratoForm.modalidad_pago === 'mensual_fijo' ? fichaFinanzas().bruto : resumenPiezaSeleccionado().bruto) }}
                      </span>
                    </div>
                    <div *ngIf="contratoForm.modalidad_pago === 'mensual_fijo'" class="min-w-0 rounded-xl bg-white/10 px-2.5 py-1.5">
                      <span class="block truncate text-[10px] text-emerald-100">Bonos (+)</span>
                      <span class="block truncate text-xs font-extrabold">+ {{ moneda(fichaFinanzas().bonos) }}</span>
                    </div>
                    <div class="min-w-0 rounded-xl bg-white/10 px-2.5 py-1.5">
                      <span class="block truncate text-[10px] text-rose-200">Vales (-)</span>
                      <span class="block truncate text-xs font-extrabold text-rose-100">
                        - {{ moneda(contratoForm.modalidad_pago === 'mensual_fijo' ? fichaFinanzas().vales : resumenPiezaSeleccionado().vales) }}
                      </span>
                    </div>
                  </div>
                </div>

                <!-- Modalidad de trabajo y fechas de pago -->
                <div class="min-w-0 space-y-2 rounded-2xl bg-white p-3 ring-1 ring-emerald-100">
                  <div class="flex items-center justify-between gap-2">
                    <p class="font-bold text-slate-900">Modalidad de pago</p>
                    <button type="button" [disabled]="guardandoGestion()" (click)="guardarContrato(p)"
                            class="rounded-full bg-emerald-700 px-3 py-1 text-[11px] font-extrabold text-white disabled:opacity-50">
                      {{ guardandoGestion() ? 'Guardando...' : 'Guardar' }}
                    </button>
                  </div>
                  <div class="grid grid-cols-2 gap-1.5">
                    <button type="button" (click)="contratoForm.modalidad_pago = 'por_pieza'"
                            class="rounded-xl border px-2.5 py-2 text-center font-bold transition"
                            [ngClass]="contratoForm.modalidad_pago === 'por_pieza' ? 'border-emerald-700 bg-emerald-700 text-white shadow-sm' : 'border-stone-200 text-slate-600 hover:bg-stone-50'">
                      Por pieza
                    </button>
                    <button type="button" (click)="contratoForm.modalidad_pago = 'mensual_fijo'"
                            class="rounded-xl border px-2.5 py-2 text-center font-bold transition"
                            [ngClass]="contratoForm.modalidad_pago === 'mensual_fijo' ? 'border-emerald-700 bg-emerald-700 text-white shadow-sm' : 'border-stone-200 text-slate-600 hover:bg-stone-50'">
                      Mensual fijo
                    </button>
                  </div>

                  <div *ngIf="contratoForm.modalidad_pago === 'mensual_fijo'" class="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <label class="block min-w-0 text-[11px] font-semibold text-slate-600">
                      Sueldo mensual (R$)
                      <input type="number" min="0" step="0.01" [(ngModel)]="contratoForm.sueldo_base_brl"
                             class="mt-1 h-9 w-full min-w-0 rounded-xl border border-stone-200 px-2.5 text-xs font-bold outline-none focus:border-emerald-700" />
                    </label>
                    <label class="block min-w-0 text-[11px] font-semibold text-slate-600">
                      Inicio de ciclo
                      <input type="date" [(ngModel)]="contratoForm.fecha_inicio_ciclo"
                             class="mt-1 h-9 w-full min-w-0 rounded-xl border border-stone-200 px-2.5 text-xs outline-none focus:border-emerald-700" />
                    </label>
                    <label class="block min-w-0 text-[11px] font-semibold text-slate-600">
                      Día de pago (1–31)
                      <input type="number" min="1" max="31" [(ngModel)]="contratoForm.dia_pago_mensual" placeholder="Ej: 3"
                             class="mt-1 h-9 w-full min-w-0 rounded-xl border border-stone-200 px-2.5 text-xs font-bold outline-none focus:border-emerald-700" />
                    </label>
                  </div>
                </div>

                <!-- MODO POR PIEZA: Cuadrícula 2 columnas estilo Cortes Manuales -->
                <div *ngIf="contratoForm.modalidad_pago === 'por_pieza'" class="min-w-0 space-y-2.5 rounded-2xl bg-white p-3 ring-1 ring-emerald-100">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p class="font-bold text-slate-900">Cortes y operaciones ({{ operacionesEmpleado().length }})</p>
                      <p class="text-[11px] text-slate-500">Toca las tarjetas que vas a liquidar.</p>
                    </div>
                    <div *ngIf="operacionesEmpleado().length > 0" class="flex items-center gap-1">
                      <button type="button" (click)="seleccionarTodasOperaciones(true)"
                              class="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-900 hover:bg-emerald-100">
                        Todos
                      </button>
                      <button type="button" (click)="seleccionarTodasOperaciones(false)"
                              class="rounded-full border border-stone-200 px-2.5 py-1 text-[10px] font-semibold text-slate-600 hover:bg-stone-50">
                        Ninguno
                      </button>
                    </div>
                  </div>

                  <p *ngIf="operacionesEmpleado().length === 0" class="rounded-xl border border-dashed border-stone-200 bg-stone-50 px-3 py-3 text-center text-[11px] text-slate-500">
                    No hay cortes ni operaciones pendientes por pagar a este operario.
                  </p>

                  <div *ngIf="operacionesEmpleado().length > 0" class="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pr-0.5">
                    <button *ngFor="let op of operacionesEmpleado()"
                            type="button"
                            (click)="toggleOperacion(op.id)"
                            class="flex min-w-0 flex-col justify-between rounded-2xl p-2.5 text-left transition active:scale-[0.98]"
                            [ngClass]="op.seleccionado
                              ? 'bg-emerald-800 text-white shadow-sm ring-2 ring-emerald-500'
                              : 'bg-emerald-50/50 text-slate-900 ring-1 ring-emerald-200 hover:bg-emerald-50'">
                      <div class="flex items-start justify-between gap-1">
                        <span class="line-clamp-1 text-[11px] font-black uppercase tracking-tight">
                          {{ op.corteTitulo }}
                        </span>
                        <span class="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-black"
                              [ngClass]="op.seleccionado ? 'bg-white text-emerald-800' : 'border border-emerald-300 bg-white text-transparent'">
                          ✓
                        </span>
                      </div>
                      <div class="mt-1 space-y-0.5">
                        <p class="line-clamp-2 text-[11px] font-semibold leading-tight"
                           [ngClass]="op.seleccionado ? 'text-emerald-100' : 'text-slate-700'">
                          {{ op.operacionLabel }}<span *ngIf="op.maquinaLabel"> · {{ op.maquinaLabel }}</span>
                        </p>
                        <p class="text-[10px]" [ngClass]="op.seleccionado ? 'text-emerald-200' : 'text-slate-500'">
                          {{ op.cantidad_piezas }} pzs · {{ moneda(op.pago_por_pieza) }}/pz
                        </p>
                      </div>
                      <div class="mt-2 flex items-center justify-between gap-1 border-t pt-1.5"
                           [ngClass]="op.seleccionado ? 'border-emerald-700' : 'border-emerald-200/70'">
                        <span class="text-xs font-black">{{ moneda(op.saldo) }}</span>
                        <span class="rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                              [ngClass]="op.seleccionado ? 'bg-emerald-700 text-emerald-100' : 'bg-white text-emerald-800'">
                          {{ op.estado || 'Pendiente' }}
                        </span>
                      </div>
                    </button>
                  </div>

                  <!-- Barra de liquidación -->
                  <div *ngIf="operacionesEmpleado().length > 0"
                       class="flex flex-col gap-2 rounded-xl bg-emerald-900 p-2.5 text-white sm:flex-row sm:items-center sm:justify-between">
                    <div class="text-[11px]">
                      <span class="font-bold text-emerald-200">{{ resumenPiezaSeleccionado().count }} selec.:</span>
                      {{ moneda(resumenPiezaSeleccionado().bruto) }}
                      <span *ngIf="resumenPiezaSeleccionado().vales > 0" class="text-rose-200"> − {{ moneda(resumenPiezaSeleccionado().vales) }}</span>
                      <span class="font-black"> = {{ moneda(resumenPiezaSeleccionado().neto) }}</span>
                    </div>
                    <button type="button"
                            [disabled]="guardandoGestion() || resumenPiezaSeleccionado().count === 0"
                            (click)="liquidarSeleccionados(p)"
                            class="w-full rounded-full bg-white px-4 py-1.5 text-[11px] font-black text-emerald-900 disabled:opacity-45 sm:w-auto">
                      {{ guardandoGestion() ? 'Liquidando...' : 'Liquidar seleccionados' }}
                    </button>
                  </div>
                </div>

                <!-- Emitir vale o bono (100% responsive sin overflow en 320px-430px) -->
                <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div class="min-w-0 space-y-1.5 rounded-2xl bg-white p-2.5 ring-1 ring-stone-200">
                    <p class="font-bold text-slate-900">Emitir vale / adelanto (-)</p>
                    <div class="flex min-w-0 gap-1.5">
                      <input type="number" min="0.01" step="0.01" [(ngModel)]="valeForm.monto" placeholder="R$"
                             class="h-8 w-20 shrink-0 rounded-xl border border-stone-200 px-2 text-xs font-bold outline-none focus:border-rose-500" />
                      <input type="text" [(ngModel)]="valeForm.motivo" placeholder="Motivo"
                             class="h-8 min-w-0 flex-1 rounded-xl border border-stone-200 px-2 text-xs outline-none focus:border-rose-500" />
                    </div>
                    <button type="button" [disabled]="guardandoGestion()" (click)="emitirMovimiento(p, 'vale')"
                            class="w-full rounded-xl bg-rose-600 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">
                      + Registrar vale
                    </button>
                  </div>

                  <div *ngIf="contratoForm.modalidad_pago === 'mensual_fijo'" class="min-w-0 space-y-1.5 rounded-2xl bg-white p-2.5 ring-1 ring-stone-200">
                    <p class="font-bold text-slate-900">Bono / hora extra (+)</p>
                    <div class="flex min-w-0 gap-1.5">
                      <input type="number" min="0.01" step="0.01" [(ngModel)]="bonoForm.monto" placeholder="R$"
                             class="h-8 w-20 shrink-0 rounded-xl border border-stone-200 px-2 text-xs font-bold outline-none focus:border-emerald-700" />
                      <input type="text" [(ngModel)]="bonoForm.motivo" placeholder="Ej: Turno extra"
                             class="h-8 min-w-0 flex-1 rounded-xl border border-stone-200 px-2 text-xs outline-none focus:border-emerald-700" />
                    </div>
                    <button type="button" [disabled]="guardandoGestion()" (click)="emitirMovimiento(p, 'bono')"
                            class="w-full rounded-xl bg-emerald-700 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">
                      + Registrar bono
                    </button>
                  </div>

                  <div *ngIf="contratoForm.modalidad_pago === 'por_pieza'" class="min-w-0 space-y-1.5 rounded-2xl bg-white p-2.5 ring-1 ring-stone-200">
                    <p class="font-bold text-slate-900">Abono libre / cierre</p>
                    <div class="flex min-w-0 gap-1.5">
                      <input type="number" min="0.01" step="0.01" [(ngModel)]="abonoForm.monto" placeholder="R$"
                             class="h-8 w-20 shrink-0 rounded-xl border border-stone-200 px-2 text-xs font-bold outline-none focus:border-emerald-700" />
                      <input type="text" [(ngModel)]="abonoForm.nota" placeholder="Nota"
                             class="h-8 min-w-0 flex-1 rounded-xl border border-stone-200 px-2 text-xs outline-none focus:border-emerald-700" />
                    </div>
                    <button type="button" [disabled]="guardandoGestion()" (click)="registrarAbono(p)"
                            class="w-full rounded-xl border border-emerald-700 bg-emerald-50 py-1.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50">
                      Registrar abono libre
                    </button>
                  </div>
                </div>

                <!-- Últimos vales y bonos (con checkbox en modo Por pieza para incluir o excluir del descuento) -->
                <div *ngIf="valesEmpleado().length > 0" class="rounded-xl bg-white p-2.5 ring-1 ring-stone-200">
                  <p class="mb-1 text-[11px] font-bold text-slate-700">Vales y bonos de {{ p.nombre_completo }}</p>
                  <ul class="divide-y divide-stone-100">
                    <li *ngFor="let v of valesEmpleado()" class="flex items-center justify-between gap-2 py-1.5 text-[11px]">
                      <label class="flex min-w-0 flex-1 items-center gap-2">
                        <input *ngIf="contratoForm.modalidad_pago === 'por_pieza' && v.estado !== 'Descontado' && v.estado !== 'Anulado'"
                               type="checkbox" [checked]="v.seleccionado" (change)="toggleVale(v.id)"
                               class="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700" />
                        <span class="truncate text-slate-700">
                          <span class="font-bold" [ngClass]="v.tipo === 'bono' ? 'text-emerald-700' : 'text-rose-700'">
                            {{ v.tipo === 'bono' ? 'Bono (+)' : 'Vale (-)' }}
                          </span>
                          · {{ v.fecha }} · {{ v.motivo || (v.tipo === 'bono' ? 'Extra' : 'Adelanto') }}
                        </span>
                      </label>
                      <span class="shrink-0 font-bold"
                            [ngClass]="v.estado === 'Descontado' ? 'text-slate-400 line-through' : (v.tipo === 'bono' ? 'text-emerald-700' : 'text-rose-700')">
                        {{ v.tipo === 'bono' ? '+' : '-' }}{{ moneda(v.monto) }} ({{ v.estado }})
                      </span>
                    </li>
                  </ul>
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
  readonly moneda = moneda;
  readonly roles = ROL_ETIQUETA;
  readonly rutaPerfil = RUTA_PERFIL;
  private supabase = inject(SupabaseService);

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
  gestionId = signal<string | null>(null);
  cargandoGestion = signal(false);
  guardandoGestion = signal(false);
  contratoForm = {
    modalidad_pago: 'por_pieza' as 'por_pieza' | 'mensual_fijo',
    sueldo_base_brl: 0,
    dia_pago_mensual: 5 as number | null,
    fecha_inicio_ciclo: '',
  };
  valeForm = { monto: 0, motivo: '' };
  bonoForm = { monto: 0, motivo: '' };
  abonoForm = { monto: 0, nota: '' };
  valesEmpleado = signal<any[]>([]);
  operacionesEmpleado = signal<any[]>([]);
  fichaFinanzas = signal<{ bruto: number; bonos: number; vales: number; neto: number; proximoPago: string }>({
    bruto: 0, bonos: 0, vales: 0, neto: 0, proximoPago: '',
  });
  resumenPiezaSeleccionado = computed(() => {
    const ops = this.operacionesEmpleado().filter(o => o.seleccionado);
    const bruto = ops.reduce((s, o) => s + Number(o.saldo || 0), 0);
    const movs = this.valesEmpleado().filter(v => v.estado !== 'Descontado' && v.estado !== 'Anulado' && v.seleccionado);
    const bonos = movs.filter(v => v.tipo === 'bono').reduce((s, v) => s + Number(v.monto || 0), 0);
    const vales = movs.filter(v => v.tipo !== 'bono').reduce((s, v) => s + Number(v.monto || 0), 0);
    return {
      count: ops.length,
      bruto: +bruto.toFixed(2),
      bonos: +bonos.toFixed(2),
      vales: +vales.toFixed(2),
      neto: Math.max(0, +(bruto + bonos - vales).toFixed(2)),
    };
  });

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

  async toggleGestion(p: PersonaRed) {
    if (this.gestionId() === p.id) {
      this.gestionId.set(null);
      return;
    }
    this.gestionId.set(p.id);
    await this.cargarFichaEmpleado(p);
  }

  private async cargarFichaEmpleado(p: PersonaRed) {
    const eid = this.perfilIdSig();
    if (!eid) return;
    this.cargandoGestion.set(true);
    try {
      const db = this.supabase.supabase;
      const [empRes, asigRes, valesRes, pagosRes] = await Promise.all([
        db.from('empleados')
          .select('modalidad_pago, sueldo_base_brl, dia_pago_mensual, fecha_inicio_ciclo, ultimo_pago_at')
          .eq('empleador_id', eid)
          .eq('funcionario_id', p.id)
          .maybeSingle(),
        db.from('asignaciones_funcionarios')
          .select('id, codigo, descripcion_corte, operacion_maquina, maquina, nombre_operacion, partes_incluidas, pasada, cantidad_piezas, pago_por_pieza, monto_total, monto_neto, monto_pagado, estado, estado_pago, modalidad_pago, fecha_corte_cobro, fecha_inicio')
          .eq('empleador_id', eid)
          .eq('funcionario_id', p.id)
          .order('fecha_inicio', { ascending: false }),
        db.from('vales_adelantos')
          .select('id, monto, motivo, fecha, estado, tipo')
          .eq('empleador_id', eid)
          .eq('funcionario_id', p.id)
          .order('fecha', { ascending: false })
          .limit(20),
        db.from('liquidaciones_pagos')
          .select('monto_brl, pagado_en')
          .eq('usuario_id', eid)
          .eq('referencia_tipo', 'cierre_salida')
          .eq('referencia_id', p.id),
      ]);

      if (asigRes.error) {
        console.error('[RedPersonas.cargarFichaEmpleado:asig]', { code: asigRes.error.code, message: asigRes.error.message, details: asigRes.error.details });
      }
      const emp = empRes.data;
      const mod = emp?.modalidad_pago === 'mensual_fijo' ? 'mensual_fijo' : 'por_pieza';
      this.contratoForm = {
        modalidad_pago: mod,
        sueldo_base_brl: Number(emp?.sueldo_base_brl || 0),
        dia_pago_mensual: emp?.dia_pago_mensual ? Number(emp.dia_pago_mensual) : null,
        fecha_inicio_ciclo: emp?.fecha_inicio_ciclo || new Date().toISOString().slice(0, 10),
      };

      const valesLista = (valesRes.data ?? []).map((v: any) => ({
        ...v,
        tipo: v.tipo === 'bono' ? 'bono' : 'vale',
        seleccionado: v.estado !== 'Descontado' && v.estado !== 'Anulado',
      }));
      this.valesEmpleado.set(valesLista);
      const valesActivos = valesLista
        .filter((v: any) => v.tipo !== 'bono' && v.estado !== 'Descontado' && v.estado !== 'Anulado')
        .reduce((s: number, v: any) => s + Number(v.monto || 0), 0);
      const bonosActivos = valesLista
        .filter((v: any) => v.tipo === 'bono' && v.estado !== 'Descontado' && v.estado !== 'Anulado')
        .reduce((s: number, v: any) => s + Number(v.monto || 0), 0);

      const pendientesOps = (asigRes.data ?? [])
        .filter((a: any) => a.estado !== 'Cancelado' && a.estado_pago !== 'pagado')
        .map((a: any) => {
          const saldo = Math.max(0, Number(a.monto_neto ?? a.monto_total ?? 0) - Number(a.monto_pagado || 0));
          const partes = Array.isArray(a.partes_incluidas) && a.partes_incluidas.length > 0
            ? a.partes_incluidas.join(' + ')
            : '';
          return {
            ...a,
            saldo: +saldo.toFixed(2),
            corteTitulo: a.descripcion_corte || a.codigo || 'Corte sin título',
            operacionLabel: a.nombre_operacion || a.operacion_maquina || (partes || 'Operación'),
            maquinaLabel: a.maquina || '',
            seleccionado: true,
          };
        })
        .filter((a: any) => a.saldo > 0);
      this.operacionesEmpleado.set(pendientesOps);

      const brutoPiezas = pendientesOps.reduce((s: number, a: any) => s + a.saldo, 0);
      const bruto = mod === 'mensual_fijo' ? Number(emp?.sueldo_base_brl || 0) : brutoPiezas;
      const neto = Math.max(0, +(bruto + (mod === 'mensual_fijo' ? bonosActivos : 0) - valesActivos).toFixed(2));
      const proximoPago = mod === 'mensual_fijo' && emp?.dia_pago_mensual
        ? `Día ${emp.dia_pago_mensual} de cada mes`
        : (pendientesOps.find((a: any) => a.fecha_corte_cobro)?.fecha_corte_cobro || 'Por corte');

      this.fichaFinanzas.set({
        bruto: +bruto.toFixed(2),
        bonos: +bonosActivos.toFixed(2),
        vales: +valesActivos.toFixed(2),
        neto,
        proximoPago,
      });
      this.abonoForm = { monto: neto, nota: '' };
    } catch (e: any) {
      console.error('[RedPersonas.cargarFichaEmpleado]', { code: e?.code, message: e?.message, details: e?.details });
      this.notificar(mensajeAmigable(e, 'No se pudo cargar la ficha financiera.'), 'error');
    } finally {
      this.cargandoGestion.set(false);
    }
  }

  async guardarContrato(p: PersonaRed) {
    const eid = this.perfilIdSig();
    if (!eid || this.guardandoGestion()) return;
    this.guardandoGestion.set(true);
    try {
      const esMensual = this.contratoForm.modalidad_pago === 'mensual_fijo';
      const { error } = await this.supabase.supabase
        .from('empleados')
        .update({
          modalidad_pago: this.contratoForm.modalidad_pago,
          sueldo_base_brl: esMensual ? Math.max(0, Number(this.contratoForm.sueldo_base_brl || 0)) : null,
          dia_pago_mensual: esMensual && this.contratoForm.dia_pago_mensual
            ? Math.min(31, Math.max(1, Number(this.contratoForm.dia_pago_mensual)))
            : null,
          fecha_inicio_ciclo: esMensual && this.contratoForm.fecha_inicio_ciclo ? this.contratoForm.fecha_inicio_ciclo : null,
        })
        .eq('empleador_id', eid)
        .eq('funcionario_id', p.id);
      if (error) {
        console.error('[RedPersonas.guardarContrato]', { code: error.code, message: error.message, details: error.details });
        throw error;
      }
      this.notificar(`Modalidad de ${p.nombre_completo} actualizada.`);
      await this.cargarFichaEmpleado(p);
      this.cambio.emit();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar la modalidad.'), 'error');
    } finally {
      this.guardandoGestion.set(false);
    }
  }

  toggleOperacion(id: string) {
    this.operacionesEmpleado.update(lista => lista.map(o => o.id === id ? { ...o, seleccionado: !o.seleccionado } : o));
  }

  seleccionarTodasOperaciones(estado: boolean) {
    this.operacionesEmpleado.update(lista => lista.map(o => ({ ...o, seleccionado: estado })));
  }

  toggleVale(id: string) {
    this.valesEmpleado.update(lista => lista.map(v => v.id === id ? { ...v, seleccionado: !v.seleccionado } : v));
  }

  async emitirMovimiento(p: PersonaRed, tipo: 'vale' | 'bono') {
    const eid = this.perfilIdSig();
    const form = tipo === 'bono' ? this.bonoForm : this.valeForm;
    const monto = Number(form.monto || 0);
    if (!eid || !(monto > 0)) {
      this.notificar(`Ingresa un monto de ${tipo === 'bono' ? 'bono' : 'vale'} mayor a 0.`, 'error');
      return;
    }
    this.guardandoGestion.set(true);
    try {
      const { error } = await this.supabase.supabase.from('vales_adelantos').insert({
        empleador_id: eid,
        funcionario_id: p.id,
        monto,
        motivo: form.motivo.trim() || (tipo === 'bono' ? 'Bono / turno extra' : 'Adelanto en equipo'),
        fecha: new Date().toISOString().slice(0, 10),
        estado: 'Pendiente',
        tipo,
      });
      if (error) {
        console.error('[RedPersonas.emitirMovimiento]', { code: error.code, message: error.message, details: error.details });
        throw error;
      }
      if (tipo === 'bono') this.bonoForm = { monto: 0, motivo: '' };
      else this.valeForm = { monto: 0, motivo: '' };
      this.notificar(tipo === 'bono' ? 'Bono registrado para este operario.' : 'Vale registrado para este operario.');
      await this.cargarFichaEmpleado(p);
      this.cambio.emit();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, `No se pudo registrar el ${tipo}.`), 'error');
    } finally {
      this.guardandoGestion.set(false);
    }
  }

  async liquidarSeleccionados(p: PersonaRed) {
    const eid = this.perfilIdSig();
    const ops = this.operacionesEmpleado().filter(o => o.seleccionado);
    if (!eid || ops.length === 0 || this.guardandoGestion()) return;
    const resumen = this.resumenPiezaSeleccionado();
    const movs = this.valesEmpleado().filter(v => v.estado !== 'Descontado' && v.estado !== 'Anulado' && v.seleccionado);
    this.guardandoGestion.set(true);
    try {
      const db = this.supabase.supabase;
      const ahora = new Date().toISOString();
      for (const op of ops) {
        const totalOp = Number(op.monto_neto ?? op.monto_total ?? 0);
        const { error } = await db
          .from('asignaciones_funcionarios')
          .update({
            estado: 'Cerrado',
            estado_pago: 'pagado',
            monto_pagado: totalOp,
            fecha_cierre: ahora,
          })
          .eq('id', op.id)
          .eq('empleador_id', eid);
        if (error) {
          console.error('[RedPersonas.liquidarSeleccionados:asig]', { code: error.code, message: error.message, details: error.details });
          throw error;
        }
      }
      if (movs.length > 0) {
        const { error: vErr } = await db
          .from('vales_adelantos')
          .update({ estado: 'Descontado' })
          .in('id', movs.map(v => v.id))
          .eq('empleador_id', eid);
        if (vErr) {
          console.error('[RedPersonas.liquidarSeleccionados:vales]', { code: vErr.code, message: vErr.message, details: vErr.details });
          throw vErr;
        }
      }
      if (resumen.neto > 0) {
        const { error: pErr } = await db.from('liquidaciones_pagos').insert({
          usuario_id: eid,
          referencia_tipo: 'cierre_salida',
          referencia_id: p.id,
          monto_brl: resumen.neto,
          nota: `Liquidación de ${ops.length} operación(es) a ${p.nombre_completo}`,
        });
        if (pErr) {
          console.error('[RedPersonas.liquidarSeleccionados:liq]', { code: pErr.code, message: pErr.message, details: pErr.details });
          throw pErr;
        }
      }
      await db.from('empleados').update({ ultimo_pago_at: ahora }).eq('empleador_id', eid).eq('funcionario_id', p.id);
      this.notificar(`Liquidación completada (${ops.length} operaciones).`);
      await this.cargarFichaEmpleado(p);
      this.cambio.emit();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo completar la liquidación.'), 'error');
    } finally {
      this.guardandoGestion.set(false);
    }
  }

  async registrarAbono(p: PersonaRed) {
    const eid = this.perfilIdSig();
    const monto = Number(this.abonoForm.monto || 0);
    if (!eid || !(monto > 0)) {
      this.notificar('Ingresa un monto mayor a 0.', 'error');
      return;
    }
    this.guardandoGestion.set(true);
    try {
      const { error } = await this.supabase.supabase.from('liquidaciones_pagos').insert({
        usuario_id: eid,
        referencia_tipo: 'cierre_salida',
        referencia_id: p.id,
        monto_brl: monto,
        nota: this.abonoForm.nota.trim() || `Pago a ${p.nombre_completo}`,
      });
      if (error) {
        console.error('[RedPersonas.registrarAbono]', { code: error.code, message: error.message, details: error.details });
        throw error;
      }
      await this.supabase.supabase
        .from('empleados')
        .update({ ultimo_pago_at: new Date().toISOString() })
        .eq('empleador_id', eid)
        .eq('funcionario_id', p.id);
      this.notificar('Pago / abono registrado.');
      await this.cargarFichaEmpleado(p);
      this.cambio.emit();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo registrar el pago.'), 'error');
    } finally {
      this.guardandoGestion.set(false);
    }
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}
