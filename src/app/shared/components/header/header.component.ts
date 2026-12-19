import { Component, DestroyRef, ElementRef, HostListener, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { filter } from 'rxjs/operators';
import { AvatarComponent } from '../avatar.component';
import { IconComponent } from '../icon.component';
import { ROL_ETIQUETA, UI } from '../../../core/utils/helpers';
import { tiempoRelativo } from '../../../core/utils/catalogos';
import { SesionService } from '../../../core/services/sesion.service';
import { NotificacionItem, NotificacionesService } from '../../../core/services/notificaciones.service';

/** Si tu ruta del perfil público se llama distinto, cámbiala aquí. */
const RUTA_PERFIL = '/perfil-usuario';
const RUTA_VOLADORAS = '/voladoras';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, RouterModule, IconComponent, AvatarComponent],
  templateUrl: './header.component.html',
  styleUrl: './header.component.css',
})
export class HeaderComponent implements OnInit {
  readonly ui = UI;
  readonly roles = ROL_ETIQUETA;
  readonly rutaPerfil = RUTA_PERFIL;
  readonly rutaVoladoras = RUTA_VOLADORAS;
  readonly tiempoRelativo = tiempoRelativo;

  readonly sesion = inject(SesionService);
  readonly notifs = inject(NotificacionesService);
  private router = inject(Router);
  private el = inject(ElementRef);
  private destroyRef = inject(DestroyRef);

  menuAbierto = signal(false);
  avisosAbiertos = signal(false);

  ngOnInit() {
    this.sesion.iniciar();
    // cierra los menús al navegar
    this.router.events.pipe(filter(e => e instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.menuAbierto.set(false);
        this.avisosAbiertos.set(false);
      });
  }

  /** Clic fuera del header = cierra los menús. */
  @HostListener('document:click', ['$event'])
  clicFuera(ev: Event) {
    if ((this.menuAbierto() || this.avisosAbiertos()) && !this.el.nativeElement.contains(ev.target)) {
      this.menuAbierto.set(false);
      this.avisosAbiertos.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  escape() {
    this.menuAbierto.set(false);
    this.avisosAbiertos.set(false);
  }

  alternarMenu() {
    this.avisosAbiertos.set(false);
    this.menuAbierto.update(v => !v);
  }

  alternarAvisos() {
    this.menuAbierto.set(false);
    const abrir = !this.avisosAbiertos();
    this.avisosAbiertos.set(abrir);
    if (abrir) void this.notifs.cargar(this.sesion.usuario()?.id);
  }

  etiquetaAmbito(ambito: string): string {
    return ambito === 'produccion' ? 'Producción' : ambito === 'social' ? 'Social' : 'Trabajo';
  }

  claseAmbito(ambito: string): string {
    return ambito === 'produccion'
      ? 'bg-emerald-50 text-emerald-800'
      : ambito === 'social'
        ? 'bg-violet-50 text-violet-800'
        : 'bg-sky-50 text-sky-800';
  }

  async abrirAviso(n: NotificacionItem) {
    this.avisosAbiertos.set(false);
    await this.notifs.marcarLeida(n.id);
    if (n.entidad_tipo === 'voladora' || n.seccion === 'voladoras') {
      await this.router.navigate([this.rutaVoladoras]);
      return;
    }
    if (n.ambito === 'social') {
      const uid = this.sesion.usuario()?.id;
      if (uid) await this.router.navigate([this.rutaPerfil, uid]);
      return;
    }
    const rutaPanel = this.sesion.rutaPanel();
    await this.router.navigate([rutaPanel], {
      queryParams: n.seccion && n.seccion !== 'inicio' ? { seccion: n.seccion } : undefined,
    });
  }

  async cerrarSesion() {
    this.menuAbierto.set(false);
    this.avisosAbiertos.set(false);
    await this.sesion.cerrarSesion();
    this.router.navigate(['/login']);
  }
}