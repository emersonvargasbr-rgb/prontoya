import { Component, ChangeDetectorRef, AfterViewInit, OnDestroy, ElementRef, ViewChild, inject, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';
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
  captchaToken = '';
  mensajeError = '';
  cargando = false;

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
      this.iniciarTurnstile();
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

  async onSubmit() {
    if (!this.captchaToken) {
      this.mensajeError = 'Completa la verificación de seguridad antes de continuar.';
      return;
    }

    this.cargando = true;
    this.mensajeError = '';
    this.cdr.detectChanges();

    try {
      const authData = await this.authService.login(
        this.credenciales.email,
        this.credenciales.password,
        this.captchaToken
      );

      if (!authData.user) throw new Error('Error al autenticar');

      const { data: perfil, error } = await this.supabaseService.supabase
        .from('perfiles')
        .select('rol, zona_ubicacion')
        .eq('id', authData.user.id)
        .single();

      if (error) throw error;

      if (perfil?.rol) {
        localStorage.setItem('rol_usuario', perfil.rol);
      }

      switch (perfil?.rol) {
        case 'tienda':
          await this.router.navigate(['/panel-tienda']);
          break;
        case 'oficina':
          await this.router.navigate(['/panel-oficina']);
          break;
        case 'funcionario':
          await this.router.navigate(['/panel-funcionario']);
          break;
        default:
          await this.router.navigate(['/feed']);
      }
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