import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BannerPatrocinado, BannersService } from '../../../core/services/banners.service';
import { UI, mensajeAmigable } from '../../../core/utils/helpers';
import { IconComponent } from '../../../shared/components/icon.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';

interface FormBanner {
  id: string | null;
  titulo: string;
  destino_url: string;
  imagen_url: string;
  imagen_ruta: string | null;
  inicia_en_local: string;
  vence_en_local: string;
  orden: number;
  activo: boolean;
}

const HTTPS_RE = /^https:\/\/[^\s/$.?#].[^\s]*$/i;

function aLocalDatetime(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

@Component({
  selector: 'app-admin-banners',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent, ToastComponent],
  template: `
    <app-toast [aviso]="aviso()" />

    <div class="space-y-4">
      <header class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 class="text-lg font-bold">Anuncios patrocinados (Marquee)</h2>
          <p class="text-sm text-slate-500">Banners horizontales mostrados en el feed cada 6 tarjetas cuando están activos y vigentes.</p>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" (click)="cargar()" [ngClass]="ui.btnSecundario">Actualizar</button>
          <button type="button" (click)="abrirNuevo()" [ngClass]="ui.btnPrimario">
            <app-icon nombre="plus" clase="w-4 h-4" /> Nuevo anuncio
          </button>
        </div>
      </header>

      <!-- Resumen rápido -->
      <dl class="grid grid-cols-3 gap-3">
        <div [ngClass]="ui.card" class="p-3 text-center">
          <dt class="text-[11px] text-slate-500">En vivo ahora</dt>
          <dd class="text-xl font-bold text-teal-800">{{ totalVigentes() }}</dd>
        </div>
        <div [ngClass]="ui.card" class="p-3 text-center">
          <dt class="text-[11px] text-slate-500">Impresiones</dt>
          <dd class="text-xl font-bold">{{ totalImpresiones() | number }}</dd>
        </div>
        <div [ngClass]="ui.card" class="p-3 text-center">
          <dt class="text-[11px] text-slate-500">Clics</dt>
          <dd class="text-xl font-bold text-emerald-700">{{ totalClics() | number }}</dd>
        </div>
      </dl>

      <!-- Formulario Crear / Editar -->
      <section *ngIf="form() as f" [ngClass]="ui.card" class="space-y-4 border-teal-200 p-4 sm:p-5">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-bold text-slate-900">{{ f.id ? 'Editar anuncio patrocinado' : 'Nuevo anuncio patrocinado' }}</h3>
          <button type="button" (click)="cerrarForm()" class="rounded-lg p-1.5 text-slate-500 hover:bg-stone-100" aria-label="Cerrar formulario">
            <app-icon nombre="x" clase="w-4 h-4" />
          </button>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <label [ngClass]="ui.etiqueta">
            Título corto (2–80 caracteres)
            <input type="text" [(ngModel)]="f.titulo" maxlength="80" placeholder="Ej: Máquinas Brás · 20% OFF" [ngClass]="ui.input" />
          </label>

          <label [ngClass]="ui.etiqueta">
            Enlace externo (https://)
            <input type="url" [(ngModel)]="f.destino_url" placeholder="https://ejemplo.com" [ngClass]="ui.input" />
          </label>

          <div class="space-y-1.5 sm:col-span-2">
            <span class="block text-xs font-semibold text-slate-600">Imagen del banner (JPG, PNG o WebP · se comprime automáticamente)</span>
            <div class="flex flex-wrap items-center gap-3">
              <div class="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-stone-200 bg-stone-100">
                <img *ngIf="previewUrl()" [src]="previewUrl()" alt="Vista previa" class="h-full w-full object-cover" />
                <app-icon *ngIf="!previewUrl()" nombre="layers" clase="w-6 h-6 text-stone-400" />
              </div>

              <label class="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50">
                <app-icon nombre="upload" clase="w-4 h-4 text-teal-700" />
                <span>{{ subiendo() ? 'Subiendo...' : (f.imagen_url ? 'Cambiar imagen' : 'Subir imagen') }}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" (change)="alSeleccionarImagen($event)" />
              </label>
              <span *ngIf="f.imagen_url" class="text-[11px] font-medium text-emerald-700">Imagen lista</span>
            </div>
          </div>

          <label [ngClass]="ui.etiqueta">
            Inicia el
            <input type="datetime-local" [(ngModel)]="f.inicia_en_local" [ngClass]="ui.input" />
          </label>

          <div class="space-y-1">
            <label [ngClass]="ui.etiqueta">
              Vence el
              <input type="datetime-local" [(ngModel)]="f.vence_en_local" [ngClass]="ui.input" />
            </label>
            <div class="flex flex-wrap gap-1.5 pt-0.5">
              <button type="button" (click)="aplicarDuracionHoras(24)" class="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-stone-200">+24 h</button>
              <button type="button" (click)="aplicarDuracionHoras(24 * 7)" class="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-stone-200">+7 días</button>
              <button type="button" (click)="aplicarDuracionHoras(24 * 30)" class="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-stone-200">+30 días</button>
            </div>
          </div>

          <label [ngClass]="ui.etiqueta">
            Orden (menor aparece primero)
            <input type="number" min="0" [(ngModel)]="f.orden" [ngClass]="ui.input" />
          </label>

          <label class="flex items-center gap-2.5 self-end rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs font-semibold text-slate-700">
            <input type="checkbox" [(ngModel)]="f.activo" class="h-4 w-4 rounded text-teal-600 focus:ring-teal-500" />
            <span>Activo en el feed si está dentro de vigencia</span>
          </label>
        </div>

        <div class="flex justify-end gap-2 border-t border-stone-100 pt-3">
          <button type="button" (click)="cerrarForm()" [ngClass]="ui.btnSecundario">Cancelar</button>
          <button type="button" (click)="guardar()" [disabled]="guardando() || subiendo()" [ngClass]="ui.btnPrimario">
            {{ guardando() ? 'Guardando...' : (f.id ? 'Guardar cambios' : 'Publicar anuncio') }}
          </button>
        </div>
      </section>

      <!-- Cargando -->
      <div *ngIf="cargando()" class="space-y-3" aria-busy="true">
        <div class="h-28 animate-pulse rounded-2xl bg-stone-200/70"></div>
        <div class="h-28 animate-pulse rounded-2xl bg-stone-200/70"></div>
      </div>

      <!-- Vacío -->
      <div *ngIf="!cargando() && lista().length === 0" [ngClass]="ui.vacio">
        <app-icon nombre="megaphone" clase="mx-auto h-9 w-9 text-stone-400" />
        <p class="mt-3 text-sm font-semibold">Todavía no hay anuncios patrocinados</p>
        <p class="mt-1 text-xs text-slate-500">Mientras no haya banners vigentes, el feed mantiene intacto el banner de "Ofrece tu taller".</p>
      </div>

      <!-- Lista CRUD -->
      <div *ngIf="!cargando() && lista().length > 0" class="space-y-3">
        <article *ngFor="let b of lista(); let i = index" [ngClass]="ui.card" class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex min-w-0 flex-1 items-start gap-3">
            <img [src]="b.imagen_url" [alt]="b.titulo" class="h-16 w-24 shrink-0 rounded-xl border border-stone-200 bg-stone-100 object-cover" />
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="rounded-md bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">#{{ b.orden }}</span>
                <span class="rounded-full px-2 py-0.5 text-[10px] font-bold" [ngClass]="claseBadgeEstado(b)">{{ etiquetaEstado(b) }}</span>
                <span class="text-[11px] font-semibold text-slate-500">{{ tiempoRestante(b) }}</span>
              </div>
              <p class="mt-1 truncate text-sm font-bold text-slate-900">{{ b.titulo }}</p>
              <a [href]="b.destino_url" target="_blank" rel="noopener noreferrer" class="block truncate text-xs text-teal-700 hover:underline">
                {{ b.destino_url }}
              </a>
              <p class="mt-1 text-[11px] text-slate-500">
                <strong>{{ b.impresiones | number }}</strong> imp. · <strong>{{ b.clics | number }}</strong> clics
                <span *ngIf="b.impresiones > 0"> ({{ ((b.clics / b.impresiones) * 100) | number:'1.1-1' }}% CTR)</span>
                · {{ b.inicia_en | date:'dd/MM HH:mm' }} → {{ b.vence_en | date:'dd/MM HH:mm' }}
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-end gap-1.5 border-t border-stone-100 pt-2.5 sm:border-t-0 sm:pt-0">
            <button type="button" (click)="moverOrden(b, -1)" [disabled]="i === 0" title="Subir prioridad" aria-label="Subir prioridad"
                    class="rounded-lg border border-stone-200 px-2 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-50 disabled:opacity-35">
              ▲
            </button>
            <button type="button" (click)="moverOrden(b, 1)" [disabled]="i === lista().length - 1" title="Bajar prioridad" aria-label="Bajar prioridad"
                    class="rounded-lg border border-stone-200 px-2 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-50 disabled:opacity-35">
              ▼
            </button>
            <button type="button" (click)="alternarActivo(b)" [ngClass]="ui.btnSecundario" class="!px-2.5 !py-1.5 !text-xs">
              {{ b.activo ? 'Pausar' : 'Activar' }}
            </button>
            <button type="button" (click)="editar(b)" [ngClass]="ui.btnSecundario" class="!px-2.5 !py-1.5 !text-xs">
              Editar
            </button>
            <button type="button" (click)="eliminar(b)" [ngClass]="ui.btnPeligro" class="!px-2.5 !py-1.5 !text-xs">
              Eliminar
            </button>
          </div>
        </article>
      </div>
    </div>
  `,
})
export class AdminBannersComponent implements OnInit {
  readonly ui = UI;

  cargando = signal(true);
  subiendo = signal(false);
  guardando = signal(false);
  aviso = signal<Aviso | null>(null);
  lista = signal<BannerPatrocinado[]>([]);
  form = signal<FormBanner | null>(null);
  previewLocal = signal<string>('');
  private archivoPendiente: File | null = null;

  totalVigentes = computed(() => this.lista().filter(b => this.estaVigente(b)).length);
  totalImpresiones = computed(() => this.lista().reduce((t, b) => t + (Number(b.impresiones) || 0), 0));
  totalClics = computed(() => this.lista().reduce((t, b) => t + (Number(b.clics) || 0), 0));

  constructor(private bannersService: BannersService) {}

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  previewUrl(): string {
    return this.previewLocal() || this.form()?.imagen_url || '';
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.lista.set(await this.bannersService.listarAdmin());
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar los anuncios.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  abrirNuevo(): void {
    this.limpiarPreview();
    const ahora = new Date();
    const vence = new Date(ahora.getTime() + 7 * 24 * 60 * 60 * 1000);
    const sigOrden = this.lista().length ? Math.max(...this.lista().map(b => b.orden)) + 1 : 0;
    this.form.set({
      id: null,
      titulo: '',
      destino_url: 'https://',
      imagen_url: '',
      imagen_ruta: null,
      inicia_en_local: aLocalDatetime(ahora.toISOString()),
      vence_en_local: aLocalDatetime(vence.toISOString()),
      orden: sigOrden,
      activo: true,
    });
  }

  editar(b: BannerPatrocinado): void {
    this.limpiarPreview();
    this.form.set({
      id: b.id,
      titulo: b.titulo,
      destino_url: b.destino_url,
      imagen_url: b.imagen_url,
      imagen_ruta: b.imagen_ruta ?? null,
      inicia_en_local: aLocalDatetime(b.inicia_en),
      vence_en_local: aLocalDatetime(b.vence_en),
      orden: b.orden,
      activo: b.activo,
    });
  }

  cerrarForm(): void {
    this.limpiarPreview();
    this.form.set(null);
  }

  aplicarDuracionHoras(horas: number): void {
    const f = this.form();
    if (!f) return;
    const baseMs = f.inicia_en_local ? new Date(f.inicia_en_local).getTime() : Date.now();
    const inicio = Number.isFinite(baseMs) ? baseMs : Date.now();
    f.inicia_en_local = aLocalDatetime(new Date(inicio).toISOString());
    f.vence_en_local = aLocalDatetime(new Date(inicio + horas * 60 * 60 * 1000).toISOString());
  }

  alSeleccionarImagen(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const archivo = input.files?.[0];
    if (!archivo) return;
    this.limpiarPreview();
    this.archivoPendiente = archivo;
    this.previewLocal.set(URL.createObjectURL(archivo));
  }

  async guardar(): Promise<void> {
    const f = this.form();
    if (!f) return;

    const titulo = f.titulo.trim();
    const destino = f.destino_url.trim();
    if (titulo.length < 2) return this.notificar('El título debe tener al menos 2 caracteres.', 'error');
    if (!HTTPS_RE.test(destino)) return this.notificar('El enlace externo debe empezar por https:// y ser válido.', 'error');

    const inicioMs = new Date(f.inicia_en_local).getTime();
    const venceMs = new Date(f.vence_en_local).getTime();
    if (!Number.isFinite(inicioMs) || !Number.isFinite(venceMs) || venceMs <= inicioMs) {
      return this.notificar('La fecha de vencimiento debe ser posterior a la de inicio.', 'error');
    }

    if (!f.imagen_url && !this.archivoPendiente) {
      return this.notificar('Sube una imagen para el anuncio.', 'error');
    }

    this.guardando.set(true);
    try {
      let imagenUrl = f.imagen_url;
      let imagenRuta = f.imagen_ruta;

      if (this.archivoPendiente) {
        this.subiendo.set(true);
        const subida = await this.bannersService.subirImagen(this.archivoPendiente);
        imagenUrl = subida.url;
        imagenRuta = subida.ruta;
        this.subiendo.set(false);
      }

      const payload = {
        titulo,
        destino_url: destino,
        imagen_url: imagenUrl,
        imagen_ruta: imagenRuta,
        inicia_en: new Date(inicioMs).toISOString(),
        vence_en: new Date(venceMs).toISOString(),
        orden: Number(f.orden) || 0,
        activo: f.activo,
      };

      if (f.id) {
        await this.bannersService.actualizar(f.id, payload);
        this.notificar('Anuncio actualizado.');
      } else {
        await this.bannersService.crear(payload);
        this.notificar('Anuncio patrocinado creado.');
      }

      this.cerrarForm();
      await this.cargar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar el anuncio.'), 'error');
    } finally {
      this.subiendo.set(false);
      this.guardando.set(false);
    }
  }

  async alternarActivo(b: BannerPatrocinado): Promise<void> {
    try {
      await this.bannersService.actualizar(b.id, { activo: !b.activo });
      this.notificar(b.activo ? 'Anuncio pausado.' : 'Anuncio activado.');
      await this.cargar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar el estado.'), 'error');
    }
  }

  async moverOrden(b: BannerPatrocinado, delta: -1 | 1): Promise<void> {
    const lista = this.lista();
    const idx = lista.findIndex(x => x.id === b.id);
    const vecino = lista[idx + delta];
    if (!vecino) return;

    try {
      const ordenB = b.orden;
      const ordenV = vecino.orden === b.orden ? b.orden + delta : vecino.orden;
      await Promise.all([
        this.bannersService.actualizar(b.id, { orden: ordenV }),
        this.bannersService.actualizar(vecino.id, { orden: ordenB }),
      ]);
      await this.cargar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo reordenar.'), 'error');
    }
  }

  async eliminar(b: BannerPatrocinado): Promise<void> {
    if (!confirm(`¿Eliminar el anuncio "${b.titulo}"?`)) return;
    try {
      await this.bannersService.eliminar(b);
      this.notificar('Anuncio eliminado.');
      await this.cargar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar el anuncio.'), 'error');
    }
  }

  estaVigente(b: BannerPatrocinado): boolean {
    const ahora = Date.now();
    return b.activo && new Date(b.inicia_en).getTime() <= ahora && new Date(b.vence_en).getTime() > ahora;
  }

  etiquetaEstado(b: BannerPatrocinado): string {
    if (!b.activo) return 'Pausado';
    const ahora = Date.now();
    if (new Date(b.inicia_en).getTime() > ahora) return 'Programado';
    if (new Date(b.vence_en).getTime() <= ahora) return 'Vencido';
    return 'En vivo';
  }

  claseBadgeEstado(b: BannerPatrocinado): string {
    const est = this.etiquetaEstado(b);
    if (est === 'En vivo') return 'bg-emerald-100 text-emerald-800';
    if (est === 'Programado') return 'bg-sky-100 text-sky-800';
    if (est === 'Vencido') return 'bg-rose-100 text-rose-800';
    return 'bg-stone-200 text-slate-700';
  }

  tiempoRestante(b: BannerPatrocinado): string {
    const diff = new Date(b.vence_en).getTime() - Date.now();
    if (!Number.isFinite(diff) || diff <= 0) return 'Expirado';
    const dias = Math.floor(diff / 86400000);
    const horas = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.max(1, Math.floor((diff % 3600000) / 60000));
    if (dias > 0) return `Restan ${dias} d ${horas} h`;
    if (horas > 0) return `Restan ${horas} h ${mins} m`;
    return `Restan ${mins} m`;
  }

  private limpiarPreview(): void {
    const prev = this.previewLocal();
    if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
    this.previewLocal.set('');
    this.archivoPendiente = null;
  }

  private notificar(texto: string, tipo: 'ok' | 'error' = 'ok'): void {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}
