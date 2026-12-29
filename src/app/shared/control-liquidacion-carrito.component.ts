import { Component, Input, OnChanges, OnInit, SimpleChanges, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../core/services/supabase.service';
import { codigoCorte, codigoSubcorte } from '../core/utils/codigos';
import { mensajeAmigable, moneda } from '../core/utils/helpers';
import { calcularEstadoYSaldo, etiquetaFrecuenciaCobro } from '../core/utils/cobros';
import { IconComponent } from './components/icon.component';
import { Aviso, ToastComponent } from './components/toast.component';

interface ItemLiquidacion {
  id: string;
  codigo: string;
  tabla: 'sub_cortes' | 'asignaciones_funcionarios';
  descripcion_corte: string;
  cantidad_piezas: number;
  monto_total: number;
  monto_pagado: number;
  saldo: number;
  modalidad_pago: string;
  frecuencia_cobro: string;
  fecha_corte_cobro: string | null;
  seleccionado: boolean;
  estado_pago: string;
}

interface ValeActivo {
  id: string;
  monto: number;
  motivo: string;
  fecha: string;
  seleccionado: boolean;
}

@Component({
  selector: 'app-control-liquidacion-carrito',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent, ToastComponent],
  template: `
    <div class="bg-white rounded-3xl border border-stone-200 p-6 space-y-6 shadow-sm">
      <app-toast [aviso]="aviso()" />

      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h3 class="font-bold text-slate-900 text-base">Caja, Vales y Liquidación por Operario</h3>
          <p class="text-xs text-stone-500">Emite adelantos, gestiona vales y procesa el pago neto.</p>
        </div>

        <select [(ngModel)]="funcionarioSeleccionadoId" (change)="cargarDatosOperario()"
                class="border border-stone-300 rounded-xl px-3 py-2 text-xs font-semibold bg-white focus:outline-teal-600">
          <option value="" disabled>Seleccionar operario...</option>
          <option *ngFor="let op of equipo" [value]="op.funcionario?.id">{{ op.funcionario?.nombre_completo }}</option>
        </select>
      </div>

      <div *ngIf="!funcionarioSeleccionadoId" class="text-center py-12 border-2 border-dashed border-stone-200 rounded-2xl text-stone-400 text-xs">
        Selecciona un operario del equipo para gestionar sus vales y liquidaciones.
      </div>

      <div *ngIf="funcionarioSeleccionadoId" class="space-y-6">

        <!-- Formulario para otorgar un Vale/Adelanto -->
        <div class="bg-amber-50/60 border border-amber-200/60 p-4 rounded-2xl space-y-3">
          <h4 class="text-xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
            <app-icon nombre="coin" clase="w-4 h-4" /> Registrar nuevo vale o adelanto
          </h4>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input [(ngModel)]="nuevoVale.monto" type="number" step="0.01" min="0" placeholder="Monto (R$)"
                   class="border border-stone-300 rounded-xl px-3 py-2 text-xs bg-white focus:outline-teal-600">
            <input [(ngModel)]="nuevoVale.motivo" type="text" placeholder="Motivo (Ej: Adelanto pasajes / mercadería)"
                   class="border border-stone-300 rounded-xl px-3 py-2 text-xs bg-white focus:outline-teal-600 sm:col-span-2">
          </div>
          <div class="flex justify-end">
            <button type="button" (click)="guardarVale()" [disabled]="procesando()"
                    class="bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-xl transition shadow-sm">
              Emitir Vale al Operario
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">

          <!-- COLUMNA IZQUIERDA: Cortes / Lotes Terminados -->
          <div class="space-y-3">
            <div class="flex justify-between items-center">
              <h4 class="text-xs font-bold uppercase tracking-wider text-stone-500">1. Cortes Terminados / Por Cobrar</h4>
              <button type="button" (click)="toggleTodosCortes()" class="text-xs font-semibold text-teal-700 hover:underline">
                {{ todosCortesSeleccionados ? 'Deseleccionar todos' : 'Seleccionar todos' }}
              </button>
            </div>

            <div class="space-y-2 max-h-60 overflow-y-auto pr-1">
              <div *ngFor="let corte of cortes" class="flex items-center gap-3 p-3 rounded-2xl border border-stone-100 bg-stone-50/50 hover:bg-stone-50 transition">
                <input type="checkbox" [(ngModel)]="corte.seleccionado" class="w-4 h-4 text-teal-600 rounded border-stone-300 focus:ring-teal-500">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5">
                    <span class="rounded bg-stone-200/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">{{ corte.codigo }}</span>
                    <p class="text-xs font-bold text-slate-900 truncate">{{ corte.descripcion_corte }}</p>
                  </div>
                  <p class="text-[11px] text-stone-500">
                    {{ corte.modalidad_pago === 'mensual_fijo' ? 'Mensual fijo' : (corte.cantidad_piezas | number) + ' pzas' }}
                    · {{ etiquetaFrecuencia(corte.frecuencia_cobro) }}
                    <ng-container *ngIf="corte.fecha_corte_cobro"> · Pago: {{ corte.fecha_corte_cobro | date:'dd/MM' }}</ng-container>
                  </p>
                </div>
                <div class="text-right">
                  <span class="block text-xs font-bold text-teal-800">{{ moneda(corte.saldo) }}</span>
                  <span *ngIf="corte.monto_pagado > 0" class="block text-[10px] text-amber-700">Abonado: {{ moneda(corte.monto_pagado) }}</span>
                </div>
              </div>
              <p *ngIf="cortes.length === 0" class="text-xs text-stone-400 py-4 text-center">No hay cortes terminados pendientes de pago.</p>
            </div>
          </div>

          <!-- COLUMNA DERECHA: Vales Activos a Descontar -->
          <div class="space-y-3">
            <div class="flex justify-between items-center">
              <h4 class="text-xs font-bold uppercase tracking-wider text-stone-500">2. Vales Activos a Descontar</h4>
              <button type="button" (click)="toggleTodosVales()" class="text-xs font-semibold text-rose-600 hover:underline">
                {{ todosValesSeleccionados ? 'Deseleccionar todos' : 'Seleccionar todos' }}
              </button>
            </div>

            <div class="space-y-2 max-h-60 overflow-y-auto pr-1">
              <div *ngFor="let vale of vales" class="flex items-center gap-3 p-3 rounded-2xl border border-rose-100 bg-rose-50/30 hover:bg-rose-50/60 transition">
                <input type="checkbox" [(ngModel)]="vale.seleccionado" class="w-4 h-4 text-rose-600 rounded border-stone-300 focus:ring-rose-500">

                <div class="min-w-0 flex-1">
                  <p class="text-xs font-bold text-slate-900 truncate">{{ vale.motivo }}</p>
                  <p class="text-[11px] text-stone-500">Fecha: {{ vale.fecha | date:'dd/MM/yyyy' }}</p>
                </div>

                <span class="text-xs font-bold text-rose-700">- {{ moneda(vale.monto) }}</span>

                <button type="button" (click)="eliminarVale(vale.id)" title="Eliminar vale" aria-label="Eliminar vale"
                        class="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-100/60 rounded-lg transition">
                  <app-icon nombre="trash" clase="w-4 h-4" />
                </button>
              </div>

              <p *ngIf="vales.length === 0" class="text-xs text-stone-400 py-4 text-center">No hay vales pendientes para este operario.</p>
            </div>
          </div>

        </div>

        <!-- RESUMEN INFERIOR -->
        <div class="border-t border-stone-100 pt-5 space-y-3 bg-stone-50 p-5 rounded-2xl">
          <div class="flex justify-between text-xs text-stone-600">
            <span>Subtotal cortes seleccionados:</span>
            <span class="font-semibold text-slate-900">{{ moneda(subtotalCortes) }}</span>
          </div>
          <div class="flex justify-between text-xs text-rose-600">
            <span>Total vales a descontar:</span>
            <span class="font-semibold">- {{ moneda(totalValesSeleccionados) }}</span>
          </div>
          <div class="flex justify-between text-sm font-bold text-slate-900 pt-2 border-t border-stone-200">
            <span>Total Neto Pendiente:</span>
            <span class="text-teal-800 text-lg">{{ moneda(totalNetoAPagar) }}</span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <label class="block text-[11px] font-semibold text-stone-600">
              Abono parcial (opcional, R$)
              <input [(ngModel)]="montoAbonoParcial" type="number" step="0.01" min="0" placeholder="Dejar en 0 para liquidar todo"
                     class="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs">
            </label>
            <label class="block text-[11px] font-semibold text-stone-600">
              Nota del pago
              <input [(ngModel)]="notaPago" type="text" placeholder="Ej: 1er abono semanal"
                     class="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs">
            </label>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
            <button type="button" [disabled]="!(montoAbonoParcial > 0) || procesando()"
                    (click)="procesarLiquidacion(true)"
                    class="w-full py-3 border border-slate-900 bg-white hover:bg-stone-100 disabled:opacity-40 text-slate-900 font-semibold text-xs rounded-2xl transition">
              Registrar Abono Parcial
            </button>
            <button type="button" [disabled]="(subtotalCortes === 0 && totalValesSeleccionados === 0) || procesando()"
                    (click)="procesarLiquidacion(false)"
                    class="w-full py-3 bg-slate-900 hover:bg-slate-800 disabled:bg-stone-300 text-white font-semibold text-xs rounded-2xl transition shadow-sm">
              {{ procesando() ? 'Procesando...' : 'Liquidar Total y Marcar Pagado' }}
            </button>
          </div>
        </div>

      </div>
    </div>
  `
})
export class ControlLiquidacionCarritoComponent implements OnInit, OnChanges {
  readonly moneda = moneda;
  readonly etiquetaFrecuencia = etiquetaFrecuenciaCobro;

  @Input() oficinaId = '';
  @Input() equipo: any[] = [];

  funcionarioSeleccionadoId = '';
  cortes: ItemLiquidacion[] = [];
  vales: ValeActivo[] = [];
  procesando = signal(false);
  aviso = signal<Aviso | null>(null);

  nuevoVale = { monto: 0, motivo: '' };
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
      }
    }
  }

  async cargarDatosOperario() {
    if (!this.funcionarioSeleccionadoId) return;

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
          .select('id, monto, motivo, fecha')
          .eq('empleador_id', this.oficinaId)
          .eq('funcionario_id', this.funcionarioSeleccionadoId)
          .eq('estado', 'Pendiente'),
      ]);

      const listaCortes: ItemLiquidacion[] = [
        ...(subRes.data ?? []).map((c: any) => {
          const total = Number(c.monto_neto ?? c.monto_total ?? 0);
          const pagado = Number(c.monto_pagado ?? 0);
          return {
            id: c.id,
            codigo: codigoSubcorte(c),
            tabla: 'sub_cortes' as const,
            descripcion_corte: c.operacion_maquina || 'Sub-corte de confección',
            cantidad_piezas: Number(c.cantidad_piezas || 0),
            monto_total: total,
            monto_pagado: pagado,
            saldo: Math.max(0, Number((total - pagado).toFixed(2))),
            modalidad_pago: c.modalidad_pago || 'por_pieza',
            frecuencia_cobro: c.frecuencia_cobro || 'libre',
            fecha_corte_cobro: c.fecha_corte_cobro ?? null,
            seleccionado: true,
            estado_pago: c.estado_pago || 'en_espera_de_pago',
          };
        }),
        ...(asigRes.data ?? []).map((a: any) => {
          const total = Number(a.monto_neto ?? a.monto_total ?? 0);
          const pagado = Number(a.monto_pagado ?? 0);
          return {
            id: a.id,
            codigo: codigoCorte(a),
            tabla: 'asignaciones_funcionarios' as const,
            descripcion_corte: a.descripcion_corte || a.operacion_maquina || 'Corte asignado',
            cantidad_piezas: Number(a.cantidad_piezas || 0),
            monto_total: total,
            monto_pagado: pagado,
            saldo: Math.max(0, Number((total - pagado).toFixed(2))),
            modalidad_pago: a.modalidad_pago || 'por_pieza',
            frecuencia_cobro: a.frecuencia_cobro || 'libre',
            fecha_corte_cobro: a.fecha_corte_cobro ?? null,
            seleccionado: true,
            estado_pago: a.estado_pago || 'en_espera_de_pago',
          };
        }),
      ];
      this.cortes = listaCortes;

      this.vales = (valesRes.data ?? []).map((v: any) => ({
        id: v.id,
        monto: Number(v.monto || 0),
        motivo: v.motivo,
        fecha: v.fecha,
        seleccionado: true,
      }));
    } catch (e: any) {
      console.error('Error cargando datos de liquidación:', e);
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar los datos del operario.'), 'error');
    }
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
        fecha: new Date().toISOString().split('T')[0],
      };

      const { error } = await this.supabase.supabase.from('vales_adelantos').insert([payload]);
      if (error) throw error;

      this.notificar('Vale registrado con éxito.');
      this.nuevoVale = { monto: 0, motivo: '' };
      await this.cargarDatosOperario();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No pudimos registrar el vale.'), 'error');
    } finally {
      this.procesando.set(false);
    }
  }

  async eliminarVale(valeId: string) {
    if (!confirm('¿Estás seguro de eliminar este vale?')) return;
    try {
      const { error } = await this.supabase.supabase
        .from('vales_adelantos')
        .delete()
        .eq('id', valeId);
      if (error) throw error;
      this.notificar('Vale eliminado correctamente.');
      await this.cargarDatosOperario();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar el vale.'), 'error');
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

  get totalValesSeleccionados() {
    return this.vales.filter(v => v.seleccionado).reduce((acc, v) => acc + v.monto, 0);
  }

  get totalNetoAPagar() {
    const neto = this.subtotalCortes - this.totalValesSeleccionados;
    return neto > 0 ? neto : 0;
  }

  async procesarLiquidacion(esParcial = false) {
    const montoObjetivo = esParcial ? Number(this.montoAbonoParcial || 0) : this.totalNetoAPagar;
    if (esParcial && !(montoObjetivo > 0)) {
      this.notificar('Ingresa un monto mayor a cero para el abono parcial.', 'error');
      return;
    }

    const msgConfirm = esParcial
      ? `¿Confirmas registrar un abono parcial de ${moneda(montoObjetivo)}?`
      : `¿Confirmas procesar la liquidación total por un neto de ${moneda(this.totalNetoAPagar)}?`;
    if (!confirm(msgConfirm)) return;

    this.procesando.set(true);
    try {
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

      let restante = esParcial ? montoObjetivo : this.subtotalCortes;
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
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo procesar la liquidación.'), 'error');
    } finally {
      this.procesando.set(false);
    }
  }

  private notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}
