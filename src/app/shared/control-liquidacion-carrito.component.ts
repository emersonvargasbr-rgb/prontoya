import { Component, Input, OnChanges, OnInit, SimpleChanges, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../core/services/supabase.service';
import { codigoCorte, codigoSubcorte } from '../core/utils/codigos';
import { mensajeAmigable, moneda } from '../core/utils/helpers';
import { calcularEstadoYSaldo, etiquetaFrecuenciaCobro } from '../core/utils/cobros';
import { IconComponent } from './components/icon.component';
import { Aviso, ToastComponent } from './components/toast.component';
import { ModalConfirmacionComponent } from './components/modal-confirmacion/modal-confirmacion';

interface ItemLiquidacion {
  id: string;
  codigo: string;
  tabla: 'sub_cortes' | 'asignaciones_funcionarios';
  descripcion_corte: string;
  cantidad_piezas: number;
  monto_total: number;
  monto_pagado: number;
  saldo: number;
  pctPagado: number;
  modalidad_pago: string;
  frecuencia_cobro: string;
  fecha_corte_cobro: string | null;
  seleccionado: boolean;
  estado_pago: string;
}

interface ValeItem {
  id: string;
  monto: number;
  motivo: string;
  fecha: string;
  estado: string;
  seleccionado: boolean;
}

interface PagoHistorial {
  id: string;
  referencia_tipo: string;
  monto_brl: number;
  pagado_en: string;
  nota: string | null;
}

@Component({
  selector: 'app-control-liquidacion-carrito',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent, ToastComponent, ModalConfirmacionComponent],
  template: `
    <div class="space-y-4">
      <app-toast [aviso]="aviso()" />

      <app-modal-confirmacion
        [isOpen]="!!modalConfirm()"
        [titulo]="modalConfirm()?.titulo || ''"
        [mensaje]="modalConfirm()?.mensaje || ''"
        [textoBotonConfirmar]="modalConfirm()?.btn || 'Confirmar'"
        [cargando]="procesando()"
        [variante]="modalConfirm()?.variante || 'primario'"
        (onCancelar)="modalConfirm.set(null)"
        (onConfirmar)="ejecutarModalConfirm()" />

      <!-- Cabecera y selector de operario (estilo mis-ingresos) -->
      <section class="rounded-3xl border border-stone-200 bg-white p-4 space-y-3">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="min-w-0">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-emerald-800/80">Tesorería de equipo</p>
            <h3 class="text-base font-bold text-slate-900">Caja, Vales y Liquidación</h3>
          </div>

          <select [(ngModel)]="funcionarioSeleccionadoId" (change)="cargarDatosOperario()"
                  aria-label="Seleccionar operario"
                  class="h-11 w-full rounded-2xl bg-stone-100 px-3.5 text-sm font-semibold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/30 sm:w-64">
            <option value="" disabled>Seleccionar operario...</option>
            <option *ngFor="let op of equipo" [value]="op.funcionario?.id">{{ op.funcionario?.nombre_completo }}</option>
          </select>
        </div>

        <div *ngIf="!funcionarioSeleccionadoId" class="rounded-2xl border border-dashed border-stone-300 bg-stone-50/70 px-4 py-10 text-center">
          <app-icon nombre="users" clase="mx-auto h-8 w-8 text-stone-300" />
          <p class="mt-2 text-xs font-semibold text-slate-600">Elige un operario de tu equipo</p>
          <p class="mt-0.5 text-[11px] text-slate-400">Podrás emitir vales, ver saldo pendiente y liquidar parcial o totalmente.</p>
        </div>
      </section>

      <ng-container *ngIf="funcionarioSeleccionadoId">

        <!-- Hero financiero estilo mis-ingresos -->
        <section class="space-y-3 rounded-3xl border border-emerald-100 bg-white p-4">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-xs font-semibold text-emerald-800/70">Neto a pagar en mano</p>
              <p class="mt-1 text-3xl font-extrabold leading-none tracking-tight text-emerald-900 sm:text-4xl">
                <span class="align-top text-base font-bold text-emerald-700">R$</span>
                {{ totalNetoAPagar | number:'1.2-2' }}
              </p>
            </div>
            <button type="button" (click)="cargarDatosOperario()" [disabled]="cargando()"
                    class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-stone-100 text-slate-600 transition hover:bg-stone-200"
                    aria-label="Actualizar datos">
              <app-icon nombre="refresh" clase="h-4 w-4" />
            </button>
          </div>

          <div class="grid grid-cols-3 gap-2 rounded-2xl bg-stone-50 p-2.5 text-center text-xs">
            <div>
              <span class="block text-[10px] text-slate-500">Cortes</span>
              <strong class="text-slate-900">{{ moneda(subtotalCortes) }}</strong>
            </div>
            <div>
              <span class="block text-[10px] text-slate-500">Vales</span>
              <strong class="text-rose-700">- {{ moneda(totalValesSeleccionados) }}</strong>
            </div>
            <div>
              <span class="block text-[10px] text-slate-500">Ya abonado</span>
              <strong class="text-emerald-700">{{ moneda(totalYaAbonado) }}</strong>
            </div>
          </div>

          <div *ngIf="totalValesSeleccionados > subtotalCortes && totalValesSeleccionados > 0"
               class="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
            Los vales seleccionados superan los cortes por {{ moneda(totalValesSeleccionados - subtotalCortes) }}. Puedes desmarcar algún vale o registrar más cortes antes de liquidar.
          </div>
        </section>

        <!-- Navegación segmentada estilo mis-ingresos -->
        <div class="grid grid-cols-3 gap-1 rounded-2xl bg-stone-100 p-1" role="tablist">
          <button type="button" role="tab" [attr.aria-selected]="vista() === 'liquidar'" (click)="vista.set('liquidar')"
                  class="rounded-xl px-2 py-2.5 text-xs font-bold transition"
                  [ngClass]="vista() === 'liquidar' ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-500'">
            Liquidar ({{ cortes.length }})
          </button>
          <button type="button" role="tab" [attr.aria-selected]="vista() === 'vales'" (click)="vista.set('vales')"
                  class="rounded-xl px-2 py-2.5 text-xs font-bold transition"
                  [ngClass]="vista() === 'vales' ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-500'">
            Vales ({{ vales.length }})
          </button>
          <button type="button" role="tab" [attr.aria-selected]="vista() === 'historial'" (click)="vista.set('historial')"
                  class="rounded-xl px-2 py-2.5 text-xs font-bold transition"
                  [ngClass]="vista() === 'historial' ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-500'">
            Historial ({{ historialPagos.length + valesDescontados.length }})
          </button>
        </div>

        <!-- ==================== TAB 1: LIQUIDAR ==================== -->
        <section *ngIf="vista() === 'liquidar'" class="space-y-3">
          <div class="flex items-center justify-between px-1">
            <h4 class="text-xs font-bold text-slate-600">Cortes terminados pendientes</h4>
            <button *ngIf="cortes.length > 0" type="button" (click)="toggleTodosCortes()" class="text-xs font-bold text-emerald-800 hover:underline">
              {{ todosCortesSeleccionados ? 'Quitar todos' : 'Elegir todos' }}
            </button>
          </div>

          <div *ngIf="cortes.length === 0" class="rounded-3xl border border-dashed border-stone-300 bg-white p-8 text-center text-xs text-slate-500">
            No hay cortes terminados pendientes de pago para este operario.
          </div>

          <div class="space-y-2">
            <label *ngFor="let corte of cortes"
                   class="block cursor-pointer rounded-3xl border bg-white p-3.5 transition"
                   [ngClass]="corte.seleccionado ? 'border-emerald-300 ring-1 ring-emerald-200' : 'border-stone-200'">
              <div class="flex items-start gap-3">
                <input type="checkbox" [(ngModel)]="corte.seleccionado" class="mt-1 h-4 w-4 rounded accent-emerald-700">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center justify-between gap-2">
                    <span class="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">{{ corte.codigo }}</span>
                    <span class="text-xs font-extrabold text-emerald-900">{{ moneda(corte.saldo) }}</span>
                  </div>
                  <p class="mt-1 truncate text-sm font-bold text-slate-900">{{ corte.descripcion_corte }}</p>
                  <p class="text-[11px] text-slate-500">
                    {{ corte.modalidad_pago === 'mensual_fijo' ? 'Mensual fijo' : (corte.cantidad_piezas | number) + ' pzas' }}
                    · {{ etiquetaFrecuencia(corte.frecuencia_cobro) }}
                    <ng-container *ngIf="corte.fecha_corte_cobro"> · Pago: {{ corte.fecha_corte_cobro | date:'dd/MM' }}</ng-container>
                  </p>
                  <div *ngIf="corte.monto_pagado > 0" class="mt-2 space-y-1">
                    <div class="flex justify-between text-[10px] font-semibold text-amber-800">
                      <span>Abonado: {{ moneda(corte.monto_pagado) }}</span>
                      <span>{{ corte.pctPagado }}%</span>
                    </div>
                    <div class="h-1.5 overflow-hidden rounded-full bg-stone-100">
                      <div class="h-full rounded-full bg-emerald-600" [style.width.%]="corte.pctPagado"></div>
                    </div>
                  </div>
                </div>
              </div>
            </label>
          </div>

          <!-- Caja de pago -->
          <div *ngIf="cortes.length > 0 || vales.length > 0" class="space-y-3 rounded-3xl border border-stone-200 bg-white p-4">
            <p class="text-xs font-bold text-slate-700">Procesar pago</p>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label class="block space-y-1 text-[11px] font-semibold text-slate-500">
                Abono parcial (R$)
                <input [(ngModel)]="montoAbonoParcial" type="number" step="0.01" min="0" placeholder="Ej: 150.00"
                       class="h-11 w-full rounded-2xl bg-stone-100 px-3.5 text-sm text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/30">
              </label>
              <label class="block space-y-1 text-[11px] font-semibold text-slate-500">
                Nota / comprobante
                <input [(ngModel)]="notaPago" type="text" placeholder="Ej: Pix semana 2"
                       class="h-11 w-full rounded-2xl bg-stone-100 px-3.5 text-sm text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/30">
              </label>
            </div>

            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button type="button" [disabled]="!(montoAbonoParcial > 0) || procesando()"
                      (click)="pedirConfirmacionLiquidacion(true)"
                      class="h-11 rounded-2xl border border-emerald-700 bg-white text-xs font-bold text-emerald-800 transition hover:bg-emerald-50 disabled:opacity-40">
                Registrar abono parcial
              </button>
              <button type="button" [disabled]="(subtotalCortes === 0 && totalValesSeleccionados === 0) || procesando()"
                      (click)="pedirConfirmacionLiquidacion(false)"
                      class="h-11 rounded-2xl bg-emerald-700 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-800 disabled:bg-stone-300">
                {{ procesando() ? 'Procesando...' : 'Liquidar total (' + moneda(totalNetoAPagar) + ')' }}
              </button>
            </div>
          </div>
        </section>

        <!-- ==================== TAB 2: VALES Y ADELANTOS ==================== -->
        <section *ngIf="vista() === 'vales'" class="space-y-3">
          <div class="space-y-3 rounded-3xl border border-amber-200/80 bg-white p-4">
            <h4 class="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-800">
              <app-icon nombre="coin" clase="h-4 w-4" /> Emitir nuevo vale o adelanto
            </h4>

            <div class="flex flex-wrap gap-1.5">
              <button *ngFor="let p of presetsVale" type="button" (click)="nuevoVale.motivo = p"
                      class="rounded-full bg-stone-100 px-3 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-amber-100 hover:text-amber-900">
                + {{ p }}
              </button>
            </div>

            <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input [(ngModel)]="nuevoVale.monto" type="number" step="0.01" min="0" placeholder="Monto (R$)"
                     class="h-11 rounded-2xl bg-stone-100 px-3.5 text-sm text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-amber-500/30">
              <input [(ngModel)]="nuevoVale.fecha" type="date" aria-label="Fecha del vale"
                     class="h-11 rounded-2xl bg-stone-100 px-3.5 text-sm text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-amber-500/30">
              <input [(ngModel)]="nuevoVale.motivo" type="text" placeholder="Motivo"
                     class="h-11 rounded-2xl bg-stone-100 px-3.5 text-sm text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-amber-500/30">
            </div>

            <button type="button" (click)="guardarVale()" [disabled]="procesando()"
                    class="h-11 w-full rounded-2xl bg-amber-700 text-xs font-bold text-white shadow-sm transition hover:bg-amber-800 disabled:opacity-50">
              Emitir vale al operario
            </button>
          </div>

          <div class="flex items-center justify-between px-1">
            <h4 class="text-xs font-bold text-slate-600">Vales pendientes de descuento</h4>
            <button *ngIf="vales.length > 0" type="button" (click)="toggleTodosVales()" class="text-xs font-bold text-rose-700 hover:underline">
              {{ todosValesSeleccionados ? 'Quitar todos' : 'Elegir todos' }}
            </button>
          </div>

          <div *ngIf="vales.length === 0" class="rounded-3xl border border-dashed border-stone-300 bg-white p-8 text-center text-xs text-slate-500">
            No hay vales pendientes para este operario.
          </div>

          <div class="space-y-2">
            <div *ngFor="let vale of vales" class="flex items-center gap-3 rounded-3xl border border-rose-100 bg-white p-3.5">
              <input type="checkbox" [(ngModel)]="vale.seleccionado" class="h-4 w-4 rounded accent-rose-600">
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-bold text-slate-900">{{ vale.motivo }}</p>
                <p class="text-[11px] text-slate-500">{{ vale.fecha | date:'dd/MM/yyyy' }}</p>
              </div>
              <span class="text-xs font-extrabold text-rose-700">- {{ moneda(vale.monto) }}</span>
              <button type="button" (click)="pedirEliminarVale(vale)" title="Eliminar vale" aria-label="Eliminar vale"
                      class="flex h-9 w-9 items-center justify-center rounded-full bg-rose-50 text-rose-700 transition hover:bg-rose-100">
                <app-icon nombre="trash" clase="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>

        <!-- ==================== TAB 3: HISTORIAL ==================== -->
        <section *ngIf="vista() === 'historial'" class="space-y-3">
          <div *ngIf="historialPagos.length === 0 && valesDescontados.length === 0"
               class="rounded-3xl border border-dashed border-stone-300 bg-white p-8 text-center text-xs text-slate-500">
            Aún no hay liquidaciones ni vales descontados registrados para este operario.
          </div>

          <div *ngIf="historialPagos.length > 0" class="space-y-2 rounded-3xl border border-stone-200 bg-white p-4">
            <h4 class="text-xs font-bold text-slate-600">Pagos y abonos registrados</h4>
            <div *ngFor="let p of historialPagos" class="flex items-center justify-between border-b border-stone-100 py-2 text-xs last:border-0">
              <div class="min-w-0">
                <p class="truncate font-semibold text-slate-800">{{ p.nota || 'Pago de corte' }}</p>
                <p class="text-[11px] text-slate-400">{{ p.pagado_en | date:'dd/MM/yyyy' }}</p>
              </div>
              <span class="shrink-0 font-bold text-emerald-700">+ {{ moneda(p.monto_brl) }}</span>
            </div>
          </div>

          <div *ngIf="valesDescontados.length > 0" class="space-y-2 rounded-3xl border border-stone-200 bg-white p-4">
            <h4 class="text-xs font-bold text-slate-600">Vales ya descontados</h4>
            <div *ngFor="let v of valesDescontados" class="flex items-center justify-between border-b border-stone-100 py-2 text-xs last:border-0">
              <div class="min-w-0">
                <p class="truncate font-semibold text-slate-800">{{ v.motivo }}</p>
                <p class="text-[11px] text-slate-400">{{ v.fecha | date:'dd/MM/yyyy' }}</p>
              </div>
              <span class="shrink-0 font-bold text-slate-600">- {{ moneda(v.monto) }}</span>
            </div>
          </div>
        </section>

      </ng-container>
    </div>
  `
})
export class ControlLiquidacionCarritoComponent implements OnInit, OnChanges {
  readonly moneda = moneda;
  readonly etiquetaFrecuencia = etiquetaFrecuenciaCobro;
  readonly presetsVale = ['Adelanto semanal', 'Pasajes', 'Alimentación', 'Emergencia'];

  @Input() oficinaId = '';
  @Input() equipo: any[] = [];

  funcionarioSeleccionadoId = '';
  vista = signal<'liquidar' | 'vales' | 'historial'>('liquidar');
  cortes: ItemLiquidacion[] = [];
  vales: ValeItem[] = [];
  valesDescontados: ValeItem[] = [];
  historialPagos: PagoHistorial[] = [];

  cargando = signal(false);
  procesando = signal(false);
  aviso = signal<Aviso | null>(null);
  modalConfirm = signal<{
    titulo: string;
    mensaje: string;
    btn: string;
    variante: 'primario' | 'peligro';
    accion: () => Promise<void>;
  } | null>(null);

  nuevoVale = {
    monto: 0,
    motivo: '',
    fecha: new Date().toISOString().slice(0, 10),
  };
  montoAbonoParcial = 0;
  notaPago = '';

  constructor(private supabase: SupabaseService) {}

  ngOnInit() {}

  ngOnChanges(changes: SimpleChanges) {
    if (changes['equipo'] && this.funcionarioSeleccionadoId) {
      const sigueEnEquipo = (this.equipo ?? []).some(
        op => (op.funcionario?.id ?? op.funcionario_id) === this.funcionarioSeleccionadoId
      );
      if (!sigueEnEquipo) {
        this.funcionarioSeleccionadoId = '';
        this.cortes = [];
        this.vales = [];
        this.valesDescontados = [];
        this.historialPagos = [];
      }
    }
  }

  async cargarDatosOperario() {
    if (!this.funcionarioSeleccionadoId) return;
    this.cargando.set(true);
    try {
      const [subRes, asigRes, valesRes] = await Promise.all([
        this.supabase.supabase
          .from('sub_cortes')
          .select('id, codigo, operacion_maquina, cantidad_piezas, monto_total, monto_neto, monto_pagado, estado_pago, modalidad_pago, frecuencia_cobro, fecha_corte_cobro')
          .eq('empleador_id', this.oficinaId)
          .eq('funcionario_id', this.funcionarioSeleccionadoId)
          .eq('estado', 'Terminado')
          .neq('estado_pago', 'pagado'),
        this.supabase.supabase
          .from('asignaciones_funcionarios')
          .select('id, codigo, descripcion_corte, operacion_maquina, cantidad_piezas, monto_total, monto_neto, monto_pagado, estado_pago, modalidad_pago, frecuencia_cobro, fecha_corte_cobro')
          .eq('empleador_id', this.oficinaId)
          .eq('funcionario_id', this.funcionarioSeleccionadoId)
          .eq('estado', 'Terminado')
          .neq('estado_pago', 'pagado'),
        this.supabase.supabase
          .from('vales_adelantos')
          .select('id, monto, motivo, fecha, estado')
          .eq('empleador_id', this.oficinaId)
          .eq('funcionario_id', this.funcionarioSeleccionadoId)
          .order('fecha', { ascending: false }),
      ]);

      const listaCortes: ItemLiquidacion[] = [
        ...(subRes.data ?? []).map((c: any) => this.mapearCorte(c, 'sub_cortes')),
        ...(asigRes.data ?? []).map((a: any) => this.mapearCorte(a, 'asignaciones_funcionarios')),
      ];
      this.cortes = listaCortes;

      const todosVales: ValeItem[] = (valesRes.data ?? []).map((v: any) => ({
        id: v.id,
        monto: Number(v.monto || 0),
        motivo: v.motivo,
        fecha: v.fecha,
        estado: v.estado || 'Pendiente',
        seleccionado: v.estado === 'Pendiente',
      }));
      this.vales = todosVales.filter(v => v.estado === 'Pendiente');
      this.valesDescontados = todosVales.filter(v => v.estado === 'Descontado').slice(0, 15);

      const idsRef = listaCortes.map(c => c.id);
      if (idsRef.length > 0) {
        const { data: pagos } = await this.supabase.supabase
          .from('liquidaciones_pagos')
          .select('id, referencia_tipo, monto_brl, pagado_en, nota')
          .in('referencia_id', idsRef)
          .order('pagado_en', { ascending: false })
          .limit(20);
        this.historialPagos = (pagos ?? []).map((p: any) => ({
          ...p,
          monto_brl: Number(p.monto_brl || 0),
        }));
      } else {
        this.historialPagos = [];
      }
    } catch (e: any) {
      console.error('Error cargando datos de liquidación:', e);
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar los datos del operario.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  private mapearCorte(row: any, tabla: 'sub_cortes' | 'asignaciones_funcionarios'): ItemLiquidacion {
    const total = Number(row.monto_neto ?? row.monto_total ?? 0);
    const pagado = Number(row.monto_pagado ?? 0);
    const saldo = Math.max(0, Number((total - pagado).toFixed(2)));
    const pctPagado = total > 0 ? Math.min(100, Math.round((pagado / total) * 100)) : 0;
    return {
      id: row.id,
      codigo: tabla === 'sub_cortes' ? codigoSubcorte(row) : codigoCorte(row),
      tabla,
      descripcion_corte: row.descripcion_corte || row.operacion_maquina || 'Corte asignado',
      cantidad_piezas: Number(row.cantidad_piezas || 0),
      monto_total: total,
      monto_pagado: pagado,
      saldo,
      pctPagado,
      modalidad_pago: row.modalidad_pago || 'por_pieza',
      frecuencia_cobro: row.frecuencia_cobro || 'libre',
      fecha_corte_cobro: row.fecha_corte_cobro ?? null,
      seleccionado: true,
      estado_pago: row.estado_pago || 'en_espera_de_pago',
    };
  }

  async guardarVale() {
    if (!this.oficinaId || !this.funcionarioSeleccionadoId || this.nuevoVale.monto <= 0 || !this.nuevoVale.motivo.trim()) {
      this.notificar('Completa operario, monto mayor a cero y motivo.', 'error');
      return;
    }

    this.procesando.set(true);
    try {
      const payload = {
        empleador_id: this.oficinaId,
        funcionario_id: this.funcionarioSeleccionadoId,
        monto: Number(this.nuevoVale.monto),
        motivo: this.nuevoVale.motivo.trim(),
        estado: 'Pendiente',
        fecha: this.nuevoVale.fecha || new Date().toISOString().split('T')[0],
      };

      const { error } = await this.supabase.supabase.from('vales_adelantos').insert([payload]);
      if (error) throw error;

      this.notificar('Vale registrado con éxito.');
      this.nuevoVale = { monto: 0, motivo: '', fecha: new Date().toISOString().slice(0, 10) };
      await this.cargarDatosOperario();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No pudimos registrar el vale.'), 'error');
    } finally {
      this.procesando.set(false);
    }
  }

  pedirEliminarVale(vale: ValeItem) {
    this.modalConfirm.set({
      titulo: 'Eliminar vale',
      mensaje: `¿Seguro que deseas eliminar el vale "${vale.motivo}" por ${moneda(vale.monto)}?`,
      btn: 'Eliminar vale',
      variante: 'peligro',
      accion: async () => {
        const { error } = await this.supabase.supabase
          .from('vales_adelantos')
          .delete()
          .eq('id', vale.id);
        if (error) throw error;
        this.notificar('Vale eliminado correctamente.');
        await this.cargarDatosOperario();
      },
    });
  }

  pedirConfirmacionLiquidacion(esParcial: boolean) {
    const montoObjetivo = esParcial ? Number(this.montoAbonoParcial || 0) : this.totalNetoAPagar;
    if (esParcial && !(montoObjetivo > 0)) {
      this.notificar('Ingresa un monto mayor a cero para el abono parcial.', 'error');
      return;
    }
    this.modalConfirm.set({
      titulo: esParcial ? 'Confirmar abono parcial' : 'Confirmar liquidación total',
      mensaje: esParcial
        ? `Se registrará un abono parcial de ${moneda(montoObjetivo)} sobre los cortes seleccionados.`
        : `Se liquidarán los cortes seleccionados descontando ${moneda(this.totalValesSeleccionados)} en vales. Neto a pagar: ${moneda(this.totalNetoAPagar)}.`,
      btn: esParcial ? 'Registrar abono' : 'Confirmar liquidación',
      variante: 'primario',
      accion: () => this.procesarLiquidacion(esParcial),
    });
  }

  async ejecutarModalConfirm() {
    const m = this.modalConfirm();
    if (!m || this.procesando()) return;
    this.procesando.set(true);
    try {
      await m.accion();
      this.modalConfirm.set(null);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo completar la operación.'), 'error');
    } finally {
      this.procesando.set(false);
    }
  }

  get todosCortesSeleccionados() {
    return this.cortes.length > 0 && this.cortes.every(c => c.seleccionado);
  }

  toggleTodosCortes() {
    const estado = !this.todosCortesSeleccionados;
    this.cortes.forEach(c => c.seleccionado = estado);
  }

  get todosValesSeleccionados() {
    return this.vales.length > 0 && this.vales.every(v => v.seleccionado);
  }

  toggleTodosVales() {
    const estado = !this.todosValesSeleccionados;
    this.vales.forEach(v => v.seleccionado = estado);
  }

  get subtotalCortes() {
    return this.cortes.filter(c => c.seleccionado).reduce((acc, c) => acc + c.saldo, 0);
  }

  get totalYaAbonado() {
    return this.cortes.reduce((acc, c) => acc + c.monto_pagado, 0);
  }

  get totalValesSeleccionados() {
    return this.vales.filter(v => v.seleccionado).reduce((acc, v) => acc + v.monto, 0);
  }

  get totalNetoAPagar() {
    const neto = this.subtotalCortes - this.totalValesSeleccionados;
    return neto > 0 ? neto : 0;
  }

  private async procesarLiquidacion(esParcial = false) {
    const montoObjetivo = esParcial ? Number(this.montoAbonoParcial || 0) : this.subtotalCortes;
    const hoy = new Date().toISOString().slice(0, 10);
    const ahora = new Date().toISOString();
    const idsVales = this.vales.filter(v => v.seleccionado).map(v => v.id);
    const seleccionados = this.cortes.filter(c => c.seleccionado && c.saldo > 0);

    if (idsVales.length > 0 && !esParcial) {
      const { error } = await this.supabase.supabase
        .from('vales_adelantos')
        .update({ estado: 'Descontado' })
        .in('id', idsVales);
      if (error) throw error;
    }

    let restante = montoObjetivo;
    const pagosInsert: any[] = [];

    for (const item of seleccionados) {
      if (restante <= 0) break;
      const aplicar = esParcial ? Math.min(item.saldo, restante) : item.saldo;
      if (!(aplicar > 0)) continue;
      restante = Number((restante - aplicar).toFixed(2));

      const nuevoPagado = Number((item.monto_pagado + aplicar).toFixed(2));
      const { estado } = calcularEstadoYSaldo(item.monto_total, nuevoPagado);

      pagosInsert.push({
        usuario_id: this.oficinaId,
        referencia_tipo: item.tabla === 'sub_cortes' ? 'sub_corte' : 'asignacion_funcionario',
        referencia_id: item.id,
        monto_brl: aplicar,
        pagado_en: hoy,
        nota: this.notaPago.trim() || (esParcial ? 'Abono parcial' : 'Liquidación total'),
      });

      const upd = item.tabla === 'sub_cortes'
        ? {
            monto_pagado: nuevoPagado,
            estado_pago: estado,
            fecha_liquidacion: estado === 'pagado' ? ahora : null,
          }
        : {
            monto_pagado: nuevoPagado,
            estado_pago: estado,
            estado: estado === 'pagado' ? 'Cerrado' : 'Terminado',
            fecha_cierre: estado === 'pagado' ? ahora : null,
          };

      const { error } = await this.supabase.supabase
        .from(item.tabla)
        .update(upd)
        .eq('id', item.id);
      if (error) throw error;
    }

    if (pagosInsert.length > 0) {
      const { error: pagoErr } = await this.supabase.supabase
        .from('liquidaciones_pagos')
        .insert(pagosInsert);
      if (pagoErr) throw pagoErr;
    }

    this.montoAbonoParcial = 0;
    this.notaPago = '';
    this.notificar(esParcial ? 'Abono parcial registrado.' : 'Liquidación procesada con éxito.');
    await this.cargarDatosOperario();

  }

  private notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}
