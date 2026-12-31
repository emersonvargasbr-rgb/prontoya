import { Component, ChangeDetectorRef, AfterViewInit, OnDestroy, ElementRef, ViewChild, inject, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import {
  SupabaseService,
  guardarPreferenciaMantenerSesion,
  guardarUltimoCorreoRecordado,
  obtenerPreferenciaMantenerSesion,
  obtenerUltimoCorreoRecordado,
} from '../../../core/services/supabase.service';
import { mensajeAmigable } from '../../../core/utils/helpers';
import { cargarTurnstileScript } from '../../../core/utils/turnstile';
import { environment } from '../../../../enviroments/enviroment';


declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement | string, options: any) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './login.component.html'
})
export class LoginComponent implements AfterViewInit, OnDestroy {
  @ViewChild('turnstileContainer') turnstileContainer!: ElementRef<HTMLElement>;

  credenciales = { email: '', password: '' };
  mantenerSesion = true;
  recordarCorreo = false;
  captchaToken = '';
  mensajeError = '';
  mensajeOk = '';
  mostrarPassword = false;
  cargando = false;
  cargandoGoogle = false;
  enviandoRecuperacion = false;

  private widgetId?: string;
  private intervaloScript?: ReturnType<typeof setInterval>;
  private readonly platformId = inject(PLATFORM_ID);
  private readonly esNavegador = isPlatformBrowser(this.platformId);

  constructor(
    private authService: AuthService,
    private supabaseService: SupabaseService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {}

  ngAfterViewInit(): void {
    if (this.esNavegador) {
      this.mantenerSesion = obtenerPreferenciaMantenerSesion();
      const ultimoCorreo = obtenerUltimoCorreoRecordado();
      if (ultimoCorreo) {
        this.credenciales.email = ultimoCorreo;
        this.recordarCorreo = true;
      }
      this.iniciarTurnstile();
      this.cdr.detectChanges();
    }
  }

  ngOnDestroy(): void {
    if (this.intervaloScript) clearInterval(this.intervaloScript);
    if (this.esNavegador && this.widgetId && window.turnstile) {
      window.turnstile.remove(this.widgetId);
    }
  }

  private iniciarTurnstile(): void {
    if (!this.esNavegador) return;

    const montar = () => {
      if (!this.esNavegador) return false;
      if (!window.turnstile || !this.turnstileContainer?.nativeElement) return false;

      this.widgetId = window.turnstile.render(this.turnstileContainer.nativeElement, {
        sitekey: environment.turnstileSiteKey,
        theme: 'light',
        callback: (token: string) => {
          this.captchaToken = token;
          this.cdr.detectChanges();
        },
        'expired-callback': () => {
          this.captchaToken = '';
          this.cdr.detectChanges();
        },
        'error-callback': () => {
          this.captchaToken = '';
          this.cdr.detectChanges();
        }
      });
      return true;
    };

    void cargarTurnstileScript()
      .then(() => {
        if (!montar()) {
          this.intervaloScript = setInterval(() => {
            if (montar()) clearInterval(this.intervaloScript);
          }, 200);
        }
      })
      .catch(() => {
        this.mensajeError = 'No se pudo cargar la verificación de seguridad. Recarga la página.';
        this.cdr.detectChanges();
      });
  }

  private reiniciarCaptcha(): void {
    this.captchaToken = '';
    if (this.esNavegador && this.widgetId && window.turnstile) {
      window.turnstile.reset(this.widgetId);
    }
  }

  async continuarConGoogle(): Promise<void> {
    if (this.cargando || this.cargandoGoogle) return;
    this.cargandoGoogle = true;
    this.mensajeError = '';
    this.cdr.detectChanges();

    try {
      await this.authService.loginConGoogle();
    } catch (e: any) {
      this.mensajeError = mensajeAmigable(e, 'No se pudo iniciar sesión con Google. Intenta nuevamente.');
      this.cargandoGoogle = false;
      this.cdr.detectChanges();
    }
  }

  async recuperarPassword(): Promise<void> {
    const correo = this.credenciales.email.trim().toLowerCase();
    if (!correo) {
      this.mensajeError = 'Escribe tu correo electrónico arriba para enviarte el enlace de recuperación.';
      return;
    }
    this.enviandoRecuperacion = true;
    this.mensajeError = '';
    this.mensajeOk = '';
    this.cdr.detectChanges();

    try {
      await this.authService.enviarRecuperacionPassword(correo, this.captchaToken || undefined);
      this.mensajeOk = 'Te enviamos un enlace a tu correo para crear o restablecer tu contraseña.';
      this.reiniciarCaptcha();
    } catch (e: any) {
      console.error('[LoginComponent.recuperarPassword] Error:', {
        status: e?.status,
        code: e?.code,
        message: e?.message,
      });
      this.mensajeError = mensajeAmigable(e, 'No pudimos enviar el correo de recuperación.');
      this.reiniciarCaptcha();
    } finally {
      this.enviandoRecuperacion = false;
      this.cdr.detectChanges();
    }
  }

  async onSubmit() {
    if (!this.captchaToken) {
      this.mensajeError = 'Completa la verificación de seguridad antes de continuar.';
      return;
    }

    this.cargando = true;
    this.mensajeError = '';
    this.mensajeOk = '';
    this.cdr.detectChanges();

    try {
      guardarPreferenciaMantenerSesion(this.mantenerSesion);
      guardarUltimoCorreoRecordado(
        this.mantenerSesion || this.recordarCorreo ? this.credenciales.email : null,
      );

      const authData = await this.authService.login(
        this.credenciales.email.trim().toLowerCase(),
        this.credenciales.password,
        this.captchaToken
      );

      if (!authData.user) throw new Error('Error al autenticar');

      const perfil = await this.authService.cargarPerfil(authData.user.id);

      if (!this.authService.esPerfilCompleto(perfil)) {
        await this.router.navigate(['/onboarding-perfil']);
        return;
      }

      if (perfil?.rol) {
        localStorage.setItem('rol_usuario', perfil.rol);
      }

      await this.router.navigate([this.authService.rutaParaRol(perfil?.rol)]);
    } catch (error: any) {
      console.error('[LoginComponent.onSubmit] Error de login:', {
        status: error?.status,
        code: error?.code,
        message: error?.message,
      });

      const code = String(error?.code ?? '').toLowerCase();
      const msg = String(error?.message ?? '').toLowerCase();

      if (msg.includes('captcha') || msg.includes('turnstile') || code.includes('captcha')) {
        this.mensajeError = 'La verificación de seguridad falló o expiró. Recarga e intenta de nuevo.';
      } else if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
        this.mensajeError = 'Tu correo aún no está confirmado. Revisa tu bandeja o spam.';
      } else if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) {
        const providers = await this.authService
          .obtenerProveedoresPorEmail(this.credenciales.email)
          .catch(() => [] as string[]);
        if (providers.length > 0 && !providers.includes('email') && providers.includes('google')) {
          this.mensajeError =
            "Esta cuenta está vinculada a Google. Inicia sesión con Google o usa 'Olvidé mi contraseña' para crear una clave.";
        } else {
          this.mensajeError = 'Correo o contraseña incorrectos.';
        }
      } else if (msg.includes('failed to fetch') || msg.includes('networkerror') || (error?.status === 0 && !code)) {
        this.mensajeError =
          'El navegador no pudo completar la petición a Supabase (bloqueo de extensión/VPN, límite temporal de Cloudflare o caché del Service Worker). Prueba en ventana de incógnito o recarga con Ctrl+Shift+R.';
      } else {
        this.mensajeError = mensajeAmigable(error, 'No pudimos iniciar sesión. Intenta de nuevo.');
      }

      this.reiniciarCaptcha();
    } finally {
      this.cargando = false;
      this.cdr.detectChanges();
    }
  }
}