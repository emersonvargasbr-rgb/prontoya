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
      class="min-h-[100dvh] bg-[linear-gradient(180deg,#062116_0%,#0c3b27_36%,#176342_70%,#d2ecdd_94%,#ebf7f0_100%)] text-white"
    >
      <main class="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col justify-center gap-7 px-5 py-8">
        <!-- Hero minimalista -->
        <section class="space-y-2 text-center">
          <h1 class="text-[28px] font-black leading-[1.12] tracking-tight text-white sm:text-3xl">
            Talleres, tiendas y operarios
          </h1>
          <p class="text-xs font-medium text-emerald-100/80 sm:text-sm">
            Producción textil en un solo lugar
          </p>
        </section>

        <!-- Acciones principales -->
        <section class="space-y-2.5">
          <a
            routerLink="/feed"
            class="group flex w-full items-center justify-between rounded-2xl bg-white px-5 py-3.5 text-[#08281a] shadow-[0_10px_30px_-10px_rgba(0,0,0,0.35)] transition active:scale-[0.99] hover:bg-emerald-50"
          >
            <span class="flex flex-col text-left leading-tight">
              <span class="text-sm font-extrabold">Explorar feed</span>
              <span class="text-[11px] font-medium text-emerald-800/80">Vacantes y lotes disponibles</span>
            </span>
            <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-900 transition group-hover:translate-x-0.5">
              <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </span>
          </a>

          <a
            routerLink="/login"
            class="flex w-full items-center justify-center rounded-2xl border border-white/25 bg-white/10 px-5 py-3 text-sm font-bold text-white backdrop-blur-xs transition active:scale-[0.99] hover:bg-white/20"
          >
            Entrar / Registrarse
          </a>
        </section>

        <!-- ¿Cómo trabajas hoy? -->
        <section class="space-y-3">
          <p class="text-center text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-100/75">
            ¿Cómo trabajas hoy?
          </p>
          <div class="grid grid-cols-3 gap-2.5">
            <div class="flex flex-col items-center rounded-2xl border border-white/15 bg-white/10 px-2 py-3.5 text-center backdrop-blur-xs">
              <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 text-emerald-100">
                <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 9l9-6 9 6v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
              </span>
              <p class="mt-2 text-xs font-extrabold text-white">Tiendas</p>
              <p class="mt-0.5 text-[10px] text-emerald-100/80">Publica lotes</p>
            </div>

            <div class="flex flex-col items-center rounded-2xl border border-white/15 bg-white/10 px-2 py-3.5 text-center backdrop-blur-xs">
              <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 text-emerald-100">
                <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2 20h20M4 20V8l6 4V8l6 4V4h4v16" />
                </svg>
              </span>
              <p class="mt-2 text-xs font-extrabold text-white">Talleres</p>
              <p class="mt-0.5 text-[10px] text-emerald-100/80">Asigna cortes</p>
            </div>

            <div class="flex flex-col items-center rounded-2xl border border-white/15 bg-white/10 px-2 py-3.5 text-center backdrop-blur-xs">
              <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 text-emerald-100">
                <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="9" cy="7" r="3" />
                  <path d="M3 20a6 6 0 0 1 12 0M17 11l4 4m0-4-4 4" />
                </svg>
              </span>
              <p class="mt-2 text-xs font-extrabold text-white">Operarios</p>
              <p class="mt-0.5 text-[10px] text-emerald-100/80">Busca trabajo</p>
            </div>
          </div>
        </section>

        <!-- Empresas asociadas con iconos reales en /public -->
        <section class="space-y-2.5 pt-1">
          <p class="text-center text-[10px] font-bold uppercase tracking-[0.18em] text-[#143d29]/80">
            Empresas asociadas
          </p>
          <div class="grid grid-cols-2 gap-2.5">
            <div class="flex items-center gap-2.5 rounded-2xl border border-[#143d29]/12 bg-white/80 px-3 py-2.5 text-[#0b2e1d] shadow-xs backdrop-blur-xs">
              <img
                src="/onica.ico"
                alt="Onica"
                width="28"
                height="28"
                class="h-7 w-7 shrink-0 rounded-lg object-contain"
              />
              <div class="min-w-0 leading-tight">
                <span class="block text-xs font-black tracking-wide">ONICA</span>
                <span class="block truncate text-[10px] font-medium text-[#1e4d35]">Marketing y diseño</span>
              </div>
            </div>

            <div class="flex items-center gap-2.5 rounded-2xl border border-[#143d29]/12 bg-white/80 px-3 py-2.5 text-[#0b2e1d] shadow-xs backdrop-blur-xs">
              <img
                src="/novell.ico"
                alt="Novell"
                width="28"
                height="28"
                class="h-7 w-7 shrink-0 rounded-lg object-contain"
              />
              <div class="min-w-0 leading-tight">
                <span class="block text-xs font-black tracking-wide">NOVELL</span>
                <span class="block truncate text-[10px] font-medium text-[#1e4d35]">Software y sistemas</span>
              </div>
            </div>
          </div>
        </section>
      </main>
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
