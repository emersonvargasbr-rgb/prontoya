import { Component, OnInit, PLATFORM_ID, inject, signal } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { SesionService } from '../../../core/services/sesion.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import {
  ESPECIALIDADES_POR_ROL, PUESTOS_Y_OFICIOS, ZONAS_CATALOGO,
} from '../../../core/utils/catalogos';
import { mensajeAmigable } from '../../../core/utils/helpers';

type RolProntoYA = 'funcionario' | 'oficina' | 'tienda';

interface OpcionRol {
  id: RolProntoYA;
  titulo: string;
  sub: string;
}

@Component({
  selector: 'app-onboarding',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <div class="flex min-h-screen items-center justify-center bg-stone-50 p-4 text-slate-900">
      <div class="w-full max-w-md space-y-5 rounded-2xl border border-stone-200/80 bg-white p-5 shadow-sm sm:p-7">

        <div class="flex items-center gap-3">
          <div class="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-teal-100 text-sm font-bold text-teal-900">
            <img *ngIf="avatarUrl() && !avatarFallido()" [src]="avatarUrl()" alt="" (error)="avatarFallido.set(true)" class="h-full w-full object-cover" />
            <span *ngIf="!avatarUrl() || avatarFallido()">{{ iniciales() }}</span>
          </div>
          <div class="min-w-0">
            <h1 class="text-lg font-bold text-slate-900">Completa tu perfil</h1>
            <p class="truncate text-xs text-stone-500">Elige tu rol para empezar sin volver a ingresar correo ni clave.</p>
          </div>
        </div>

        <div *ngIf="mensajeError()" class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          {{ mensajeError() }}
        </div>

        <form (ngSubmit)="guardarOnboarding()" #onbForm="ngForm" class="space-y-4">

          <div>
            <p class="mb-2 text-xs font-semibold text-stone-700">¿Cómo vas a usar ProntoYA?</p>
            <div class="space-y-2" role="radiogroup" aria-label="Selecciona tu rol">
              <button
                *ngFor="let r of rolesOpciones"
                type="button"
                role="radio"
                [attr.aria-checked]="rol === r.id"
                (click)="cambiarRol(r.id)"
                class="w-full rounded-xl border px-3.5 py-2.5 text-left transition"
                [ngClass]="rol === r.id
                  ? 'border-[#183a28] bg-[#183a28]/5 ring-2 ring-[#183a28]/15'
                  : 'border-stone-200 bg-white hover:bg-stone-50'"
              >
                <span class="block text-sm font-bold text-slate-900">{{ r.titulo }}</span>
                <span class="block text-[11px] text-stone-500">{{ r.sub }}</span>
              </button>
            </div>
          </div>

          <div>
            <label for="onb-nombre" class="mb-1 block text-xs font-semibold text-stone-700">
              Nombre completo o nombre del taller/marca
            </label>
            <input
              id="onb-nombre"
              type="text"
              [(ngModel)]="nombreCompleto"
              name="nombre_completo"
              required
              minlength="2"
              maxlength="120"
              placeholder="Ej: Taller Brás Moda o Juan Pérez"
              class="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#183a28] focus:ring-2 focus:ring-[#183a28]/15"
            />
          </div>

          <div>
            <label for="onb-zona" class="mb-1 block text-xs font-semibold text-stone-700">
              Zona / Barrio / Ciudad
            </label>
            <input
              id="onb-zona"
              type="text"
              [(ngModel)]="zonaUbicacion"
              name="zona_ubicacion"
              list="zonas-onboarding"
              required
              placeholder="Ej: Brás, Bom Retiro, Pari..."
              class="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#183a28] focus:ring-2 focus:ring-[#183a28]/15"
            />
            <datalist id="zonas-onboarding">
              <option *ngFor="let z of zonas" [value]="z"></option>
            </datalist>
          </div>

          <div>
            <label for="onb-esp" class="mb-1 block text-xs font-semibold text-stone-700">
              Especialidad principal
            </label>
            <select
              id="onb-esp"
              [(ngModel)]="especialidadPrincipal"
              name="especialidad_principal"
              required
              class="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#183a28] focus:ring-2 focus:ring-[#183a28]/15"
            >
              <option *ngFor="let esp of especialidadesDisponibles" [value]="esp">{{ esp }}</option>
            </select>
          </div>

          <!-- Crear contraseña opcional (solo usuarios OAuth sin proveedor email) -->
          <div *ngIf="sinPassword()" class="rounded-xl border border-stone-200 bg-stone-50/70 p-3 space-y-3">
            <button type="button"
                    (click)="mostrarCrearPassword.set(!mostrarCrearPassword())"
                    class="flex w-full items-center justify-between text-left text-xs font-semibold text-slate-800">
              <span>Crear contraseña (opcional) — Úsala si también quieres entrar con correo y contraseña</span>
              <span class="ml-2 shrink-0 text-[#183a28]">{{ mostrarCrearPassword() ? 'Ocultar' : 'Configurar' }}</span>
            </button>

            <div *ngIf="mostrarCrearPassword()" class="space-y-2.5 pt-1">
              <div>
                <label for="onb-pass" class="mb-1 block text-[11px] font-semibold text-stone-600">Nueva contraseña (mín. 6 caracteres)</label>
                <div class="relative">
                  <input id="onb-pass"
                         [type]="verPassword() ? 'text' : 'password'"
                         [(ngModel)]="nuevaPassword"
                         name="nueva_password"
                         autocomplete="new-password"
                         placeholder="Opcional"
                         class="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 pr-14 text-sm text-slate-900 outline-none focus:border-[#183a28]" />
                  <button type="button" (click)="verPassword.set(!verPassword())"
                          class="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-stone-500">
                    {{ verPassword() ? 'Ocultar' : 'Ver' }}
                  </button>
                </div>
              </div>
              <div>
                <label for="onb-pass2" class="mb-1 block text-[11px] font-semibold text-stone-600">Confirmar contraseña</label>
                <input id="onb-pass2"
                       [type]="verPassword() ? 'text' : 'password'"
                       [(ngModel)]="confirmarPassword"
                       name="confirmar_password"
                       autocomplete="new-password"
                       placeholder="Repite la contraseña"
                       class="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-[#183a28]" />
              </div>
            </div>
          </div>

          <label class="flex cursor-pointer items-start gap-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs text-slate-700">
            <input
              type="checkbox"
              [(ngModel)]="aceptoTerminos"
              name="aceptoTerminos"
              required
              class="mt-0.5 h-4 w-4 shrink-0 accent-[#183a28]"
            />
            <span>
              Acepto los Términos de Uso y reconozco que ProntoYA es una plataforma informativa y de contacto directo sin intermediación laboral ni financiera.
            </span>
          </label>

          <button
            type="submit"
            [disabled]="!onbForm.form.valid || !aceptoTerminos || cargando()"
            class="w-full rounded-xl bg-[#183a28] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {{ cargando() ? 'Configurando tu cuenta…' : 'Guardar y entrar' }}
          </button>
        </form>
      </div>
    </div>
  `,
})
export class OnboardingComponent implements OnInit {
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly zonas = ZONAS_CATALOGO;
  readonly rolesOpciones: OpcionRol[] = [
    { id: 'funcionario', titulo: 'Costurero / Operario', sub: 'Busco empleo, propuestas directas o turnos de voladoras.' },
    { id: 'oficina', titulo: 'Oficina / Taller de Costura', sub: 'Recibo lotes, reparto cortes y gestiono mi equipo.' },
    { id: 'tienda', titulo: 'Tienda / Marca de Moda', sub: 'Publico lotes, contrato talleres y operarios.' },
  ];

  rol: RolProntoYA = 'funcionario';
  nombreCompleto = '';
  zonaUbicacion = '';
  especialidadPrincipal = PUESTOS_Y_OFICIOS[0];
  aceptoTerminos = false;

  avatarUrl = signal('');
  avatarFallido = signal(false);
  cargando = signal(false);
  mensajeError = signal('');

  sinPassword = signal(false);
  mostrarCrearPassword = signal(false);
  verPassword = signal(false);
  nuevaPassword = '';
  confirmarPassword = '';

  get especialidadesDisponibles(): string[] {
    return ESPECIALIDADES_POR_ROL[this.rol] ?? PUESTOS_Y_OFICIOS;
  }

  constructor(
    private supabaseService: SupabaseService,
    private authService: AuthService,
    private sesion: SesionService,
    private router: Router,
  ) {}

  async ngOnInit(): Promise<void> {
    if (!this.esNavegador) return;

    await this.authService.esperarSesionHidratada();
    const { data: { user } } = await this.supabaseService.supabase.auth.getUser();
    if (!user) {
      await this.router.navigate(['/login']);
      return;
    }

    const providers = (user.app_metadata?.['providers'] as string[] | undefined) ?? [];
    const identities = (user.identities ?? []).map(i => i.provider);
    this.sinPassword.set(!providers.includes('email') && !identities.includes('email'));

    const meta = (user.user_metadata ?? {}) as Record<string, any>;
    let perfil = null;
    try {
      perfil = await this.authService.cargarPerfil(user.id);
    } catch (e: any) {
      this.mensajeError.set(mensajeAmigable(e, 'No pudimos cargar tu perfil. Recarga la página.'));
      return;
    }

    if (this.authService.esPerfilCompleto(perfil)) {
      await this.router.navigate([this.authService.rutaParaRol(perfil!.rol)], { replaceUrl: true });
      return;
    }

    const metaNombre = String(meta['nombre_completo'] || meta['full_name'] || meta['name'] || '').trim();
    const metaAvatar = String(meta['avatar_url'] || meta['picture'] || '').trim();

    this.nombreCompleto = (perfil?.nombre_completo && perfil.nombre_completo !== 'Usuario')
      ? perfil.nombre_completo
      : metaNombre;

    if (metaAvatar && /^https:\/\//i.test(metaAvatar)) {
      this.avatarUrl.set(metaAvatar);
    } else if (perfil?.avatar_svg_id && /^https:\/\//i.test(perfil.avatar_svg_id)) {
      this.avatarUrl.set(perfil.avatar_svg_id);
    }

    const rolInicial = perfil?.rol || meta['rol'];
    if (rolInicial && ['funcionario', 'oficina', 'tienda'].includes(rolInicial)) {
      this.cambiarRol(rolInicial as RolProntoYA);
    }
    if (perfil?.zona_ubicacion || meta['zona_ubicacion']) {
      this.zonaUbicacion = perfil?.zona_ubicacion || String(meta['zona_ubicacion'] ?? '');
    }
    const espInicial = perfil?.especialidad_principal || meta['especialidad_principal'];
    if (espInicial && this.especialidadesDisponibles.includes(espInicial)) {
      this.especialidadPrincipal = espInicial;
    }
    if (perfil?.terminos_aceptados === true) {
      this.aceptoTerminos = true;
    }
  }

  cambiarRol(nuevoRol: RolProntoYA): void {
    this.rol = nuevoRol;
    if (!this.especialidadesDisponibles.includes(this.especialidadPrincipal)) {
      this.especialidadPrincipal = this.especialidadesDisponibles[0] ?? '';
    }
  }

  iniciales(): string {
    const partes = (this.nombreCompleto || 'PY').trim().split(/\s+/).slice(0, 2);
    return partes.map(p => p[0]?.toUpperCase() || '').join('') || 'PY';
  }

  async guardarOnboarding(): Promise<void> {
    if (!this.aceptoTerminos) {
      this.mensajeError.set('Acepta los Términos de Uso para continuar.');
      return;
    }
    if (this.nombreCompleto.trim().length < 2) {
      this.mensajeError.set('Ingresa tu nombre o el nombre de tu taller/marca.');
      return;
    }
    if (!this.zonaUbicacion.trim()) {
      this.mensajeError.set('Indica tu zona o barrio en São Paulo.');
      return;
    }

    const pass = this.nuevaPassword;
    const pass2 = this.confirmarPassword;
    if (pass || pass2) {
      if (pass.length < 6) {
        this.mensajeError.set('La contraseña opcional debe tener al menos 6 caracteres.');
        return;
      }
      if (pass !== pass2) {
        this.mensajeError.set('Las contraseñas no coinciden.');
        return;
      }
    }

    this.cargando.set(true);
    this.mensajeError.set('');
    try {
      if (pass) {
        const { error: passErr } = await this.supabaseService.supabase.auth.updateUser({ password: pass });
        if (passErr) {
          this.mensajeError.set(mensajeAmigable(passErr, 'No pudimos guardar tu nueva contraseña.'));
          this.cargando.set(false);
          return;
        }
      }

      const perfil = await this.authService.completarOnboardingOAuth({
        rol: this.rol,
        nombre_completo: this.nombreCompleto.trim(),
        zona_ubicacion: this.zonaUbicacion.trim(),
        especialidad_principal: this.especialidadPrincipal,
        avatar_url: this.avatarUrl() || null,
      });

      await this.sesion.recargar();
      if (perfil?.rol) {
        localStorage.setItem('rol_usuario', perfil.rol);
      }
      await this.router.navigate([this.authService.rutaParaRol(perfil?.rol ?? this.rol)], { replaceUrl: true });
    } catch (e: any) {
      this.mensajeError.set(mensajeAmigable(e, 'No pudimos guardar tu perfil. Intenta de nuevo.'));
    } finally {
      this.cargando.set(false);
    }
  }
}
