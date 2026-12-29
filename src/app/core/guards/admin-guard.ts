import { PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CanActivateFn, Router } from '@angular/router';
import { SupabaseService } from '../services/supabase.service';
import { AuthService } from '../services/auth.service';

/**
 * Sólo deja pasar a administradores (RPC `es_admin` / tabla `administradores`).
 *   { path: 'admin/suscripciones', component: AdminSuscripcionesComponent, canActivate: [adminGuard] }
 *
 * Es una comodidad de interfaz. La protección real está en la base de datos y en la
 * Edge Function `verificar-suscripcion`, que comprueban permisos de administrador.
 */
export const adminGuard: CanActivateFn = async () => {
  if (!isPlatformBrowser(inject(PLATFORM_ID))) {
    return true;
  }

  const router = inject(Router);
  const authService = inject(AuthService);
  const db = inject(SupabaseService).supabase;

  try {
    await authService.esperarSesionHidratada();
    const { data: { session }, error: sessionError } = await db.auth.getSession();
    if (sessionError || !session?.user) {
      return router.createUrlTree(['/login']);
    }

    const { data, error } = await db.rpc('es_admin');
    if (error) {
      console.error('Error comprobando es_admin:', error);
      return router.createUrlTree(['/feed']);
    }

    return data === true ? true : router.createUrlTree(['/feed']);
  } catch (err) {
    console.error('Error inesperado en adminGuard:', err);
    return router.createUrlTree(['/feed']);
  }
};