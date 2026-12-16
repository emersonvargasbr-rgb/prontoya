import { Injectable, signal } from '@angular/core';
import { User } from '@supabase/supabase-js';
import { SupabaseService } from './supabase.service';

export interface PerfilActual {
  id: string;
  correo?: string | null;
  nombre_completo?: string | null;
  rol?: string | null;
  apodo?: string | null;
  es_aspirante?: boolean;
  especialidad_principal?: string | null;
  zona_ubicacion?: string | null;
  verificado?: boolean | null;
  created_at?: string | null;
  plan?: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  usuarioAuth = signal<User | null>(null);
  perfil = signal<PerfilActual | null>(null);

  constructor(private supabaseService: SupabaseService) {
    this.inicializarSesion();
  }

  private get sb() {
    return this.supabaseService.supabase;
  }

  private async inicializarSesion() {
    const { data: { session } } = await this.sb.auth.getSession();
    this.usuarioAuth.set(session?.user ?? null);
    if (session?.user) {
      await this.cargarPerfil(session.user.id);
    }

    this.sb.auth.onAuthStateChange((_event, sesion) => {
      queueMicrotask(() => {
        this.usuarioAuth.set(sesion?.user ?? null);
        if (sesion?.user) {
          void this.cargarPerfil(sesion.user.id);
        } else {
          this.perfil.set(null);
        }
      });
    });
  }

  async cargarPerfil(userId: string): Promise<PerfilActual | null> {
    const { data, error } = await this.sb
      .from('perfiles')
      .select('id, nombre_completo, rol, apodo, es_aspirante, especialidad_principal, zona_ubicacion, verificado, created_at, plan')
      .eq('id', userId)
      .maybeSingle();

    if (!error && data) {
      this.perfil.set(data);
      return data;
    }
    return null;
  }

  // Registro completo con Turnstile + sincronización en "perfiles"
  async registrar(email: string, password: string, datosPerfil: any, captchaToken?: string) {
    const correoLimpio = email.trim().toLowerCase();
    const telefonoLimpio = String(datosPerfil.telefono ?? '').replace(/\D/g, '') || null;
    const documentoLimpio = String(datosPerfil.documento ?? '').replace(/[^a-zA-Z0-9]/g, '').trim() || null;

    const filaPerfil: Record<string, unknown> = {
      correo: correoLimpio,
      nombre_completo: String(datosPerfil.nombre_completo ?? '').trim(),
      rol: datosPerfil.rol || 'funcionario',
      telefono: telefonoLimpio,
      documento: documentoLimpio,
      fecha_nacimiento: datosPerfil.fecha_nacimiento || null,
      pais_origen: datosPerfil.rol === 'funcionario' ? datosPerfil.pais_origen || 'Brasil' : null,
      pais_residencia: datosPerfil.rol === 'funcionario' ? datosPerfil.pais_residencia || 'Brasil' : null,
      es_aspirante: datosPerfil.rol === 'funcionario' && Boolean(datosPerfil.es_aspirante),
      apodo: datosPerfil.rol === 'funcionario' ? String(datosPerfil.apodo ?? '').trim() || null : null,
      modalidad_comercial: ['tienda', 'oficina'].includes(datosPerfil.rol)
        ? datosPerfil.modalidad_comercial || 'Ambos'
        : null,
      verificado: false,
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

    // 2. Si hay sesión activa inmediata (sin confirmación de email pendiente), guardamos/actualizamos en "perfiles"
    if (data.user && data.session) {
      const { error: errorPerfil } = await this.sb
        .from('perfiles')
        .upsert([{ id: data.user.id, ...filaPerfil }], { onConflict: 'id' });

      if (errorPerfil) throw errorPerfil;
      await this.cargarPerfil(data.user.id);
    }

    return data;
  }

  // Login con Turnstile
  async login(email: string, password: string, captchaToken?: string) {
    const { data, error } = await this.sb.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
      options: {
        captchaToken,
      },
    });

    if (error) throw error;

    if (data.user) {
      await this.cargarPerfil(data.user.id);
    }

    return data;
  }

  async cerrarSesion() {
    await this.sb.auth.signOut();
    this.usuarioAuth.set(null);
    this.perfil.set(null);
  }
}