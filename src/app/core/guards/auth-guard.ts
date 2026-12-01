import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SupabaseService } from '../services/supabase.service';

export const authGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const db = inject(SupabaseService).supabase;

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

  return session ? true : router.createUrlTree(['/login']);
};