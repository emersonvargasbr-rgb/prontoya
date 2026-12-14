import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, OnDestroy, PLATFORM_ID, computed, inject, input, signal } from '@angular/core';

const PLAZO_NORMAL_MS = 7 * 24 * 60 * 60 * 1000;
const PLAZO_VIP_MS = 24 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
const HORA_MS = 60 * 60 * 1000;
const MINUTO_MS = 60 * 1000;

@Component({
  selector: 'app-anuncio-cuenta-regresiva',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="mt-2 rounded-lg bg-slate-50 px-2 py-1.5 sm:max-w-xs">
      <div class="flex items-center justify-between gap-2 text-[10px] leading-tight">
        <span class="flex min-w-0 items-center gap-1.5 font-semibold text-slate-500">
          <svg
            aria-hidden="true"
            class="h-3.5 w-3.5 shrink-0 text-emerald-700"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            stroke-width="1.8"
          >
            <circle cx="12" cy="12" r="9" />
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 7v5l3 2" />
          </svg>
          <span class="truncate">Eliminación automática</span>
        </span>
        <span class="shrink-0 font-bold text-slate-700">{{ tiempoRestante() }}</span>
      </div>
      <div
        class="mt-1 h-1 overflow-hidden rounded-full bg-slate-200"
        role="progressbar"
        aria-label="Tiempo restante para la eliminación automática"
        [attr.aria-valuemin]="0"
        [attr.aria-valuemax]="100"
        [attr.aria-valuenow]="porcentajeRestante()"
      >
        <div
          class="h-full rounded-full transition-[width] duration-500"
          [ngClass]="claseBarra()"
          [style.width.%]="porcentajeRestante()"
        ></div>
      </div>
    </div>
  `,
})
export class AnuncioCuentaRegresivaComponent implements OnDestroy {
  readonly createdAt = input.required<string>();
  readonly destacadoEn = input<string | null>(null);
  readonly esVip = input(false);
  private readonly ahora = signal(Date.now());
  private readonly plazo = computed(() => {
    const destacado = this.esVip();
    return destacado ? PLAZO_VIP_MS : PLAZO_NORMAL_MS;
  });
  private readonly inicio = computed(() => {
    if (this.esVip()) {
      const vip = new Date(this.destacadoEn() ?? '').getTime();
      if (Number.isFinite(vip)) return vip;
    }
    const creado = new Date(this.createdAt()).getTime();
    return Number.isFinite(creado) ? creado : null;
  });
  private readonly finPlazo = computed(() => {
    const inicio = this.inicio();
    return inicio === null ? null : inicio + this.plazo();
  });
  private readonly restante = computed(() => {
    const fin = this.finPlazo();
    return fin === null ? null : Math.max(0, fin - this.ahora());
  });

  readonly tiempoRestante = computed(() => {
    const restante = this.restante();
    if (restante === null) return 'Sin fecha';
    if (restante === 0) return 'Pendiente';

    const dias = Math.floor(restante / DIA_MS);
    const horas = Math.floor((restante % DIA_MS) / HORA_MS);
    const minutos = Math.ceil((restante % HORA_MS) / MINUTO_MS);
    if (dias > 0) return `${dias} d ${horas} h`;
    if (horas > 0) return `${horas} h ${minutos} min`;
    return `${Math.max(1, minutos)} min`;
  });

  readonly porcentajeRestante = computed(() => {
    const restante = this.restante();
    return restante === null
      ? 0
      : Math.min(100, Math.round((restante / this.plazo()) * 100));
  });

  readonly claseBarra = computed(() => {
    const restante = this.restante();
    if (restante === null || restante <= DIA_MS) return 'bg-rose-500';
    if (restante <= 3 * DIA_MS) return 'bg-amber-500';
    return 'bg-emerald-600';
  });

  private readonly intervalo = isPlatformBrowser(inject(PLATFORM_ID))
    ? setInterval(() => this.ahora.set(Date.now()), MINUTO_MS)
    : null;

  ngOnDestroy(): void {
    if (this.intervalo !== null) clearInterval(this.intervalo);
  }
}
