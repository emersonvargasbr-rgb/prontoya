import { isPlatformBrowser, CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterModule } from '@angular/router';
import { IconComponent } from './icon.component';

export interface PasoOnboarding {
  id: string;
  titulo: string;
  completo: boolean;
  ruta?: string[];
  seccion?: string;
}

@Component({
  selector: 'app-onboarding-checklist',
  standalone: true,
  imports: [CommonModule, RouterModule, IconComponent],
  template: `
    <div *ngIf="!oculto() && pasos.length > 0 && completos() < pasos.length"
         class="rounded-2xl border border-[#183a28]/20 bg-gradient-to-br from-[#183a28]/[0.04] to-white p-4 shadow-sm">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="inline-flex h-5 items-center rounded-full bg-[#183a28] px-2 text-[10px] font-bold text-white">
              {{ completos() }}/{{ pasos.length }}
            </span>
            <h2 class="text-xs font-extrabold uppercase tracking-wide text-[#183a28]">
              Primeros pasos
            </h2>
          </div>
          <p class="mt-1 text-xs text-slate-600">
            Completa tu cuenta para recibir mejores oportunidades en ProntoYA.
          </p>
        </div>
        <button type="button"
                (click)="descartar()"
                class="shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-stone-100 hover:text-slate-700">
          Ocultar
        </button>
      </div>

      <div class="mt-2.5 h-1.5 overflow-hidden rounded-full bg-stone-200/80">
        <div class="h-full rounded-full bg-[#183a28] transition-all duration-300"
             [style.width.%]="(completos() / pasos.length) * 100"></div>
      </div>

      <ul class="mt-3 space-y-1.5">
        <li *ngFor="let p of pasos">
          <a *ngIf="p.ruta"
             [routerLink]="p.ruta"
             class="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition"
             [ngClass]="p.completo
               ? 'border-stone-200/70 bg-stone-50/70 text-slate-500 line-through'
               : 'border-stone-200 bg-white font-semibold text-slate-800 hover:border-[#183a28]/40'">
            <span class="flex min-w-0 items-center gap-2">
              <span class="flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                    [ngClass]="p.completo ? 'bg-[#183a28] text-white' : 'border border-stone-300 bg-white text-transparent'">
                <app-icon nombre="check" clase="h-2.5 w-2.5" />
              </span>
              <span class="truncate">{{ p.titulo }}</span>
            </span>
            <app-icon *ngIf="!p.completo" nombre="chevron-right" clase="h-3.5 w-3.5 shrink-0 text-slate-400" />
          </a>

          <button *ngIf="!p.ruta"
                  type="button"
                  (click)="p.seccion && irSeccion.emit(p.seccion)"
                  class="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition"
                  [ngClass]="p.completo
                    ? 'border-stone-200/70 bg-stone-50/70 text-slate-500 line-through'
                    : 'border-stone-200 bg-white font-semibold text-slate-800 hover:border-[#183a28]/40'">
            <span class="flex min-w-0 items-center gap-2">
              <span class="flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                    [ngClass]="p.completo ? 'bg-[#183a28] text-white' : 'border border-stone-300 bg-white text-transparent'">
                <app-icon nombre="check" clase="h-2.5 w-2.5" />
              </span>
              <span class="truncate">{{ p.titulo }}</span>
            </span>
            <app-icon *ngIf="!p.completo" nombre="chevron-right" clase="h-3.5 w-3.5 shrink-0 text-slate-400" />
          </button>
        </li>
      </ul>
    </div>
  `,
})
export class OnboardingChecklistComponent implements OnChanges {
  @Input() usuarioId = '';
  @Input() rol: 'tienda' | 'oficina' | 'funcionario' = 'tienda';
  @Input() pasos: PasoOnboarding[] = [];
  @Output() irSeccion = new EventEmitter<string>();

  private platformId = inject(PLATFORM_ID);
  oculto = signal(false);

  completos = computed(() => this.pasos.filter(p => p.completo).length);

  private get claveStorage(): string {
    return `prontoya_onboarding_oculto_${this.rol}_${this.usuarioId}`;
  }

  ngOnChanges(): void {
    if (!isPlatformBrowser(this.platformId) || !this.usuarioId) return;
    try {
      this.oculto.set(localStorage.getItem(this.claveStorage) === '1');
    } catch {
      this.oculto.set(false);
    }
  }

  descartar(): void {
    this.oculto.set(true);
    if (!isPlatformBrowser(this.platformId) || !this.usuarioId) return;
    try {
      localStorage.setItem(this.claveStorage, '1');
    } catch {
      // Ignora cuotas o navegación privada estricta.
    }
  }
}
