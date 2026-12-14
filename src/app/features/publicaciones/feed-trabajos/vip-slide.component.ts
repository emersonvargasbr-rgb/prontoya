import { ChangeDetectionStrategy, Component, Input, signal } from '@angular/core';
import { NgIf } from '@angular/common';

/** Caché en memoria: cada URL se analiza una sola vez (revisitas y recargas del feed = 0 trabajo). */
const CACHE_COLORES = new Map<string, string>();
const COLOR_NEUTRO = 'hsl(215 25% 20%)';
const COLOR_PROMO = 'hsl(160 70% 22%)';

const enIdle = (fn: () => void) =>
  typeof (window as any).requestIdleCallback === 'function'
    ? (window as any).requestIdleCallback(fn, { timeout: 500 })
    : setTimeout(fn, 0);

/**
 * Slide VIP: texto a la izquierda sobre un color "camaleón" sacado de la imagen,
 * imagen a la derecha con fundido, degradé negro para contraste y progreso mientras carga.
 */
@Component({
  selector: 'app-vip-slide',
  standalone: true,
  imports: [NgIf],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative h-full w-full overflow-hidden text-white transition-colors duration-500"
         [style.background-color]="color()">

      <div *ngIf="url && !fallo()" class="absolute inset-y-0 right-0 w-[55%]"
           style="-webkit-mask-image:linear-gradient(to right,transparent 0%,#000 40%);mask-image:linear-gradient(to right,transparent 0%,#000 40%)">
        <img [src]="url" alt="" crossorigin="anonymous" decoding="async"
             [attr.loading]="prioridad ? 'eager' : 'lazy'"
             [attr.fetchpriority]="prioridad ? 'high' : 'auto'"
             (load)="alCargar($event)" (error)="fallo.set(true)"
             class="h-full w-full object-cover transition-opacity duration-300"
             [class.opacity-0]="!cargada()" [class.opacity-100]="cargada()">
      </div>

      <div *ngIf="url && !cargada() && !fallo()"
           class="absolute inset-y-0 right-0 flex w-[55%] items-center justify-center overflow-hidden"
           role="status" aria-label="Cargando imagen">
        <div class="absolute inset-0 animate-pulse bg-white/10"></div>
        <svg class="relative h-6 w-6 animate-spin text-white/80" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity=".25" stroke-width="3"/>
          <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
        </svg>
        <div class="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-white/10">
          <div class="vip-barra h-full w-1/3 bg-white/70"></div>
        </div>
      </div>

      <div class="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/70 via-black/35 to-transparent"></div>
      <div class="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/40 to-transparent"></div>

      <div class="relative z-10 flex h-full w-[62%] flex-col justify-center gap-1 px-3.5 py-3">
        <p class="flex items-center gap-1.5 text-[10px] font-medium text-white/85">
          <span class="shrink-0 rounded-full bg-yellow-300 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-emerald-950">VIP</span>
          <span class="truncate">{{ subtitulo }}</span>
        </p>
        <h2 class="line-clamp-2 text-base font-extrabold leading-tight drop-shadow sm:text-lg">{{ titulo }}</h2>
        <span class="mt-1 inline-flex w-fit items-center rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-slate-900 shadow-sm sm:text-xs">
          {{ boton }}
        </span>
      </div>

      <ng-content />
    </div>
  `,
  styles: [`
    :host { display: block; height: 100%; }
    @keyframes vip-barra { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }
    .vip-barra { animation: vip-barra 1.2s ease-in-out infinite; }
  `],
})
export class VipSlideComponent {
  @Input() titulo = '';
  @Input() subtitulo = '';
  @Input() boton = 'Ver oferta';
  @Input() prioridad = false;

  url: string | null = null;
  readonly cargada = signal(false);
  readonly fallo = signal(false);
  readonly color = signal(COLOR_PROMO);

  @Input() set imagenUrl(valor: string | null | undefined) {
    this.url = valor || null;
    this.cargada.set(false);
    this.fallo.set(false);
    // Si ya conocemos el color de esta imagen, se pinta al instante (sin parpadeo).
    this.color.set(this.url ? (CACHE_COLORES.get(this.url) ?? COLOR_NEUTRO) : COLOR_PROMO);
  }

  alCargar(ev: Event): void {
    this.cargada.set(true);
    const url = this.url;
    if (!url || CACHE_COLORES.has(url)) return;
    const img = ev.target as HTMLImageElement;
    // Fuera del camino crítico: la imagen ya se ve, el color se calcula cuando el navegador está libre.
    enIdle(() => {
      try {
        const c = this.colorDominante(img);
        CACHE_COLORES.set(url, c);
        if (this.url === url) this.color.set(c);
      } catch {
        CACHE_COLORES.set(url, COLOR_NEUTRO); // sin CORS: no se reintenta
      }
    });
  }

  private colorDominante(img: HTMLImageElement): string {
    const n = 16;
    const canvas = document.createElement('canvas');
    canvas.width = n;
    canvas.height = n;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, n, n);
    const d = ctx.getImageData(0, 0, n, n).data;

    let r = 0, g = 0, b = 0, peso = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const max = Math.max(d[i], d[i + 1], d[i + 2]), min = Math.min(d[i], d[i + 1], d[i + 2]);
      const luz = (max + min) / 510;
      if (luz > 0.92 || luz < 0.08) continue;
      const w = 0.2 + (max === 0 ? 0 : (max - min) / max);
      r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; peso += w;
    }
    if (!peso) return COLOR_NEUTRO;

    const [h, s] = this.rgbAHsl(r / peso, g / peso, b / peso);
    return `hsl(${Math.round(h)} ${Math.round(Math.min(Math.max(s, 0.35), 0.75) * 100)}% 26%)`;
  }

  private rgbAHsl(r: number, g: number, b: number): [number, number, number] {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2, d = max - min;
    if (d === 0) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
    return [h, s, l];
  }
}
