import { Component, OnDestroy, OnInit, PLATFORM_ID, inject, isDevMode, signal } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { AuthService } from '../../../core/services/auth.service';
import { SesionService } from '../../../core/services/sesion.service';
import { mensajeAmigable } from '../../../core/utils/helpers';

@Component({
  selector: 'app-auth-callback',
  standalone: true,
  imports: [CommonModule, RouterModule],
  template: `
    <div class="flex min-h-screen items-center justify-center bg-stone-50 p-4 text-slate-900">
      <div class="w-full max-w-sm space-y-4 rounded-2xl border border-stone-200/80 bg-white p-6 text-center shadow-sm">
        <ng-container *ngIf="!errorMsg(); else errorBlock">
          <div class="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-stone-200 border-t-[#183a28]" aria-hidden="true"></div>
          <h1 class="text-base font-bold text-slate-900">Conectando tu cuenta…</h1>
          <p class="text-xs text-stone-500">Validando tu acceso con Google y cargando tu perfil en ProntoYA.</p>
        </ng-container>

        <ng-template #errorBlock>
          <div class="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-600">
            <span class="text-lg font-bold">!</span>
          </div>
          <h1 class="text-base font-bold text-slate-900">No pudimos completar el acceso</h1>
          <p class="text-xs text-rose-700">{{ errorMsg() }}</p>
          <a routerLink="/login"
             class="inline-flex w-full items-center justify-center rounded-xl bg-[#183a28] px-4 py-2.5 text-xs font-bold text-white transition hover:opacity-95">
            Volver a Iniciar sesión
          </a>
        </ng-template>
      </div>
    </div>
  `,
})
export class AuthCallbackComponent implements OnInit, OnDestroy {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly esNavegador = isPlatformBrowser(this.platformId);

  errorMsg = signal('');
  private authSub?: { unsubscribe: () => void };

  constructor(
    private supabaseService: SupabaseService,
    private authService: AuthService,
    private sesion: SesionService,
    private route: ActivatedRoute,
    private router: Router,
  ) {}

  async ngOnInit(): Promise<void> {
    if (!this.esNavegador) return;

    const qp = this.route.snapshot.queryParamMap;
    const hashRaw = window.location.hash || '';
    const hashParams = new URLSearchParams(hashRaw.startsWith('#') ? hashRaw.slice(1) : hashRaw);

    const oauthError = qp.get('error') || hashParams.get('error');
    const oauthErrorDesc = qp.get('error_description') || hashParams.get('error_description');
    const code = qp.get('code');

    if (isDevMode() || oauthError || oauthErrorDesc) {
      console.debug('[OAuth Callback]', {
        origin: window.location.origin,
        pathname: window.location.pathname,
        hasCode: !!code,
        hasHash: !!hashRaw,
        error: oauthError,
        error_description: oauthErrorDesc,
      });
    }

    if (oauthError || oauthErrorDesc) {
      const detalle = oauthErrorDesc ? decodeURIComponent(oauthErrorDesc.replace(/\+/g, ' ')) : '';
      this.errorMsg.set(
        detalle
          ? `Google/Auth devolvió un error: ${detalle}`
          : 'El inicio de sesión con Google fue cancelado o rechazado.'
      );
      return;
    }

    let userId: string | null = null;

    // 1. Validación / intercambio de sesión Auth
    try {
      const sb = this.supabaseService.supabase;
      await this.authService.esperarSesionHidratada();

      let { data: { session }, error } = await sb.auth.getSession();
      if (error) throw error;

      if (!session?.user && code) {
        const exchanged = await sb.auth.exchangeCodeForSession(code);
        if (exchanged.error) throw exchanged.error;
        session = exchanged.data.session;
      }

      if (session?.user?.id) {
        userId = session.user.id;
      } else {
        userId = await new Promise<string | null>(resolve => {
          const timer = setTimeout(() => resolve(null), 5000);
          const { data } = sb.auth.onAuthStateChange((_ev, s) => {
            if (s?.user?.id) {
              clearTimeout(timer);
              resolve(s.user.id);
            }
          });
          this.authSub = data.subscription;
        });
      }
    } catch (e: any) {
      console.error('[OAuth Callback] Error validando sesión Auth:', e);
      this.errorMsg.set(
        mensajeAmigable(e, 'No pudimos validar tu sesión con Google. Intenta ingresar nuevamente.')
      );
      return;
    }

    if (!userId) {
      this.errorMsg.set('No recibimos una sesión válida desde Google. Intenta ingresar nuevamente.');
      return;
    }

    // 2. Carga/sincronización de perfil (separado de la validación Auth)
    try {
      await this.enrutarUsuario(userId);
    } catch (e: any) {
      console.error('[OAuth Callback] Error cargando perfil tras OAuth:', e);
      this.errorMsg.set(
        mensajeAmigable(
          e,
          'Tu sesión de Google es válida, pero ocurrió un problema al cargar tu perfil. Intenta nuevamente.'
        )
      );
    }
  }

  ngOnDestroy(): void {
    this.authSub?.unsubscribe();
  }

  private async enrutarUsuario(userId: string): Promise<void> {
    const sb = this.supabaseService.supabase;
    const { data: { user } } = await sb.auth.getUser();
    const meta = (user?.user_metadata ?? {}) as Record<string, any>;
    const googleNombre = String(meta['full_name'] || meta['name'] || '').trim();
    const googleAvatar = String(meta['avatar_url'] || meta['picture'] || '').trim();

    let perfil = await this.authService.cargarPerfil(userId);

    // Pre-llena nombre o avatar desde Google si faltan en un perfil ya existente
    if (perfil) {
      const actualizaciones: Record<string, unknown> = {};
      if ((!perfil.nombre_completo || perfil.nombre_completo === 'Usuario') && googleNombre.length >= 2) {
        actualizaciones['nombre_completo'] = googleNombre.slice(0, 120);
      }
      if ((!perfil.avatar_svg_id || perfil.avatar_svg_id === 'tira') && /^https:\/\//i.test(googleAvatar)) {
        actualizaciones['avatar_svg_id'] = googleAvatar.slice(0, 500);
      }
      if (Object.keys(actualizaciones).length > 0) {
        const { error: updErr } = await sb.from('perfiles').update(actualizaciones).eq('id', userId);
        if (updErr) {
          console.warn('[OAuth Callback] No se pudo pre-llenar nombre/avatar:', updErr.message);
        } else {
          perfil = await this.authService.cargarPerfil(userId);
        }
      }
    }

    await this.sesion.recargar().catch(err => {
      console.warn('[OAuth Callback] Error al recargar SesionService:', err);
    });

    if (!this.authService.esPerfilCompleto(perfil)) {
      await this.router.navigate(['/onboarding-perfil'], { replaceUrl: true });
      return;
    }

    if (perfil?.rol) {
      localStorage.setItem('rol_usuario', perfil.rol);
    }
    await this.router.navigate([this.authService.rutaParaRol(perfil?.rol)], { replaceUrl: true });
  }
}
