import { Component, ElementRef, OnInit, PLATFORM_ID, ViewChild, computed, inject, signal } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { BrasilApi } from '../../../core/services/brasil-api';

import { ROL_ETIQUETA, ROL_PANEL, UI, mensajeAmigable } from '../../../core/utils/helpers';
import {
  AVATAR_ICONOS,
  ItemCosmetico,
  NOMBRE_TIER,
  Rol,
  calcularGamificacion,
  completitud,
  cosmeticoDesbloqueado,
  estiloPortada,
} from '../../../core/utils/gamificacion';
import {
  ESPECIALIDADES_POR_ROL, MAQUINARIA, MODALIDADES_COMERCIALES, PAISES_ORIGEN, ZONAS_CATALOGO,
} from '../../../core/utils/catalogos';
import { IconComponent } from '../../../shared/components/icon.component';
import { AVATAR_PALETAS, AvatarComponent } from '../../../shared/components/avatar.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';
import { PlanService } from '../../../core/services/plan.service';
import { CatalogoService } from '../../../core/services/catalogo.service';
import { SesionService } from '../../../core/services/sesion.service';
import { AuthService } from '../../../core/services/auth.service';
import { CAMPOS_PERFIL_PROPIO, cacheContextos, cachePerfiles } from '../../../core/utils/cache-perfil';


/** Lo que cada tipo de cuenta puede editar. Todo lo demás es del servidor. */
const CAMPOS_COMUNES = [
  'nombre_completo', 'lema', 'bio_taller', 'especialidad_principal', 'zona_ubicacion', 'fecha_nacimiento',
  'color_portada', 'color_texto_portada', 'patron_portada', 'avatar_icono', 'avatar_color', 'avatar_marco',
  'insignias_destacadas', 'maquinas_maneja',
];
const CAMPOS_POR_ROL: Record<Rol, string[]> = {
  oficina:     ['cantidad_maquinas', 'cantidad_operarios', 'cep', 'cnpj', 'modalidad_comercial'],
  tienda:      ['cep', 'cnpj', 'modalidad_comercial'],
  funcionario: ['apodo', 'es_aspirante', 'pais_origen', 'pais_residencia', 'tiene_vehiculo',
    'trabaja_en_casal', 'busca_alojamiento', 'alojamiento_propio', 'modalidad_trabajo'],
};

@Component({
  selector: 'app-editar-perfil',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent, ToastComponent],
  templateUrl: './editar-perfil.component.html',
})
export class EditarPerfilComponent implements OnInit {
  readonly ui = UI;
  readonly zonas = ZONAS_CATALOGO;
  readonly maquinas = MAQUINARIA;
  readonly paises = PAISES_ORIGEN;
  readonly modalidadesComerciales = MODALIDADES_COMERCIALES;
  /** Lo que se ofrece sale del catálogo (código + tabla `cosmeticos` administrada desde el admin). */
  get colores() { return this.catalogo.colores(); }
  get patrones() { return this.catalogo.patrones(); }
  readonly iconos: ItemCosmetico[] = AVATAR_ICONOS;
  get ilustraciones(): ItemCosmetico[] { return this.catalogo.ilustraciones(); }
  get marcos() { return this.catalogo.marcos(); }
  readonly nombreTier = (n: number) => NOMBRE_TIER[n] ?? 'Pro';
  readonly paletas = AVATAR_PALETAS;
  readonly roles = ROL_ETIQUETA;
  readonly estiloPortada = estiloPortada;

  usuarioId = '';
  private readonly esNavegador = isPlatformBrowser(inject(PLATFORM_ID));
  readonly brasilApi = inject(BrasilApi);
  @ViewChild('inputDocumentoVerif') inputDocumentoVerif?: ElementRef<HTMLInputElement>;

  cargando = signal(true);
  guardando = signal(false);
  verificandoDoc = signal(false);
  documentoVerifInput = '';
  aviso = signal<Aviso | null>(null);
  errorGuardado = signal<string | null>(null);
  avisoObsoletos = signal<string | null>(null);
  private timerAviso: ReturnType<typeof setTimeout> | null = null;

  /** Lo que está guardado en la base de datos. */
  base = signal<any>(null);
  suscripcionActiva = signal<any>(null);
  /** Lo que se está editando. */
  form: any = {};
  private original = '';
  errores: Record<string, string> = {};

  docVerificado = computed(() => !!this.base()?.documento_verificado || !!this.base()?.verificado);
  docTipo = computed(() => (this.rol() === 'funcionario' ? 'CPF' : 'CNPJ'));
  rol = computed<Rol>(() => (this.base()?.rol ?? 'funcionario') as Rol);
  seguidoresActuales = computed(() => Number(this.base()?.seguidores_count) || 0);

  /** Rango de cosméticos del plan (1 = gratis/básico, 2 = pro, 3 = gold): viene de planes.limites.cosmeticos, así un plan nuevo del admin funciona sin código. */
  rangoCosmeticosEfectivo = computed<number>(() => Number(this.plan.rangoCosmeticos()) || 1);

  /** El nivel se calcula sobre lo guardado. */
  g = computed(() => (this.base() ? calcularGamificacion(this.base(), this.catalogo.logros()) : null));
  nivel = computed(() => this.g()?.nivel ?? 1);
  ganadas = computed(() => (this.g()?.logros ?? []).filter(l => l.desbloqueada));

  especialidades = computed(() => {
    const lista = ESPECIALIDADES_POR_ROL[this.rol()] ?? [];
    const actual = this.base()?.especialidad_principal;
    return actual && !lista.includes(actual) ? [actual, ...lista] : lista;
  });

  constructor(
    private supabaseService: SupabaseService,
    private router: Router,
    private route: ActivatedRoute,
    readonly plan: PlanService,
    readonly catalogo: CatalogoService,
    private sesion: SesionService,
    private authService: AuthService,
  ) {}

  private get db() { return this.supabaseService.supabase; }

  async ngOnInit() {
    const { data: { user } } = await this.db.auth.getUser();
    if (!user) { this.router.navigate(['/login']); return; }
    this.usuarioId = user.id;
    await Promise.all([this.cargar(), this.cargarSuscripcion(), this.plan.cargar(), this.catalogo.cargar(true)]);
    if (this.base()) {
      this.form = this.extraer(this.base());
      this.original = JSON.stringify(this.form);
      const docInicial = this.base()?.cnpj || this.base()?.documento || '';
      this.documentoVerifInput = docInicial ? this.brasilApi.formatearDocumento(docInicial) : '';
    }
    this.enfocarDocumentoSiCorresponde();
  }

  private enfocarDocumentoSiCorresponde() {
    if (!this.esNavegador) return;
    const frag = this.route.snapshot.fragment;
    const focusParam = this.route.snapshot.queryParamMap.get('focus');
    if (frag === 'verificar-documento' || focusParam === 'documento') {
      setTimeout(() => {
        document.getElementById('verificar-documento')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const input = this.inputDocumentoVerif?.nativeElement;
        if (input && !input.disabled) {
          input.focus({ preventScroll: true });
        }
      }, 80);
    }
  }

  formatearDocumentoVerif() {
    const limpio = this.brasilApi.limpiarDocumento(this.documentoVerifInput);
    if (limpio.length === 11 || limpio.length === 14) {
      this.documentoVerifInput = this.brasilApi.formatearDocumento(limpio);
    }
  }

  async verificarDocumentoEnPerfil() {
    if (this.verificandoDoc()) return;
    const digitos = this.brasilApi.limpiarDocumento(this.documentoVerifInput);
    const esEmp = this.esEmpresa;

    if (esEmp && !this.brasilApi.validarCnpj(digitos)) {
      this.notificar('El CNPJ ingresado no es válido. Revisa los 14 dígitos.', 'error');
      return;
    }
    if (!esEmp && !this.brasilApi.validarCpf(digitos)) {
      this.notificar('El CPF ingresado no es válido. Revisa los 11 dígitos.', 'error');
      return;
    }

    this.verificandoDoc.set(true);
    try {
      let mensajeExito = `${this.docTipo()} verificado correctamente.`;

      if (esEmp) {
        const consulta = await this.brasilApi.consultarDocumento(digitos);
        const situacion = (consulta.situacion ?? '').toUpperCase();
        if (situacion && situacion !== 'ATIVA' && !situacion.includes('SIN CONSULTA')) {
          this.notificar(`El CNPJ figura con situación "${consulta.situacion}". No puede verificarse como activo.`, 'error');
          return;
        }
        if (situacion === 'ATIVA') {
          mensajeExito = 'CNPJ verificado en BrasilAPI.';
        }
      }

      const { data: rpcRes, error } = await this.db.rpc('verificar_documento', { p_documento: digitos });
      if (error) throw error;

      const tipo = (rpcRes as any)?.tipo ?? (esEmp ? 'cnpj' : 'cpf');
      this.documentoVerifInput = this.brasilApi.formatearDocumento(digitos);
      this.base.update(b => ({
        ...b,
        documento: digitos,
        cnpj: esEmp ? digitos : b?.cnpj,
        documento_tipo: tipo,
        documento_verificado: true,
        verificado: true,
        estado_documento: 'verificado',
      }));
      cachePerfiles.delete(this.usuarioId);
      cacheContextos.clear();
      await this.sesion.recargar();
      this.notificar(mensajeExito);
    } catch (e: any) {
      console.error('[EditarPerfil.verificarDocumentoEnPerfil] Error Supabase:', {
        code: e?.code,
        message: e?.message,
        details: e?.details,
      });
      this.notificar(mensajeAmigable(e, `No pudimos verificar tu ${this.docTipo()}. Intenta nuevamente.`), 'error');
    } finally {
      this.verificandoDoc.set(false);
    }
  }

  private async cargar() {
    const [{ data, error }, { data: docsData }, { data: contactoData }] = await Promise.all([
      this.db.from('perfiles')
        .select(CAMPOS_PERFIL_PROPIO)
        .eq('id', this.usuarioId)
        .single(),
      this.db.rpc('obtener_documentos_perfil', { p_perfil_id: this.usuarioId }),
      this.db.rpc('obtener_contacto_seguro', { p_objetivo: this.usuarioId }),
    ]);
    if (error || !data) {
      this.notificar('No se pudo cargar tu perfil.', 'error');
      this.cargando.set(false);
      return;
    }
    const docs = Array.isArray(docsData) ? docsData[0] : docsData;
    const contacto = Array.isArray(contactoData) ? contactoData[0] : contactoData;
    const perfil = {
      ...data,
      documento: docs?.documento ?? null,
      cnpj: docs?.cnpj ?? null,
      fecha_nacimiento: docs?.fecha_nacimiento ?? '',
      cep: contacto?.cep ?? null,
    };
    this.base.set(perfil);
    this.form = this.extraer(perfil);
    this.original = JSON.stringify(this.form);
    this.cargando.set(false);
  }

  private async cargarSuscripcion() {
    const { data } = await this.db
      .from('suscripciones')
      .select('plan_id, estado, inicia_el, expira_el')
      .eq('perfil_id', this.usuarioId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    this.suscripcionActiva.set(data ?? null);
  }

  private extraer(src: any): any {
    const rol = (src.rol ?? 'funcionario') as Rol;
    const out: any = {};
    for (const k of [...CAMPOS_COMUNES, ...CAMPOS_POR_ROL[rol]]) out[k] = src[k] ?? null;
    out.lema = out.lema ?? '';
    out.bio_taller = out.bio_taller ?? '';
    out.color_portada = out.color_portada || '#134e4a';
    out.color_texto_portada = '#ffffff';
    out.patron_portada = out.patron_portada || 'liso';
    // Nunca copiar avatar_svg_id ('tira' o URL de Google) en avatar_icono
    out.avatar_icono = out.avatar_icono || null;
    out.avatar_marco = out.avatar_marco || 'nivel';
    out.insignias_destacadas = [...(out.insignias_destacadas ?? [])];
    out.maquinas_maneja = this.normalizarMaquinas(out.maquinas_maneja);

    const obsoletos: string[] = [];
    const normId = (v: unknown) => String(v ?? '').trim().toLowerCase();
    const filasCat = this.catalogo.filas();
    if (filasCat.length > 0) {
      const tieneEnCat = (tipo: string, val: unknown) => {
        const n = normId(val);
        if (!n) return true;
        return filasCat.some(f => f.tipo === tipo && f.activo !== false && normId(f.id) === n);
      };
      if (!tieneEnCat('color', out.color_portada)) {
        obsoletos.push(`Color "${out.color_portada}"`);
        out.color_portada = '#134e4a';
      }
      if (!tieneEnCat('patron', out.patron_portada)) {
        obsoletos.push(`Patrón "${out.patron_portada}"`);
        out.patron_portada = 'liso';
      }
      if (!tieneEnCat('icono', out.avatar_icono)) {
        obsoletos.push(`Ícono "${out.avatar_icono}"`);
        out.avatar_icono = null;
      }
      if (!tieneEnCat('marco', out.avatar_marco)) {
        obsoletos.push(`Marco "${out.avatar_marco}"`);
        out.avatar_marco = 'nivel';
      }
    }
    this.avisoObsoletos.set(
      obsoletos.length > 0
        ? `Ajustamos automáticamente ${obsoletos.join(', ')} porque ya no está en el catálogo vigente.`
        : null
    );
    if ('cantidad_maquinas' in out) out.cantidad_maquinas = Number(out.cantidad_maquinas) || 0;
    if ('cantidad_operarios' in out) out.cantidad_operarios = Number(out.cantidad_operarios) || 0;
    if ('cep' in out) out.cep = out.cep ?? '';
    if ('cnpj' in out) out.cnpj = out.cnpj ?? '';
    if ('modalidad_comercial' in out) {
      const tipoTienda = String(src.tipo_tienda ?? '').toLowerCase();
      out.modalidad_comercial = out.modalidad_comercial ||
        (['ferinha', 'feirinha'].includes(tipoTienda) ? 'Feirinha' : tipoTienda === 'firma' ? 'Firma' : 'Ambos');
    }
    if ('apodo' in out) out.apodo = out.apodo ?? '';
    if ('fecha_nacimiento' in out) out.fecha_nacimiento = out.fecha_nacimiento ?? '';
    if ('es_aspirante' in out) out.es_aspirante = !!out.es_aspirante;
    if ('pais_origen' in out) out.pais_origen = out.pais_origen || 'Brasil';
    if ('pais_residencia' in out) out.pais_residencia = out.pais_residencia || 'Brasil';
    if ('modalidad_trabajo' in out) out.modalidad_trabajo = out.modalidad_trabajo || 'Individual';
    for (const k of ['tiene_vehiculo', 'trabaja_en_casal', 'busca_alojamiento', 'alojamiento_propio']) {
      if (k in out) out[k] = !!out[k];
    }
    return out;
  }

  get sucio(): boolean { return JSON.stringify(this.form) !== this.original; }

  private compCache: { key: string; val: ReturnType<typeof completitud> } = { key: '', val: { pct: 0, faltan: [] } };
  get comp() {
    const key = JSON.stringify(this.form);
    if (key !== this.compCache.key) {
      this.compCache = { key, val: completitud({ ...this.base(), ...this.form }) };
    }
    return this.compCache.val;
  }

  get esEmpresa(): boolean { return this.rol() === 'tienda' || this.rol() === 'oficina'; }
  get muestraMaquinas(): boolean { return this.rol() === 'oficina' || this.rol() === 'funcionario'; }

  bloqueado(nivelMin: number): boolean { return this.rangoCosmeticosEfectivo() < nivelMin; }

  iconoDesbloqueado(item: ItemCosmetico): boolean {
    return cosmeticoDesbloqueado(item, this.rangoCosmeticosEfectivo(), this.seguidoresActuales());
  }

  progresoSeguidores(meta: number): number {
    if (!meta || meta <= 0) return 100;
    return Math.min(100, Math.round((this.seguidoresActuales() / meta) * 100));
  }

  /** Explica qué necesita exactamente el usuario para desbloquear el avatar. */
  motivoBloqueo(item: ItemCosmetico): string {
    if (this.iconoDesbloqueado(item)) return '';

    const planActual = this.rangoCosmeticosEfectivo();
    const seguidores = this.seguidoresActuales();
    const faltaPlan = planActual < item.nivelMin;
    const metaSeg = item.seguidoresMin ?? 0;
    const faltaSeg = metaSeg > 0 && seguidores < metaSeg;
    const nombrePlanReq = NOMBRE_TIER[item.nivelMin] ?? 'Pro';
    const nombrePlanActual = NOMBRE_TIER[planActual] ?? 'Gratis';

    if (faltaPlan && faltaSeg) {
      const restan = Math.max(0, metaSeg - seguidores);
      return `Requiere plan ${nombrePlanReq} (actual: ${nombrePlanActual}) o ${metaSeg} seguidores (${seguidores}/${metaSeg}, te faltan ${restan}).`;
    }
    if (faltaPlan) {
      return `Requiere plan ${nombrePlanReq} (actual: ${nombrePlanActual}).`;
    }
    if (faltaSeg) {
      const restan = Math.max(0, metaSeg - seguidores);
      return `Te faltan ${restan} seguidores (${seguidores}/${metaSeg}) para desbloquearlo.`;
    }
    return item.pistaDidactica || `Disponible en plan ${nombrePlanReq}.`;
  }

  private avisarBloqueo(nivelMin: number, etiqueta = 'este estilo') {
    const req = NOMBRE_TIER[nivelMin] ?? 'Pro';
    const actual = NOMBRE_TIER[this.rangoCosmeticosEfectivo()] ?? 'Gratis';
    this.notificar(`"${etiqueta}" requiere plan ${req} (tu plan actual es ${actual}).`, 'error');
  }

  elegirColor(c: { hex: string; nombre?: string; nivelMin: number }) {
    if (this.bloqueado(c.nivelMin)) return this.avisarBloqueo(c.nivelMin, c.nombre ?? c.hex);
    this.form.color_portada = c.hex;
  }

  elegirPatron(p: { id: string; nombre?: string; nivelMin: number }) {
    if (this.bloqueado(p.nivelMin)) return this.avisarBloqueo(p.nivelMin, p.nombre ?? p.id);
    this.form.patron_portada = p.id;
  }

  elegirIcono(item: ItemCosmetico | null) {
    if (!item) {
      this.form.avatar_icono = null;
      return;
    }
    if (!this.iconoDesbloqueado(item)) {
      this.notificar(`No puedes usar "${item.nombre}": ${this.motivoBloqueo(item)}`, 'error');
      return;
    }
    this.form.avatar_icono = item.id;
  }

  elegirAvatarColor(id: string | null) { this.form.avatar_color = id; }

  elegirMarco(m: { id: string; nombre?: string; nivelMin: number }) {
    if (this.bloqueado(m.nivelMin)) return this.avisarBloqueo(m.nivelMin, m.nombre ?? m.id);
    this.form.avatar_marco = m.id;
  }

  toggleDestacada(id: string) {
    const lista: string[] = this.form.insignias_destacadas;
    if (lista.includes(id)) { this.form.insignias_destacadas = lista.filter(x => x !== id); return; }
    if (lista.length >= 3) return this.notificar('Puedes destacar hasta 3 insignias.', 'error');
    this.form.insignias_destacadas = [...lista, id];
  }

  toggleMaquina(id: string) {
    const lista: string[] = this.form.maquinas_maneja;
    this.form.maquinas_maneja = lista.includes(id) ? lista.filter(m => m !== id) : [...lista, id];
  }

  opcion(sel: boolean, bloq = false): string {
    const base = 'inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600 ';
    if (bloq) return base + 'cursor-not-allowed border-stone-200 bg-stone-100 text-stone-400';
    return base + (sel ? 'border-teal-700 bg-teal-700 text-white' : 'border-stone-300 bg-white text-slate-700 hover:bg-stone-50 active:scale-95');
  }

  private validar(): boolean {
    const f = this.form, e: Record<string, string> = {};
    if ((f.nombre_completo ?? '').trim().length < 3) e['nombre_completo'] = 'Escribe al menos 3 caracteres.';
    if ((f.lema ?? '').length > 80) e['lema'] = 'Máximo 80 caracteres.';
    if ((f.bio_taller ?? '').length > 280) e['bio_taller'] = 'Máximo 280 caracteres.';
    if ('apodo' in f && (f.apodo ?? '').trim().length > 30) e['apodo'] = 'Máximo 30 caracteres.';
    if ('cep' in f && f.cep && f.cep.replace(/\D/g, '').length !== 8) e['cep'] = 'El CEP tiene 8 dígitos.';
    if ('cantidad_maquinas' in f && f.cantidad_maquinas < 0) e['cantidad_maquinas'] = 'No puede ser negativo.';
    if ('cantidad_operarios' in f && f.cantidad_operarios < 0) e['cantidad_operarios'] = 'No puede ser negativo.';
    if (!this.esMayorDeEdad(f.fecha_nacimiento)) e['fecha_nacimiento'] = 'Debes tener al menos 18 años.';
    this.errores = e;
    return Object.keys(e).length === 0;
  }

  private normalizarMaquinas(arr: unknown): string[] {
    if (!Array.isArray(arr)) return [];
    const limpias = arr
      .map(x => String(x ?? '').replace(/^\+\s*/, '').trim())
      .filter(Boolean);
    return Array.from(new Set(limpias));
  }

  private formatearErrorSupabase(e: any): string {
    if (e?.code === 'P0001' && typeof e?.message === 'string' && e.message.toLowerCase().includes('catálogo')) {
      return `${e.message}. Cambia o quita esa opción en Apariencia e intenta guardar de nuevo.`;
    }
    const partes: string[] = [];
    if (e?.status) partes.push(`HTTP ${e.status}`);
    if (e?.code) partes.push(`código ${e.code}`);
    const prefijo = partes.length ? `[${partes.join(' · ')}] ` : '';
    const msg = e?.message || mensajeAmigable(e, 'No se pudo guardar en Supabase.');
    const detalle = e?.details ? ` (${e.details})` : '';
    return `${prefijo}${msg}${detalle}`;
  }

  async guardar() {
    this.errorGuardado.set(null);
    if (!this.validar()) {
      this.notificar('Revisa los campos marcados.', 'error');
      return;
    }
    this.guardando.set(true);
    try {
      const payload: any = { ...this.form };
      payload.nombre_completo = payload.nombre_completo.trim();
      payload.lema = (payload.lema ?? '').trim() || null;
      payload.bio_taller = (payload.bio_taller ?? '').trim() || null;
      payload.fecha_nacimiento = payload.fecha_nacimiento
        ? String(payload.fecha_nacimiento).trim() || null
        : null;
      payload.maquinas_maneja = this.normalizarMaquinas(payload.maquinas_maneja);

      if ('apodo' in payload) payload.apodo = (payload.apodo ?? '').trim() || null;
      if ('pais_origen' in payload) payload.pais_origen = (payload.pais_origen ?? '').trim() || null;
      if ('pais_residencia' in payload) payload.pais_residencia = (payload.pais_residencia ?? '').trim() || null;
      if ('es_aspirante' in payload) payload.es_aspirante = !!payload.es_aspirante;
      if ('trabaja_en_casal' in payload) payload.trabaja_en_casal = !!payload.trabaja_en_casal;
      if ('tiene_vehiculo' in payload) payload.tiene_vehiculo = !!payload.tiene_vehiculo;
      if ('busca_alojamiento' in payload) payload.busca_alojamiento = !!payload.busca_alojamiento;
      if ('alojamiento_propio' in payload) payload.alojamiento_propio = !!payload.alojamiento_propio;
      if ('cep' in payload) payload.cep = payload.cep ? payload.cep.replace(/\D/g, '') : null;
      if ('cnpj' in payload) payload.cnpj = payload.cnpj ? payload.cnpj.replace(/\D/g, '') : null;

      if (payload.avatar_icono) {
        const todos = [...this.iconos, ...this.ilustraciones];
        const encontrado = todos.find(x => x.id === payload.avatar_icono);
        if (encontrado && !this.iconoDesbloqueado(encontrado)) {
          this.notificar(`No puedes guardar "${encontrado.nombre}": ${this.motivoBloqueo(encontrado)}`, 'error');
          this.guardando.set(false);
          return;
        }
      }

      const ganadasSet = new Set(this.ganadas().map(l => l.id));
      payload.insignias_destacadas = payload.insignias_destacadas.filter((id: string) => ganadasSet.has(id));

      const { data: actualizado, error } = await this.db
        .from('perfiles')
        .update(payload)
        .eq('id', this.usuarioId)
        .select(CAMPOS_PERFIL_PROPIO)
        .single();
      if (error) throw error;

      const { data: docsData } = await this.db.rpc('obtener_documentos_perfil', { p_perfil_id: this.usuarioId });
      const docs = Array.isArray(docsData) ? docsData[0] : docsData;

      const perfilSincronizado = {
        ...this.base(),
        ...actualizado,
        documento: docs?.documento ?? this.base()?.documento ?? null,
        cnpj: docs?.cnpj ?? this.base()?.cnpj ?? null,
        fecha_nacimiento: docs?.fecha_nacimiento ?? payload.fecha_nacimiento ?? '',
      };

      cachePerfiles.set(this.usuarioId, perfilSincronizado, true);
      cacheContextos.clear();
      this.sesion.actualizarUsuarioLocal(perfilSincronizado);
      const actualAuth = this.authService.perfil();
      if (actualAuth) {
        this.authService.perfil.set({ ...actualAuth, ...perfilSincronizado });
      }

      this.base.set(perfilSincronizado);
      this.form = this.extraer(perfilSincronizado);
      this.original = JSON.stringify(this.form);
      this.notificar('Perfil actualizado.');
      setTimeout(() => this.router.navigate([ROL_PANEL[this.rol()] ?? '/feed']), 900);
    } catch (e: any) {
      console.error('Error guardando perfil en Supabase:', e);
      const msg = this.formatearErrorSupabase(e);
      this.errorGuardado.set(msg);
      this.notificar(msg, 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  cancelar() {
    if (this.sucio && !confirm('Tienes cambios sin guardar. Salir de todos modos?')) return;
    this.router.navigate([ROL_PANEL[this.rol()] ?? '/feed']);
  }

  fechaNacimientoMaxima(): string {
    const max = new Date();
    max.setFullYear(max.getFullYear() - 18);
    return `${max.getFullYear()}-${String(max.getMonth() + 1).padStart(2, '0')}-${String(max.getDate()).padStart(2, '0')}`;
  }

  private esMayorDeEdad(fecha: string | null | undefined): boolean {
    if (!fecha) return true;
    return fecha <= this.fechaNacimientoMaxima();
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    if (this.timerAviso) clearTimeout(this.timerAviso);
    this.aviso.set({ texto, tipo });
    this.timerAviso = setTimeout(() => this.aviso.set(null), 3500);
  }
}