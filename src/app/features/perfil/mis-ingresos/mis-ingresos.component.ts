import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { SesionService } from '../../../core/services/sesion.service';
import { PlanService } from '../../../core/services/plan.service';
import { planVigente } from '../../../core/utils/planes';
import { UI, mensajeAmigable } from '../../../core/utils/helpers';
import { IconComponent } from '../../../shared/components/icon.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';

export type EstadoTrabajo = 'en_proceso' | 'acabado';
export type EstadoPago = 'en_espera_de_pago' | 'parcial' | 'pagado';
export type FiltroEstado = 'todos' | EstadoTrabajo | EstadoPago;

export interface PersonaVinculada {
  id: string;
  nombre_completo: string;
  codigo_invitacion: string | null;
  rol?: string | null;
  origen: 'equipo' | 'codigo' | 'seguido';
}

export interface RamaOperacion {
  id: string;
  corte_id: string;
  usuario_id: string;
  asignado_a_id?: string | null;
  asignado_nombre?: string | null;
  asignado_codigo?: string | null;
  maquina: string;
  operacion: string;
  cantidad_piezas: number;
  piezas_defecto: number;
  pago_por_pieza: number;
  completada: boolean;
  completada_en: string | null;
  notas?: string | null;
}

export interface DivisionCompaneroBrl {
  id: string;
  corte_id: string;
  creador_id: string;
  participante_id: string | null;
  participante_nombre?: string | null;
  participante_codigo?: string | null;
  es_titular: boolean;
  piezas_asignadas: number;
  monto_brl: number;
  estado_pago: EstadoPago;
  estado_trabajo: EstadoTrabajo;
  estado_aceptacion?: 'pendiente' | 'aceptado';
  permiso_cambio_solicitado?: boolean;
}

export interface CorteManual {
  id: string;
  usuario_id: string;
  moneda?: 'BRL' | 'USDT' | 'USDC';
  descripcion: string;
  taller_nombre: string | null;
  cantidad_piezas: number;
  monto_total: number;
  fecha: string;
  fecha_ingreso: string;
  estado_trabajo: EstadoTrabajo;
  estado_pago: EstadoPago;
  pagado_en: string | null;
  operaciones: RamaOperacion[];
  divisiones: DivisionCompaneroBrl[];
}

interface PresetOperacion {
  etiqueta: string;
  maquina: string;
  operacion: string;
}

@Component({
  selector: 'app-cortes-manuales',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, ToastComponent],
  template: `
    <div class="min-h-[calc(100dvh-var(--header-h,4rem))] bg-stone-50 px-3 pb-8 pt-4 sm:px-1 sm:pt-2 text-slate-900">
      <app-toast [aviso]="aviso()" />

      <div class="mx-auto max-w-4xl space-y-3.5 sm:space-y-4">
        <!-- Encabezado compacto -->
        <header class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <h1 class="truncate text-lg sm:text-xl font-bold">Cortes y cobros (R$)</h1>
            <p class="truncate text-xs text-slate-500">
              Ramas por máquina, equipo conectado, sugeridos y reparto en R$.
            </p>
          </div>

          <button
            type="button"
            [disabled]="bloqueadoPorPlan()"
            (click)="abrirNuevoCorte()"
            [ngClass]="ui.btnPrimario"
            class="!px-3 !py-1.5 !text-xs shrink-0"
          >
            <app-icon nombre="plus" clase="w-4 h-4" />
            <span>Nuevo</span>
          </button>
        </header>

        <!-- Bloqueo plan básico -->
        <div
          *ngIf="bloqueadoPorPlan()"
          class="flex items-center justify-between gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950"
        >
          <div class="flex items-center gap-2 min-w-0">
            <app-icon nombre="lock" clase="w-4 h-4 text-amber-700 shrink-0" />
            <p class="text-xs font-semibold truncate">Bloqueado en plan básico · Requiere plan activo.</p>
          </div>
          <a routerLink="/planes" [ngClass]="ui.btnPrimario" class="!px-3 !py-1.5 !text-xs shrink-0">
            Planes
          </a>
        </div>

        <div
          [attr.aria-disabled]="bloqueadoPorPlan()"
          [ngClass]="bloqueadoPorPlan() ? 'pointer-events-none select-none opacity-45 grayscale-[30%]' : ''"
          class="space-y-3.5 sm:space-y-4 transition-opacity"
        >
          <!-- Filtros y resumen financiero -->
          <section [ngClass]="ui.card" class="space-y-2.5 p-3 sm:p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <select
                id="filtroMes"
                aria-label="Mes de ingreso"
                [disabled]="bloqueadoPorPlan()"
                [ngModel]="mesSeleccionado()"
                (ngModelChange)="mesSeleccionado.set($event)"
                [ngClass]="ui.inputGrande"
                class="!w-auto !py-1 !px-2.5 !text-xs font-semibold"
              >
                <option value="todos">Todos los meses</option>
                <option *ngFor="let m of mesesDisponibles()" [value]="m.clave">
                  {{ m.etiqueta }} ({{ m.cantidad }})
                </option>
              </select>

              <div class="flex flex-wrap gap-1">
                <button
                  type="button"
                  *ngFor="let f of filtrosEstado"
                  [disabled]="bloqueadoPorPlan()"
                  (click)="filtroEstado.set(f.id)"
                  class="rounded-lg px-2 py-1 text-[11px] font-semibold transition"
                  [ngClass]="filtroEstado() === f.id
                    ? 'bg-teal-700 text-white'
                    : 'bg-stone-100 text-slate-600 hover:bg-stone-200'"
                >
                  {{ f.etiqueta }}
                </button>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div class="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-2">
                <p class="text-[10px] font-medium text-slate-500">Acabado</p>
                <p class="text-sm font-extrabold text-teal-800">R$ {{ resumenPeriodo().montoAcabado | number:'1.2-2' }}</p>
              </div>
              <div class="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-2">
                <p class="text-[10px] font-medium text-slate-500">En proceso</p>
                <p class="text-sm font-extrabold text-amber-800">R$ {{ resumenPeriodo().montoEnProceso | number:'1.2-2' }}</p>
              </div>
              <div class="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-2">
                <p class="text-[10px] font-medium text-slate-500">Por cobrar</p>
                <p class="text-sm font-extrabold text-rose-800">R$ {{ resumenPeriodo().porCobrar | number:'1.2-2' }}</p>
              </div>
              <div class="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-2">
                <p class="text-[10px] font-medium text-slate-500">Pagado</p>
                <p class="text-sm font-extrabold text-slate-800">R$ {{ resumenPeriodo().pagado | number:'1.2-2' }}</p>
              </div>
            </div>
          </section>

          <!-- Carrusel superior de cortes -->
          <section [ngClass]="ui.card" class="space-y-2.5 p-3 sm:p-4">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-xs font-bold uppercase tracking-wide text-slate-600">
                Cortes ({{ cortesFiltrados().length }})
              </h2>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  [disabled]="bloqueadoPorPlan() || cortesFiltrados().length === 0"
                  (click)="desplazarCarrusel(-1)"
                  aria-label="Corte anterior"
                  [ngClass]="ui.btnSecundario"
                  class="!p-1.5"
                >
                  <app-icon nombre="chevron-left" clase="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  [disabled]="bloqueadoPorPlan() || cortesFiltrados().length === 0"
                  (click)="desplazarCarrusel(1)"
                  aria-label="Corte siguiente"
                  [ngClass]="ui.btnSecundario"
                  class="!p-1.5"
                >
                  <app-icon nombre="chevron-right" clase="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div *ngIf="cargando()" class="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div class="h-24 animate-pulse rounded-xl bg-stone-200/70"></div>
              <div class="h-24 animate-pulse rounded-xl bg-stone-200/70"></div>
              <div class="h-24 animate-pulse rounded-xl bg-stone-200/70"></div>
            </div>

            <div
              *ngIf="!cargando() && cortesFiltrados().length === 0"
              class="rounded-xl border border-dashed border-stone-300 p-4 text-center text-xs text-slate-500"
            >
              Sin cortes en este filtro.
            </div>

            <div
              #carruselCortes
              *ngIf="!cargando() && cortesFiltrados().length > 0"
              class="flex snap-x snap-mandatory gap-2.5 overflow-x-auto pb-1"
            >
              <button
                type="button"
                *ngFor="let c of cortesFiltrados()"
                [disabled]="bloqueadoPorPlan()"
                (click)="seleccionarCorte(c.id)"
                class="w-56 shrink-0 snap-start rounded-xl border p-3 text-left transition"
                [ngClass]="c.id === corteSeleccionado()?.id
                  ? 'border-teal-700 bg-teal-50/70 ring-1 ring-teal-600'
                  : 'border-stone-200 bg-white hover:border-stone-300'"
              >
                <div class="flex items-start justify-between gap-1.5">
                  <p class="truncate text-xs font-bold text-slate-900">{{ c.descripcion }}</p>
                  <span class="shrink-0 text-[10px] text-slate-400">{{ c.fecha_ingreso }}</span>
                </div>

                <p class="mt-0.5 truncate text-[11px] text-slate-500">
                  {{ c.taller_nombre || 'Sin taller' }} · {{ c.cantidad_piezas }} pzs
                </p>

                <div class="mt-2">
                  <div class="flex items-center justify-between text-[10px] font-semibold">
                    <span class="text-teal-800">{{ progresoCorte(c).pct }}%</span>
                    <span class="text-slate-800">R$ {{ totalCorte(c) | number:'1.2-2' }}</span>
                  </div>
                  <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-200">
                    <div
                      class="h-full rounded-full bg-teal-600 transition-all"
                      [style.width.%]="progresoCorte(c).pct"
                    ></div>
                  </div>
                </div>

                <div class="mt-2 flex flex-wrap items-center gap-1 text-[10px] font-bold">
                  <span
                    class="rounded px-1.5 py-0.5"
                    [ngClass]="c.estado_trabajo === 'acabado'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'"
                  >
                    {{ c.estado_trabajo === 'acabado' ? 'Acabado' : 'En proceso' }}
                  </span>
                  <span
                    class="rounded px-1.5 py-0.5"
                    [ngClass]="c.estado_pago === 'pagado'
                      ? 'bg-teal-100 text-teal-800'
                      : (c.estado_pago === 'parcial' ? 'bg-sky-100 text-sky-800' : 'bg-rose-100 text-rose-800')"
                  >
                    {{ etiquetaPago(c.estado_pago) }}
                  </span>
                </div>
              </button>
            </div>
          </section>

          <!-- Formulario nuevo corte -->
          <section *ngIf="mostrarFormNuevoCorte()" [ngClass]="ui.card" class="space-y-3 border-teal-200 p-3 sm:p-4">
            <div class="flex items-center justify-between">
              <h2 class="text-xs font-bold uppercase tracking-wide text-slate-700">Nuevo corte (R$)</h2>
              <button type="button" (click)="mostrarFormNuevoCorte.set(false)" aria-label="Cerrar formulario" class="p-1 text-slate-500 hover:text-slate-800">
                <app-icon nombre="x" clase="w-4 h-4" />
              </button>
            </div>

            <div class="grid gap-2.5 sm:grid-cols-4">
              <label [ngClass]="ui.etiqueta" class="sm:col-span-2">
                Prenda / Corte
                <input
                  type="text"
                  [(ngModel)]="nuevoCorte.descripcion"
                  placeholder="Ej: Blusa Ribana"
                  [ngClass]="ui.inputGrande"
                  class="!py-1.5 !text-xs"
                />
              </label>

              <label [ngClass]="ui.etiqueta">
                Taller
                <input
                  type="text"
                  [(ngModel)]="nuevoCorte.taller_nombre"
                  placeholder="Ej: Taller Brás"
                  [ngClass]="ui.inputGrande"
                  class="!py-1.5 !text-xs"
                />
              </label>

              <label [ngClass]="ui.etiqueta">
                Fecha
                <input
                  type="date"
                  [(ngModel)]="nuevoCorte.fecha_ingreso"
                  [ngClass]="ui.inputGrande"
                  class="!py-1.5 !text-xs"
                />
              </label>
            </div>

            <div class="flex items-end justify-between gap-2">
              <label [ngClass]="ui.etiqueta" class="w-36">
                Piezas
                <input
                  type="number"
                  min="1"
                  [(ngModel)]="nuevoCorte.cantidad_piezas"
                  [ngClass]="ui.inputGrande"
                  class="!py-1.5 !text-xs"
                />
              </label>

              <div class="flex gap-2">
                <button type="button" (click)="mostrarFormNuevoCorte.set(false)" [ngClass]="ui.btnSecundario" class="!px-3 !py-1.5 !text-xs">
                  Cancelar
                </button>
                <button type="button" [disabled]="guardando()" (click)="crearCorte()" [ngClass]="ui.btnPrimario" class="!px-3 !py-1.5 !text-xs">
                  Crear
                </button>
              </div>
            </div>
          </section>

          <!-- Corte seleccionado -->
          <section *ngIf="corteSeleccionado() as corte" [ngClass]="ui.card" class="space-y-3.5 p-3 sm:p-5">
            <!-- Cabecera del corte con botones compactos -->
            <div class="flex items-start justify-between gap-2 border-b border-stone-200 pb-3">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <h2 class="truncate text-base sm:text-lg font-bold">{{ corte.descripcion }}</h2>
                  <span *ngIf="tieneCompanerosConPermisoRequerido(corte)"
                        class="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 shrink-0">
                    Permiso
                  </span>
                </div>
                <p class="truncate text-xs text-slate-500">
                  {{ corte.taller_nombre || 'Sin taller' }} · {{ corte.cantidad_piezas }} pzs · {{ corte.fecha_ingreso }}
                </p>
              </div>

              <div class="flex items-center gap-1.5 shrink-0">
                <select
                  aria-label="Estado de cobro"
                  [ngModel]="corte.estado_pago"
                  (ngModelChange)="cambiarEstadoPago(corte, $event)"
                  [ngClass]="ui.inputGrande"
                  class="!w-auto !py-1 !px-2 !text-[11px] font-bold"
                >
                  <option value="en_espera_de_pago">Espera pago</option>
                  <option value="parcial">Parcial</option>
                  <option value="pagado">Pagado</option>
                </select>

                <button
                  type="button"
                  [disabled]="guardando()"
                  (click)="intentarEditarCorte(corte)"
                  [title]="tieneCompanerosConPermisoRequerido(corte) ? 'Requiere permiso de compañeros' : 'Editar corte'"
                  aria-label="Editar corte"
                  [ngClass]="ui.btnSecundario"
                  class="!p-1.5"
                >
                  <app-icon nombre="pencil" clase="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  [disabled]="guardando()"
                  (click)="intentarEliminarCorte(corte)"
                  [title]="tieneCompanerosConPermisoRequerido(corte) ? 'Requiere permiso de compañeros' : 'Borrar corte'"
                  aria-label="Borrar corte"
                  [ngClass]="ui.btnPeligro"
                  class="!p-1.5"
                >
                  <app-icon nombre="trash" clase="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <!-- Edición rápida -->
            <div *ngIf="editandoCorteId() === corte.id" class="rounded-xl border border-teal-200 bg-teal-50/50 p-3 space-y-2.5">
              <div class="grid gap-2 sm:grid-cols-3">
                <label [ngClass]="ui.etiqueta">
                  Descripción
                  <input type="text" [(ngModel)]="borradorCorte.descripcion" [ngClass]="ui.inputGrande" class="!py-1 !text-xs" />
                </label>
                <label [ngClass]="ui.etiqueta">
                  Taller
                  <input type="text" [(ngModel)]="borradorCorte.taller_nombre" [ngClass]="ui.inputGrande" class="!py-1 !text-xs" />
                </label>
                <label [ngClass]="ui.etiqueta">
                  Piezas
                  <input type="number" min="1" [(ngModel)]="borradorCorte.cantidad_piezas" [ngClass]="ui.inputGrande" class="!py-1 !text-xs" />
                </label>
              </div>
              <div class="flex justify-end gap-1.5">
                <button type="button" (click)="editandoCorteId.set(null)" [ngClass]="ui.btnSecundario" class="!px-2.5 !py-1 !text-xs">
                  Cancelar
                </button>
                <button type="button" (click)="guardarEdicionCorte(corte)" [disabled]="guardando()" [ngClass]="ui.btnPrimario" class="!px-2.5 !py-1 !text-xs">
                  Guardar
                </button>
              </div>
            </div>

            <!-- Solicitud de permiso si hay compañeros asignados/aceptados -->
            <div *ngIf="tieneCompanerosConPermisoRequerido(corte)"
                 class="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              <span>Corte con compañeros: pide permiso para editar o borrar.</span>
              <button type="button" (click)="solicitarPermisoCambioCorte(corte)" [disabled]="guardando()"
                      [ngClass]="ui.btnSecundario" class="!px-2.5 !py-1 !text-[11px] shrink-0">
                Pedir permiso
              </button>
            </div>

            <!-- Barra de progreso compacta -->
            <div class="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50 p-3">
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="font-extrabold text-slate-900">
                  {{ progresoCorte(corte).pct }}% · {{ progresoCorte(corte).ramasHechas }}/{{ progresoCorte(corte).ramasTotal }} ramas
                </span>
                <span class="font-bold text-teal-800">
                  Listo: R$ {{ progresoCorte(corte).montoHecho | number:'1.2-2' }} / R$ {{ totalCorte(corte) | number:'1.2-2' }}
                </span>
              </div>
              <div class="h-2 overflow-hidden rounded-full bg-stone-200">
                <div
                  class="h-full rounded-full transition-[width] duration-300"
                  [ngClass]="progresoCorte(corte).pct === 100 ? 'bg-emerald-600' : 'bg-teal-600'"
                  [style.width.%]="progresoCorte(corte).pct"
                ></div>
              </div>
            </div>

            <!-- PANEL DESPLEGABLE (DROPDOWN / ACORDEÓN): EQUIPO, CÓDIGO ID, SUGERIDOS Y REPARTO R$ -->
            <div class="rounded-xl border border-stone-200 bg-white">
              <button
                type="button"
                (click)="repartoAbierto.set(!repartoAbierto())"
                class="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
              >
                <div class="flex items-center gap-2 min-w-0">
                  <app-icon nombre="users" clase="w-4 h-4 text-teal-700 shrink-0" />
                  <span class="text-xs font-bold text-slate-900 truncate">
                    Equipo y reparto R$ ({{ companerosDeCorte(corte).length }} · Restante R$ {{ restanteDividirBrl(corte) | number:'1.2-2' }})
                  </span>
                </div>
                <app-icon
                  nombre="chevron-down"
                  clase="w-4 h-4 text-slate-500 transition-transform shrink-0"
                  [ngClass]="repartoAbierto() ? 'rotate-180' : ''"
                />
              </button>

              <div *ngIf="repartoAbierto()" class="space-y-3 border-t border-stone-100 p-3">
                <!-- Buscar por Código ID + Invitación sin cuenta -->
                <div class="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    [(ngModel)]="codigoBusqueda"
                    [name]="'busq_cod_' + corte.id"
                    placeholder="Código ID (PRT-XXXXXX)"
                    [ngClass]="ui.inputGrande"
                    class="!w-40 sm:!w-44 !py-1.5 !text-xs font-mono uppercase"
                  />
                  <button
                    type="button"
                    (click)="buscarCompaneroPorCodigo(corte)"
                    [disabled]="buscandoCodigo() || guardando()"
                    [ngClass]="ui.btnOscuro"
                    class="!px-2.5 !py-1.5 !text-xs"
                  >
                    <app-icon nombre="user-plus" clase="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    (click)="copiarInvitacionSinCuenta(corte)"
                    [ngClass]="ui.btnSecundario"
                    class="!px-2.5 !py-1.5 !text-[11px]"
                  >
                    Invitar sin cuenta
                  </button>
                  <span class="ml-auto text-[11px] text-slate-500">Cupo: {{ topeCompanerosTexto() }}</span>
                </div>

                <!-- Funcionarios conectados del equipo (no agregados aún al corte) para sumar rápido -->
                <div *ngIf="equipoNoEnCorte(corte).length > 0" class="space-y-1.5">
                  <p class="text-[11px] font-bold text-slate-600">Tu equipo conectado:</p>
                  <div class="flex snap-x gap-1.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      *ngFor="let eq of equipoNoEnCorte(corte)"
                      (click)="agregarPersonaAlCorte(corte, eq)"
                      [disabled]="guardando()"
                      class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-[11px] font-semibold text-teal-900 hover:bg-teal-100"
                    >
                      <app-icon nombre="plus" clase="w-3 h-3" />
                      <span>{{ eq.nombre_completo }}</span>
                    </button>
                  </div>
                </div>

                <!-- Lista de compañeros en el corte y montos en R$ -->
                <div *ngIf="corte.divisiones.length > 0" class="space-y-1.5">
                  <div *ngFor="let div of corte.divisiones"
                       class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-stone-50/60 px-2.5 py-2 text-xs">
                    <div class="min-w-0">
                      <p class="truncate font-bold text-slate-900">
                        {{ div.participante_nombre || (div.es_titular ? 'Tú' : 'Compañero') }}
                        <span *ngIf="div.participante_codigo" class="font-mono text-[10px] text-teal-800">
                          · {{ div.participante_codigo }}
                        </span>
                      </p>
                    </div>

                    <div class="flex items-center gap-1.5">
                      <input type="number" min="0" [(ngModel)]="div.piezas_asignadas" aria-label="Piezas asignadas"
                             placeholder="Pzs" class="w-14 rounded border border-stone-300 bg-white px-1.5 py-1 text-xs" />
                      <input type="number" min="0" step="0.01" [(ngModel)]="div.monto_brl" aria-label="Monto en R$"
                             placeholder="R$" class="w-20 rounded border border-stone-300 bg-white px-1.5 py-1 text-xs font-bold" />
                      <button type="button" (click)="guardarDivision(corte, div)" [disabled]="guardando()"
                              aria-label="Guardar división" class="rounded p-1 text-teal-700 hover:bg-teal-50">
                        <app-icon nombre="check" clase="w-4 h-4" />
                      </button>
                      <button *ngIf="!div.es_titular" type="button" (click)="quitarDivision(corte, div)"
                              [disabled]="guardando()" aria-label="Quitar compañero" class="rounded p-1 text-rose-600 hover:bg-rose-50">
                        <app-icon nombre="trash" clase="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                <!-- Sugerencias al final: personas que sigues -->
                <div *ngIf="seguidosSugeridos(corte).length > 0" class="space-y-1.5 border-t border-stone-100 pt-2">
                  <p class="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Sugeridos (seguidos)
                  </p>
                  <div class="flex snap-x gap-1.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      *ngFor="let seg of seguidosSugeridos(corte)"
                      (click)="agregarPersonaAlCorte(corte, seg)"
                      [disabled]="guardando()"
                      class="inline-flex shrink-0 items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-teal-600 hover:text-teal-800"
                    >
                      <app-icon nombre="plus" clase="w-3 h-3" />
                      <span>{{ seg.nombre_completo }}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Ramas por máquina y operación -->
            <div class="space-y-2">
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-xs font-bold uppercase tracking-wide text-slate-600">Ramas</h3>
                <button
                  type="button"
                  [disabled]="bloqueadoPorPlan() || guardando()"
                  (click)="agregarRama(corte)"
                  [ngClass]="ui.btnPrimario"
                  class="!px-2.5 !py-1 !text-xs"
                >
                  <app-icon nombre="plus" clase="w-3.5 h-3.5" />
                  <span>Rama</span>
                </button>
              </div>

              <!-- Carrusel de atajos rápidos -->
              <div class="flex snap-x gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  *ngFor="let p of presetsOperacion"
                  [disabled]="bloqueadoPorPlan() || guardando()"
                  (click)="agregarRama(corte, p)"
                  class="shrink-0 snap-start rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-600 hover:text-teal-800"
                >
                  + {{ p.etiqueta }}
                </button>
              </div>
            </div>

            <div
              *ngIf="corte.operaciones.length === 0"
              class="rounded-xl border border-dashed border-stone-300 p-4 text-center text-xs text-slate-500"
            >
              Sin ramas todavía.
            </div>

            <div class="space-y-2.5">
              <div
                *ngFor="let op of corte.operaciones"
                class="rounded-xl border p-3 transition"
                [ngClass]="op.completada
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : 'border-stone-200 bg-white'"
              >
                <div class="flex items-center justify-between gap-2 pb-2">
                  <button
                    type="button"
                    [disabled]="bloqueadoPorPlan() || guardando()"
                    (click)="alternarCompletada(corte, op)"
                    class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition"
                    [ngClass]="op.completada
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'border border-stone-300 bg-stone-100 text-slate-800 hover:bg-stone-200'"
                  >
                    <app-icon [nombre]="op.completada ? 'check' : 'circle'" clase="w-3.5 h-3.5" />
                    <span>{{ op.completada ? 'Acabado' : 'Marcar' }}</span>
                  </button>

                  <div class="flex items-center gap-2">
                    <span class="text-xs font-extrabold text-slate-900">
                      R$ {{ subtotalRama(op) | number:'1.2-2' }}
                    </span>
                    <button
                      type="button"
                      [disabled]="bloqueadoPorPlan() || guardando()"
                      (click)="guardarRama(corte, op)"
                      title="Guardar rama"
                      aria-label="Guardar rama"
                      class="rounded p-1 text-teal-700 hover:bg-teal-50"
                    >
                      <app-icon nombre="check" clase="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      [disabled]="bloqueadoPorPlan() || guardando()"
                      (click)="eliminarRama(corte, op)"
                      title="Eliminar rama"
                      aria-label="Eliminar rama"
                      class="rounded p-1 text-rose-600 hover:bg-rose-50"
                    >
                      <app-icon nombre="trash" clase="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-2 sm:grid-cols-6">
                  <label [ngClass]="ui.etiqueta">
                    Máquina
                    <select
                      [ngModel]="op.maquina"
                      (ngModelChange)="op.maquina = $event"
                      [name]="'maq_' + op.id"
                      [ngClass]="ui.inputGrande"
                      class="!py-1 !px-2 !text-xs"
                    >
                      <option value="Overlock">Overlock</option>
                      <option value="Galonera">Galonera</option>
                      <option value="Recta">Recta</option>
                      <option value="Botonera">Botonera</option>
                      <option value="Manual / Acabado">Manual</option>
                    </select>
                  </label>

                  <label [ngClass]="ui.etiqueta">
                    Operación
                    <input
                      type="text"
                      [ngModel]="op.operacion"
                      (ngModelChange)="op.operacion = $event"
                      [name]="'op_' + op.id"
                      placeholder="Cuello, mangas..."
                      [ngClass]="ui.inputGrande"
                      class="!py-1 !px-2 !text-xs"
                    />
                  </label>

                  <label [ngClass]="ui.etiqueta" class="col-span-2 sm:col-span-1">
                    Asignado a
                    <select
                      [ngModel]="op.asignado_a_id ?? null"
                      (ngModelChange)="alCambiarAsignadoRama(corte, op, $event)"
                      [name]="'asig_' + op.id"
                      [ngClass]="ui.inputGrande"
                      class="!py-1 !px-2 !text-xs"
                    >
                      <option [ngValue]="null">Yo / Libre</option>
                      <option *ngFor="let p of opcionesAsignacionRama(corte)" [ngValue]="p.id">
                        {{ p.nombre_completo }} ({{ p.origen === 'equipo' ? 'Equipo' : (p.origen === 'seguido' ? 'Seguido' : 'ID') }})
                      </option>
                    </select>
                  </label>

                  <label [ngClass]="ui.etiqueta">
                    Piezas
                    <input
                      type="number"
                      min="0"
                      [ngModel]="op.cantidad_piezas"
                      (ngModelChange)="op.cantidad_piezas = $event"
                      [name]="'pzs_' + op.id"
                      [ngClass]="ui.inputGrande"
                      class="!py-1 !px-2 !text-xs"
                    />
                  </label>

                  <label [ngClass]="ui.etiqueta">
                    R$ / pieza
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      [ngModel]="op.pago_por_pieza"
                      (ngModelChange)="op.pago_por_pieza = $event"
                      [name]="'val_' + op.id"
                      [ngClass]="ui.inputGrande"
                      class="!py-1 !px-2 !text-xs"
                    />
                  </label>

                  <label [ngClass]="ui.etiqueta">
                    Defectos
                    <input
                      type="number"
                      min="0"
                      [ngModel]="op.piezas_defecto"
                      (ngModelChange)="op.piezas_defecto = $event"
                      [name]="'def_' + op.id"
                      [ngClass]="ui.inputGrande"
                      class="!py-1 !px-2 !text-xs"
                    />
                  </label>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  `,
})
export class CortesManualesComponent implements OnInit {
  readonly ui = UI;

  @Input() oficinaId: string | null = null;
  @Output() totalCambio = new EventEmitter<number>();

  @ViewChild('carruselCortes') carruselRef?: ElementRef<HTMLDivElement>;

  private supabaseService = inject(SupabaseService);
  private sesion = inject(SesionService);
  private planService = inject(PlanService);

  private get db() {
    return this.supabaseService.supabase;
  }

  private uidCargado = '';

  cargando = signal(true);
  guardando = signal(false);
  buscandoCodigo = signal(false);
  repartoAbierto = signal(true);
  aviso = signal<Aviso | null>(null);

  cortes = signal<CorteManual[]>([]);
  equipoConectado = signal<PersonaVinculada[]>([]);
  seguidos = signal<PersonaVinculada[]>([]);

  corteSeleccionadoId = signal<string | null>(null);
  mesSeleccionado = signal<string>('todos');
  filtroEstado = signal<FiltroEstado>('todos');
  mostrarFormNuevoCorte = signal(false);
  editandoCorteId = signal<string | null>(null);

  codigoBusqueda = '';
  borradorCorte = {
    descripcion: '',
    taller_nombre: '',
    cantidad_piezas: 1,
  };

  nuevoCorte = {
    descripcion: '',
    taller_nombre: '',
    fecha_ingreso: new Date().toISOString().slice(0, 10),
    cantidad_piezas: 50,
  };

  readonly filtrosEstado: { id: FiltroEstado; etiqueta: string }[] = [
    { id: 'todos', etiqueta: 'Todos' },
    { id: 'en_proceso', etiqueta: 'En proceso' },
    { id: 'acabado', etiqueta: 'Acabados' },
    { id: 'en_espera_de_pago', etiqueta: 'Espera pago' },
    { id: 'pagado', etiqueta: 'Pagados' },
  ];

  readonly presetsOperacion: PresetOperacion[] = [
    { etiqueta: 'Overlock · Mangas/cuerpo', maquina: 'Overlock', operacion: 'Mangas y cuerpo' },
    { etiqueta: 'Galonera · Cuello', maquina: 'Galonera', operacion: 'Unir cuello' },
    { etiqueta: 'Galonera · Ruedo', maquina: 'Galonera', operacion: 'Ruedo / bainha' },
    { etiqueta: 'Recta · Pespunte', maquina: 'Recta', operacion: 'Pespunte' },
  ];

  bloqueadoPorPlan = computed(() => {
    const perfil = this.sesion.usuario();
    if (!perfil) return true;
    const vigente = planVigente(perfil.plan, perfil.plan_vigente_hasta);
    return !vigente || vigente === 'basico';
  });

  topeCompanerosTexto = computed(() => this.planService.tope(this.planService.maxCompanerosCorte()));

  mesesDisponibles = computed(() => {
    const mapa = new Map<string, { clave: string; etiqueta: string; cantidad: number }>();
    for (const c of this.cortes()) {
      const clave = (c.fecha_ingreso || c.fecha || '').slice(0, 7);
      if (!clave) continue;
      const actual = mapa.get(clave);
      if (actual) {
        actual.cantidad += 1;
      } else {
        const [anio, mes] = clave.split('-');
        const fechaObj = new Date(Number(anio), Number(mes) - 1, 1);
        const etiqueta = fechaObj.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
        mapa.set(clave, { clave, etiqueta, cantidad: 1 });
      }
    }
    return Array.from(mapa.values()).sort((a, b) => b.clave.localeCompare(a.clave));
  });

  cortesFiltrados = computed(() => {
    const mes = this.mesSeleccionado();
    const estado = this.filtroEstado();

    return this.cortes().filter(c => {
      const claveMes = (c.fecha_ingreso || c.fecha || '').slice(0, 7);
      if (mes !== 'todos' && claveMes !== mes) return false;

      if (estado === 'en_proceso' || estado === 'acabado') {
        return c.estado_trabajo === estado;
      }
      if (estado === 'en_espera_de_pago' || estado === 'parcial' || estado === 'pagado') {
        return c.estado_pago === estado;
      }
      return true;
    });
  });

  corteSeleccionado = computed(() => {
    const lista = this.cortesFiltrados();
    if (!lista.length) return null;
    const id = this.corteSeleccionadoId();
    return lista.find(c => c.id === id) ?? lista[0];
  });

  resumenPeriodo = computed(() => {
    let montoAcabado = 0;
    let montoEnProceso = 0;
    let porCobrar = 0;
    let pagado = 0;

    for (const c of this.cortesFiltrados()) {
      const prog = this.progresoCorte(c);
      const total = this.totalCorte(c);
      montoAcabado += prog.montoHecho;
      montoEnProceso += prog.montoPendiente;

      if (c.estado_pago === 'pagado') {
        pagado += total;
      } else {
        porCobrar += total;
      }
    }

    return { montoAcabado, montoEnProceso, porCobrar, pagado };
  });

  constructor() {
    effect(() => {
      const uid = this.oficinaId || this.sesion.usuario()?.id || '';
      if (uid && uid !== this.uidCargado) {
        this.uidCargado = uid;
        void this.cargarDatos(uid);
      }
    });
  }

  async ngOnInit() {
    await this.planService.cargar();
    if (!this.uidCargado) {
      await this.cargarDatos();
    }
  }

  private async resolverUsuarioId(forzado?: string): Promise<string | null> {
    if (forzado) return forzado;
    if (this.oficinaId) return this.oficinaId;
    const desdeSesion = this.sesion.usuario()?.id;
    if (desdeSesion) return desdeSesion;
    const { data: { user } } = await this.db.auth.getUser();
    return user?.id ?? null;
  }

  private emitirTotalGlobal(lista: CorteManual[] = this.cortes()) {
    const suma = lista.reduce((acc, c) => acc + this.totalCorte(c), 0);
    this.totalCambio.emit(Number(suma.toFixed(2)));
  }

  companerosDeCorte(corte: CorteManual): DivisionCompaneroBrl[] {
    return (corte.divisiones ?? []).filter(d => !d.es_titular);
  }

  /** Funcionarios conectados en `empleados` que aún no están en `corte.divisiones`. */
  equipoNoEnCorte(corte: CorteManual): PersonaVinculada[] {
    const idsEnCorte = new Set((corte.divisiones ?? []).map(d => d.participante_id).filter(Boolean));
    return this.equipoConectado().filter(p => !idsEnCorte.has(p.id));
  }

  /** Sugeridos al final: personas seguidas en `seguidores` que no están ya en equipo ni en el corte. */
  seguidosSugeridos(corte: CorteManual): PersonaVinculada[] {
    const idsEnCorte = new Set((corte.divisiones ?? []).map(d => d.participante_id).filter(Boolean));
    const idsEquipo = new Set(this.equipoConectado().map(p => p.id));
    return this.seguidos().filter(p => !idsEnCorte.has(p.id) && !idsEquipo.has(p.id));
  }

  /** Personas disponibles para asignar en una rama: compañeros en el corte + equipo conectado + seguidos sugeridos. */
  opcionesAsignacionRama(corte: CorteManual): PersonaVinculada[] {
    const mapa = new Map<string, PersonaVinculada>();

    for (const div of this.companerosDeCorte(corte)) {
      if (div.participante_id) {
        mapa.set(div.participante_id, {
          id: div.participante_id,
          nombre_completo: div.participante_nombre || div.participante_codigo || 'Compañero',
          codigo_invitacion: div.participante_codigo ?? null,
          origen: 'codigo',
        });
      }
    }

    for (const eq of this.equipoConectado()) {
      if (!mapa.has(eq.id)) mapa.set(eq.id, eq);
    }

    for (const seg of this.seguidos()) {
      if (!mapa.has(seg.id)) mapa.set(seg.id, seg);
    }

    return Array.from(mapa.values());
  }

  tieneCompanerosConPermisoRequerido(corte: CorteManual): boolean {
    const comps = this.companerosDeCorte(corte);
    return comps.some(
      c => c.estado_aceptacion === 'aceptado' || !!c.participante_id || !c.es_titular
    ) && comps.length > 0;
  }

  totalDivididoBrl(corte: CorteManual): number {
    return (corte.divisiones ?? []).reduce((acc, d) => acc + Number(d.monto_brl || 0), 0);
  }

  restanteDividirBrl(corte: CorteManual): number {
    return Math.max(0, Number((this.totalCorte(corte) - this.totalDivididoBrl(corte)).toFixed(2)));
  }

  async cargarDatos(uidForzado?: string) {
    this.cargando.set(true);
    try {
      const uid = await this.resolverUsuarioId(uidForzado);
      if (!uid) {
        this.cargando.set(false);
        return;
      }
      this.uidCargado = uid;

      const [cortesRes, opsRes, divRes, empRes, segRes] = await Promise.all([
        this.db
          .from('cortes_manuales')
          .select('*')
          .eq('usuario_id', uid)
          .order('fecha_ingreso', { ascending: false }),
        this.db
          .from('cortes_manuales_operaciones')
          .select('*')
          .eq('usuario_id', uid)
          .order('created_at', { ascending: true }),
        this.db
          .from('cortes_manuales_divisiones')
          .select('*')
          .eq('creador_id', uid)
          .order('created_at', { ascending: true }),
        this.db
          .from('empleados')
          .select('funcionario_id, estado')
          .eq('empleador_id', uid)
          .eq('estado', 'Activo'),
        this.db
          .from('seguidores')
          .select('seguido_id')
          .eq('seguidor_id', uid),
      ]);

      if (cortesRes.error) throw cortesRes.error;
      if (opsRes.error) throw opsRes.error;

      const idsEquipo = Array.from(
        new Set(((empRes.data ?? []) as any[]).map(e => e.funcionario_id).filter(Boolean))
      );
      const idsSeguidos = Array.from(
        new Set(((segRes.data ?? []) as any[]).map(s => s.seguido_id).filter(Boolean))
      );
      const idsParticipantesDiv = Array.from(
        new Set(((divRes.data ?? []) as any[]).map(d => d.participante_id).filter(Boolean))
      );
      const idsAsignadosOps = Array.from(
        new Set(((opsRes.data ?? []) as any[]).map(o => o.asignado_a_id).filter(Boolean))
      );

      const todosIdsPerfiles = Array.from(
        new Set([...idsEquipo, ...idsSeguidos, ...idsParticipantesDiv, ...idsAsignadosOps])
      );

      const perfilesMap = new Map<string, { nombre_completo: string; codigo_invitacion: string | null; rol?: string | null }>();
      if (todosIdsPerfiles.length > 0) {
        const { data: profs } = await this.db
          .from('perfiles')
          .select('id, nombre_completo, codigo_invitacion, rol')
          .in('id', todosIdsPerfiles);

        for (const p of (profs ?? []) as any[]) {
          perfilesMap.set(p.id, {
            nombre_completo: p.nombre_completo,
            codigo_invitacion: p.codigo_invitacion ?? null,
            rol: p.rol ?? null,
          });
        }
      }

      this.equipoConectado.set(
        idsEquipo.map(id => {
          const p = perfilesMap.get(id);
          return {
            id,
            nombre_completo: p?.nombre_completo || 'Funcionario',
            codigo_invitacion: p?.codigo_invitacion ?? null,
            rol: p?.rol ?? 'funcionario',
            origen: 'equipo' as const,
          };
        })
      );

      this.seguidos.set(
        idsSeguidos.map(id => {
          const p = perfilesMap.get(id);
          return {
            id,
            nombre_completo: p?.nombre_completo || 'Usuario seguido',
            codigo_invitacion: p?.codigo_invitacion ?? null,
            rol: p?.rol ?? null,
            origen: 'seguido' as const,
          };
        })
      );

      const opsPorCorte = new Map<string, RamaOperacion[]>();
      for (const rawOp of (opsRes.data ?? []) as any[]) {
        const asigProf = rawOp.asignado_a_id ? perfilesMap.get(rawOp.asignado_a_id) : undefined;
        const op: RamaOperacion = {
          ...rawOp,
          asignado_a_id: rawOp.asignado_a_id ?? null,
          asignado_nombre: asigProf?.nombre_completo ?? null,
          asignado_codigo: asigProf?.codigo_invitacion ?? null,
        };
        const arr = opsPorCorte.get(op.corte_id) ?? [];
        arr.push(op);
        opsPorCorte.set(op.corte_id, arr);
      }

      const divPorCorte = new Map<string, DivisionCompaneroBrl[]>();
      if (!divRes.error) {
        for (const d of (divRes.data ?? []) as DivisionCompaneroBrl[]) {
          const prof = d.participante_id ? perfilesMap.get(d.participante_id) : undefined;
          const arr = divPorCorte.get(d.corte_id) ?? [];
          arr.push({
            ...d,
            participante_nombre: d.participante_nombre || prof?.nombre_completo || null,
            participante_codigo: d.participante_codigo || prof?.codigo_invitacion || null,
          });
          divPorCorte.set(d.corte_id, arr);
        }
      }

      const combinados: CorteManual[] = ((cortesRes.data ?? []) as any[]).map(row => ({
        id: row.id,
        usuario_id: row.usuario_id,
        moneda: row.moneda ?? 'BRL',
        descripcion: row.descripcion,
        taller_nombre: row.taller_nombre ?? null,
        cantidad_piezas: Number(row.cantidad_piezas ?? 0),
        monto_total: Number(row.monto_total ?? 0),
        fecha: row.fecha ?? (row.fecha_ingreso || new Date().toISOString().slice(0, 10)),
        fecha_ingreso: row.fecha_ingreso ?? row.fecha ?? new Date().toISOString().slice(0, 10),
        estado_trabajo: (row.estado_trabajo as EstadoTrabajo) || 'en_proceso',
        estado_pago: (row.estado_pago as EstadoPago) || 'en_espera_de_pago',
        pagado_en: row.pagado_en ?? null,
        operaciones: opsPorCorte.get(row.id) ?? [],
        divisiones: divPorCorte.get(row.id) ?? [],
      }));

      this.cortes.set(combinados);
      this.emitirTotalGlobal(combinados);

      if (combinados.length && !this.corteSeleccionadoId()) {
        this.corteSeleccionadoId.set(combinados[0].id);
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar los cortes manuales.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  seleccionarCorte(id: string) {
    this.corteSeleccionadoId.set(id);
    this.editandoCorteId.set(null);
  }

  desplazarCarrusel(direccion: -1 | 1) {
    const el = this.carruselRef?.nativeElement;
    if (!el) return;
    el.scrollBy({ left: direccion * 260, behavior: 'smooth' });
  }

  abrirNuevoCorte() {
    if (this.bloqueadoPorPlan()) return;
    this.mostrarFormNuevoCorte.set(true);
  }

  intentarEditarCorte(corte: CorteManual) {
    if (this.bloqueadoPorPlan()) return;
    if (this.tieneCompanerosConPermisoRequerido(corte)) {
      this.notificar('Este corte ya tiene compañeros asignados. Pide permiso antes de editarlo.', 'error');
      return;
    }
    this.editandoCorteId.set(corte.id);
    this.borradorCorte = {
      descripcion: corte.descripcion,
      taller_nombre: corte.taller_nombre ?? '',
      cantidad_piezas: corte.cantidad_piezas,
    };
  }

  async guardarEdicionCorte(corte: CorteManual) {
    if (this.bloqueadoPorPlan()) return;
    if (this.tieneCompanerosConPermisoRequerido(corte)) {
      this.notificar('No se puede editar directamente un corte con compañeros.', 'error');
      return;
    }
    const desc = this.borradorCorte.descripcion.trim();
    if (!desc) {
      this.notificar('La descripción no puede estar vacía.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const piezas = Math.max(1, Number(this.borradorCorte.cantidad_piezas || 1));
      const taller = this.borradorCorte.taller_nombre.trim() || null;
      const { error } = await this.db
        .from('cortes_manuales')
        .update({ descripcion: desc, taller_nombre: taller, cantidad_piezas: piezas })
        .eq('id', corte.id);

      if (error) throw error;

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, descripcion: desc, taller_nombre: taller, cantidad_piezas: piezas }
            : c
        )
      );
      this.editandoCorteId.set(null);
      this.notificar('Corte actualizado.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo editar el corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async intentarEliminarCorte(corte: CorteManual) {
    if (this.bloqueadoPorPlan()) return;
    if (this.tieneCompanerosConPermisoRequerido(corte)) {
      this.notificar('Este corte tiene compañeros. Solicita permiso antes de eliminarlo.', 'error');
      return;
    }

    if (!confirm(`¿Borrar "${corte.descripcion}"?`)) return;

    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales')
        .delete()
        .eq('id', corte.id);

      if (error) throw error;

      this.cortes.update(lista => {
        const filtrada = lista.filter(c => c.id !== corte.id);
        this.emitirTotalGlobal(filtrada);
        if (this.corteSeleccionadoId() === corte.id) {
          this.corteSeleccionadoId.set(filtrada[0]?.id ?? null);
        }
        return filtrada;
      });
      this.notificar('Corte eliminado.', 'ok');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar el corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async solicitarPermisoCambioCorte(corte: CorteManual) {
    this.guardando.set(true);
    try {
      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? {
                ...c,
                divisiones: c.divisiones.map(d =>
                  d.es_titular ? d : { ...d, permiso_cambio_solicitado: true }
                ),
              }
            : c
        )
      );
      this.notificar('Permiso solicitado a los compañeros.');
    } finally {
      this.guardando.set(false);
    }
  }

  async agregarPersonaAlCorte(corte: CorteManual, persona: PersonaVinculada) {
    const cupo = this.planService.puedeAgregarCompaneroCorte(this.companerosDeCorte(corte).length);
    if (!cupo.ok) {
      this.notificar(cupo.motivo || 'Alcanzaste el límite de compañeros de tu plan.', 'error');
      return;
    }
    if (persona.id === corte.usuario_id) return;
    if (corte.divisiones.some(d => d.participante_id === persona.id)) {
      this.notificar('Ya está agregado en este corte.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const { data: insertada, error } = await this.db
        .from('cortes_manuales_divisiones')
        .insert({
          corte_id: corte.id,
          creador_id: corte.usuario_id,
          participante_id: persona.id,
          es_titular: false,
          piezas_asignadas: 0,
          monto_brl: 0,
          estado_pago: 'en_espera_de_pago' as EstadoPago,
          estado_trabajo: 'en_proceso' as EstadoTrabajo,
        })
        .select('*')
        .single();

      if (error) throw error;

      const registro: DivisionCompaneroBrl = {
        ...insertada,
        participante_nombre: persona.nombre_completo,
        participante_codigo: persona.codigo_invitacion,
        estado_aceptacion: 'pendiente',
      };

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id ? { ...c, divisiones: [...c.divisiones, registro] } : c
        )
      );
      this.notificar(`${persona.nombre_completo} agregado al corte.`);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo agregar al corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async buscarCompaneroPorCodigo(corte: CorteManual) {
    const codigo = this.codigoBusqueda.trim().toUpperCase();
    if (!codigo) {
      this.notificar('Ingresa el código ID (ej. PRT-XXXXXX).', 'error');
      return;
    }

    this.buscandoCodigo.set(true);
    try {
      const { data, error } = await this.db.rpc('buscar_perfil_por_codigo', { p_codigo: codigo });
      if (error) throw error;

      const perfil = Array.isArray(data) ? data[0] : data;
      if (!perfil?.id) {
        this.notificar('No se encontró un perfil con ese código ID.', 'error');
        return;
      }

      await this.agregarPersonaAlCorte(corte, {
        id: perfil.id,
        nombre_completo: perfil.nombre_completo,
        codigo_invitacion: perfil.codigo_invitacion ?? null,
        origen: 'codigo',
      });
      this.codigoBusqueda = '';
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo buscar por código ID.'), 'error');
    } finally {
      this.buscandoCodigo.set(false);
    }
  }

  async copiarInvitacionSinCuenta(corte: CorteManual) {
    const texto = `¡Hola! Sumémonos al corte "${corte.descripcion}" en R$. Crea tu cuenta y pásame tu Código ID (PRT-XXXXXX).`;
    try {
      await navigator.clipboard.writeText(texto);
      this.notificar('Invitación copiada.');
    } catch {
      this.notificar('No se pudo copiar.', 'error');
    }
  }

  async guardarDivision(corte: CorteManual, div: DivisionCompaneroBrl) {
    this.guardando.set(true);
    try {
      const piezas = Math.max(0, Number(div.piezas_asignadas || 0));
      const monto = Math.max(0, Number(div.monto_brl || 0));
      const { error } = await this.db
        .from('cortes_manuales_divisiones')
        .update({ piezas_asignadas: piezas, monto_brl: monto })
        .eq('id', div.id);

      if (error) throw error;
      this.notificar('Reparto en R$ guardado.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar el reparto.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async quitarDivision(corte: CorteManual, div: DivisionCompaneroBrl) {
    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales_divisiones')
        .delete()
        .eq('id', div.id);

      if (error) throw error;
      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, divisiones: c.divisiones.filter(x => x.id !== div.id) }
            : c
        )
      );
      this.notificar('Quitado del corte.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo quitar.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  alCambiarAsignadoRama(corte: CorteManual, op: RamaOperacion, participanteId: string | null) {
    const persona = this.opcionesAsignacionRama(corte).find(p => p.id === participanteId);
    op.asignado_a_id = participanteId;
    op.asignado_nombre = persona?.nombre_completo ?? null;
    op.asignado_codigo = persona?.codigo_invitacion ?? null;
  }

  subtotalRama(op: RamaOperacion): number {
    const piezasValidas = Math.max(0, Number(op.cantidad_piezas || 0) - Number(op.piezas_defecto || 0));
    return Number((piezasValidas * Number(op.pago_por_pieza || 0)).toFixed(2));
  }

  totalCorte(corte: CorteManual): number {
    if (!corte.operaciones.length) return Number(corte.monto_total || 0);
    return corte.operaciones.reduce((acc, op) => acc + this.subtotalRama(op), 0);
  }

  progresoCorte(corte: CorteManual) {
    const ops = corte.operaciones;
    if (!ops.length) {
      const pct = corte.estado_trabajo === 'acabado' ? 100 : 0;
      const total = Number(corte.monto_total || 0);
      return {
        pct,
        ramasHechas: 0,
        ramasTotal: 0,
        piezasHechas: corte.estado_trabajo === 'acabado' ? corte.cantidad_piezas : 0,
        montoHecho: corte.estado_trabajo === 'acabado' ? total : 0,
        montoPendiente: corte.estado_trabajo === 'acabado' ? 0 : total,
      };
    }

    const hechas = ops.filter(o => o.completada);
    const piezasHechas = hechas.reduce(
      (acc, o) => acc + Math.max(0, Number(o.cantidad_piezas || 0) - Number(o.piezas_defecto || 0)),
      0
    );
    const montoHecho = hechas.reduce((acc, o) => acc + this.subtotalRama(o), 0);
    const montoTotal = ops.reduce((acc, o) => acc + this.subtotalRama(o), 0);
    const montoPendiente = Math.max(0, Number((montoTotal - montoHecho).toFixed(2)));
    const pct = Math.round((hechas.length / ops.length) * 100);

    return {
      pct,
      ramasHechas: hechas.length,
      ramasTotal: ops.length,
      piezasHechas,
      montoHecho,
      montoPendiente,
    };
  }

  etiquetaPago(estado: EstadoPago): string {
    switch (estado) {
      case 'pagado':
        return 'Pagado';
      case 'parcial':
        return 'Parcial';
      default:
        return 'Espera pago';
    }
  }

  async crearCorte() {
    if (this.bloqueadoPorPlan()) return;
    const desc = this.nuevoCorte.descripcion.trim();
    if (!desc) {
      this.notificar('Escribe el nombre del corte.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const uid = await this.resolverUsuarioId();
      if (!uid) return;

      const payload = {
        usuario_id: uid,
        moneda: 'BRL',
        descripcion: desc,
        taller_nombre: this.nuevoCorte.taller_nombre.trim() || null,
        cantidad_piezas: Math.max(1, Number(this.nuevoCorte.cantidad_piezas || 1)),
        monto_total: 0,
        fecha: this.nuevoCorte.fecha_ingreso,
        fecha_ingreso: this.nuevoCorte.fecha_ingreso,
        estado_trabajo: 'en_proceso' as EstadoTrabajo,
        estado_pago: 'en_espera_de_pago' as EstadoPago,
      };

      const { data, error } = await this.db
        .from('cortes_manuales')
        .insert(payload)
        .select('*')
        .single();

      if (error) throw error;

      const nuevo: CorteManual = {
        ...data,
        operaciones: [],
        divisiones: [],
      };

      this.cortes.update(prev => {
        const actualizada = [nuevo, ...prev];
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });
      this.corteSeleccionadoId.set(nuevo.id);
      this.mostrarFormNuevoCorte.set(false);
      this.nuevoCorte.descripcion = '';
      this.nuevoCorte.taller_nombre = '';
      this.notificar(`Corte "${nuevo.descripcion}" creado.`);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo crear el corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async agregarRama(corte: CorteManual, preset?: PresetOperacion) {
    if (this.bloqueadoPorPlan()) return;
    this.guardando.set(true);
    try {
      const payload = {
        corte_id: corte.id,
        usuario_id: corte.usuario_id,
        maquina: preset?.maquina ?? 'Overlock',
        operacion: preset?.operacion ?? '',
        cantidad_piezas: corte.cantidad_piezas || 0,
        piezas_defecto: 0,
        pago_por_pieza: 0,
        completada: false,
        completada_en: null,
      };

      const { data, error } = await this.db
        .from('cortes_manuales_operaciones')
        .insert(payload)
        .select('*')
        .single();

      if (error) throw error;

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, estado_trabajo: 'en_proceso', operaciones: [...c.operaciones, data as RamaOperacion] }
            : c
        )
      );
      await this.sincronizarTotalesCorte(corte.id);
      this.notificar('Rama agregada.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo agregar la rama.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async guardarRama(corte: CorteManual, op: RamaOperacion) {
    if (this.bloqueadoPorPlan()) return;
    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales_operaciones')
        .update({
          maquina: op.maquina,
          operacion: op.operacion.trim(),
          asignado_a_id: op.asignado_a_id ?? null,
          cantidad_piezas: Math.max(0, Number(op.cantidad_piezas || 0)),
          piezas_defecto: Math.max(0, Number(op.piezas_defecto || 0)),
          pago_por_pieza: Math.max(0, Number(op.pago_por_pieza || 0)),
        })
        .eq('id', op.id);

      if (error) throw error;
      await this.sincronizarTotalesCorte(corte.id);
      this.notificar('Rama guardada.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar la rama.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async alternarCompletada(corte: CorteManual, op: RamaOperacion) {
    if (this.bloqueadoPorPlan()) return;
    const ibaACompletar = !op.completada;
    const nuevoEstado: EstadoTrabajo =
      ibaACompletar && corte.operaciones.every(r => (r.id === op.id ? true : r.completada))
        ? 'acabado'
        : 'en_proceso';

    this.guardando.set(true);
    try {
      const completadaEn = ibaACompletar ? new Date().toISOString() : null;
      const { error } = await this.db
        .from('cortes_manuales_operaciones')
        .update({ completada: ibaACompletar, completada_en: completadaEn })
        .eq('id', op.id);

      if (error) throw error;

      let totalCalculado = 0;
      this.cortes.update(lista => {
        const actualizada = lista.map(c => {
          if (c.id !== corte.id) return c;
          const operaciones = c.operaciones.map(r =>
            r.id === op.id ? { ...r, completada: ibaACompletar, completada_en: completadaEn } : r
          );
          totalCalculado = operaciones.reduce((acc, r) => acc + this.subtotalRama(r), 0);
          return { ...c, operaciones, estado_trabajo: nuevoEstado, monto_total: totalCalculado };
        });
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });

      await this.db
        .from('cortes_manuales')
        .update({
          estado_trabajo: nuevoEstado,
          monto_total: totalCalculado,
        })
        .eq('id', corte.id);

      if (ibaACompletar) {
        this.notificar(`"${op.operacion.trim() || op.maquina}" acabado (+R$ ${this.subtotalRama(op).toFixed(2)}).`, 'ok');
      } else {
        const extraPago = corte.estado_pago === 'pagado' ? ' (¡Corte figuraba como Pagado!)' : '';
        this.notificar(`"${op.operacion.trim() || op.maquina}" desmarcado${extraPago}.`, 'error');
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo cambiar el estado.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async eliminarRama(corte: CorteManual, op: RamaOperacion) {
    if (this.bloqueadoPorPlan()) return;
    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales_operaciones')
        .delete()
        .eq('id', op.id);

      if (error) throw error;

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, operaciones: c.operaciones.filter(r => r.id !== op.id) }
            : c
        )
      );
      await this.sincronizarTotalesCorte(corte.id);
      this.notificar('Rama eliminada.', 'error');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar la rama.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async cambiarEstadoPago(corte: CorteManual, nuevoPago: EstadoPago) {
    if (this.bloqueadoPorPlan()) return;
    const anterior = corte.estado_pago;
    if (anterior === nuevoPago) return;

    this.guardando.set(true);
    try {
      const pagadoEn = nuevoPago === 'pagado' ? new Date().toISOString() : null;
      const { error } = await this.db
        .from('cortes_manuales')
        .update({ estado_pago: nuevoPago, pagado_en: pagadoEn })
        .eq('id', corte.id);

      if (error) throw error;

      this.cortes.update(lista => {
        const actualizada = lista.map(c =>
          c.id === corte.id ? { ...c, estado_pago: nuevoPago, pagado_en: pagadoEn } : c
        );
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });

      if (anterior === 'pagado' && nuevoPago !== 'pagado') {
        this.notificar(`Quitaste "Pagado" de "${corte.descripcion}" -> "${this.etiquetaPago(nuevoPago)}".`, 'error');
      } else {
        this.notificar(`Cobro: "${this.etiquetaPago(nuevoPago)}".`, 'ok');
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar el cobro.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  private async sincronizarTotalesCorte(corteId: string) {
    const actual = this.cortes().find(c => c.id === corteId);
    if (!actual) return;

    const total = this.totalCorte(actual);
    const todasHechas =
      actual.operaciones.length > 0 && actual.operaciones.every(r => r.completada);
    const estadoTrabajo: EstadoTrabajo = todasHechas ? 'acabado' : 'en_proceso';

    this.cortes.update(lista => {
      const actualizada = lista.map(c =>
        c.id === corteId ? { ...c, monto_total: total, estado_trabajo: estadoTrabajo } : c
      );
      this.emitirTotalGlobal(actualizada);
      return actualizada;
    });

    await this.db
      .from('cortes_manuales')
      .update({ monto_total: total, estado_trabajo: estadoTrabajo })
      .eq('id', corteId);
  }

  private notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}