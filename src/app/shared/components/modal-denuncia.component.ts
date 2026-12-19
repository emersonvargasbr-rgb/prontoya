import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DenunciasService, MOTIVOS_DENUNCIA } from '../../core/services/denuncias.service';
import { mensajeAmigable } from '../../core/utils/helpers';
import { IconComponent } from './icon.component';

@Component({
  selector: 'app-modal-denuncia',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  template: `
    <div *ngIf="abierto"
         class="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
         role="dialog"
         aria-modal="true"
         aria-labelledby="tituloDenunciaModal">
      <button type="button"
              class="absolute inset-0 bg-slate-900/50 backdrop-blur-[1px]"
              aria-label="Cerrar"
              (click)="intentarCerrar()"></button>

      <div class="relative w-full max-w-md space-y-3 rounded-t-3xl bg-white p-4 shadow-xl pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-3xl">
        <div class="mx-auto h-1 w-10 rounded-full bg-slate-200 sm:hidden"></div>

        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <h3 id="tituloDenunciaModal" class="text-base font-extrabold text-slate-900">{{ titulo }}</h3>
            <p *ngIf="objetivoNombre" class="truncate text-xs text-slate-500">{{ objetivoNombre }}</p>
            <p *ngIf="contexto" class="truncate text-[11px] font-semibold text-amber-800">{{ contexto }}</p>
          </div>
          <button type="button"
                  (click)="intentarCerrar()"
                  aria-label="Cerrar"
                  class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 active:bg-slate-200">
            <app-icon nombre="x" clase="h-4 w-4" />
          </button>
        </div>

        <label class="block text-xs font-bold text-slate-600">
          Motivo
          <select [ngModel]="motivo()"
                  (ngModelChange)="motivo.set($event)"
                  class="mt-1 h-11 w-full rounded-2xl border border-stone-200 bg-white px-3 text-sm font-medium outline-none focus:border-emerald-600">
            <option *ngFor="let m of motivos" [value]="m">{{ m }}</option>
          </select>
        </label>

        <label class="block text-xs font-bold text-slate-600">
          Detalle (opcional)
          <textarea rows="3"
                    [ngModel]="detalle()"
                    (ngModelChange)="detalle.set($event)"
                    maxlength="420"
                    placeholder="Breve contexto..."
                    class="mt-1 w-full resize-none rounded-2xl border border-stone-200 bg-white px-3 py-2.5 text-sm font-medium outline-none focus:border-emerald-600"></textarea>
        </label>

        <div class="flex gap-2 pt-1">
          <button type="button"
                  (click)="intentarCerrar()"
                  [disabled]="enviando()"
                  class="flex-1 rounded-full bg-slate-100 py-3 text-sm font-bold text-slate-700 active:bg-slate-200 disabled:opacity-50">
            Cancelar
          </button>
          <button type="button"
                  (click)="confirmar()"
                  [disabled]="enviando() || !objetivoId"
                  class="flex-[2] rounded-full bg-rose-600 py-3 text-sm font-extrabold text-white active:bg-rose-700 disabled:opacity-50">
            {{ enviando() ? 'Enviando...' : 'Enviar denuncia' }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class ModalDenunciaComponent implements OnChanges {
  private denuncias = inject(DenunciasService);

  readonly motivos = MOTIVOS_DENUNCIA;

  @Input() abierto = false;
  @Input() titulo = 'Denunciar cuenta';
  @Input() objetivoId = '';
  @Input() objetivoNombre = '';
  @Input() publicacionId: string | null = null;
  @Input() contexto: string | null = null;

  @Output() cerrar = new EventEmitter<void>();
  @Output() enviado = new EventEmitter<string>();
  @Output() error = new EventEmitter<string>();

  motivo = signal<string>(MOTIVOS_DENUNCIA[0]);
  detalle = signal('');
  enviando = signal(false);

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['abierto']?.currentValue === true) {
      this.motivo.set(MOTIVOS_DENUNCIA[0]);
      this.detalle.set('');
    }
  }

  intentarCerrar() {
    if (this.enviando()) return;
    this.cerrar.emit();
  }

  async confirmar() {
    if (!this.objetivoId || this.enviando()) return;
    this.enviando.set(true);
    try {
      await this.denuncias.enviar({
        denunciadoId: this.objetivoId,
        motivo: this.motivo(),
        detalle: this.detalle(),
        publicacionId: this.publicacionId,
        contexto: this.contexto,
      });
      this.enviado.emit('Denuncia enviada. Será revisada por moderación.');
    } catch (e: any) {
      this.error.emit(mensajeAmigable(e, 'No se pudo enviar la denuncia.'));
    } finally {
      this.enviando.set(false);
    }
  }
}
