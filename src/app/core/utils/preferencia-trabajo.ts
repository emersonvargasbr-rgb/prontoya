import { SupabaseClient } from '@supabase/supabase-js';

export type FuenteTrabajo = 'postulacion' | 'manual';

const PREFIX = 'prontoya_fuente_trabajo_';

export function leerPreferenciaFuenteLocal(uid?: string | null): FuenteTrabajo | null {
  if (typeof window === 'undefined' || !uid) return null;
  const val = localStorage.getItem(`${PREFIX}${uid}`);
  return val === 'postulacion' || val === 'manual' ? val : null;
}

export function guardarPreferenciaFuenteLocal(uid: string, fuente: FuenteTrabajo): void {
  if (typeof window === 'undefined' || !uid) return;
  localStorage.setItem(`${PREFIX}${uid}`, fuente);
}

export async function guardarPreferenciaFuenteServidor(
  db: SupabaseClient,
  uid: string,
  fuente: FuenteTrabajo,
): Promise<void> {
  guardarPreferenciaFuenteLocal(uid, fuente);
  const { error } = await db
    .from('perfiles')
    .update({ preferencia_fuente_trabajo: fuente })
    .eq('id', uid);
  if (error) {
    console.error('[PreferenciaTrabajo.guardar]', {
      code: error.code,
      message: error.message,
      details: error.details,
    });
    throw error;
  }
}
