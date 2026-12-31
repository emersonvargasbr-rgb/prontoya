import { DOCUMENT } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { RouterModule } from '@angular/router';

const BASE_URL = 'https://prontoya-liard.vercel.app';

@Component({
  selector: 'app-bienvenida',
  standalone: true,
  imports: [RouterModule],
  template: `
    <div
      class="min-h-[100dvh] bg-[linear-gradient(180deg,#08281a_0%,#0d3d28_38%,#1b6e4a_72%,#cbe8d8_94%,#e7f5ed_100%)] text-white"
    >
      <div class="mx-auto flex min-h-[100dvh] w-full max-w-xl flex-col justify-between px-4 pb-6 pt-4">
        <!-- Encabezado compacto -->
        <header class="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div class="flex min-w-0 items-center gap-2.5">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
              <svg viewBox="0 0 24 24" class="h-5 w-5 text-emerald-200" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M6 19V6h6.5a4.5 4.5 0 0 1 0 9H6" />
              </svg>
            </span>
            <div class="min-w-0 leading-tight">
              <span class="block text-base font-extrabold tracking-tight text-white">ProntoYA</span>
              <span class="block text-[11px] text-emerald-100/80">São Paulo, SP</span>
            </div>
          </div>

          <nav class="flex shrink-0 items-center gap-1.5" aria-label="Acceso rápido">
            <a
              routerLink="/login"
              class="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-white/20"
            >
              Entrar
            </a>
            <a
              routerLink="/registro"
              class="rounded-full border border-white/25 bg-emerald-950/40 px-3 py-1.5 text-xs font-bold text-emerald-50 transition hover:bg-emerald-950/60"
            >
              Iniciar sesión
            </a>
          </nav>
        </header>

        <!-- Hero y acciones principales -->
        <main class="my-auto space-y-6 py-5">
          <section class="space-y-3 text-center">
            <h1 class="text-[28px] font-black leading-[1.12] tracking-tight text-white sm:text-4xl">
              Conecta talleres, tiendas y operarios de confección
            </h1>
            <p class="mx-auto max-w-md text-sm leading-relaxed text-emerald-50/90">
              Encuentra vacantes, asigna cortes y gestiona tu producción en tiempo real.
            </p>
          </section>

          <section class="space-y-2.5">
            <a
              routerLink="/feed"
              class="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#eef8f2] px-5 py-3.5 text-center text-[#0b2e1d] shadow-md transition active:scale-[0.99] hover:bg-white"
            >
              <svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
              <span class="flex flex-col leading-tight">
                <span class="text-sm font-extrabold">Explorar feed</span>
                <span class="text-[11px] font-medium text-[#1e5238]">Ir directo a vacantes y lotes</span>
              </span>
            </a>

            <a
              routerLink="/login"
              class="flex w-full items-center justify-center rounded-2xl border border-white/25 bg-white/10 px-5 py-3 text-sm font-bold text-white backdrop-blur-xs transition active:scale-[0.99] hover:bg-white/20"
            >
              Entrar / Registrarse
            </a>
          </section>

          <!-- Bloques mínimos por rol -->
          <section class="space-y-2.5">
            <p class="text-center text-[10px] font-bold uppercase tracking-widest text-emerald-100/80">
              ¿Cómo trabajas hoy?
            </p>
            <div class="grid grid-cols-3 gap-2">
              <div class="rounded-2xl border border-white/15 bg-white/10 p-3 text-center backdrop-blur-xs">
                <svg viewBox="0 0 24 24" class="mx-auto h-5 w-5 text-emerald-100" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 9l9-6 9 6v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
                <p class="mt-1.5 text-xs font-extrabold text-white">Tiendas</p>
                <p class="text-[10px] text-emerald-100/85">Publica lotes</p>
              </div>

              <div class="rounded-2xl border border-white/15 bg-white/10 p-3 text-center backdrop-blur-xs">
                <svg viewBox="0 0 24 24" class="mx-auto h-5 w-5 text-emerald-100" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2 20h20M4 20V8l6 4V8l6 4V4h4v16" />
                </svg>
                <p class="mt-1.5 text-xs font-extrabold text-white">Oficinas / Talleres</p>
                <p class="text-[10px] text-emerald-100/85">Asigna cortes</p>
              </div>

              <div class="rounded-2xl border border-white/15 bg-white/10 p-3 text-center backdrop-blur-xs">
                <svg viewBox="0 0 24 24" class="mx-auto h-5 w-5 text-emerald-100" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="9" cy="7" r="3" />
                  <path d="M3 20a6 6 0 0 1 12 0M17 11l4 4m0-4-4 4" />
                </svg>
                <p class="mt-1.5 text-xs font-extrabold text-white">Operarios</p>
                <p class="text-[10px] text-emerald-100/85">Busca trabajos</p>
              </div>
            </div>
          </section>

          <!-- Empresas asociadas (ligera, SVG/texto) -->
          <section class="space-y-2.5 pt-1">
            <p class="text-center text-[10px] font-bold uppercase tracking-widest text-[#143d29]/85">
              Empresas asociadas
            </p>
            <div class="grid grid-cols-2 gap-2.5">
              <div class="rounded-2xl border border-[#143d29]/15 bg-white/65 px-3 py-3 text-center text-[#0b2e1d] backdrop-blur-xs">
                <div class="flex items-center justify-center gap-1.5">
                  <svg viewBox="0 0 24 24" class="h-4 w-4 text-[#0d3d28]" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <circle cx="12" cy="9" r="4" />
                    <path d="M5 20l4-6 4 6H5z" />
                  </svg>
                  <span class="text-xs font-black tracking-wide">ONICA</span>
                </div>
                <p class="mt-0.5 text-[11px] font-medium text-[#1e4d35]">Marketing y diseño</p>
              </div>

              <div class="rounded-2xl border border-[#143d29]/15 bg-white/65 px-3 py-3 text-center text-[#0b2e1d] backdrop-blur-xs">
                <div class="flex items-center justify-center gap-1.5">
                  <svg viewBox="0 0 24 24" class="h-4 w-4 text-[#0d3d28]" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <circle cx="7" cy="7" r="2.5" />
                    <circle cx="17" cy="7" r="2.5" />
                    <circle cx="7" cy="17" r="2.5" />
                    <circle cx="17" cy="17" r="2.5" />
                    <path d="M9.5 8.5l5 7m0-7l-5 7" />
                  </svg>
                  <span class="text-xs font-black tracking-wide">NOVELL</span>
                </div>
                <p class="mt-0.5 text-[11px] font-medium text-[#1e4d35]">Software y sistemas</p>
              </div>
            </div>
          </section>
        </main>

        <!-- Pie compacto -->
        <footer class="pt-2 text-center text-[11px] font-medium text-[#143d29]/80">
          ProntoYA · Conectando la confección
        </footer>
      </div>
    </div>
  `,
})
export class BienvenidaComponent implements OnInit {
  private doc = inject(DOCUMENT);

  ngOnInit(): void {
    this.actualizarCanonical(`${BASE_URL}/`);
  }

  private actualizarCanonical(href: string): void {
    let link = this.doc.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!link) {
      link = this.doc.createElement('link');
      link.setAttribute('rel', 'canonical');
      this.doc.head.appendChild(link);
    }
    link.setAttribute('href', href);
  }
}
