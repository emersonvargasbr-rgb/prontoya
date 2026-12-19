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
  cargando = false;
  cargandoGoogle = false;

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

    if (!montar()) {
      this.intervaloScript = setInterval(() => {
        if (montar()) clearInterval(this.intervaloScript);
      }, 200);
    }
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

  async onSubmit() {
    if (!this.captchaToken) {
      this.mensajeError = 'Completa la verificación de seguridad antes de continuar.';
      return;
    }

    this.cargando = true;
    this.mensajeError = '';
    this.cdr.detectChanges();

    try {
      guardarPreferenciaMantenerSesion(this.mantenerSesion);
      guardarUltimoCorreoRecordado(
        this.mantenerSesion || this.recordarCorreo ? this.credenciales.email : null,
      );

      const authData = await this.authService.login(
        this.credenciales.email,
        this.credenciales.password,
        this.captchaToken
      );

      if (!authData.user) throw new Error('Error al autenticar');

      const { data: perfil, error } = await this.supabaseService.supabase
        .from('perfiles')
        .select('rol, zona_ubicacion, terminos_aceptados')
        .eq('id', authData.user.id)
        .maybeSingle();

      if (error) throw error;

      if (!perfil || !perfil.terminos_aceptados || !perfil.zona_ubicacion) {
        await this.router.navigate(['/onboarding-perfil']);
        return;
      }

      if (perfil?.rol) {
        localStorage.setItem('rol_usuario', perfil.rol);
      }

      await this.router.navigate([this.authService.rutaParaRol(perfil?.rol)]);
    } catch (error: any) {
      this.mensajeError = 'Correo, contraseña o verificación incorrectos. Intenta de nuevo.';
      this.reiniciarCaptcha();
      console.error(error);
    } finally {
      this.cargando = false;
      this.cdr.detectChanges();
    }
  }
}