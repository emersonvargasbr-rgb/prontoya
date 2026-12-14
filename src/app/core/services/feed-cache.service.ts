import { Injectable } from '@angular/core';

interface CacheEntry<T extends object> {
  t: number;
  lista: T[];
  vips: T[];
}

@Injectable({ providedIn: 'root' })
export class FeedCacheService {
  private readonly cache = new Map<string, CacheEntry<object>>();
  private readonly vigenciaMs = 10 * 60 * 1000;

  get<T extends object>(clave: string): { t: number; lista: T[]; vips: T[] } | null {
    const entrada = this.cache.get(clave);
    if (!entrada) return null;
    if (Date.now() - entrada.t > this.vigenciaMs) {
      this.cache.delete(clave);
      return null;
    }
    return entrada as CacheEntry<T>;
  }

  set<T extends object>(clave: string, lista: T[], vips: T[]): void {
    this.cache.set(clave, { t: Date.now(), lista, vips });
  }

  clear(): void {
    this.cache.clear();
  }
}
