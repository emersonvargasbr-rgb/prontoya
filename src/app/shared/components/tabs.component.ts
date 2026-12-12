import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent } from './icon.component';


export interface TabItem {
  id: string;
  txt: string;
  icono: string;
  n?: number;
  /** pinta el contador en rojo (algo requiere tu atención) */
  alerta?: boolean;
}

/**
 * <app-tabs [items]="tabs()" [activo]="seccion()" (cambio)="seccion.set($any($event))" />
 */
@Component({
  selector: 'app-tabs',
  standalone: true,
  imports: [CommonModule, IconComponent],
  template: `
    <nav
      [ngClass]="variante === 'panel'
        ? 'mb-3 h-14 rounded-full border border-white/10 bg-[#183a28] p-1 shadow-[0_10px_24px_rgba(9,12,43,0.18)] max-sm:mx-0 max-sm:h-12 max-sm:p-1'
        : '-mx-4 mb-4 px-4'"
      class="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      aria-label="Secciones">
      <ul [ngClass]="variante === 'panel'
            ? 'flex min-w-max items-center gap-1 max-sm:snap-x max-sm:snap-mandatory'
            : 'flex min-w-max gap-1 border-b border-stone-200'"
          role="tablist">
        <li *ngFor="let t of items">
          <button type="button" role="tab" (click)="cambio.emit(t.id)" [attr.aria-selected]="activo === t.id"
                  [attr.aria-label]="t.txt"
                  [ngClass]="variante === 'panel'
                    ? (activo === t.id
                      ? 'h-10 rounded-full bg-white px-3 text-[#090c2b] shadow-sm sm:h-10 sm:px-3'
                      : 'h-10 w-10 rounded-full text-slate-300 hover:bg-white/10 hover:text-white sm:w-10')
                    : (activo === t.id
                      ? '-mb-px border-b-2 border-teal-700 px-3 py-3 text-teal-800'
                      : '-mb-px border-b-2 border-transparent px-3 py-3 text-slate-500 hover:text-slate-800')"
                  class="relative flex shrink-0 items-center justify-center gap-2 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600 sm:text-sm">
            <app-icon [nombre]="t.icono" [clase]="variante === 'panel' ? 'h-4 w-4 shrink-0 sm:h-4 sm:w-4' : 'h-4 w-4 shrink-0'" />
            <span *ngIf="variante !== 'panel' || activo === t.id" class="truncate">{{ t.txt }}</span>
            <span *ngIf="t.n !== undefined && t.n > 0 && activo !== t.id"
                  class="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 text-[8px] font-black leading-none"
                  [ngClass]="variante === 'panel' && activo === t.id
                    ? 'bg-[#090c2b]/10 text-[#090c2b]'
                    : (t.alerta && t.n > 0 ? 'bg-rose-600 text-white' : 'bg-stone-200 text-slate-600')">{{ t.n }}</span>
          </button>
        </li>
      </ul>
    </nav>
  `,
})
export class TabsComponent {
  @Input() items: TabItem[] = [];
  @Input() activo = '';
  @Input() variante: 'linea' | 'panel' = 'linea';
  @Output() cambio = new EventEmitter<string>();
}
