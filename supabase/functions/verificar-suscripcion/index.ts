// Supabase Edge Function (Deno) - SOLO ADMINISTRADORES.
//
// Despliegue:
//   supabase functions deploy verificar-suscripcion
//   supabase secrets set BINANCE_API_KEY=xxxx BINANCE_API_SECRET=yyyy
//
// La clave de Binance debe ser de SOLO LECTURA (sin trading ni retiros), creada en la cuenta que
// recibe los pagos. Nunca la pongas en el código ni en el navegador.
//
// Qué hace: busca el código (referencia_pago) en el historial de Binance Pay de tu cuenta y compara
// existencia, moneda, monto y, si el usuario lo indicó, quién pagó. Guarda el resultado en
// suscripciones.verificacion. NO aprueba, salvo que config_cobro.auto_aprobar = true.
//
// Límites conocidos:
//  * Binance Pay History pesa 3000 por UID: no la llames en bucle (máx. unas pocas veces por minuto).
//  * Si api.binance.com responde 451, la IP de salida de la función está en un país restringido.
//  * La forma exacta de `payerInfo` no se verificó con una transacción real: pruébalo y ajusta pagadorCoincide().
//  * El historial cubre como máximo 90 días.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const BINANCE = 'https://api.binance.com';
const MONEDAS = ['USDT', 'USDC'];

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function firmar(secreto: string, mensaje: string): Promise<string> {
  const clave = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const firma = await crypto.subtle.sign('HMAC', clave, new TextEncoder().encode(mensaje));
  return [...new Uint8Array(firma)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface ResultadoBinance {
  ok: boolean;
  statusHttp: number;
  binanceCode: string | null;
  binanceMsg: string | null;
  data: any[];
  errorDetalle?: string;
}

/** Historial de Binance Pay de la cuenta que cobra con diagnóstico explícito. */
async function historialPay(desde: number, hasta: number): Promise<ResultadoBinance> {
  const apiKey = Deno.env.get('BINANCE_API_KEY');
  const secreto = Deno.env.get('BINANCE_API_SECRET');
  if (!apiKey || !secreto) {
    console.error('[verificar-suscripcion] Faltan secretos BINANCE_API_KEY / BINANCE_API_SECRET');
    return {
      ok: false,
      statusHttp: 0,
      binanceCode: 'MISSING_SECRETS',
      binanceMsg: 'Faltan credenciales BINANCE_API_KEY o BINANCE_API_SECRET en Supabase.',
      data: [],
    };
  }
  try {
    const qs = new URLSearchParams({
      startTime: String(desde),
      endTime: String(hasta),
      limit: '100',
      recvWindow: '10000',
      timestamp: String(Date.now()),
    });
    const firma = await firmar(secreto, qs.toString());
    const r = await fetch(`${BINANCE}/sapi/v1/pay/transactions?${qs}&signature=${firma}`, {
      headers: { 'X-MBX-APIKEY': apiKey },
      signal: AbortSignal.timeout(8000),
    });
    const rawText = await r.text();
    let cuerpo: any = null;
    try {
      cuerpo = JSON.parse(rawText);
    } catch {
      cuerpo = null;
    }

    const binanceCode = cuerpo?.code !== undefined ? String(cuerpo.code) : null;
    const binanceMsg = cuerpo?.message ?? cuerpo?.msg ?? null;

    if (!r.ok) {
      console.error('[verificar-suscripcion] Binance HTTP error', {
        statusHttp: r.status,
        binanceCode,
        binanceMsg,
        raw: rawText.slice(0, 500),
      });
      return {
        ok: false,
        statusHttp: r.status,
        binanceCode,
        binanceMsg: binanceMsg ?? rawText.slice(0, 200),
        data: [],
        errorDetalle: `HTTP ${r.status}${binanceCode ? ` (${binanceCode})` : ''}`,
      };
    }

    // Binance SAPI puede devolver HTTP 200 con code != '000000' o success === false
    if (cuerpo && ((binanceCode && binanceCode !== '000000') || cuerpo.success === false)) {
      console.error('[verificar-suscripcion] Binance API error en cuerpo', {
        statusHttp: r.status,
        binanceCode,
        binanceMsg,
      });
      return {
        ok: false,
        statusHttp: r.status,
        binanceCode,
        binanceMsg: binanceMsg ?? 'Error devuelto por Binance Pay',
        data: [],
        errorDetalle: `Binance ${binanceCode ?? 'ERROR'}: ${binanceMsg ?? 'Sin detalle'}`,
      };
    }

    const data = Array.isArray(cuerpo?.data) ? cuerpo.data : [];
    console.info('[verificar-suscripcion] Binance OK', {
      statusHttp: r.status,
      binanceCode: binanceCode ?? '000000',
      desdeIso: new Date(desde).toISOString(),
      hastaIso: new Date(hasta).toISOString(),
      totalMovimientos: data.length,
      ultimosMovimientos: data.slice(0, 10).map((t: any) => ({
        transactionId: t.transactionId ?? null,
        orderId: t.orderId ?? null,
        prepayId: t.prepayId ?? null,
        merchantTradeNo: t.merchantTradeNo ?? null,
        transactionType: t.transactionType ?? null,
        amount: t.amount ?? null,
        currency: t.currency ?? null,
        transactionTime: t.transactionTime ?? null,
        payerBinanceId: t.payerInfo?.binanceId ?? t.payerInfo?.accountId ?? t.payerInfo?.payerId ?? null,
      })),
    });

    return {
      ok: true,
      statusHttp: r.status,
      binanceCode: binanceCode ?? '000000',
      binanceMsg,
      data,
    };
  } catch (e: any) {
    console.error('[verificar-suscripcion] Excepción consultando Binance', e);
    return {
      ok: false,
      statusHttp: 0,
      binanceCode: 'FETCH_ERROR',
      binanceMsg: e?.message ?? String(e),
      data: [],
    };
  }
}

function normalizarIdTx(v: unknown): string {
  return String(v ?? '').trim().replace(/^#/, '').toLowerCase();
}

function idsDeTransaccion(t: any): string[] {
  return [t?.transactionId, t?.orderId, t?.prepayId, t?.merchantTradeNo, t?.id]
    .map(normalizarIdTx)
    .filter(Boolean);
}

function normalizarNombre(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

interface ResultadoIdentidad {
  uidOk: boolean | null;
  nombreOk: boolean | null;
  pagadorOk: boolean | null;
  detalle: string | null;
}

/** Separa la validación de UID (exacto) vs nombre normalizado para no rechazar en bloque por diferencias de alias. */
function evaluarIdentidadPagador(tx: any, declarado: string | null, nombrePerfil: string | null): ResultadoIdentidad {
  const info = tx.payerInfo ?? {};
  const cuentaDeclarada = declarado ? normalizarIdTx(declarado) : '';
  const cuentas = [info.binanceId, info.accountId, info.email, info.payerId]
    .filter(Boolean)
    .map((v: unknown) => normalizarIdTx(v));

  let uidOk: boolean | null = null;
  if (cuentaDeclarada) {
    uidOk = cuentas.length === 0 ? null : cuentas.includes(cuentaDeclarada);
  }

  const nombres = [info.name, info.nickname, info.realName, info.payerName]
    .filter(Boolean)
    .map(normalizarNombre)
    .filter(Boolean);
  const nombreEsperado = normalizarNombre(nombrePerfil);
  let nombreOk: boolean | null = null;
  if (nombreEsperado) {
    nombreOk = nombres.length === 0 ? null : nombres.includes(nombreEsperado);
  }

  // Si el UID coincide exactamente, priorizamos el UID aunque el nombre/alias varíe.
  if (uidOk === true) {
    return {
      uidOk,
      nombreOk,
      pagadorOk: true,
      detalle: nombreOk === false ? 'UID de Binance coincide (el nombre/alias en Binance difiere del perfil).' : null,
    };
  }
  if (uidOk === false) {
    return {
      uidOk,
      nombreOk,
      pagadorOk: false,
      detalle: 'El Binance UID/correo del pagador en Binance no coincide con el declarado en la solicitud.',
    };
  }
  // Sin UID declarado o sin UID en respuesta de Binance: evaluar nombre sin bloquear si falta dato
  if (nombreOk === false) {
    return {
      uidOk,
      nombreOk,
      pagadorOk: null,
      detalle: 'El nombre en Binance difiere del perfil (sin UID para confirmar). Revisar manualmente.',
    };
  }
  return {
    uidOk,
    nombreOk,
    pagadorOk: nombreOk === true ? true : null,
    detalle: null,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const cliente = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: { user } } = await cliente.auth.getUser();
    if (!user) return json({ error: 'Debes iniciar sesión.' }, 401);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    // Sólo administradores
    const { data: esAdmin } = await admin.from('administradores').select('perfil_id').eq('perfil_id', user.id).maybeSingle();
    if (!esAdmin) return json({ error: 'No autorizado.' }, 403);

    const { suscripcion_id } = await req.json().catch(() => ({}));
    const { data: s } = await admin.from('suscripciones').select('*').eq('id', suscripcion_id).maybeSingle();
    if (!s) return json({ error: 'La suscripción no existe.' }, 404);
    if (s.estado !== 'Pendiente') return json({ error: 'La solicitud ya fue resuelta.' }, 409);
    if (!s.referencia_pago) return json({ error: 'La solicitud no trae código de transacción.' }, 422);
    if (!s.monto_usdt || Number(s.monto_usdt) <= 0) return json({ error: 'La solicitud no tiene un monto válido.' }, 422);

    const { data: config } = await admin.from('config_cobro').select('*').eq('id', true).single();
    const tolerancia = Number(config?.tolerancia ?? 0.01);
    const { data: perfil } = await admin.from('perfiles').select('nombre_completo').eq('id', s.perfil_id).maybeSingle();
    const { data: usosReferencia } = await admin
      .from('suscripciones')
      .select('id, estado')
      .neq('id', s.id)
      .eq('referencia_pago', s.referencia_pago)
      .in('estado', ['Pendiente', 'Activa'])
      .limit(1);
    const codigoYaUsado = Array.isArray(usosReferencia) && usosReferencia.length > 0;

    // ---- consulta a Binance (ventana ampliada: 48h antes de crear la solicitud hasta ahora, máx. 89 días)
    const ahora = Date.now();
    const creadoMs = new Date(s.created_at).getTime();
    const desde = Math.max(creadoMs - 48 * 3_600_000, ahora - 89 * 86_400_000);
    const resBinance = await historialPay(desde, ahora);
    const refBuscada = normalizarIdTx(s.referencia_pago);
    const esperado = Number(s.monto_usdt);
    const pagadorDeclarado = normalizarIdTx(s.binance_pagador);

    let v: Record<string, unknown>;
    if (!resBinance.ok) {
      const esAuthOFirma = resBinance.statusHttp === 401 || resBinance.statusHttp === 403 || resBinance.binanceCode === '-2015' || resBinance.binanceCode === '-1022';
      const esRateLimit = resBinance.statusHttp === 418 || resBinance.statusHttp === 429;
      const esRegion = resBinance.statusHttp === 451;
      const detalle = esAuthOFirma
        ? 'Error de autenticación o firma en Binance API (revisa permisos/IP de BINANCE_API_KEY).'
        : esRateLimit
          ? 'Límite de peticiones de Binance alcanzado (rate-limit). Espera unos segundos e intenta de nuevo.'
          : esRegion
            ? 'Binance bloqueó la IP de salida de la función (HTTP 451).'
            : 'No se pudo consultar Binance Pay en este momento.';

      v = {
        estado: 'no_disponible',
        status_http: resBinance.statusHttp,
        binance_code: resBinance.binanceCode,
        binance_msg: resBinance.binanceMsg,
        mensaje: `${detalle}${resBinance.errorDetalle ? ` [${resBinance.errorDetalle}]` : ''}`,
      };
    } else {
      const historial = resBinance.data;
      const tx = historial.find((t: any) => idsDeTransaccion(t).includes(refBuscada));
      if (codigoYaUsado) {
        v = {
          estado: 'no_coincide',
          pagador_ok: null,
          monto_recibido: null,
          moneda: null,
          monto_esperado: esperado,
          mensaje: 'Este código de transacción ya fue usado en otra suscripción. Posible comprobante reutilizado; exige una captura original y rechaza si no puede verificarse.',
        };
      } else if (!tx) {
        // ¿Los campos venían invertidos? (ej: orderId/txId pegado en binance_pagador y alias en referencia_pago)
        const txInvertida = pagadorDeclarado
          ? historial.find((t: any) => {
              if (!idsDeTransaccion(t).includes(pagadorDeclarado)) return false;
              const m = Number(t.amount ?? 0);
              const mon = String(t.currency ?? '').toUpperCase();
              return MONEDAS.includes(mon) && m > 0 && m >= esperado * (1 - tolerancia);
            })
          : undefined;

        if (txInvertida) {
          const montoInv = Number(txInvertida.amount);
          console.warn('[verificar-suscripcion] Campos invertidos detectados', {
            suscripcion_id: s.id,
            referencia_pago: s.referencia_pago,
            binance_pagador: s.binance_pagador,
            tx_id_encontrado: txInvertida.transactionId ?? null,
            order_id_encontrado: txInvertida.orderId ?? null,
            monto_recibido: montoInv,
            moneda: txInvertida.currency,
          });
          v = {
            estado: 'campos_invertidos',
            campos_invertidos: true,
            moneda_ok: true,
            monto_ok: true,
            pagador_ok: null,
            monto_recibido: montoInv,
            moneda: txInvertida.currency,
            monto_esperado: esperado,
            fecha_tx: txInvertida.transactionTime ?? null,
            tx_id_encontrado: txInvertida.transactionId ?? txInvertida.orderId ?? null,
            order_id_encontrado: txInvertida.orderId ?? null,
            tipo_tx: txInvertida.transactionType ?? null,
            status_http: resBinance.statusHttp,
            binance_code: resBinance.binanceCode,
            total_movimientos_ventana: historial.length,
            mensaje: `Campos invertidos detectados: el código "${s.binance_pagador}" coincide con el ${txInvertida.orderId ? 'orderId' : 'txId'} en Binance (${montoInv} ${txInvertida.currency}), pero fue ingresado en "Pagador en Binance" y "${s.referencia_pago}" en "Referencia". Requiere revisión manual antes de aprobar.`,
          };
        } else {
        // Fallback de diagnóstico: buscar coincidencias parciales por monto / UID pagador / fecha
        const coincidenciasParciales = historial
          .map((t: any) => {
            const monto = Number(t.amount ?? 0);
            const moneda = String(t.currency ?? '').toUpperCase();
            const monedaOk = MONEDAS.includes(moneda);
            const montoCercano = monedaOk && monto > 0 && Math.abs(monto - esperado) <= Math.max(tolerancia, 0.02);
            const info = t.payerInfo ?? {};
            const idsPagador = [info.binanceId, info.accountId, info.payerId].map(normalizarIdTx).filter(Boolean);
            const uidCoincide = Boolean(pagadorDeclarado && idsPagador.includes(pagadorDeclarado));
            const txTime = Number(t.transactionTime ?? 0);
            const fechaCercana = txTime > 0 && Math.abs(txTime - creadoMs) <= 48 * 3_600_000;

            const motivos: string[] = [];
            if (uidCoincide) motivos.push(`UID pagador (${s.binance_pagador})`);
            if (montoCercano) motivos.push(`Monto ${monto} ${moneda}`);
            if (fechaCercana && (uidCoincide || montoCercano)) motivos.push('Fecha cercana');

            if (!uidCoincide && !montoCercano) return null;
            return {
              transactionId: t.transactionId ?? null,
              orderId: t.orderId ?? null,
              prepayId: t.prepayId ?? null,
              merchantTradeNo: t.merchantTradeNo ?? null,
              transactionType: t.transactionType ?? null,
              amount: monto,
              currency: moneda,
              transactionTime: txTime ? new Date(txTime).toISOString() : null,
              payerBinanceId: info.binanceId ?? info.accountId ?? info.payerId ?? null,
              payerName: info.name ?? info.nickname ?? null,
              motivos,
              score: (uidCoincide ? 2 : 0) + (montoCercano ? 2 : 0) + (fechaCercana ? 1 : 0),
            };
          })
          .filter(Boolean)
          .sort((a: any, b: any) => b.score - a.score)
          .slice(0, 5);

        console.warn('[verificar-suscripcion] Referencia exacta no encontrada', {
          suscripcion_id: s.id,
          referencia_pago: s.referencia_pago,
          binance_pagador: s.binance_pagador,
          monto_esperado: esperado,
          totalMovimientosEnVentana: historial.length,
          coincidenciasParciales,
        });

        v = {
          estado: 'no_encontrado',
          status_http: resBinance.statusHttp,
          binance_code: resBinance.binanceCode,
          total_movimientos_ventana: historial.length,
          coincidencias_parciales: coincidenciasParciales,
          mensaje: coincidenciasParciales.length > 0
            ? `El código "${s.referencia_pago}" no coincidió exactamente, pero hay ${coincidenciasParciales.length} movimiento(s) parecido(s) por monto, UID o fecha en Binance Pay. Revisa el diagnóstico abajo.`
            : `Ese código no aparece entre los ${historial.length} movimientos de Binance Pay de las últimas 48h. Puede ser un tipo de transferencia fuera de Pay (ej. Spot/Funding/C2C) o un ID distinto al transactionId/orderId.`,
        };
        }
      } else {
        const monto = Number(tx.amount);
        const monedaOk = MONEDAS.includes(String(tx.currency).toUpperCase());
        const montoOk = monto > 0 && monto >= esperado * (1 - tolerancia);
        const identidad = evaluarIdentidadPagador(tx, s.binance_pagador, perfil?.nombre_completo ?? null);
        const esTercero = Boolean(s.requiere_revision_tercero);
        const movimientoOk = monedaOk && montoOk;
        const todoOk = movimientoOk && (esTercero ? true : identidad.pagadorOk !== false);

        const estadoVerif = !movimientoOk
          ? 'no_coincide'
          : esTercero
            ? 'revision_tercero'
            : identidad.pagadorOk === false
              ? 'no_coincide'
              : 'coincide';

        const mensaje = estadoVerif === 'revision_tercero'
          ? `Movimiento real encontrado en Binance (${monto} ${tx.currency}), marcado como pago de tercero. Requiere revisión manual del admin.${s.nota_tercero ? ` Nota: ${s.nota_tercero}` : ''}`
          : estadoVerif === 'coincide'
            ? (identidad.detalle ?? (identidad.pagadorOk === null
                ? 'Movimiento y monto confirmados en Binance. Falta UID para confirmar identidad automáticamente.'
                : 'Pago encontrado: movimiento, monto, moneda e identidad coinciden.'))
            : [
                !monedaOk && 'La moneda no es USDT/USDC.',
                !montoOk && `El monto recibido (${monto}) es menor al esperado (${esperado}).`,
                identidad.pagadorOk === false && (identidad.detalle ?? 'El UID del pagador no coincide.'),
              ].filter(Boolean).join(' ');

        v = {
          estado: estadoVerif,
          moneda_ok: monedaOk,
          monto_ok: montoOk,
          uid_ok: identidad.uidOk,
          nombre_ok: identidad.nombreOk,
          pagador_ok: esTercero ? null : identidad.pagadorOk,
          requiere_revision_tercero: esTercero,
          monto_recibido: monto,
          moneda: tx.currency,
          monto_esperado: esperado,
          fecha_tx: tx.transactionTime ?? null,
          tx_id_encontrado: tx.transactionId ?? tx.orderId ?? null,
          order_id_encontrado: tx.orderId ?? null,
          tipo_tx: tx.transactionType ?? null,
          mensaje,
        };
      }
    }
    v.verificado_en = new Date().toISOString();
    const pagoVerificadoOk = v.estado === 'coincide' || v.estado === 'revision_tercero';
    await admin
      .from('suscripciones')
      .update({ verificacion: v, pago_verificado: pagoVerificadoOk })
      .eq('id', s.id);

    // ---- aprobación automática (opcional, desactivada por defecto, nunca auto-aprueba pagos de terceros)
    let aprobada = false;
    if (
      config?.auto_aprobar &&
      !s.requiere_revision_tercero &&
      v.estado === 'coincide' &&
      v.pagador_ok === true &&
      s.estado === 'Pendiente'
    ) {
      const { error } = await admin.rpc('aprobar_suscripcion', {
        sid: s.id,
        nota: 'Aprobada automáticamente tras verificar el pago en Binance.',
      });
      if (error) console.error(error); else aprobada = true;
    }

    return json({ verificacion: v, aprobada });
  } catch (e) {
    console.error(e);
    return json({ error: 'Error inesperado. Intenta de nuevo.' }, 500);
  }
});
