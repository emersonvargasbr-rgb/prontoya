let promesaTurnstile: Promise<void> | null = null;

/**
 * Carga el script de Cloudflare Turnstile bajo demanda en el navegador,
 * evitando descargarlo en rutas públicas como `/` o `/feed`.
 */
export function cargarTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve();
  }
  if ((window as any).turnstile) {
    return Promise.resolve();
  }
  if (promesaTurnstile) {
    return promesaTurnstile;
  }

  promesaTurnstile = new Promise<void>((resolve, reject) => {
    const existente = document.querySelector<HTMLScriptElement>('script[data-turnstile-loader="true"]');
    if (existente) {
      existente.addEventListener('load', () => resolve(), { once: true });
      existente.addEventListener('error', () => reject(new Error('Turnstile no pudo cargarse.')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.dataset['turnstileLoader'] = 'true';
    script.onload = () => resolve();
    script.onerror = () => {
      promesaTurnstile = null;
      reject(new Error('Turnstile no pudo cargarse.'));
    };
    document.head.appendChild(script);
  });

  return promesaTurnstile;
}
