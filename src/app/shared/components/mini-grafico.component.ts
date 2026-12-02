import { Component, Input, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PuntoSerie } from '../../core/utils/series';

/**
 * Gráfico de barras ligero (SVG, sin librerías). La barra más alta se resalta y muestra su valor.
 *   <app-mini-grafico [datos]="serie()" formato="moneda" />
 */
@Component({
  selector: 'app-mini-grafico',
  standalone: true,
  imports: [CommonModule],
  template: `
    <svg *ngIf="barras().length" [attr.viewBox]="'0 0 ' + W + ' ' + H" class="h-40 w-full" role="img" [attr.aria-label]="resumen()">
      <title>{{ resumen() }}</title>

      <!-- líneas guía -->
      <line *ngFor="let y of guias" x1="0" [attr.x2]="W" [attr.y1]="y" [attr.y2]="y" class="stroke-stone-200" stroke-dasharray="3 4" />

      <g *ngFor="let b of barras()">
        <rect [attr.x]="b.x" [attr.y]="b.y" [attr.width]="b.w" [attr.height]="b.h" rx="6"
              [attr.class]="b.max ? 'fill-teal-600' : 'fill-teal-200'" />
        <text [attr.x]="b.x + b.w / 2" [attr.y]="H - 4" text-anchor="middle" font-size="10"
              [attr.class]="b.max ? 'fill-teal-800 font-semibold' : 'fill-slate-400'">{{ b.etq }}</text>
      </g>

      <!-- burbuja con el valor máximo -->
      <g *ngIf="burbuja() as m">
        <rect [attr.x]="m.x - 30" [attr.y]="m.y - 24" width="60" height="20" rx="10" class="fill-white stroke-teal-200" />
        <text [attr.x]="m.x" [attr.y]="m.y - 10" text-anchor="middle" font-size="10" class="fill-teal-800 font-semibold">{{ m.texto }}</text>
      </g>
    </svg>

    <p *ngIf="!barras().length" class="py-8 text-center text-xs text-slate-400">Todavía no hay datos para mostrar.</p>
  `,
})
export class MiniGraficoComponent {
  readonly W = 300;
  readonly H = 140;
  private readonly TOP = 30;
  private readonly BOTTOM = 20;
  readonly guias = [50, 80, 110];

  private datosSig = signal<PuntoSerie[]>([]);
  private formatoSig = signal<'moneda' | 'numero'>('numero');
  @Input() set datos(v: PuntoSerie[] | null | undefined) { this.datosSig.set(v ?? []); }
  @Input() set formato(v: 'moneda' | 'numero') { this.formatoSig.set(v); }

  private compacto(n: number): string {
    const t = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
    return this.formatoSig() === 'moneda' ? 'R$ ' + t : t;
  }

  barras = computed(() => {
    const d = this.datosSig();
    if (!d.length) return [];
    const max = Math.max(...d.map(p => p.valor), 0);
    const alto = this.H - this.TOP - this.BOTTOM;
    const paso = this.W / d.length;
    const ancho = paso * 0.56;
    return d.map((p, i) => {
      const h = max > 0 ? Math.max(4, (p.valor / max) * alto) : 4;
      return {
        etq: p.etq, valor: p.valor,
        x: i * paso + (paso - ancho) / 2,
        y: this.H - this.BOTTOM - h,
        w: ancho, h,
        max: max > 0 && p.valor === max,
      };
    });
  });

  burbuja = computed(() => {
    const m = this.barras().find(b => b.max);
    if (!m) return null;
    const x = Math.min(this.W - 32, Math.max(32, m.x + m.w / 2));
    return { x, y: m.y, texto: this.compacto(m.valor) };
  });

  resumen = computed(() => 'Gráfico de barras por mes. ' + this.datosSig().map(p => `${p.etq}: ${this.compacto(p.valor)}`).join(', '));
}
