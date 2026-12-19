import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { createClient, SupabaseClient, SupportedStorage } from '@supabase/supabase-js';
import { environment } from '../../../enviroments/enviroment';

const CLAVE_MANTENER_SESION = 'prontoya_mantener_sesion';
const CLAVE_ULTIMO_EMAIL = 'prontoya_ultimo_email';

export function obtenerPreferenciaMantenerSesion(): boolean {
  if (typeof window === 'undefined') return true;
  return localStorage.getItem(CLAVE_MANTENER_SESION) !== '0';
}

export function guardarPreferenciaMantenerSesion(mantener: boolean): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(CLAVE_MANTENER_SESION, mantener ? '1' : '0');
  if (!mantener) {
    // Limpia cualquier token previo persistente en localStorage cuando se elige sesión temporal
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
        localStorage.removeItem(k);
      }
    }
  }
}

export function obtenerUltimoCorreoRecordado(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem(CLAVE_ULTIMO_EMAIL) ?? '';
}

export function guardarUltimoCorreoRecordado(email: string | null): void {
  if (typeof window === 'undefined') return;
  const limpio = (email ?? '').trim().toLowerCase();
  if (limpio) {
    localStorage.setItem(CLAVE_ULTIMO_EMAIL, limpio);
  } else {
    localStorage.removeItem(CLAVE_ULTIMO_EMAIL);
  }
}

function crearStorageDinamico(esNavegador: boolean): SupportedStorage | undefined {
  if (!esNavegador) return undefined;
  return {
    getItem: (key: string) => {
      const activo = obtenerPreferenciaMantenerSesion() ? localStorage : sessionStorage;
      const secundario = obtenerPreferenciaMantenerSesion() ? sessionStorage : localStorage;
      return activo.getItem(key) ?? secundario.getItem(key);
    },
    setItem: (key: string, value: string) => {
      if (obtenerPreferenciaMantenerSesion()) {
        sessionStorage.removeItem(key);
        localStorage.setItem(key, value);
      } else {
        localStorage.removeItem(key);
        sessionStorage.setItem(key, value);
      }
    },
    removeItem: (key: string) => {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    },
  };
}

@Injectable({
  providedIn: 'root',
})
export class SupabaseService {
  public supabase: SupabaseClient;

  constructor() {
    const esNavegador = isPlatformBrowser(inject(PLATFORM_ID));
    this.supabase = createClient(environment.supabaseUrl, environment.supabaseKey, {
      auth: {
        storage: crearStorageDinamico(esNavegador),
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: esNavegador,
      },
    });
  }
}