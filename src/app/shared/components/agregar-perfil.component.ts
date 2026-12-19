import { Component, EventEmitter, Input, OnInit, Output, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { EstadoVinculo, SocialService } from '../../core/services/social.service';
import { CasalInfo, PersonaRed, RedService, extraerIdPerfil } from '../../core/services/red.service';
import { ROL_ETIQUETA, UI } from '../../core/utils/helpers';
import { IconComponent } from './icon.component';
import { AvatarComponent } from './avatar.component';
import { Aviso, ToastComponent } from './toast.component';

/** Ruta del perfil público. Si la tuya se llama distinto, cámbiala aquí. */
const RUTA_PERFIL = '/perfil-usuario';

type Accion = 'seguir' | 'conectar' | 'equipo' | 'casal';

@Component({
  selector: 'app-agregar-perfil',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent, ToastComponent],
  template: `
    <app-toast [aviso]="aviso()" />

    <section class="space-y-4 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm" aria-labelledby="titulo-agregar">

      <header class="flex items-start gap-3">
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-teal-50 text-teal-700"><app-icon nombre="user-plus" clase="w-5 h-5" /></span>
        <div class="min-w-0">
          <h2 id="titulo-agregar" class="text-base font-bold">Buscar por código</h2>
          <p class="text-xs text-slate-500">
            {{ soloTrabajo
              ? (esEmpleador ? 'Suma operarios a tu equipo o conecta laboralmente.' : 'Agrega a tu casal o conecta con talleres y tiendas.')
              : (esEmpleador ? 'Suma operarios a tu equipo o sigue a otros perfiles.' : 'Agrega a tu casal o sigue a otros perfiles.') }}
          </p>
        </div>
      </header>

      <!-- Mi Código / ID -->
      <div *ngIf="miCodigoVisible()" class="flex items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2.5">
        <div class="min-w-0">
          <p class="text-[11px] text-slate-500">Tu código de perfil (compártelo para que te agreguen)</p>
          <p class="truncate font-mono text-xs font-semibold">{{ miCodigoVisible() }}</p>
        </div>
        <button type="button" (click)="copiarMiId()" [ngClass]="ui.btnSecundario" class="!px-3 !py-1.5 !text-xs">
          <app-icon [nombre]="copiado() ? 'check' : 'link'" clase="w-3.5 h-3.5" /> {{ copiado() ? 'Copiado' : 'Copiar' }}
        </button>
      </div>

      <!-- Búsqueda -->
      <form (ngSubmit)="buscar()" class="space-y-2">
        <label [ngClass]="ui.etiqueta" for="id-perfil">Código de perfil (ej. PRT-XXXXXX) o enlace</label>
        <div class="flex gap-2">
          <input id="id-perfil" type="text" [ngModel]="texto()" (ngModelChange)="alEscribir($event)" name="idPerfil" autocomplete="off" spellcheck="false"
                 placeholder="Ej. PRT-SL2NKK" [attr.aria-invalid]="!!errorBusqueda()" aria-describedby="ayuda-id"
                 class="min-w-0 flex-1 rounded-xl border bg-white px-3 py-2.5 font-mono text-sm outline-none focus:ring-2"
                 [ngClass]="errorBusqueda() ? 'border-rose-400 focus:ring-rose-500/20' : 'border-stone-300 focus:border-teal-600 focus:ring-teal-600/20'">
          <button type="submit" [disabled]="buscando() || !texto().trim()" [ngClass]="ui.btnOscuro" class="shrink-0">
            <app-icon nombre="search" clase="w-4 h-4" /> {{ buscando() ? 'Buscando...' : 'Buscar' }}
          </button>
        </div>
        <p id="ayuda-id" class="text-xs" [ngClass]="errorBusqueda() ? 'text-rose-600' : 'text-slate-400'" aria-live="polite">
          {{ errorBusqueda() || 'Ingresa el código PRT-XXXXXX, el ID completo o el enlace de su perfil.' }}
        </p>
      </form>

      <!-- Resultado -->
      <div *ngIf="encontrado() as p" class="space-y-4 rounded-2xl border border-teal-200 bg-teal-50/40 p-4">
        <div class="flex items-center gap-3">
          <app-avatar [nombre]="p.nombre_completo" tamano="lg" [verificado]="p.verificado" [icono]="p.avatar_icono" [color]="p.avatar_color" [marco]="p.avatar_marco" />
          <div class="min-w-0 flex-1">
            <a [routerLink]="[rutaPerfil, p.id]" class="block truncate text-sm font-bold hover:underline">{{ p.nombre_completo }}</a>
            <p class="truncate text-xs text-slate-500">{{ roles[p.rol]?.txt }}<span *ngIf="p.zona_ubicacion"> · {{ p.zona_ubicacion }}</span></p>
            <p *ngIf="p.promedio_estrellas" class="mt-0.5 inline-flex items-center gap-0.5 text-xs font-semibold text-amber-700"><app-icon nombre="star" [relleno]="true" clase="w-3.5 h-3.5" /> {{ p.promedio_estrellas }}</p>
          </div>
          <button type="button" (click)="limpiar()" aria-label="Descartar" class="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"><app-icon nombre="x" clase="w-4 h-4" /></button>
        </div>

        <div class="grid gap-2 sm:grid-cols-2">

          <!-- Seguir -->
          <button *ngIf="!soloTrabajo" type="button" (click)="alternarSeguir()" [disabled]="!!procesando()" [ngClass]="siguiendo() ? ui.btnSecundario : ui.btnOscuro">
            <app-icon [nombre]="siguiendo() ? 'check' : 'plus'" clase="w-4 h-4" /> {{ procesando() === 'seguir' ? 'Un momento...' : (siguiendo() ? 'Siguiendo' : 'Seguir') }}
          </button>

          <!-- Conectar -->
          <ng-container [ngSwitch]="vinculo().estado">
            <button *ngSwitchCase="'ninguno'" type="button" (click)="conectar()" [disabled]="!!procesando()" [ngClass]="ui.btnSecundario"><app-icon nombre="users" clase="w-4 h-4" /> Conectar</button>
            <span *ngSwitchCase="'enviado'" class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-500"><app-icon nombre="clock" clase="w-4 h-4" /> Solicitud enviada</span>
            <a *ngSwitchCase="'recibido'" [routerLink]="[rutaPerfil, p.id]" [ngClass]="ui.btnSecundario">Responder su solicitud</a>
            <span *ngSwitchCase="'conectado'" class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-teal-800"><app-icon nombre="check" clase="w-4 h-4" /> Conectados</span>
          </ng-container>

          <!-- Tienda y taller: sumar operario al equipo -->
          <ng-container *ngIf="puedeEquipo()">
            <span *ngIf="enEquipo(); else botonEquipo" class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-teal-800 sm:col-span-2"><app-icon nombre="check" clase="w-4 h-4" /> Ya está en tu equipo</span>
            <ng-template #botonEquipo>
              <button type="button" (click)="sumarEquipo()" [disabled]="!!procesando()" [ngClass]="ui.btnPrimario" class="sm:col-span-2">
                <app-icon nombre="user-plus" clase="w-4 h-4" /> {{ procesando() === 'equipo' ? 'Sumando...' : 'Sumar al equipo' }}
              </button>
            </ng-template>
          </ng-container>

          <!-- Operario: pedir casal a otro operario -->
          <ng-container *ngIf="puedeCasal()">
            <button *ngIf="!casal(); else yaTieneCasal" type="button" (click)="pedirCasal()" [disabled]="!!procesando()" [ngClass]="ui.btnPrimario" class="sm:col-span-2">
              <app-icon nombre="users" clase="w-4 h-4" /> {{ procesando() === 'casal' ? 'Enviando...' : 'Pedir como casal' }}
            </button>
            <ng-template #yaTieneCasal>
              <p class="rounded-lg bg-white px-3 py-2 text-xs text-slate-500 sm:col-span-2">Ya tienes un casal. Sólo puedes tener uno a la vez; para cambiarlo, quítalo primero.</p>
            </ng-template>
          </ng-container>
        </div>
      </div>

      <!-- Operario: mi casal -->
      <div *ngIf="!esEmpleador" class="space-y-3 border-t border-stone-100 pt-4" aria-labelledby="titulo-casal">
        <h3 id="titulo-casal" class="flex items-center gap-2 text-sm font-bold"><app-icon nombre="users" clase="w-4 h-4 text-teal-700" /> Tu casal</h3>

        <p *ngIf="!casal()" class="rounded-xl border border-dashed border-stone-300 p-4 text-center text-sm text-slate-500">
          Todavía no tienes casal. Busca a tu pareja de costura por su código y envíale la solicitud.
        </p>

        <div *ngIf="casal() as c" class="flex flex-wrap items-center gap-3 rounded-2xl border p-4" [ngClass]="c.estado === 'Aceptado' ? 'border-teal-200 bg-teal-50/50' : 'border-amber-200 bg-amber-50/50'">
          <app-avatar [nombre]="c.otro.nombre_completo" [verificado]="c.otro.verificado" [icono]="c.otro.avatar_icono" [color]="c.otro.avatar_color" [marco]="c.otro.avatar_marco" />
          <div class="min-w-0 flex-1">
            <a [routerLink]="[rutaPerfil, c.otro.id]" class="block truncate text-sm font-semibold hover:underline">{{ c.otro.nombre_completo }}</a>
            <p class="text-xs" [ngClass]="c.estado === 'Aceptado' ? 'text-teal-800' : 'text-amber-800'">
              {{ c.estado === 'Aceptado' ? 'Casal activo' : (c.yoSoySolicitante ? 'Esperando que acepte' : 'Te pide ser su casal') }}
            </p>
          </div>

          <ng-container *ngIf="c.estado === 'Pendiente' && !c.yoSoySolicitante">
            <button type="button" (click)="responderCasal(false)" [disabled]="!!procesando()" [ngClass]="ui.btnPeligro" class="!px-3 !py-1.5 !text-xs">Rechazar</button>
            <button type="button" (click)="responderCasal(true)" [disabled]="!!procesando()" [ngClass]="ui.btnPrimario" class="!px-3 !py-1.5 !text-xs">Aceptar</button>
          </ng-container>
          <button *ngIf="c.estado === 'Aceptado' || c.yoSoySolicitante" type="button" (click)="quitarCasal()" [disabled]="!!procesando()" [ngClass]="ui.btnSecundario" class="!px-3 !py-1.5 !text-xs">
            {{ c.estado === 'Aceptado' ? 'Quitar casal' : 'Cancelar solicitud' }}
          </button>
        </div>
      </div>
    </section>
  `,
})
export class AgregarPerfilComponent implements OnInit {
  readonly ui = UI;
  readonly roles = ROL_ETIQUETA;
  readonly rutaPerfil = RUTA_PERFIL;

  private miIdSig = signal('');
  private rolSig = signal('');
  private codigoSig = signal('');
  @Input() set perfilId(v: string | null | undefined) { this.miIdSig.set(v ?? ''); }
  @Input() set rol(v: string | null | undefined) { this.rolSig.set(v ?? ''); }
  @Input() set codigoInvitacion(v: string | null | undefined) { this.codigoSig.set(v ?? ''); }
  @Input() soloTrabajo = false;
  /** Avisa cuando algo cambió (equipo, seguidos, casal) para que el panel refresque sus contadores. */
  @Output() cambio = new EventEmitter<void>();

  miId = computed(() => this.miIdSig());
  miCodigoVisible = computed(() => this.codigoSig() || this.miIdSig());
  get esEmpleador(): boolean { return this.rolSig() !== 'funcionario'; }

  texto = signal('');
  buscando = signal(false);
  errorBusqueda = signal('');
  encontrado = signal<PersonaRed | null>(null);
  procesando = signal<Accion | null>(null);
  aviso = signal<Aviso | null>(null);
  copiado = signal(false);

  siguiendo = signal(false);
  vinculo = signal<{ estado: EstadoVinculo; id?: string }>({ estado: 'ninguno' });
  private equipoIds = signal<Set<string>>(new Set());
  casal = signal<CasalInfo | null>(null);

  enEquipo = () => !!this.encontrado() && this.equipoIds().has(this.encontrado()!.id);
  puedeEquipo = computed(() => this.esEmpleador && this.encontrado()?.rol === 'funcionario');
  puedeCasal = computed(() => !this.esEmpleador && this.encontrado()?.rol === 'funcionario');

  constructor(private social: SocialService, private red: RedService) {}

  async ngOnInit() { await this.cargarCasal(); }

  private async cargarCasal() {
    if (this.esEmpleador || !this.miIdSig()) return;
    try { this.casal.set(await this.red.casal(this.miIdSig())); } catch (e) { console.error(e); }
  }

  alEscribir(v: string) { this.texto.set(v); this.errorBusqueda.set(''); }

  limpiar() { this.encontrado.set(null); this.texto.set(''); this.errorBusqueda.set(''); }

  async buscar() {
    const clave = extraerIdPerfil(this.texto());
    if (!clave) {
      this.errorBusqueda.set('Ingresa un código de perfil (ej. PRT-SL2NKK), un ID o el enlace.');
      return;
    }
    if (clave === this.miIdSig() || (this.codigoSig() && clave === this.codigoSig().toUpperCase())) {
      this.errorBusqueda.set('Ese es tu propio código.');
      return;
    }

    this.buscando.set(true);
    this.errorBusqueda.set('');
    this.encontrado.set(null);
    try {
      const persona = await this.red.buscarPerfil(clave);
      if (!persona) {
        this.errorBusqueda.set('No encontramos ningún perfil con ese código.');
        return;
      }
      if (persona.id === this.miIdSig()) {
        this.errorBusqueda.set('Ese es tu propio perfil.');
        return;
      }

      const [sigue, vinc, equipo] = await Promise.all([
        this.social.estaSiguiendo(persona.id),
        this.social.estadoVinculo(persona.id),
        this.esEmpleador ? this.red.equipo(this.miIdSig(), this.rolSig()) : Promise.resolve([] as PersonaRed[]),
      ]);
      this.siguiendo.set(sigue);
      this.vinculo.set(vinc);
      this.equipoIds.set(new Set(equipo.map(p => p.id)));
      await this.cargarCasal();
      this.encontrado.set(persona);
    } catch (e) {
      console.error(e);
      this.errorBusqueda.set('No se pudo buscar. Intenta de nuevo.');
    } finally {
      this.buscando.set(false);
    }
  }

  // ---------------------------------------------------------------- acciones
  private async ejecutar(accion: Accion, tarea: () => Promise<void>, ok: string) {
    if (this.procesando()) return;
    this.procesando.set(accion);
    try {
      await tarea();
      this.notificar(ok);
      this.cambio.emit();
    } catch (e: any) {
      this.notificar(e?.message ?? 'No se pudo completar la acción.', 'error');
    } finally {
      this.procesando.set(null);
    }
  }

  alternarSeguir() {
    const p = this.encontrado(); if (!p) return;
    const seguia = this.siguiendo();
    return this.ejecutar('seguir', async () => {
      if (seguia) await this.social.dejarDeSeguir(p.id); else await this.social.seguir(p.id);
      this.siguiendo.set(!seguia);
    }, seguia ? `Dejaste de seguir a ${p.nombre_completo}.` : `Ahora sigues a ${p.nombre_completo}.`);
  }

  conectar() {
    const p = this.encontrado(); if (!p) return;
    return this.ejecutar('conectar', async () => {
      await this.social.solicitarVinculo(p.id);
      this.vinculo.set({ estado: 'enviado' });
    }, 'Solicitud de conexión enviada.');
  }

  sumarEquipo() {
    const p = this.encontrado(); if (!p) return;
    if (!confirm(`¿Sumar a ${p.nombre_completo} a tu equipo?`)) return;
    return this.ejecutar('equipo', async () => {
      await this.red.sumarAlEquipo(this.miIdSig(), p.id);
      this.equipoIds.update(s => new Set(s).add(p.id));
    }, `${p.nombre_completo} ya forma parte de tu equipo.`);
  }

  pedirCasal() {
    const p = this.encontrado(); if (!p) return;
    if (!confirm(`¿Enviar a ${p.nombre_completo} la solicitud para ser tu casal? Sólo puedes tener uno.`)) return;
    return this.ejecutar('casal', async () => {
      await this.red.pedirCasal(this.miIdSig(), p.id);
      await this.cargarCasal();
    }, 'Solicitud de casal enviada. Queda pendiente de que la acepte.');
  }

  responderCasal(aceptar: boolean) {
    const c = this.casal(); if (!c) return;
    return this.ejecutar('casal', async () => {
      await this.red.responderCasal(c.id, aceptar);
      await this.cargarCasal();
    }, aceptar ? 'Casal aceptado.' : 'Solicitud rechazada.');
  }

  quitarCasal() {
    const c = this.casal(); if (!c) return;
    if (!confirm(c.estado === 'Aceptado' ? `¿Quitar a ${c.otro.nombre_completo} como tu casal?` : '¿Cancelar la solicitud de casal?')) return;
    return this.ejecutar('casal', async () => {
      await this.red.quitarCasal(c);
      this.casal.set(null);
    }, c.estado === 'Aceptado' ? 'Casal quitado.' : 'Solicitud cancelada.');
  }

  async copiarMiId() {
    try {
      await navigator.clipboard.writeText(this.miCodigoVisible());
      this.copiado.set(true);
      setTimeout(() => this.copiado.set(false), 1800);
    } catch { /* sin permiso de portapapeles */ }
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4000);
  }
}