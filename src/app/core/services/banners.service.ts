import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { comprimirImagen, validarImagen } from '../utils/imagenes';

export interface BannerPatrocinado {
  id: string;
  titulo: string;
  imagen_url: string;
  imagen_ruta?: string | null;
  destino_url: string;
  activo: boolean;
  inicia_en: string;
  vence_en: string;
  orden: number;
  impresiones: number;
  clics: number;
  creado_en: string;
}

export interface BannerPayload {
  titulo: string;
  imagen_url: string;
  imagen_ruta?: string | null;
  destino_url: string;
  activo: boolean;
  inicia_en: string;
  vence_en: string;
  orden: number;
}

const BUCKET_BANNERS = 'banners-patrocinados';

@Injectable({ providedIn: 'root' })
export class BannersService {
  private impresionesRegistradas = new Set<string>();

  constructor(private supabaseService: SupabaseService) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  /** Banners activos y vigentes para el feed público. */
  async listarVigentes(): Promise<BannerPatrocinado[]> {
    const ahoraIso = new Date().toISOString();
    const { data, error } = await this.db
      .from('banners_patrocinados')
      .select('id, titulo, imagen_url, imagen_ruta, destino_url, activo, inicia_en, vence_en, orden, impresiones, clics, creado_en')
      .eq('activo', true)
      .lte('inicia_en', ahoraIso)
      .gt('vence_en', ahoraIso)
      .order('orden', { ascending: true })
      .order('creado_en', { ascending: false })
      .limit(20);

    if (error) {
      console.warn('No se pudieron cargar banners patrocinados:', error);
      return [];
    }
    return (data ?? []) as BannerPatrocinado[];
  }

  /** Lista completa para administración. */
  async listarAdmin(): Promise<BannerPatrocinado[]> {
    const { data, error } = await this.db
      .from('banners_patrocinados')
      .select('id, titulo, imagen_url, imagen_ruta, destino_url, activo, inicia_en, vence_en, orden, impresiones, clics, creado_en')
      .order('orden', { ascending: true })
      .order('creado_en', { ascending: false });

    if (error) throw error;
    return (data ?? []) as BannerPatrocinado[];
  }

  /** Comprime y sube una imagen ligera (<220 KB objetivo) al bucket público de banners. */
  async subirImagen(archivo: File): Promise<{ url: string; ruta: string }> {
    const errorValidacion = validarImagen(archivo, 5 * 1024 * 1024);
    if (errorValidacion) throw new Error(errorValidacion);

    const optimizada = await comprimirImagen(archivo, {
      maxAncho: 640,
      maxAlto: 360,
      pesoObjetivo: 220 * 1024,
    });

    const ext = optimizada.type === 'image/webp' ? 'webp' : 'jpg';
    const nombre = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const ruta = `banners/${nombre}`;

    const { error: upErr } = await this.db.storage
      .from(BUCKET_BANNERS)
      .upload(ruta, optimizada, {
        contentType: optimizada.type,
        cacheControl: '3600',
        upsert: false,
      });

    if (upErr) throw upErr;

    const { data: pub } = this.db.storage.from(BUCKET_BANNERS).getPublicUrl(ruta);
    return { url: pub.publicUrl, ruta };
  }

  async crear(payload: BannerPayload): Promise<BannerPatrocinado> {
    const { data, error } = await this.db
      .from('banners_patrocinados')
      .insert(payload)
      .select()
      .single();
    if (error) throw error;
    return data as BannerPatrocinado;
  }

  async actualizar(id: string, cambios: Partial<BannerPayload>): Promise<void> {
    const { data, error } = await this.db
      .from('banners_patrocinados')
      .update(cambios)
      .eq('id', id)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('No se encontró el anuncio o no tienes permiso para actualizarlo.');
  }

  async eliminar(banner: Pick<BannerPatrocinado, 'id' | 'imagen_ruta'>): Promise<void> {
    const { data, error } = await this.db
      .from('banners_patrocinados')
      .delete()
      .eq('id', banner.id)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('No se encontró el anuncio o no tienes permiso para eliminarlo.');

    if (banner.imagen_ruta) {
      await this.db.storage.from(BUCKET_BANNERS).remove([banner.imagen_ruta]);
    }
  }

  /** Registra impresiones de forma no bloqueante, evitando duplicados dentro de la misma carga. */
  registrarImpresiones(ids: string[]): void {
    const nuevos = ids.filter(id => id && !this.impresionesRegistradas.has(id));
    if (!nuevos.length) return;
    for (const id of nuevos) this.impresionesRegistradas.add(id);

    void this.db.rpc('registrar_impresion_banners', { p_ids: nuevos }).then(({ error }) => {
      if (error) {
        for (const id of nuevos) this.impresionesRegistradas.delete(id);
      }
    });
  }

  /** Registra un clic de forma no bloqueante sin frenar la navegación externa. */
  registrarClic(id: string): void {
    if (!id) return;
    void this.db.rpc('registrar_clic_banner', { p_banner_id: id });
  }
}
