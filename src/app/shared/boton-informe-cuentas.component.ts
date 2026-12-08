import { Component, Input, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { IconComponent } from './components/icon.component';
import { PlanService } from '../core/services/plan.service';
import { SupabaseService } from '../core/services/supabase.service';


export type RolInforme = 'tienda' | 'oficina' | 'funcionario';
export type TipoContraparte = 'funcionario' | 'oficina' | 'tienda';

export interface RegistroInforme {
  id: string;
  titulo: string;
  origen: 'manual' | 'solicitud' | 'postulacion';
  fecha: string; // YYYY-MM-DD
  piezas: number;
  monto_total: number;
  monto_pagado: number;
  monto_pendiente: number;
  pagado: boolean;
  estado_trabajo: string;
  contraparte_id: string;
  contraparte_nombre: string;
  contraparte_tipo: TipoContraparte;
  detalle?: string;
}

@Component({
  selector: 'app-informe-cuentas',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent],
  template: `
  
    <a *ngIf="!planService.puedeGenerarInforme()" routerLink="/planes"
       class="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-100"
       title="El informe de cuentas es parte de los planes de pago">
      <app-icon nombre="lock" clase="w-3.5 h-3.5" />
      <span>Informe · Plan</span>
    </a>


    <button *ngIf="planService.puedeGenerarInforme()"
      type="button"
      (click)="abrir()"
      class="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white shadow-sm shadow-emerald-950/15 transition hover:bg-emerald-800 active:scale-95"
    >
      <span>Generar Informe</span>
      <span *ngIf="pendientesCount() > 0"
            class="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-extrabold">
        {{ pendientesCount() }}
      </span>
    </button>

    <!-- Modal de Liquidación / Estado de Cuenta -->
    <div *ngIf="abierto() && planService.puedeGenerarInforme()"
         class="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-1.5 backdrop-blur-xs sm:items-center sm:p-4"
         (click)="abierto.set(false)">
      <section class="flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
               (click)="$event.stopPropagation()">

        <!-- Cabecera verde corporativo -->
        <header class="flex items-center justify-between gap-2 bg-gradient-to-r from-emerald-950 via-emerald-800 to-emerald-700 px-3.5 py-3 text-white sm:px-4">
          <div class="min-w-0">
            <p class="text-[10px] font-semibold uppercase tracking-wider text-emerald-200">
              {{ etiquetaModo() }}
            </p>
            <h2 class="truncate text-sm font-extrabold sm:text-base">
              Informe y ajuste de cuentas (R$)
            </h2>
          </div>
          <button type="button" (click)="abierto.set(false)" aria-label="Cerrar"
                  class="rounded-full bg-white/15 p-1.5 text-white transition hover:bg-white/25">
            <app-icon nombre="x" clase="w-4 h-4" />
          </button>
        </header>

        <!-- Cuerpo desplazable -->
        <div class="flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">

          <p *ngIf="errorCarga()" class="rounded-xl bg-rose-50 p-2 text-xs font-semibold text-rose-700">{{ errorCarga() }}</p>
          <p *ngIf="cargando()" class="text-center text-[11px] text-slate-500">Cargando tus cuentas…</p>

          <!-- 1. Filtros de Tipo de Contraparte + Persona/Taller/Tienda -->
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label *ngIf="rolActual !== 'funcionario'" class="block text-[11px] font-bold text-slate-600">
              Liquidar / consultar por
              <select [ngModel]="tipoContraparte()" (ngModelChange)="cambiarTipoContraparte($event)"
                      class="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 focus:bg-white">
                <ng-container *ngIf="rolActual === 'tienda'">
                  <option value="funcionario">Operario (A pagar)</option>
                  <option value="oficina">Oficina / Taller (A pagar)</option>
                </ng-container>
                <ng-container *ngIf="rolActual === 'oficina'">
                  <option value="funcionario">Operario (A pagar)</option>
                  <option value="tienda">Tienda (Por cobrar)</option>
                </ng-container>
              </select>
            </label>

            <label class="block text-[11px] font-bold text-slate-600" [ngClass]="rolActual === 'funcionario' ? 'sm:col-span-2' : ''">
              {{ etiquetaSelectorPersona() }}
              <select [ngModel]="contraparteSeleccionada()" (ngModelChange)="contraparteSeleccionada.set($event)"
                      class="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 focus:bg-white">
                <option value="__TODOS__">Todos ({{ opcionesContraparte().length }})</option>
                <option *ngFor="let op of opcionesContraparte()" [value]="op.clave">
                  {{ op.nombre }} ({{ op.cantidad }} cortes)
                </option>
              </select>
            </label>
          </div>

          <!-- 2. Rango de fechas de calendario -->
          <div class="rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5">
            <div class="mb-2 flex flex-wrap items-center justify-between gap-1">
              <span class="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Rango de fechas
              </span>
              <div class="flex flex-wrap gap-1">
                <button type="button" (click)="aplicarRangoRapido('mes')"
                        class="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200 hover:border-emerald-600 hover:text-emerald-800">
                  Mes actual
                </button>
                <button type="button" (click)="aplicarRangoRapido('q1')"
                        class="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200 hover:border-emerald-600 hover:text-emerald-800">
                  1 al 15
                </button>
                <button type="button" (click)="aplicarRangoRapido('q2')"
                        class="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200 hover:border-emerald-600 hover:text-emerald-800">
                  16 al fin
                </button>
                <button type="button" (click)="aplicarRangoRapido('todo')"
                        class="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-50">
                  Todo
                </button>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <label class="block text-[10px] font-semibold text-slate-500">
                Desde
                <input type="date" [ngModel]="fechaDesde()" (ngModelChange)="fechaDesde.set($event)"
                       class="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600" />
              </label>
              <label class="block text-[10px] font-semibold text-slate-500">
                Hasta
                <input type="date" [ngModel]="fechaHasta()" (ngModelChange)="fechaHasta.set($event)"
                       class="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600" />
              </label>
            </div>
          </div>

          <!-- 3. Vales / Adelantos + Toggle mostrar pagados tachados -->
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-2.5 py-2">
            <label class="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <span>Vales/Adelanto R$:</span>
              <input type="number" min="0" step="0.01" [ngModel]="valesBrl()" (ngModelChange)="valesBrl.set(+$event || 0)"
                     placeholder="0.00"
                     class="w-24 rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-extrabold text-rose-700 outline-none focus:border-emerald-600 focus:bg-white" />
            </label>

            <label class="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <input type="checkbox" [ngModel]="incluirPagadosTachados()" (ngModelChange)="incluirPagadosTachados.set($event)"
                     class="h-3.5 w-3.5 rounded accent-emerald-700" />
              <span>Mostrar pagados tachados ({{ listaPagados().length }})</span>
            </label>
          </div>

          <!-- 4. Lista detallada: Pendientes + Pagados Tachados -->
          <div class="space-y-2">
            <div *ngIf="listaPendientes().length === 0 && (!incluirPagadosTachados() || listaPagados().length === 0)"
                 class="rounded-2xl border border-dashed border-slate-300 py-6 text-center text-xs text-slate-500">
              No hay cortes registrados para este filtro y rango de fechas.
            </div>

            <!-- Cortes pendientes -->
            <div *ngIf="listaPendientes().length > 0" class="space-y-1">
              <p class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                Pendientes de liquidación ({{ listaPendientes().length }})
              </p>
              <div class="max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200 bg-white">
                <div *ngFor="let item of listaPendientes()" class="flex items-center justify-between gap-2 px-2.5 py-2 text-xs">
                  <div class="min-w-0">
                    <p class="truncate font-bold text-slate-900">{{ item.titulo }}</p>
                    <p class="truncate text-[10px] text-slate-500">
                      <span class="rounded bg-emerald-100 px-1.5 py-0.2 font-bold text-emerald-900">
                        {{ item.origen === 'manual' ? 'Manual' : item.origen === 'postulacion' ? 'Postulación' : 'Solicitud' }}
                      </span>
                      <span *ngIf="item.fecha"> · {{ item.fecha }}</span>
                      <span *ngIf="item.contraparte_nombre"> · {{ item.contraparte_nombre }}</span>
                      <span *ngIf="item.piezas > 0"> · {{ item.piezas }} pzs</span>
                    </p>
                  </div>
                  <div class="shrink-0 text-right">
                    <p class="font-extrabold text-emerald-900">R$ {{ item.monto_pendiente | number:'1.2-2' }}</p>
                    <p *ngIf="item.monto_pagado > 0" class="text-[10px] text-slate-400 line-through">
                      Abono: R$ {{ item.monto_pagado | number:'1.2-2' }}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <!-- Cortes ya pagados (tachados para control de historial) -->
            <div *ngIf="incluirPagadosTachados() && listaPagados().length > 0" class="space-y-1">
              <p class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Ya pagados en este rango ({{ listaPagados().length }})
              </p>
              <div class="max-h-32 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200/80 bg-slate-50/70">
                <div *ngFor="let pag of listaPagados()" class="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs opacity-75">
                  <div class="min-w-0">
                    <p class="truncate font-semibold text-slate-500 line-through">{{ pag.titulo }}</p>
                    <p class="truncate text-[10px] text-slate-400">
                      <span *ngIf="pag.fecha">{{ pag.fecha }} · </span>
                      <span>{{ pag.contraparte_nombre || 'Sin asignar' }}</span>
                      <span *ngIf="pag.piezas > 0"> · {{ pag.piezas }} pzs</span>
                    </p>
                  </div>
                  <div class="flex shrink-0 items-center gap-1.5">
                    <span class="rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-extrabold text-slate-600">
                      PAGADO
                    </span>
                    <span class="font-bold text-slate-500 line-through">
                      R$ {{ pag.monto_total | number:'1.2-2' }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 5. Resumen financiero final -->
          <div class="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs">
            <div class="flex justify-between text-slate-600">
              <span>Total pendientes ({{ totalPiezasPendientes() }} pzs):</span>
              <span class="font-bold text-slate-900">R$ {{ subtotalPendiente() | number:'1.2-2' }}</span>
            </div>
            <div *ngIf="totalPagadoRango() > 0" class="mt-1 flex justify-between text-slate-500">
              <span>Ya pagado en el período (referencia):</span>
              <span class="font-semibold line-through">R$ {{ totalPagadoRango() | number:'1.2-2' }}</span>
            </div>
            <div *ngIf="valesBrl() > 0" class="mt-1 flex justify-between text-rose-700">
              <span>(-) Vales / adelantos descontados:</span>
              <span class="font-bold">- R$ {{ valesBrl() | number:'1.2-2' }}</span>
            </div>
            <div class="mt-2 flex items-baseline justify-between border-t border-emerald-200 pt-2">
              <span class="font-extrabold text-emerald-950">{{ etiquetaTotalFinal() }}</span>
              <span class="text-lg font-black text-emerald-800">R$ {{ netoFinal() | number:'1.2-2' }}</span>
            </div>
          </div>
        </div>

        <!-- Barra de exportación -->
        <footer class="grid grid-cols-3 gap-1.5 border-t border-slate-200 bg-slate-50 p-2.5">
          <button type="button" (click)="copiarTexto()"
                  class="inline-flex items-center justify-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100">
            <app-icon [nombre]="copiado() ? 'check' : 'copy'" clase="w-3.5 h-3.5 text-emerald-700" />
            <span>{{ copiado() ? 'Copiado' : 'Texto' }}</span>
          </button>

          <button type="button" (click)="descargarPng()"
                  class="inline-flex items-center justify-center gap-1 rounded-full border border-emerald-700 bg-emerald-50 px-2.5 py-2 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100">
            <app-icon nombre="download" clase="w-3.5 h-3.5" />
            <span>Imagen PNG</span>
          </button>

          <button type="button" (click)="compartirWhatsApp()"
                  class="inline-flex items-center justify-center gap-1 rounded-full bg-emerald-700 px-2.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800">
            <app-icon nombre="share" clase="w-3.5 h-3.5" />
            <span>Enviar</span>
          </button>
        </footer>
      </section>
    </div>
  `,
})
export class InformeCuentasComponent implements OnInit {
  @Input() rolActual: RolInforme = 'funcionario';
  @Input() nombreTitular = 'Usuario';
  /**
   * true  = los datos vienen del servidor (RPC informe_cuentas, que exige plan de pago). Recomendado.
   * false = usa los @Input cortesManuales / cortesExternos / vales que le pase el panel (sin control de plan en servidor).
   */
  @Input() desdeServidor = true;

  readonly planService = inject(PlanService);
  private readonly supabaseService = inject(SupabaseService);
  cargando = signal(false);
  errorCarga = signal('');

  ngOnInit() { this.planService.cargar().catch(() => {}); }

  /** Pide los datos al servidor. Si el plan venció o es gratis, el servidor responde PLAN_REQUERIDO. */
  private async cargarDesdeServidor() {
    this.cargando.set(true);
    this.errorCarga.set('');
    try {
      const { data, error } = await this.supabaseService.supabase.rpc('informe_cuentas', {
        p_desde: this.fechaDesde() || null,
        p_hasta: this.fechaHasta() || null,
      });
      if (error) {
        this.errorCarga.set(String(error.message).startsWith('PLAN_REQUERIDO')
          ? 'El informe de cuentas es parte de los planes de pago.'
          : 'No se pudo cargar el informe. Intenta de nuevo.');
        return;
      }
      this.manualSig.set(Array.isArray(data?.manuales) ? data.manuales : []);
      this.externosSig.set(Array.isArray(data?.externos) ? data.externos : []);
      const suma = (Array.isArray(data?.vales) ? data.vales : [])
        .filter((v: any) => String(v?.estado ?? 'Pendiente').toLowerCase() !== 'descontado')
        .reduce((acc: number, v: any) => acc + (Number(v?.monto) || 0), 0);
      this.valesBrl.set(suma);
    } finally {
      this.cargando.set(false);
    }
  }

  private manualSig = signal<any[]>([]);
  private externosSig = signal<any[]>([]);

  @Input() set cortesManuales(v: any[] | null | undefined) {
    this.manualSig.set(Array.isArray(v) ? v : []);
  }
  @Input() set cortesExternos(v: any[] | null | undefined) {
    this.externosSig.set(Array.isArray(v) ? v : []);
  }
  @Input() set vales(lista: any[] | null | undefined) {
    if (!Array.isArray(lista) || lista.length === 0) return;
    const suma = lista
      .filter(v => String(v?.estado ?? 'Pendiente').toLowerCase() !== 'descontado')
      .reduce((acc, v) => acc + (Number(v?.monto) || 0), 0);
    if (suma > 0 && this.valesBrl() === 0) {
      this.valesBrl.set(suma);
    }
  }

  abierto = signal(false);
  copiado = signal(false);
  tipoContraparte = signal<TipoContraparte>('funcionario');
  contraparteSeleccionada = signal<string>('__TODOS__');
  fechaDesde = signal<string>('');
  fechaHasta = signal<string>('');
  valesBrl = signal<number>(0);
  incluirPagadosTachados = signal<boolean>(true);

  abrir() {
    if (this.rolActual === 'tienda' || this.rolActual === 'oficina') {
      this.tipoContraparte.set('funcionario');
    } else {
      this.tipoContraparte.set('oficina');
    }
    this.contraparteSeleccionada.set('__TODOS__');
    this.abierto.set(true);
    if (this.desdeServidor) void this.cargarDesdeServidor();
  }

  cambiarTipoContraparte(nuevo: TipoContraparte) {
    this.tipoContraparte.set(nuevo);
    this.contraparteSeleccionada.set('__TODOS__');
  }

  aplicarRangoRapido(modo: 'mes' | 'q1' | 'q2' | 'todo') {
    if (modo === 'todo') {
      this.fechaDesde.set('');
      this.fechaHasta.set('');
      return;
    }
    const hoy = new Date();
    const y = hoy.getFullYear();
    const m = String(hoy.getMonth() + 1).padStart(2, '0');
    const ultimoDia = new Date(y, hoy.getMonth() + 1, 0).getDate();

    if (modo === 'mes') {
      this.fechaDesde.set(`${y}-${m}-01`);
      this.fechaHasta.set(`${y}-${m}-${String(ultimoDia).padStart(2, '0')}`);
    } else if (modo === 'q1') {
      this.fechaDesde.set(`${y}-${m}-01`);
      this.fechaHasta.set(`${y}-${m}-15`);
    } else if (modo === 'q2') {
      this.fechaDesde.set(`${y}-${m}-16`);
      this.fechaHasta.set(`${y}-${m}-${String(ultimoDia).padStart(2, '0')}`);
    }
  }

  private extraerFecha(raw: any): string {
    const f = raw?.fecha_ingreso ?? raw?.fecha ?? raw?.fecha_cierre ?? raw?.fecha_inicio ?? raw?.fecha_liquidacion ?? raw?.created_at ?? '';
    return String(f).slice(0, 10);
  }

  private esEstadoPagado(raw: any): boolean {
    const estado = String(raw?.estado_pago ?? raw?.estado ?? raw?.estado_final ?? '').toLowerCase();
    return estado === 'pagado' || estado === 'cerrado' || estado === 'liquidado';
  }

  /** Normaliza cortes manuales, divisiones/operaciones, asignaciones/sub-cortes y postulaciones/lotes. */
  todosLosRegistros = computed<RegistroInforme[]>(() => {
    const salida: RegistroInforme[] = [];

    // A) Cortes manuales (cortes_manuales + cortes_manuales_divisiones + cortes_manuales_operaciones)
    for (const c of this.manualSig()) {
      const fecha = this.extraerFecha(c);
      const pagadoCorte = this.esEstadoPagado(c);
      const parcialCorte = String(c?.estado_pago ?? '').toLowerCase() === 'parcial';

      const totalOperaciones = Array.isArray(c?.operaciones)
        ? c.operaciones.reduce(
            (s: number, op: any) =>
              s + Math.max(0, (Number(op?.cantidad_piezas) || 0) - (Number(op?.piezas_defecto) || 0)) * (Number(op?.pago_por_pieza) || 0),
            0
          )
        : 0;

      const totalCorte = Number(c?.monto_total ?? c?.total_brl ?? 0) || totalOperaciones;
      const abonadoCorte = pagadoCorte ? totalCorte : Number(c?.monto_pagado ?? 0) || (parcialCorte ? totalCorte * 0.5 : 0);
      const pendienteCorte = pagadoCorte ? 0 : Math.max(0, totalCorte - abonadoCorte);

      // Si hay divisiones (cortes_manuales_divisiones), agregamos cada participante
      if (Array.isArray(c?.divisiones) && c.divisiones.length > 0) {
        for (const div of c.divisiones) {
          if (div?.es_titular) continue;
          const montoDiv = Number(div?.monto_brl ?? div?.monto_total ?? 0) || 0;
          if (montoDiv <= 0) continue;
          const pagadoDiv = this.esEstadoPagado(div) || pagadoCorte;
          const tipoPart: TipoContraparte =
            div?.tipo_participante === 'oficina' || div?.tipo_participante === 'tienda'
              ? div.tipo_participante
              : 'funcionario';

          salida.push({
            id: `${c?.id ?? 'c'}_div_${div?.id ?? div?.participante_id ?? Math.random()}`,
            titulo: c?.descripcion || c?.descripcion_corte || 'Corte',
            origen: 'manual',
            fecha,
            piezas: Number(div?.piezas_asignadas ?? c?.cantidad_piezas ?? 0) || 0,
            monto_total: montoDiv,
            monto_pagado: pagadoDiv ? montoDiv : 0,
            monto_pendiente: pagadoDiv ? 0 : montoDiv,
            pagado: pagadoDiv,
            estado_trabajo: div?.estado_trabajo || c?.estado_trabajo || 'en_proceso',
            contraparte_id: String(div?.participante_id || div?.participante_nombre || 'operario'),
            contraparte_nombre: div?.participante_nombre || div?.nombre_completo || 'Operario asignado',
            contraparte_tipo: tipoPart,
          });
        }
      }

      // Registro principal del corte (taller/oficina, empleador o funcionario)
      const tipoContra: TipoContraparte =
        c?.contraparte_tipo ??
        (this.rolActual === 'funcionario'
          ? 'oficina'
          : this.rolActual === 'tienda'
          ? 'oficina'
          : 'funcionario');

      const nombreContra =
        c?.contraparte_nombre ||
        c?.taller_nombre ||
        c?.tienda_nombre ||
        c?.empleador_nombre ||
        c?.funcionario_nombre ||
        'Sin asignar';

      const idContra = String(
        c?.contraparte_id ||
        c?.empleador_id ||
        c?.funcionario_id ||
        c?.taller_id ||
        nombreContra
      );

      if (totalCorte > 0 || nombreContra !== 'Sin asignar') {
        salida.push({
          id: String(c?.id ?? Math.random()),
          titulo: c?.descripcion || c?.descripcion_corte || c?.titulo || 'Corte manual',
          origen: 'manual',
          fecha,
          piezas: Number(c?.cantidad_piezas ?? c?.piezas ?? 0) || 0,
          monto_total: totalCorte,
          monto_pagado: abonadoCorte,
          monto_pendiente: pendienteCorte,
          pagado: pagadoCorte,
          estado_trabajo: c?.estado_trabajo || c?.estado || 'en_proceso',
          contraparte_id: idContra,
          contraparte_nombre: nombreContra,
          contraparte_tipo: tipoContra,
        });
      }
    }

    // B) Trabajos / cortes ingresados por solicitud o postulación (asignaciones_funcionarios, sub_cortes, postulaciones_lotes, historial_operaciones)
    for (const ext of this.externosSig()) {
      const fecha = this.extraerFecha(ext);
      const pagado = this.esEstadoPagado(ext);

      const bruto =
        Number(ext?.monto_neto ?? ext?.monto_total ?? ext?.pago_total ?? ext?.total_brl ?? ext?.monto ?? 0) ||
        (Number(ext?.cantidad_piezas ?? ext?.piezas ?? 0) || 0) * (Number(ext?.pago_por_pieza) || 0);

      const descuento = Number(ext?.monto_descuento) || 0;
      const total = Math.max(0, ext?.monto_neto != null ? Number(ext.monto_neto) || 0 : bruto - descuento);
      const abonado = pagado ? total : Number(ext?.monto_pagado ?? 0) || 0;
      const pendiente = pagado ? 0 : Math.max(0, total - abonado);

      const tipoContra: TipoContraparte =
        ext?.contraparte_tipo ??
        (this.rolActual === 'funcionario'
          ? 'oficina'
          : ext?.funcionario_id
          ? 'funcionario'
          : ext?.tienda_id
          ? 'tienda'
          : 'oficina');

      const nombreContra =
        ext?.contraparte_nombre ||
        ext?.funcionario_nombre ||
        ext?.taller_nombre ||
        ext?.tienda_nombre ||
        ext?.empleador_nombre ||
        'Contraparte';

      const idContra = String(
        ext?.contraparte_id ||
        ext?.funcionario_id ||
        ext?.empleador_id ||
        ext?.oficina_id ||
        ext?.tienda_id ||
        ext?.receptor_id ||
        ext?.taller_id ||
        nombreContra
      );

      const origenNormalizado: 'solicitud' | 'postulacion' =
        ext?.origen === 'solicitud' ? 'solicitud' : 'postulacion';

      salida.push({
        id: `ext_${ext?.id ?? Math.random()}`,
        titulo: ext?.descripcion_corte || ext?.titulo || ext?.descripcion || 'Trabajo por postulación',
        origen: origenNormalizado,
        fecha,
        piezas: Number(ext?.cantidad_piezas ?? ext?.piezas ?? 0) || 0,
        monto_total: total,
        monto_pagado: abonado,
        monto_pendiente: pendiente,
        pagado,
        estado_trabajo: ext?.estado_trabajo || ext?.estado || ext?.estado_final || 'Activo',
        contraparte_id: idContra,
        contraparte_nombre: nombreContra,
        contraparte_tipo: tipoContra,
      });
    }

    return salida;
  });

  /** Filtra primero por tipo de contraparte (cuando aplica) y por rango de fechas. */
  registrosPorAmbitoYFecha = computed(() => {
    const desde = this.fechaDesde();
    const hasta = this.fechaHasta();

    return this.todosLosRegistros().filter(r => {
      if (this.rolActual !== 'funcionario' && r.contraparte_tipo !== this.tipoContraparte()) {
        return false;
      }
      if (desde && r.fecha && r.fecha < desde) return false;
      if (hasta && r.fecha && r.fecha > hasta) return false;
      return true;
    });
  });

  /** Opciones dinámicas para el dropdown de personas/talleres/tiendas. */
  opcionesContraparte = computed(() => {
    const mapa = new Map<string, { clave: string; nombre: string; cantidad: number }>();
    for (const r of this.registrosPorAmbitoYFecha()) {
      const clave = r.contraparte_id || r.contraparte_nombre;
      const actual = mapa.get(clave);
      if (actual) {
        actual.cantidad += 1;
      } else {
        mapa.set(clave, { clave, nombre: r.contraparte_nombre, cantidad: 1 });
      }
    }
    return Array.from(mapa.values());
  });

  registrosFiltradosFinal = computed(() => {
    const sel = this.contraparteSeleccionada();
    return this.registrosPorAmbitoYFecha().filter(r => {
      if (sel === '__TODOS__') return true;
      return (r.contraparte_id || r.contraparte_nombre) === sel;
    });
  });

  listaPendientes = computed(() => this.registrosFiltradosFinal().filter(r => !r.pagado && r.monto_pendiente > 0));
  listaPagados = computed(() => this.registrosFiltradosFinal().filter(r => r.pagado));
  pendientesCount = computed(() => this.todosLosRegistros().filter(r => !r.pagado && r.monto_pendiente > 0).length);

  subtotalPendiente = computed(() => this.listaPendientes().reduce((a, b) => a + b.monto_pendiente, 0));
  totalPagadoRango = computed(() => this.listaPagados().reduce((a, b) => a + b.monto_total, 0));
  totalPiezasPendientes = computed(() => this.listaPendientes().reduce((a, b) => a + b.piezas, 0));
  netoFinal = computed(() => Math.max(0, this.subtotalPendiente() - (Number(this.valesBrl()) || 0)));

  etiquetaModo(): string {
    if (this.rolActual === 'tienda') return 'Panel Tienda · Liquidaciones';
    if (this.rolActual === 'oficina') return 'Panel Oficina / Taller · Cuentas';
    return 'Panel Operario · Estado de cuenta';
  }

  etiquetaSelectorPersona(): string {
    if (this.rolActual === 'funcionario') return 'Oficina / Taller o Tienda';
    if (this.tipoContraparte() === 'funcionario') return 'Seleccionar Operario';
    if (this.tipoContraparte() === 'oficina') return 'Seleccionar Oficina / Taller';
    return 'Seleccionar Tienda';
  }

  etiquetaTotalFinal(): string {
    if (this.rolActual === 'funcionario') return 'NETO A COBRAR (R$):';
    if (this.rolActual === 'oficina' && this.tipoContraparte() === 'tienda') return 'NETO POR COBRAR (R$):';
    return 'NETO A PAGAR (R$):';
  }

  private nombreContraparteHeader(): string {
    const sel = this.contraparteSeleccionada();
    if (sel === '__TODOS__') return 'Todos';
    return this.opcionesContraparte().find(o => o.clave === sel)?.nombre ?? 'Seleccionado';
  }

  private textoRango(): string {
    if (this.fechaDesde() && this.fechaHasta()) return `${this.fechaDesde()} al ${this.fechaHasta()}`;
    if (this.fechaDesde()) return `Desde ${this.fechaDesde()}`;
    if (this.fechaHasta()) return `Hasta ${this.fechaHasta()}`;
    return 'Todas las fechas';
  }

  private fmt(n: number): string {
    return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  generarTextoInforme(): string {
    const pend = this.listaPendientes().map(
      i => `• ${i.titulo}${i.fecha ? ' (' + i.fecha + ')' : ''}${i.piezas > 0 ? ' · ' + i.piezas + ' pzs' : ''}: R$ ${this.fmt(i.monto_pendiente)}`
    );
    const pags = this.incluirPagadosTachados()
      ? this.listaPagados().map(i => `• ~${i.titulo}${i.fecha ? ' (' + i.fecha + ')' : ''}~ [PAGADO R$ ${this.fmt(i.monto_total)}]`)
      : [];

    return [
      `*INFORME DE CUENTAS (R$)*`,
      `Emisor: ${this.nombreTitular}`,
      `Contraparte: ${this.nombreContraparteHeader()}`,
      `Período: ${this.textoRango()}`,
      `----------------------------`,
      pend.length ? `*PENDIENTES:*` : '',
      ...pend,
      pags.length ? `\n*PAGADOS EN EL PERÍODO:*` : '',
      ...pags,
      `----------------------------`,
      `Subtotal pendiente: R$ ${this.fmt(this.subtotalPendiente())}`,
      this.valesBrl() > 0 ? `Vales/Adelantos: - R$ ${this.fmt(this.valesBrl())}` : '',
      `*${this.etiquetaTotalFinal()} R$ ${this.fmt(this.netoFinal())}*`,
    ].filter(Boolean).join('\n');
  }

  private renderizarCanvasPng(): Promise<Blob | null> {
    const pendientes = this.listaPendientes();
    const pagados = this.incluirPagadosTachados() ? this.listaPagados() : [];
    const ancho = 760;
    const alto =
      320 +
      pendientes.length * 54 +
      (pagados.length > 0 ? 42 + pagados.length * 44 : 0) +
      (this.valesBrl() > 0 ? 32 : 0);

    const canvas = document.createElement('canvas');
    canvas.width = ancho;
    canvas.height = alto;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, ancho, alto);

    const grad = ctx.createLinearGradient(0, 0, ancho, 130);
    grad.addColorStop(0, '#022C22');
    grad.addColorStop(1, '#047857');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, ancho, 130);

    ctx.fillStyle = '#A7F3D0';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(this.etiquetaModo().toUpperCase(), 32, 34);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('Estado de Cuentas y Liquidación (R$)', 32, 68);

    ctx.fillStyle = '#D1FAE5';
    ctx.font = '15px sans-serif';
    ctx.fillText(
      `${this.nombreTitular} · ${this.nombreContraparteHeader()} · ${this.textoRango()}`.slice(0, 74),
      32,
      102
    );

    let y = 162;

    if (pendientes.length > 0) {
      ctx.fillStyle = '#065F46';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(`PENDIENTES (${pendientes.length})`, 32, y);
      y += 24;

      for (const item of pendientes) {
        ctx.fillStyle = '#0F172A';
        ctx.font = 'bold 17px sans-serif';
        ctx.fillText(item.titulo.slice(0, 36), 32, y);

        ctx.fillStyle = '#64748B';
        ctx.font = '13px sans-serif';
        const subInfo = [item.fecha, item.contraparte_nombre, item.piezas > 0 ? `${item.piezas} pzs` : '']
          .filter(Boolean)
          .join(' · ');
        ctx.fillText(subInfo, 32, y + 19);

        ctx.fillStyle = '#065F46';
        ctx.font = 'bold 18px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`R$ ${this.fmt(item.monto_pendiente)}`, ancho - 32, y + 8);
        ctx.textAlign = 'left';

        y += 54;
      }
    }

    if (pagados.length > 0) {
      y += 10;
      ctx.fillStyle = '#94A3B8';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(`PAGADOS EN EL PERÍODO (${pagados.length})`, 32, y);
      y += 22;

      for (const pag of pagados) {
        const textoTitulo = `${pag.titulo.slice(0, 34)}${pag.fecha ? ' (' + pag.fecha + ')' : ''}`;
        ctx.fillStyle = '#94A3B8';
        ctx.font = '15px sans-serif';
        ctx.fillText(textoTitulo, 32, y);

        const wTit = ctx.measureText(textoTitulo).width;
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(32, y - 5);
        ctx.lineTo(32 + wTit, y - 5);
        ctx.stroke();

        const textoMonto = `PAGADO · R$ ${this.fmt(pag.monto_total)}`;
        ctx.textAlign = 'right';
        ctx.fillText(textoMonto, ancho - 32, y);
        const wMonto = ctx.measureText(textoMonto).width;
        ctx.beginPath();
        ctx.moveTo(ancho - 32 - wMonto, y - 5);
        ctx.lineTo(ancho - 32, y - 5);
        ctx.stroke();
        ctx.textAlign = 'left';

        y += 44;
      }
    }

    y += 12;
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(32, y);
    ctx.lineTo(ancho - 32, y);
    ctx.stroke();

    y += 30;
    ctx.fillStyle = '#475569';
    ctx.font = '16px sans-serif';
    ctx.fillText(`Subtotal pendiente (${this.totalPiezasPendientes()} pzs):`, 32, y);
    ctx.textAlign = 'right';
    ctx.fillText(`R$ ${this.fmt(this.subtotalPendiente())}`, ancho - 32, y);
    ctx.textAlign = 'left';

    if (this.valesBrl() > 0) {
      y += 28;
      ctx.fillStyle = '#BE123C';
      ctx.fillText('(-) Vales / adelantos:', 32, y);
      ctx.textAlign = 'right';
      ctx.fillText(`- R$ ${this.fmt(this.valesBrl())}`, ancho - 32, y);
      ctx.textAlign = 'left';
    }

    y += 20;
    ctx.fillStyle = '#ECFDF5';
    ctx.fillRect(28, y, ancho - 56, 60);
    ctx.fillStyle = '#064E3B';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(this.etiquetaTotalFinal(), 44, y + 37);

    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`R$ ${this.fmt(this.netoFinal())}`, ancho - 44, y + 39);
    ctx.textAlign = 'left';

    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  async copiarTexto() {
    try {
      await navigator.clipboard.writeText(this.generarTextoInforme());
      this.copiado.set(true);
      setTimeout(() => this.copiado.set(false), 1800);
    } catch { /* sin permiso */ }
  }

  async descargarPng() {
    const blob = await this.renderizarCanvasPng();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `liquidacion-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async compartirWhatsApp() {
    const blob = await this.renderizarCanvasPng();
    const txt = this.generarTextoInforme();
    if (blob && navigator.share) {
      const file = new File([blob], 'liquidacion-cuentas.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Informe de cuentas', text: txt });
          return;
        } catch { /* cancelado */ }
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, '_blank', 'noopener');
  }
}