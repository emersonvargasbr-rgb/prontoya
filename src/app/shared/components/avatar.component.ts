import { Component, Input, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ICONOS_DINAMICOS, ICONOS_DISPONIBLES, IconComponent } from './icon.component';
import { FuenteAvatar, normalizarAvatar, resolverImagenAvatar } from '../../core/utils/avatar';
import { CatalogoService } from '../../core/services/catalogo.service';

export const AVATAR_PALETAS = [
  { id: 'teal',   nombre: 'Verde',    clase: 'bg-teal-100 text-teal-800' },
  { id: 'amber',  nombre: 'Ámbar',    clase: 'bg-amber-100 text-amber-800' },
  { id: 'sky',    nombre: 'Celeste',  clase: 'bg-sky-100 text-sky-800' },
  { id: 'rose',   nombre: 'Rosa',     clase: 'bg-rose-100 text-rose-800' },
  { id: 'violet', nombre: 'Violeta',  clase: 'bg-violet-100 text-violet-800' },
  { id: 'lime',   nombre: 'Lima',     clase: 'bg-lime-100 text-lime-800' },
];

const TAMANOS = {
  sm: { caja: 'w-8 h-8 text-xs',    icono: 'w-4 h-4' },
  md: { caja: 'w-10 h-10 text-sm',  icono: 'w-5 h-5' },
  lg: { caja: 'w-16 h-16 text-xl',  icono: 'w-8 h-8' },
  xl: { caja: 'w-20 h-20 text-2xl', icono: 'w-10 h-10' },
};

@Component({
  selector: 'app-avatar',
  standalone: true,
  imports: [CommonModule, IconComponent],
  template: `
    <span class="relative inline-flex shrink-0">
      <span [ngClass]="[tam.caja, paletaFondo, aro]"
            [style.backgroundColor]="colorHex || null"
            [style.color]="colorHex ? '#ffffff' : null"
            class="inline-flex items-center justify-center overflow-hidden rounded-full font-semibold select-none relative">

        <!-- Si es imagen por URL o archivo SVG externo -->
        <img *ngIf="esImagen; else renderIconoOIniciales"
             [src]="rutaImagen"
             alt=""
             (error)="imagenFallida = true"
             class="h-full w-full object-cover">

        <!-- Si usa el diccionario de iconos SVG o fallback a iniciales -->
        <ng-template #renderIconoOIniciales>
          <app-icon *ngIf="iconoValido; else renderIniciales"
                    [nombre]="iconoEfectivo!"
                    [clase]="claseSvgInterior" />
          <ng-template #renderIniciales>
            <span class="font-bold tracking-tight uppercase">{{ iniciales }}</span>
          </ng-template>
        </ng-template>

      </span>

      <!-- Insignia de Verificado (puede desactivarse con insignia="ninguna" cuando la vista usa un slot propio) -->
      <span *ngIf="mostrarVerificado" class="absolute -bottom-0.5 -right-0.5 rounded-full bg-white p-px text-teal-600 shadow-sm">
        <app-icon nombre="verified" clase="w-4 h-4" />
      </span>
    </span>
  `,
})
export class AvatarComponent implements OnInit {
  private catalogo = inject(CatalogoService, { optional: true });

  @Input() perfil?: FuenteAvatar | null;
  @Input() nombre: string | null | undefined = '';
  @Input() tamano: keyof typeof TAMANOS = 'md';
  @Input() verificado = false;
  @Input() icono?: string | null;
  @Input() svgId?: string | null;     // Compatibilidad con `avatar_svg_id`
  @Input() color?: string | null;     // Puede ser ID de paleta o un HEX plano
  @Input() imagen?: string | null;    // URL directa de imagen
  @Input() anillo?: string | null;    // Clase ring-* del nivel
  @Input() marco?: string | null;     // 'gold' para marco dorado animado de planes élite
  @Input() insignia: 'auto' | 'ninguna' = 'auto';
  @Input() plan?: string | null;
  @Input() planVigenteHasta?: string | null;
  @Input() seguidores?: number | null;

  imagenFallida = false;
  private ultimaRutaImagen: string | null = null;

  ngOnInit(): void {
    void this.catalogo?.cargar();
  }

  private get normalizado() {
    const base = normalizarAvatar({
      ...(this.perfil ?? {}),
      nombre_completo: this.nombre || this.perfil?.nombre_completo,
      avatar_icono: this.icono ?? this.perfil?.avatar_icono,
      avatar_svg_id: this.svgId ?? this.perfil?.avatar_svg_id,
      avatar_color: this.color ?? this.perfil?.avatar_color,
      avatar_marco: this.marco ?? this.perfil?.avatar_marco,
      avatar_url: this.imagen ?? this.perfil?.avatar_url,
      verificado: this.verificado || this.perfil?.verificado,
    });

    const pObj = (this.perfil ?? {}) as any;
    const tieneMetaPlan = this.plan !== undefined || (this.perfil != null && 'plan' in pObj);
    if (!tieneMetaPlan || !this.catalogo) return base;

    const rango = this.catalogo.rangoDePerfil({
      plan: this.plan ?? pObj.plan,
      plan_vigente_hasta: this.planVigenteHasta ?? pObj.plan_vigente_hasta,
    });
    const seg = Number(this.seguidores ?? pObj.seguidores_count ?? 0);

    const iconoRaw = base.icono || base.svgId;
    const iconoOk = iconoRaw ? this.catalogo.esCosmeticoPermitido('icono', iconoRaw, rango, seg) : true;
    const marcoOk = base.marco ? this.catalogo.esCosmeticoPermitido('marco', base.marco, rango, seg) : true;

    return {
      ...base,
      icono: iconoOk ? base.icono : null,
      svgId: iconoOk ? base.svgId : null,
      marco: marcoOk ? base.marco : null,
    };
  }

  get tam() { return TAMANOS[this.tamano] || TAMANOS.md; }

  get iconoEfectivo(): string | null {
    return this.normalizado.icono || this.normalizado.svgId || null;
  }

  get colorEfectivo(): string | null {
    return this.normalizado.color;
  }

  get marcoEfectivo(): string | null {
    return this.normalizado.marco;
  }

  get nombreEfectivo(): string {
    return this.normalizado.nombre;
  }

  get mostrarVerificado(): boolean {
    return this.insignia !== 'ninguna' && this.normalizado.verificado;
  }

  /** Los avatares ilustrados (100x100) ocupan el 82% del círculo; los íconos de línea (24x24) el 60% */
  get claseSvgInterior(): string {
    const esIlustracion = !!this.iconoEfectivo && (this.iconoEfectivo.startsWith('avatar-') || this.iconoEfectivo in ICONOS_DINAMICOS());
    return esIlustracion
      ? 'absolute inset-0 m-auto w-[82%] h-[82%]'
      : 'absolute inset-0 m-auto w-3/5 h-3/5';
  }

  get rutaImagen(): string {
    const ruta = resolverImagenAvatar(this.imagen) ?? this.normalizado.imagenUrl ?? '';
    if (ruta !== this.ultimaRutaImagen) {
      this.ultimaRutaImagen = ruta;
      this.imagenFallida = false;
    }
    return ruta;
  }

  get esImagen(): boolean {
    return !!this.rutaImagen && !this.imagenFallida;
  }

  get iconoValido(): boolean {
    const id = this.iconoEfectivo;
    return !!id && !resolverImagenAvatar(id) && (id in ICONOS_DISPONIBLES || id in ICONOS_DINAMICOS());
  }

  get iniciales(): string {
    const partes = this.nombreEfectivo.trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return 'CP';
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0][0] + partes[1][0]).toUpperCase();
  }

  get colorHex(): string | null {
    const c = this.colorEfectivo;
    if (c && c.startsWith('#')) return c;
    return null;
  }

  get paletaFondo(): string {
    if (this.colorHex) return '';
    const elegida = AVATAR_PALETAS.find(p => p.id === this.colorEfectivo);
    if (elegida) return elegida.clase;

    let h = 0;
    for (const c of this.nombreEfectivo) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return AVATAR_PALETAS[h % AVATAR_PALETAS.length].clase;
  }

  get aro(): string {
    if (this.marcoEfectivo === 'gold') return 'marco-gold';
    return this.anillo ? 'ring-2 ring-offset-2 ' + this.anillo : '';
  }
}
