import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AmbitoPlantilla, PlantillaRapida, PlantillasService } from '../../../core/services/plantillas.service';
import { mensajeAmigable } from '../../../core/utils/helpers';
import { IconComponent } from '../icon.component';

@Component({
  selector: 'app-chips-plantillas',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent],
  template: `
    <div class="space-y-2">
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-1.5">
          <span class="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            {{ titulo }}
          </span>
          <span *ngIf="!planPago && lista().length > 0"
                class="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
            <app-icon nombre="lock" clase="h-2.5 w-2.5" /> Plan vencido / gratis
          </span>
        </div>

        <button *ngIf="lista().length > 0"
                type="button"
                (click)="gestionAbierta.set(true)"
                class="shrink-0 text-[11px] font-bold text-[#183a28] hover:underline">
          Gestionar ({{ lista().length }})
        </button>
      </div>

      <!-- Fila horizontal compacta mobile-first (tarjetas/chips esmeralda de 1 toque) -->
      <div *ngIf="lista().length > 0"
           class="flex w-full max-w-full items-stretch gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button *ngFor="let p of lista()"
                type="button"
                (click)="pulsarChip(p)"
                class="group inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-2xl border px-3 py-2 text-left text-xs font-semibold transition active:scale-95"
                [ngClass]="planPago
                  ? 'border-emerald-300 bg-emerald-50/90 text-emerald-950 shadow-2xs hover:bg-emerald-100'
                  : 'border-stone-200 bg-stone-100 text-slate-500'">
          <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-xl"
                [ngClass]="planPago ? 'bg-emerald-600 text-white' : 'bg-stone-200 text-slate-500'">
            <app-icon [nombre]="planPago ? 'plus' : 'lock'" clase="h-3.5 w-3.5 shrink-0" />
          </span>
          <span class="flex flex-col leading-tight">
            <span class="font-bold">{{ p.nombre_corto }}</span>
            <span *ngIf="p.datos['cantidad_piezas']"
                  class="text-[10px] font-medium"
                  [ngClass]="planPago ? 'text-emerald-700' : 'text-slate-400'">
              {{ p.datos['cantidad_piezas'] }} pzs<ng-container *ngIf="p.datos['operaciones']?.length"> · {{ p.datos['operaciones'].length }} etapas</ng-container>
            </span>
          </span>
        </button>
      </div>

      <p *ngIf="lista().length === 0 && !planPago" class="text-[11px] text-slate-500">
        Guarda modelos rápidos reutilizables con un plan de pago activo.
        <a routerLink="/planes" class="font-bold text-[#183a28] underline">Ver planes</a>
      </p>

      <!-- Aviso suave al tocar un modelo bloqueado -->
      <div *ngIf="avisoBloqueo()"
           role="alert"
           class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <span class="flex min-w-0 items-center gap-1.5 font-medium">
          <app-icon nombre="lock" clase="h-3.5 w-3.5 shrink-0" />
          <span>Renueva tu plan para reactivar tus modelos guardados.</span>
        </span>
        <a routerLink="/planes"
           class="shrink-0 rounded-full bg-[#183a28] px-3 py-1 text-[11px] font-bold text-white">
          Ver planes
        </a>
      </div>
    </div>

    <!-- Modal / Drawer ligero para gestionar plantillas -->
    <div *ngIf="gestionAbierta()"
         class="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-2 backdrop-blur-xs sm:items-center sm:p-4"
         (click)="cerrarGestion()">
      <div class="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-xl"
           (click)="$event.stopPropagation()">
        <div class="flex items-center justify-between border-b border-stone-100 px-4 py-3">
          <div>
            <h3 class="text-sm font-extrabold text-slate-900">{{ titulo }}</h3>
            <p class="text-[11px] text-slate-500">Renombra o elimina tus modelos guardados</p>
          </div>
          <button type="button"
                  (click)="cerrarGestion()"
                  aria-label="Cerrar"
                  class="flex h-8 w-8 items-center justify-center rounded-full bg-stone-100 text-slate-600">
            <app-icon nombre="x" clase="h-4 w-4" />
          </button>
        </div>

        <div class="max-h-[65dvh] space-y-2 overflow-y-auto p-4">
          <div *ngIf="!planPago"
               class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <span class="font-medium">Renueva tu plan para volver a usar o renombrar estos modelos.</span>
            <a routerLink="/planes"
               class="rounded-full bg-[#183a28] px-3 py-1 text-[11px] font-bold text-white">
              Renovar plan
            </a>
          </div>

          <p *ngIf="errorMsg()" class="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            {{ errorMsg() }}
          </p>

          <p *ngIf="lista().length === 0" class="py-6 text-center text-xs text-slate-500">
            No tienes modelos guardados en esta sección.
          </p>

          <div *ngFor="let p of lista()"
               class="rounded-2xl border border-stone-200 p-3">
            <div *ngIf="editandoId() !== p.id" class="flex items-center justify-between gap-2">
              <div class="min-w-0 flex-1">
                <p class="flex items-center gap-1.5 truncate text-sm font-bold text-slate-900">
                  <app-icon *ngIf="!planPago" nombre="lock" clase="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span class="truncate">{{ p.nombre_corto }}</span>
                </p>
                <p class="text-[11px] text-slate-500">{{ p.usos }} {{ p.usos === 1 ? 'uso' : 'usos' }}</p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <button type="button"
                        (click)="iniciarRenombrar(p)"
                        class="rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-50">
                  Renombrar
                </button>
                <button type="button"
                        [disabled]="ocupadoId() === p.id"
                        (click)="borrar(p)"
                        aria-label="Eliminar modelo"
                        class="rounded-xl border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100">
                  <app-icon nombre="trash" clase="h-4 w-4" />
                </button>
              </div>
            </div>

            <div *ngIf="editandoId() === p.id" class="flex items-center gap-2">
              <input type="text"
                     maxlength="40"
                     [(ngModel)]="nombreEdit"
                     class="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-1.5 text-xs outline-none focus:border-[#183a28]" />
              <button type="button"
                      [disabled]="ocupadoId() === p.id"
                      (click)="confirmarRenombrar(p)"
                      class="rounded-xl bg-[#183a28] px-3 py-1.5 text-xs font-bold text-white">
                OK
              </button>
              <button type="button"
                      (click)="editandoId.set(null)"
                      class="rounded-xl bg-stone-100 px-2.5 py-1.5 text-xs font-semibold text-slate-600">
                Cancelar
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Modal rápido para guardar modelo nuevo -->
    <div *ngIf="modalGuardar()"
         class="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-2 backdrop-blur-xs sm:items-center sm:p-4"
         (click)="modalGuardar.set(null)">
      <div class="w-full max-w-sm space-y-3 rounded-3xl bg-white p-4 shadow-xl"
           (click)="$event.stopPropagation()">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-extrabold text-slate-900">Guardar como modelo rápido</h3>
          <button type="button" (click)="modalGuardar.set(null)" class="rounded-full bg-stone-100 p-1.5 text-slate-500">
            <app-icon nombre="x" clase="h-4 w-4" />
          </button>
        </div>
        <p *ngIf="!planPago" class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          Renueva tu plan para guardar modelos rápidos reutilizables.
          <a routerLink="/planes" class="ml-1 font-bold underline">Ver planes</a>
        </p>
        <ng-container *ngIf="planPago">
          <label class="block space-y-1 text-xs font-semibold text-slate-600">
            <span>Nombre corto (2–40 caracteres)</span>
            <input type="text"
                   maxlength="40"
                   [(ngModel)]="nombreNuevo"
                   placeholder="Ej: Regata ribana"
                   class="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#183a28]" />
          </label>
          <p *ngIf="errorGuardar()" class="text-xs font-medium text-rose-700">{{ errorGuardar() }}</p>
          <div class="flex gap-2">
            <button type="button" (click)="modalGuardar.set(null)" class="flex-1 rounded-xl bg-stone-100 py-2 text-xs font-bold text-slate-700">
              Cancelar
            </button>
            <button type="button"
                    [disabled]="guardandoNuevo()"
                    (click)="confirmarGuardarModal()"
                    class="flex-1 rounded-xl bg-[#183a28] py-2 text-xs font-bold text-white disabled:opacity-60">
              {{ guardandoNuevo() ? 'Guardando...' : 'Guardar modelo' }}
            </button>
          </div>
        </ng-container>
      </div>
    </div>
  `,
})
export class ChipsPlantillasComponent implements OnChanges {
  @Input() ambito: AmbitoPlantilla = 'corte_manual';
  @Input() usuarioId = '';
  @Input() titulo = 'Modelos guardados';
  @Input() planPago = false;
  @Output() aplicar = new EventEmitter<PlantillaRapida>();
  @Output() guardadoOk = new EventEmitter<PlantillaRapida>();

  private plantillasService = inject(PlantillasService);

  lista = computed(() => this.plantillasService.listaDe(this.ambito));
  avisoBloqueo = signal(false);
  gestionAbierta = signal(false);
  editandoId = signal<string | null>(null);
  ocupadoId = signal<string | null>(null);
  errorMsg = signal('');
  nombreEdit = '';

  modalGuardar = signal<{ datos: Record<string, any> } | null>(null);
  nombreNuevo = '';
  errorGuardar = signal('');
  guardandoNuevo = signal(false);

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['ambito'] || changes['usuarioId']) && this.usuarioId) {
      void this.plantillasService.listar(this.ambito, this.usuarioId);
    }
  }

  pulsarChip(p: PlantillaRapida): void {
    if (!this.planPago) {
      this.avisoBloqueo.set(true);
      return;
    }
    this.avisoBloqueo.set(false);
    this.plantillasService.registrarUso(p.id, this.ambito);
    this.aplicar.emit(p);
  }

  abrirGuardarModal(nombreSugerido: string, datos: Record<string, any>): void {
    this.errorGuardar.set('');
    this.nombreNuevo = (nombreSugerido || '').trim().slice(0, 40);
    this.modalGuardar.set({ datos });
  }

  async confirmarGuardarModal(): Promise<void> {
    const req = this.modalGuardar();
    if (!req || this.guardandoNuevo()) return;
    this.guardandoNuevo.set(true);
    this.errorGuardar.set('');
    try {
      const creada = await this.plantillasService.crear(this.ambito, this.nombreNuevo, req.datos, this.usuarioId);
      this.modalGuardar.set(null);
      this.guardadoOk.emit(creada);
    } catch (e: any) {
      console.error('[ChipsPlantillas.confirmarGuardarModal]', {
        code: e?.code,
        message: e?.message,
        details: e?.details,
      });
      this.errorGuardar.set(mensajeAmigable(e, 'No se pudo guardar el modelo.'));
    } finally {
      this.guardandoNuevo.set(false);
    }
  }

  iniciarRenombrar(p: PlantillaRapida): void {
    if (!this.planPago) {
      this.errorMsg.set('Renueva tu plan para renombrar tus modelos guardados.');
      return;
    }
    this.errorMsg.set('');
    this.editandoId.set(p.id);
    this.nombreEdit = p.nombre_corto;
  }

  async confirmarRenombrar(p: PlantillaRapida): Promise<void> {
    if (this.ocupadoId()) return;
    this.ocupadoId.set(p.id);
    this.errorMsg.set('');
    try {
      await this.plantillasService.renombrar(p.id, this.ambito, this.nombreEdit);
      this.editandoId.set(null);
    } catch (e: any) {
      this.errorMsg.set(mensajeAmigable(e, 'No se pudo renombrar el modelo.'));
    } finally {
      this.ocupadoId.set(null);
    }
  }

  async borrar(p: PlantillaRapida): Promise<void> {
    if (this.ocupadoId()) return;
    if (!confirm(`¿Eliminar el modelo "${p.nombre_corto}"?`)) return;
    this.ocupadoId.set(p.id);
    this.errorMsg.set('');
    try {
      await this.plantillasService.eliminar(p.id, this.ambito);
    } catch (e: any) {
      this.errorMsg.set(mensajeAmigable(e, 'No se pudo eliminar el modelo.'));
    } finally {
      this.ocupadoId.set(null);
    }
  }

  cerrarGestion(): void {
    this.gestionAbierta.set(false);
    this.editandoId.set(null);
    this.errorMsg.set('');
  }
}
