import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';

export const MOTIVOS_DENUNCIA = [
  'Condiciones engañosas o falsas',
  'Insultos, acoso o falta de respeto',
  'Spam o intento de estafa',
  'Incumplimiento grave de acuerdo',
  'Perfil o documento falso',
  'Otro motivo',
] as const;

export interface EnviarDenunciaParams {
  denunciadoId: string;
  motivo: string;
  detalle?: string | null;
  publicacionId?: string | null;
  contexto?: string | null;
}

@Injectable({ providedIn: 'root' })
export class DenunciasService {
  constructor(private supabaseService: SupabaseService) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  async enviar(params: EnviarDenunciaParams): Promise<void> {
    const { data: { user } } = await this.db.auth.getUser();
    if (!user?.id) {
      throw new Error('Debes iniciar sesión para enviar una denuncia.');
    }
    if (!params.denunciadoId || params.denunciadoId === user.id) {
      throw new Error('No puedes denunciar tu propio perfil.');
    }

    const texto = String(params.detalle ?? '').trim();
    const prefijo = String(params.contexto ?? '').trim();
    const detalleFinal = [prefijo ? `[${prefijo}]` : '', texto]
      .filter(Boolean)
      .join(' ')
      .slice(0, 500) || null;

    const { error } = await this.db.from('denuncias').insert({
      denunciador_id: user.id,
      denunciado_id: params.denunciadoId,
      publicacion_id: params.publicacionId ?? null,
      motivo: params.motivo,
      detalle: detalleFinal,
      estado: 'pendiente',
    });

    if (error) throw error;
  }
}
