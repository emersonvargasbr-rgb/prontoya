import { PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CanActivateFn, Router } from '@angular/router';
import { SupabaseService } from '../services/supabase.service';
import { AuthService } from '../services/auth.service';

export const roleGuard: CanActivateFn = async (route) => {
  if (!isPlatformBrowser(inject(PLATFORM_ID))) {
    return true;
  }

  const router = inject(Router);
  const authService = inject(AuthService);
  const db = inject(SupabaseService).supabase;
  const expectedRole = route.data?.['expectedRole'];

  await authService.esperarSesionHidratada();
  let { data: { session } } = await db.auth.getSession();

  if (!session) {
    session = await new Promise((resolve) => {
      let resuelto = false;
      const finalizar = (s: typeof session) => {
        if (resuelto) return;
        resuelto = true;
        clearTimeout(timer);
        subscription.unsubscribe();
        resolve(s);
      };

      const { data: { subscription } } = db.auth.onAuthStateChange((event, currentSession) => {
        if (currentSession) {
          finalizar(currentSession);
        } else if (event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') {
          finalizar(null);
        }
      });

      const timer = setTimeout(() => finalizar(null), 2500);
    });
  }

  if (!session?.user) {
    return router.createUrlTree(['/login']);
  }

  const { data: perfil, error } = await db
    .from('perfiles')
    .select('rol')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error || !perfil) {
    return router.createUrlTree(['/feed']);
  }

  if (!expectedRole || perfil.rol === expectedRole) {
    return true;
  }

  return router.createUrlTree(['/feed']);
};