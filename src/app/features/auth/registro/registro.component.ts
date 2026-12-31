import { Component, ChangeDetectorRef, AfterViewInit, OnDestroy, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { mensajeAmigable } from '../../../core/utils/helpers';
import { cargarTurnstileScript } from '../../../core/utils/turnstile';
import {
  ESPECIALIDADES_POR_ROL, MODALIDADES_COMERCIALES, PAISES_ORIGEN, PUESTOS_Y_OFICIOS, ZONAS_CATALOGO,
} from '../../../core/utils/catalogos';
import { environment } from '../../../../enviroments/enviroment';


export interface PaisWhatsApp {
  codigo: string;
  iso: string;
  nombre: string;
  placeholder: string;
}

@Component({
  selector: 'app-registro',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './registro.component.html'
})
export class RegistroComponent implements AfterViewInit, OnDestroy {
  @ViewChild('turnstileContainer') turnstileContainer!: ElementRef<HTMLElement>;
  @ViewChild('inputNumeroLocal') inputNumeroLocal?: ElementRef<HTMLInputElement>;

  readonly versionTerminos = '1.0-2026';

  readonly paisesWhatsapp: PaisWhatsApp[] = [
    { codigo: '55',  iso: 'BR', nombre: 'Brasil (+55)',    placeholder: '11 99999-9999' },
    { codigo: '591', iso: 'BO', nombre: 'Bolivia (+591)',  placeholder: '7123-4567' },
    { codigo: '58',  iso: 'VE', nombre: 'Venezuela (+58)', placeholder: '412-1234567' },
    { codigo: '51',  iso: 'PE', nombre: 'Perú (+51)',      placeholder: '987 654 321' },
    { codigo: '595', iso: 'PY', nombre: 'Paraguay (+595)', placeholder: '981 123456' },
    { codigo: '57',  iso: 'CO', nombre: 'Colombia (+57)',  placeholder: '300 1234567' },
  ];
  readonly paisesOrigen = PAISES_ORIGEN;
  readonly zonas = ZONAS_CATALOGO;
  readonly modalidadesComerciales = MODALIDADES_COMERCIALES;
  readonly fechaNacimientoMaxima = this.calcularFechaNacimientoMaxima();

  get especialidadesDisponibles(): string[] {
    return ESPECIALIDADES_POR_ROL[this.usuario.rol] ?? PUESTOS_Y_OFICIOS;
  }

  paisSeleccionado = '55';
  numeroLocal = '';
  aceptoTerminos = false;
  mostrarModalTerminos = false;
  captchaToken = '';

  usuario = {
    email: '',
    password: '',
    nombre_completo: '',
    rol: 'funcionario',
    zona_ubicacion: '',
    especialidad_principal: PUESTOS_Y_OFICIOS[0],
    apodo: '',
    fecha_nacimiento: '',
    pais_origen: 'Brasil',
    pais_residencia: 'Brasil',
    es_aspirante: false,
    modalidad_comercial: 'Ambos',
    telefono: '',
    documento: '',
    verificado: false,
  };

  mensajeError = '';
  whatsappDuplicado = false;
  avisoInfo = '';
  cargando = false;
  cargandoGoogle = false;

  private widgetId?: string;
  private intervaloScript?: any;

  constructor(
    private authService: AuthService,
    private supabaseService: SupabaseService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  ngAfterViewInit(): void {
    this.iniciarTurnstile();
  }

  ngOnDestroy(): void {
    if (this.intervaloScript) clearInterval(this.intervaloScript);
    if (this.widgetId && window.turnstile) {
      window.turnstile.remove(this.widgetId);
    }
  }

  private iniciarTurnstile(): void {
    const montar = () => {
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
    if (this.widgetId && window.turnstile) {
      window.turnstile.reset(this.widgetId);
    }
  }

  get paisActual(): PaisWhatsApp {
    return this.paisesWhatsapp.find(p => p.codigo === this.paisSeleccionado) ?? this.paisesWhatsapp[0];
  }

  private calcularFechaNacimientoMaxima(): string {
    const max = new Date();
    max.setFullYear(max.getFullYear() - 18);
    return `${max.getFullYear()}-${String(max.getMonth() + 1).padStart(2, '0')}-${String(max.getDate()).padStart(2, '0')}`;
  }

  private esMayorDeEdad(fecha: string): boolean {
    return !!fecha && fecha <= this.fechaNacimientoMaxima;
  }

  cambiarRol(rol: string): void {
    this.usuario.rol = rol;
    if (!this.especialidadesDisponibles.includes(this.usuario.especialidad_principal)) {
      this.usuario.especialidad_principal = this.especialidadesDisponibles[0] ?? '';
    }
    if (rol !== 'funcionario') {
      this.usuario.es_aspirante = false;
      this.usuario.apodo = '';
    }
  }

  get telefonoNormalizado(): string {
    const digitos = (this.numeroLocal || '').replace(/\D/g, '').replace(/^0+/, '');
    if (!digitos) return '';

    if (digitos.startsWith(this.paisSeleccionado) && digitos.length > 9) {
      return digitos;
    }
    return `${this.paisSeleccionado}${digitos}`;
  }

  abrirTerminos(event?: Event) {
    event?.preventDefault();
    event?.stopPropagation();
    this.mostrarModalTerminos = true;
  }

  cerrarTerminos() {
    this.mostrarModalTerminos = false;
  }

  aceptarYCerrarTerminos() {
    this.aceptoTerminos = true;
    this.mostrarModalTerminos = false;
  }

  private async whatsappYaExiste(telefono: string): Promise<boolean> {
    const { data, error } = await this.db.rpc('telefono_ya_registrado', { p_telefono: telefono });
    if (error) throw error;
    return data === true;
  }

  async continuarConGoogle(): Promise<void> {
    if (this.cargando || this.cargandoGoogle) return;
    this.cargandoGoogle = true;
    this.mensajeError = '';
    this.avisoInfo = '';
    this.cdr.detectChanges();

    try {
      await this.authService.loginConGoogle();
    } catch (error: any) {
      this.mensajeError = mensajeAmigable(error, 'No se pudo continuar con Google. Intenta de nuevo.');
      this.cargandoGoogle = false;
      this.cdr.detectChanges();
    }
  }

  cambiarNumeroWhatsapp(): void {
    this.whatsappDuplicado = false;
    this.mensajeError = '';
    this.numeroLocal = '';
    this.cdr.detectChanges();
    setTimeout(() => this.inputNumeroLocal?.nativeElement?.focus(), 0);
  }

  async onSubmit() {
    this.mensajeError = '';
    this.whatsappDuplicado = false;
    this.avisoInfo = '';

    if (!this.aceptoTerminos) {
      this.mensajeError = 'Debes leer y aceptar los Términos y Condiciones de Uso y Exención de Responsabilidad para crear tu cuenta.';
      return;
    }

    if (!this.captchaToken) {
      this.mensajeError = 'Completa la verificación de seguridad antes de crear tu cuenta.';
      return;
    }

    if (!this.esMayorDeEdad(this.usuario.fecha_nacimiento)) {
      this.mensajeError = 'Debes tener al menos 18 años para crear una cuenta.';
      return;
    }

    const telFinal = this.telefonoNormalizado;
    if (!/^\d{10,15}$/.test(telFinal)) {
      this.mensajeError = 'Ingresa un número de WhatsApp válido con su código de país.';
      return;
    }

    this.cargando = true;
    this.cdr.detectChanges();

    try {
      const duplicado = await this.whatsappYaExiste(telFinal);
      if (duplicado) {
        this.whatsappDuplicado = true;
        this.mensajeError = 'Este número de WhatsApp ya está asociado a otra cuenta.';
        this.reiniciarCaptcha();
        return;
      }

      const docLimpio = (this.usuario.documento || '').replace(/[^a-zA-Z0-9]/g, '').trim();
      const payload = {
        ...this.usuario,
        telefono: telFinal,
        documento: docLimpio || null,
        verificado: false,
        terminos_aceptados: true,
        terminos_version: this.versionTerminos,
        terminos_aceptados_en: new Date().toISOString(),
      };

      await this.authService.registrar(
        this.usuario.email.trim(),
        this.usuario.password,
        payload,
        this.captchaToken
      );

      const msgDoc = docLimpio
        ? ' Tu documento quedará en estado de verificación.'
        : ' Podrás completar tu CPF/CNPJ o documento más adelante en tu perfil.';

      alert(`¡Registro exitoso! Bienvenido a ProntoYA.${msgDoc}`);
      this.router.navigate(['/login']);
    } catch (error: any) {
      const msg = mensajeAmigable(error, 'Hubo un error al crear la cuenta.');
      this.mensajeError = msg;
      this.whatsappDuplicado = msg.toLowerCase().includes('whatsapp ya está asociado');
      this.reiniciarCaptcha();
    } finally {
      this.cargando = false;
      this.cdr.detectChanges();
    }
  }
}