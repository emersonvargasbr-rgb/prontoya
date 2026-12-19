import { Component, EventEmitter, OnInit, Output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { IconComponent } from './icon.component';
import { AvatarComponent } from './avatar.component';
import { SocialService } from '../../core/services/social.service';
import { SupabaseService } from '../../core/services/supabase.service';
import { ROL_ETIQUETA, UI, mensajeAmigable, uno } from '../../core/utils/helpers';

@Component({
  selector: 'app-solicitudes-vinculo',
  standalone: true,
  imports: [CommonModule, RouterModule, IconComponent, AvatarComponent],
  template: `
    <div *ngIf="error()" class="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
      {{ error() }}
    </div>

    <div *ngIf="items().length > 0" class="space-y-6 mb-6">
      <section *ngIf="solicitudesEmpleo().length > 0">
        <h2 class="mb-2 text-sm font-bold">Postulaciones y solicitudes de equipo</h2>
        <ul class="space-y-2">
          <li *ngFor="let s of solicitudesEmpleo()" [ngClass]="ui.card" class="flex flex-wrap items-center gap-3 p-3">
            <app-avatar [nombre]="s.solicitante?.nombre_completo"
                        [icono]="s.solicitante?.avatar_icono"
                        [svgId]="s.solicitante?.avatar_svg_id"
                        [color]="s.solicitante?.avatar_color"
                        [marco]="s.solicitante?.avatar_marco"
                        [verificado]="!!s.solicitante?.verificado" />
            <a [routerLink]="['/perfil-usuario', s.solicitante?.id]" class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <p class="truncate text-sm font-bold hover:underline">{{ s.solicitante?.nombre_completo }}</p>
                <span class="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700">
                  Empleo / Equipo
                </span>
              </div>
              <p class="text-xs text-slate-500">
                {{ roles[s.solicitante?.rol]?.txt }} · {{ s.solicitante?.zona_ubicacion || 'São Paulo' }}
                <span *ngIf="s.solicitante?.especialidad_principal"> · {{ s.solicitante.especialidad_principal }}</span>
              </p>
              <p *ngIf="s.solicitante?.es_aspirante" class="mt-1 text-xs font-semibold text-teal-800">
                Aspirante a {{ s.solicitante?.especialidad_principal || 'costura y confección' }}
                <span class="ml-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Aspirante / Aprendiz</span>
              </p>
            </a>
            <button type="button" (click)="responder(s, false)" aria-label="Rechazar" [ngClass]="ui.btnPeligro" class="!px-2.5">
              <app-icon nombre="x" clase="w-4 h-4" />
            </button>
            <button type="button" (click)="aceptarYAgregarEquipo(s)" [ngClass]="ui.btnPrimario">
              <app-icon nombre="check" clase="w-4 h-4" /> Incorporar
            </button>
          </li>
        </ul>
      </section>

      <section *ngIf="conexionesDirectas().length > 0">
        <h2 class="mb-2 text-sm font-bold">Conexiones directas y contactos externos</h2>
        <ul class="space-y-2">
          <li *ngFor="let s of conexionesDirectas()" [ngClass]="ui.card" class="flex flex-wrap items-center gap-3 p-3">
            <app-avatar [nombre]="s.solicitante?.nombre_completo"
                        [icono]="s.solicitante?.avatar_icono"
                        [svgId]="s.solicitante?.avatar_svg_id"
                        [color]="s.solicitante?.avatar_color"
                        [marco]="s.solicitante?.avatar_marco"
                        [verificado]="!!s.solicitante?.verificado" />
            <a [routerLink]="['/perfil-usuario', s.solicitante?.id]" class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <p class="truncate text-sm font-bold hover:underline">{{ s.solicitante?.nombre_completo }}</p>
                <span class="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                  Contacto directo
                </span>
              </div>
              <p class="text-xs text-slate-500">
                {{ roles[s.solicitante?.rol]?.txt }} · {{ s.solicitante?.zona_ubicacion || 'São Paulo' }}
                <span *ngIf="s.solicitante?.telefono"> · {{ s.solicitante.telefono }}</span>
              </p>
            </a>
            <button type="button" (click)="responder(s, false)" aria-label="Rechazar" [ngClass]="ui.btnPeligro" class="!px-2.5">
              <app-icon nombre="x" clase="w-4 h-4" />
            </button>
            <button type="button" (click)="responder(s, true)" [ngClass]="ui.btnSecundario" class="!px-3">
              Conectar
            </button>
            <button *ngIf="s.solicitante?.rol === 'funcionario'" type="button" (click)="aceptarYAgregarEquipo(s)" [ngClass]="ui.btnPrimario">
              <app-icon nombre="user-plus" clase="w-4 h-4" /> Al equipo
            </button>
          </li>
        </ul>
      </section>
    </div>
  `,
})
export class SolicitudesVinculoComponent implements OnInit {
  readonly ui = UI;
  readonly roles = ROL_ETIQUETA;
  items = signal<any[]>([]);
  error = signal('');
  @Output() cambio = new EventEmitter<void>();
  @Output() pendientesCambio = new EventEmitter<number>();

  solicitudesEmpleo = () =>
    this.items().filter(s => Boolean(s.publicacion_id || s.es_empleo || s.tipo_solicitud === 'empleo'));

  conexionesDirectas = () =>
    this.items().filter(s => !Boolean(s.publicacion_id || s.es_empleo || s.tipo_solicitud === 'empleo'));

  constructor(
    private social: SocialService,
    private supabaseService: SupabaseService,
  ) {}

  private get db() { return this.supabaseService.supabase; }

  ngOnInit() { this.cargar(); }

  async cargar() {
    try {
      const data = await this.social.solicitudesRecibidas();
      this.items.set(data.map((s: any) => ({ ...s, solicitante: uno(s.solicitante) })));
      this.pendientesCambio.emit(this.items().length);
    } catch (e) { console.error(e); }
  }

  async responder(s: any, aceptar: boolean) {
    this.error.set('');
    try {
      await this.social.responderVinculo(s.id, aceptar);
      this.items.update(l => l.filter(x => x.id !== s.id));
      this.pendientesCambio.emit(this.items().length);
      this.cambio.emit();
    } catch (e: any) {
      this.error.set(mensajeAmigable(e, 'No se pudo actualizar la solicitud.'));
    }
  }

  async aceptarYAgregarEquipo(s: any) {
    this.error.set('');
    try {
      const { data: { user } } = await this.db.auth.getUser();
      const funcionarioId = s.solicitante?.id ?? s.solicitante_id;

      if (user?.id && funcionarioId) {
        const { error } = await this.db.from('empleados').upsert({
          empleador_id: user.id,
          funcionario_id: funcionarioId,
          estado: 'Activo',
          fecha_salida: null,
        }, { onConflict: 'empleador_id,funcionario_id' });
        if (error) throw error;
      }

      await this.social.responderVinculo(s.id, true);
      this.items.update(l => l.filter(x => x.id !== s.id));
      this.pendientesCambio.emit(this.items().length);
      this.cambio.emit();
    } catch (e: any) {
      console.error(e);
      this.error.set(mensajeAmigable(e, 'No pudimos sumar al operario a tu equipo.'));
    }
  }
}
