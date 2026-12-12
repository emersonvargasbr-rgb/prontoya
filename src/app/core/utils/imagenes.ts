export const FORMATOS_IMAGEN_VALIDOS = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface OpcionesCompresion {
  maxBytesEntrada?: number;
  maxAncho?: number;
  maxAlto?: number;
  pesoObjetivo?: number;
  recortar?: boolean;
}

const MB = 1024 * 1024;

export function validarImagen(
  archivo: File,
  maxBytesEntrada = 8 * MB,
): string | null {
  if (!FORMATOS_IMAGEN_VALIDOS.includes(archivo.type as (typeof FORMATOS_IMAGEN_VALIDOS)[number])) {
    return 'La imagen debe estar en formato JPG, PNG o WebP.';
  }
  if (archivo.size > maxBytesEntrada) {
    const mb = Math.round(maxBytesEntrada / MB);
    return `La imagen supera el límite máximo de ${mb} MB.`;
  }
  return null;
}

function blobToCanvas(
  canvas: HTMLCanvasElement,
  tipo: 'image/webp' | 'image/jpeg',
  calidad: number,
): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, tipo, calidad));
}

export async function comprimirImagen(
  archivo: File,
  opciones: OpcionesCompresion = {},
): Promise<File> {
  const maxAncho = opciones.maxAncho ?? 1280;
  const maxAlto = opciones.maxAlto ?? maxAncho;
  const pesoObjetivo = opciones.pesoObjetivo ?? MB;
  const objectUrl = URL.createObjectURL(archivo);

  try {
    const imagen = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('La imagen no se pudo leer.'));
      img.src = objectUrl;
    });

    let ancho = imagen.naturalWidth;
    let alto = imagen.naturalHeight;
    if (!ancho || !alto) throw new Error('La imagen no tiene dimensiones válidas.');

    const escala = Math.min(1, maxAncho / ancho, maxAlto / alto);
    let destinoAncho = Math.max(1, Math.round(ancho * escala));
    let destinoAlto = Math.max(1, Math.round(alto * escala));

    let mejor: File | null = null;

    for (let intento = 0; intento < 4; intento++) {
      const canvas = document.createElement('canvas');
      canvas.width = destinoAncho;
      canvas.height = destinoAlto;
      const contexto = canvas.getContext('2d', { alpha: false });
      if (!contexto) throw new Error('Canvas no disponible.');

      contexto.fillStyle = '#ffffff';
      contexto.fillRect(0, 0, destinoAncho, destinoAlto);

      if (opciones.recortar) {
        const escalaRecorte = Math.max(destinoAncho / ancho, destinoAlto / alto);
        const fuenteAncho = destinoAncho / escalaRecorte;
        const fuenteAlto = destinoAlto / escalaRecorte;
        const fuenteX = (ancho - fuenteAncho) / 2;
        const fuenteY = (alto - fuenteAlto) / 2;
        contexto.drawImage(imagen, fuenteX, fuenteY, fuenteAncho, fuenteAlto, 0, 0, destinoAncho, destinoAlto);
      } else {
        contexto.drawImage(imagen, 0, 0, destinoAncho, destinoAlto);
      }

      const calidad = [0.82, 0.72, 0.65, 0.55][intento];
      let blob = await blobToCanvas(canvas, 'image/webp', calidad);
      if (!blob || blob.type === 'image/png') {
        blob = await blobToCanvas(canvas, 'image/jpeg', calidad);
      }
      if (!blob) throw new Error('No se pudo comprimir la imagen.');

      const tipo = blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
      const extension = tipo === 'image/jpeg' ? 'jpg' : 'webp';
      const base = archivo.name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_');
      const salida = new File([blob], `${base || 'imagen'}-optimizada.${extension}`, {
        type: tipo,
        lastModified: Date.now(),
      });

      mejor = salida;
      if (salida.size <= pesoObjetivo) break;

      destinoAncho = Math.max(320, Math.round(destinoAncho * 0.85));
      destinoAlto = Math.max(320, Math.round(destinoAlto * 0.85));
    }

    return mejor ?? archivo;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
