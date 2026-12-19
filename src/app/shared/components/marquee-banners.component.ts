import { CommonModule, isPlatformBrowser } from '@angular/common';
import {
  Component, EventEmitter, OnDestroy, Output, PLATFORM_ID, computed, effect, inject, input, signal,
} from '@angular/core';
import { BannerPatrocinado, BannersService } from '../../core/services/banners.service';
import { IconComponent } from './icon.component';

/**
 * Carrusel tipo letrero (marquee) horizontal continuo hacia la derecha en CSS puro:
 * - Usa transform: translate3d(...) + will-change: transform (cero JS por frame).
 * - Duplica el track para un bucle sin saltos visuales.
 * - Pausa en hover, touch/drag y focus-within; respeta prefers-reduced-motion.
 */
@Component({
  selector: 'app-marquee-banners',
  standalone: true,
  imports: [CommonModule, IconComponent],
  styles: [`
    .marquee-viewport {
      overflow: hidden;
      width: 100%;
    }
    .marquee-track {
      display: flex;
      width: max-content;
      will-change: transform;
      animation: marquee-derecha var(--marquee-dur, 26s) linear infinite;
    }
    .marquee-viewport:hover .marquee-track,
    .marquee-viewport:focus-within .marquee-track,
    .marquee-track.pausado {
      animation-play-state: paused;
    }
    @keyframes marquee-derecha {
      0% {
        transform: translate3d(-50%, 0, 0);
      }
      100% {
        transform: translate3d(0%, 0, 0);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .marquee-viewport {
        overflow-x: auto;
        scrollbar-width: none;
      }
      .marquee-viewport::-webkit-scrollbar {
        display: none;
      }
      .marquee-track {
        animation: none !important;
        transform: none !important;
        will-change: auto;
      }
      .marquee-copia {
        display: none;
      }
    }
  `],
  template: `
    <section
      *ngIf="banners().length > 0"
      aria-label="Anuncios patrocinados"
      class="relative overflow-hidden rounded-3xl border border-amber-200/80 bg-gradient-to-r from-amber-50/90 via-white to-emerald-50/70 py-2.5 shadow-sm"
    >
      <div class="mb-2 flex items-center justify-between gap-2 px-3.5">
        <div class="flex min-w-0 items-center gap-1.5">
          <span class="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-900">
            Patrocinado
          </span>
          <span class="truncate text-[11px] font-medium text-slate-500">Proveedores y aliados textiles</span>
        </div>
        <button
          *ngIf="ctaSecundarioTexto()"
          type="button"
          (click)="ctaSecundario.emit()"
          class="shrink-0 text-[11px] font-bold text-emerald-700 hover:underline"
        >
          {{ ctaSecundarioTexto() }}
        </button>
      </div>

      <div
        class="marquee-viewport px-2"
        (touchstart)="pausarPorToque()"
        (pointerdown)="pausarPorToque()"
      >
        <div
          class="marquee-track"
          [class.pausado]="pausadoToque()"
          [style.--marquee-dur]="duracionCss()"
        >
          <!-- Pista A -->
          <div class="flex shrink-0 items-stretch gap-2.5 pr-2.5">
            <a
              *ngFor="let b of pistaBase(); let idx = index; trackBy: trackBanner"
              [href]="b.destino_url"
              target="_blank"
              rel="noopener noreferrer"
              (click)="alAbrirBanner(b)"
              class="group flex w-56 shrink-0 items-center gap-2.5 rounded-2xl border border-stone-200/90 bg-white p-2 shadow-xs transition hover:border-emerald-400 hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 sm:w-64"
            >
              <img
                [src]="b.imagen_url"
                [alt]="b.titulo"
                [attr.loading]="idx < 2 ? 'eager' : 'lazy'"
                decoding="async"
                class="h-12 w-16 shrink-0 rounded-xl bg-stone-100 object-cover sm:h-14 sm:w-20"
              />
              <span class="min-w-0 flex-1">
                <span class="line-clamp-2 block text-xs font-bold leading-snug text-slate-900 group-hover:text-emerald-800">
                  {{ b.titulo }}
                </span>
                <span class="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                  <span>Ver sitio</span>
                  <app-icon nombre="arrow-left" clase="h-2.5 w-2.5 rotate-180" />
                </span>
              </span>
            </a>
          </div>

          <!-- Pista B duplicada para bucle continuo sin saltos -->
          <div class="marquee-copia flex shrink-0 items-stretch gap-2.5 pr-2.5" aria-hidden="true">
            <a
              *ngFor="let b of pistaBase(); trackBy: trackBanner"
              [href]="b.destino_url"
              target="_blank"
              rel="noopener noreferrer"
              tabindex="-1"
              (click)="alAbrirBanner(b)"
              class="group flex w-56 shrink-0 items-center gap-2.5 rounded-2xl border border-stone-200/90 bg-white p-2 shadow-xs transition hover:border-emerald-400 hover:shadow-sm sm:w-64"
            >
              <img
                [src]="b.imagen_url"
                alt=""
                loading="lazy"
                decoding="async"
                class="h-12 w-16 shrink-0 rounded-xl bg-stone-100 object-cover sm:h-14 sm:w-20"
              />
              <span class="min-w-0 flex-1">
                <span class="line-clamp-2 block text-xs font-bold leading-snug text-slate-900 group-hover:text-emerald-800">
                  {{ b.titulo }}
                </span>
                <span class="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                  <span>Ver sitio</span>
                  <app-icon nombre="arrow-left" clase="h-2.5 w-2.5 rotate-180" />
                </span>
              </span>
            </a>
          </div>
        </div>
      </div>
    </section>
  `,
})
export class MarqueeBannersComponent implements OnDestroy {
  readonly banners = input<BannerPatrocinado[]>([]);
  readonly ctaSecundarioTexto = input<string>('');
  @Output() ctaSecundario = new EventEmitter<void>();

  private readonly bannersService = inject(BannersService);
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  pausadoToque = signal(false);
  private reanudarTimer: ReturnType<typeof setTimeout> | null = null;

  /** Repite la base cuando hay pocos ítems para que cada mitad cubra bien pantallas anchas. */
  pistaBase = computed<BannerPatrocinado[]>(() => {
    const lista = this.banners();
    if (!lista.length) return [];
    const salida: BannerPatrocinado[] = [];
    const repeticiones = lista.length >= 4 ? 1 : Math.ceil(4 / lista.length);
    for (let r = 0; r < repeticiones; r++) {
      salida.push(...lista);
    }
    return salida;
  });

  duracionCss = computed(() => {
    const items = Math.max(4, this.pistaBase().length);
    return `${items * 6}s`;
  });

  constructor() {
    effect(() => {
      const lista = this.banners();
      if (this.esNavegador && lista.length > 0) {
        this.bannersService.registrarImpresiones(lista.map(b => b.id));
      }
    });
  }

  trackBanner = (index: number, item: BannerPatrocinado) => `${index}-${item.id}`;

  alAbrirBanner(b: BannerPatrocinado): void {
    this.bannersService.registrarClic(b.id);
  }

  pausarPorToque(): void {
    this.pausadoToque.set(true);
    if (this.reanudarTimer) clearTimeout(this.reanudarTimer);
    this.reanudarTimer = setTimeout(() => this.pausadoToque.set(false), 3500);
  }

  ngOnDestroy(): void {
    if (this.reanudarTimer) clearTimeout(this.reanudarTimer);
  }
}
