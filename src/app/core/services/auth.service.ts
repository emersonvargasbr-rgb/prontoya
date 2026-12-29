import { Injectable, PLATFORM_ID, computed, inject, isDevMode, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { User } from '@supabase/supabase-js';
import { SupabaseService, guardarPreferenciaMantenerSesion } from './supabase.service';
import { ROL_PANEL } from '../utils/helpers';

export interface PerfilActual {
  id: string;
  correo?: string | null;
  nombre_completo?: string | null;
  rol?: string | null;
  apodo?: string | null;
  es_aspirante?: boolean;
  especialidad_principal?: string | null;
  zona_ubicacion?: string | null;
  avatar_svg_id?: string | null;
  terminos_aceptados?: boolean;
  verificado?: boolean | null;
  created_at?: string | null;
  plan?: string | null;
  fecha_nacimiento?: string | null;
  pais_origen?: string | null;
  pais_residencia?: string | null;
  modalidad_comercial?: string | null;
}

const ROLES_VALIDOS = new Set(['tienda', 'oficina', 'funcionario']);

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));
  usuarioAuth = signal<User | null>(null);
  perfil = signal<PerfilActual | null>(null);
  readonly sesionHidratada = signal(!this.esNavegador);
  readonly usuarioActual = this.usuarioAuth.asReadonly();
  readonly perfilActual = this.perfil.asReadonly();
  readonly estaAutenticado = computed(() => !!this.usuarioAuth() || !!this.perfil());
  private sesionInitPromise: Promise<void>;

  constructor(private supabaseService: SupabaseService) {
    this.sesionInitPromise = this.inicializarSesion();
  }

  private get sb() {
    return this.supabaseService.supabase;
  }

  private async inicializarSesion(): Promise<void> {
    if (!this.esNavegador) {
      this.sesionHidratada.set(true);
      return;
    }

    try {
      const { data: { session } } = await this.sb.auth.getSession();
      this.usuarioAuth.set(session?.user ?? null);
      if (session?.user) {
        await this.cargarPerfil(session.user.id).catch(() => null);
      }
    } finally {
      this.sesionHidratada.set(true);
      this.sb.auth.onAuthStateChange((event, sesion) => {
        queueMicrotask(() => {
          this.sesionHidratada.set(true);
          if (event === 'SIGNED_OUT') {
            this.usuarioAuth.set(null);
            this.perfil.set(null);
            return;
          }
          if (sesion?.user) {
            this.usuarioAuth.set(sesion.user);
            if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
              void this.cargarPerfil(sesion.user.id).catch(() => null);
            }
          }
        });
      });
    }
  }

  async esperarSesionHidratada(): Promise<User | null> {
    await this.sesionInitPromise;
    return this.usuarioAuth();
  }

  esPerfilCompleto(perfil: PerfilActual | null | undefined): boolean {
    if (!perfil) return false;
    const rolValido = !!perfil.rol && ROLES_VALIDOS.has(perfil.rol);
    const nombreValido = String(perfil.nombre_completo ?? '').trim().length > 0;
    return rolValido && nombreValido && perfil.terminos_aceptados === true;
  }

  async cargarPerfil(userId: string): Promise<PerfilActual | null> {
    const { data, error } = await this.sb
      .from('perfiles')
      .select('id, correo, nombre_completo, rol, apodo, es_aspirante, especialidad_principal, zona_ubicacion, avatar_svg_id, terminos_aceptados, verificado, created_at, plan, pais_origen, pais_residencia, modalidad_comercial')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      throw error;
    }
    if (data) {
      this.perfil.set(data);
      return data;
    }
    return null;
  }

  rutaParaRol(rol?: string | null): string {
    return (rol && ROL_PANEL[rol]) || '/feed';
  }

  /** Inicia flujo OAuth con Google redirigiendo al callback configurado en la app. */
  async loginConGoogle(): Promise<void> {
    guardarPreferenciaMantenerSesion(true);
    const redirectTo = typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback`
      : undefined;

    if (isDevMode()) {
      console.debug('[AuthService] loginConGoogle redirectTo:', redirectTo);
    }

    const { error } = await this.sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });

    if (error) throw error;
  }

  async completarOnboardingOAuth(datos: {
    rol: 'funcionario' | 'oficina' | 'tienda';
    nombre_completo?: string | null;
    zona_ubicacion: string;
    especialidad_principal?: string | null;
    avatar_url?: string | null;
    terminos_version?: string;
  }): Promise<PerfilActual | null> {
    const { error } = await this.sb.rpc('completar_onboarding_oauth', {
      p_rol: datos.rol,
      p_nombre_completo: datos.nombre_completo ?? null,
      p_zona_ubicacion: datos.zona_ubicacion,
      p_especialidad_principal: datos.especialidad_principal ?? null,
      p_avatar_url: datos.avatar_url ?? null,
      p_terminos_version: datos.terminos_version ?? '1.0-2026',
    });
    if (error) throw error;

    const { data: { user } } = await this.sb.auth.getUser();
    if (!user) return null;
    return await this.cargarPerfil(user.id);
  }

  // Registro completo con Turnstile + sincronización en "perfiles"
  async registrar(email: string, password: string, datosPerfil: any, captchaToken?: string) {
    const correoLimpio = email.trim().toLowerCase();
    const telefonoLimpio = String(datosPerfil.telefono ?? '').replace(/\D/g, '') || null;
    const documentoLimpio = String(datosPerfil.documento ?? '').replace(/[^a-zA-Z0-9]/g, '').trim() || null;

    const fechaLimpia = datosPerfil.fecha_nacimiento
      ? String(datosPerfil.fecha_nacimiento).trim() || null
      : null;

    const filaPerfil: Record<string, unknown> = {
      correo: correoLimpio,
      nombre_completo: String(datosPerfil.nombre_completo ?? '').trim(),
      rol: datosPerfil.rol || 'funcionario',
      telefono: telefonoLimpio,
      documento: documentoLimpio,
      fecha_nacimiento: fechaLimpia,
      pais_origen: datosPerfil.rol === 'funcionario' ? datosPerfil.pais_origen || 'Brasil' : null,
      pais_residencia: datosPerfil.rol === 'funcionario' ? datosPerfil.pais_residencia || 'Brasil' : null,
      es_aspirante: datosPerfil.rol === 'funcionario' && Boolean(datosPerfil.es_aspirante),
      apodo: datosPerfil.rol === 'funcionario' ? String(datosPerfil.apodo ?? '').trim() || null : null,
      modalidad_comercial: ['tienda', 'oficina'].includes(datosPerfil.rol)
        ? datosPerfil.modalidad_comercial || 'Ambos'
        : null,
      terminos_aceptados: Boolean(datosPerfil.terminos_aceptados),
      terminos_version: datosPerfil.terminos_version ?? '1.0-2026',
      terminos_aceptados_en: datosPerfil.terminos_aceptados_en ?? new Date().toISOString(),
    };

    if (datosPerfil.zona_ubicacion?.trim()) {
      filaPerfil['zona_ubicacion'] = datosPerfil.zona_ubicacion.trim();
    }
    if (datosPerfil.especialidad_principal?.trim()) {
      filaPerfil['especialidad_principal'] = datosPerfil.especialidad_principal.trim();
    }

    // 1. Crea el usuario en Supabase Auth enviando el token de Cloudflare Turnstile
    const { data, error } = await this.sb.auth.signUp({
      email: correoLimpio,
      password,
      options: {
        captchaToken,
        data: filaPerfil,
      },
    });

    if (error) throw error;

    // 2. Si hay sesión activa inmediata, sincronizamos solo campos editables (handle_new_user ya creó la fila con rol y plan='free')
    if (data.user && data.session) {
      const { rol: _rolOmitido, ...camposActualizables } = filaPerfil;
      const { error: errorPerfil } = await this.sb
        .from('perfiles')
        .update(camposActualizables)
        .eq('id', data.user.id);

      if (errorPerfil) {
        if (errorPerfil.code === '23505') throw errorPerfil;
        console.warn('Sincronización diferida de perfil tras registro:', errorPerfil.message);
      }
      await this.cargarPerfil(data.user.id).catch(() => null);
    }

    return data;
  }

  // Login con Turnstile
  async login(email: string, password: string, captchaToken?: string) {
    const correoLimpio = email.trim().toLowerCase();
    const { data, error } = await this.sb.auth.signInWithPassword({
      email: correoLimpio,
      password,
      options: captchaToken ? { captchaToken } : undefined,
    });

    if (error) {
      console.error('[AuthService.login] Error de Supabase Auth:', {
        status: (error as any).status,
        code: (error as any).code,
        message: error.message,
      });
      throw error;
    }

    if (data.user) {
      await this.cargarPerfil(data.user.id).catch(err => {
        console.warn('[AuthService.login] Perfil no cargado tras login:', err?.message ?? err);
        return null;
      });
    }

    return data;
  }

  async enviarRecuperacionPassword(email: string, captchaToken?: string): Promise<void> {
    const redirectTo = typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback`
      : undefined;
    const { error } = await this.sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo,
      captchaToken,
    });
    if (error) throw error;
  }

  async obtenerProveedoresPorEmail(email: string): Promise<string[]> {
    const { data, error } = await this.sb.rpc('auth_providers_por_email', {
      p_email: email.trim().toLowerCase(),
    });
    if (error || !Array.isArray(data)) return [];
    return data.map(String);
  }

  async cerrarSesion() {
    await this.sb.auth.signOut();
    this.usuarioAuth.set(null);
    this.perfil.set(null);
  }
}