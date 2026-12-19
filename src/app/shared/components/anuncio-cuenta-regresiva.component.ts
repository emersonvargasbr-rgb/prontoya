import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, OnDestroy, PLATFORM_ID, computed, inject, input, signal } from '@angular/core';

const PLAZO_NORMAL_MS = 7 * 24 * 60 * 60 * 1000;
const PLAZO_VIP_MS = 24 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
const HORA_MS = 60 * 60 * 1000;
const MINUTO_MS = 60 * 1000;
const TICK_MS = 30 * 1000;

@Component({
  selector: 'app-anuncio-cuenta-regresiva',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="mt-2 rounded-xl px-2.5 py-2 sm:max-w-sm"
      [ngClass]="protegido()
        ? 'border border-sky-200 bg-sky-50/70'
        : expirado()
          ? 'border border-rose-200 bg-rose-50/80'
          : 'border border-slate-200/80 bg-slate-50/90'"
    >
      <div class="flex items-center justify-between gap-2 text-[11px] leading-tight">
        <span
          class="flex min-w-0 items-center gap-1.5 font-semibold"
          [ngClass]="protegido()
            ? 'text-sky-900'
            : expirado()
              ? 'text-rose-700'
              : 'text-slate-700'"
        >
          <svg
            aria-hidden="true"
            class="h-3.5 w-3.5 shrink-0"
            [ngClass]="protegido()
              ? 'text-sky-600'
              : expirado()
                ? 'text-rose-600'
                : 'text-emerald-700'"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            stroke-width="1.8"
          >
            <circle *ngIf="!protegido()" cx="12" cy="12" r="9" />
            <path *ngIf="!protegido()" stroke-linecap="round" stroke-linejoin="round" d="M12 7v5l3 2" />
            <path *ngIf="protegido()" stroke-linecap="round" stroke-linejoin="round" d="M12 3l7 4v5c0 5-3.5 9.74-7 11-3.5-1.26-7-6-7-11V7l7-4z" />
          </svg>
          <span class="truncate">{{ etiquetaEstado() }}</span>
        </span>

        <span
          class="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold"
          [ngClass]="protegido()
            ? 'bg-white text-sky-800'
            : expirado()
              ? 'bg-rose-100 text-rose-800'
              : 'bg-white text-slate-600'"
        >
          {{ badgeDerecho() }}
        </span>
      </div>

      <div
        *ngIf="!protegido()"
        class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200/80"
        role="progressbar"
        aria-label="Tiempo restante de vigencia del anuncio"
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
  readonly protegido = input(false);

  private readonly ahora = signal(Date.now());
  private readonly plazo = computed(() => (this.esVip() ? PLAZO_VIP_MS : PLAZO_NORMAL_MS));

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

  readonly expirado = computed(() => this.restante() === 0);

  readonly tiempoFormateado = computed(() => {
    const restante = this.restante();
    if (restante === null || restante <= 0) return '';

    const dias = Math.floor(restante / DIA_MS);
    const horas = Math.floor((restante % DIA_MS) / HORA_MS);
    const minutos = Math.floor((restante % HORA_MS) / MINUTO_MS);
    if (dias > 0) return `${dias} d ${horas} h`;
    if (horas > 0) return `${horas} h ${minutos} m`;
    return `${Math.max(1, minutos)} m`;
  });

  readonly etiquetaEstado = computed(() => {
    if (this.protegido()) {
      return 'Protegido contra eliminación automática';
    }
    const restante = this.restante();
    if (restante === null) return 'Sin fecha de vigencia';
    if (restante === 0) return 'Expirado · pendiente de limpieza';
    return `Expira en ${this.tiempoFormateado()}`;
  });

  readonly badgeDerecho = computed(() => {
    if (this.protegido()) {
      const t = this.tiempoFormateado();
      if (this.esVip() && t) return `VIP · ${t}`;
      return 'En producción';
    }
    if (this.expirado()) return '0%';
    return `${this.porcentajeRestante()}% · ${this.esVip() ? '24 h' : '7 d'}`;
  });

  readonly porcentajeRestante = computed(() => {
    const restante = this.restante();
    if (restante === null || restante <= 0) return 0;
    return Math.min(100, Math.max(2, Math.round((restante / this.plazo()) * 100)));
  });

  readonly claseBarra = computed(() => {
    const pct = this.porcentajeRestante();
    const restante = this.restante();
    if (restante === null || restante === 0 || pct <= 20) return 'bg-rose-500';
    if (pct <= 50) return 'bg-amber-500';
    return 'bg-emerald-600';
  });

  private readonly intervalo = isPlatformBrowser(inject(PLATFORM_ID))
    ? setInterval(() => this.ahora.set(Date.now()), TICK_MS)
    : null;

  ngOnDestroy(): void {
    if (this.intervalo !== null) clearInterval(this.intervalo);
  }
}
