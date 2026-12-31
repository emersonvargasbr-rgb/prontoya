import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Component, DestroyRef, OnInit, PLATFORM_ID, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

const BASE_URL = 'https://prontoya-liard.vercel.app';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: './app.component.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  protected readonly title = signal('prontoya');
  private platformId = inject(PLATFORM_ID);
  private router = inject(Router);
  private doc = inject(DOCUMENT);
  private destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.actualizarCanonical(this.router.url);

    this.router.events
      .pipe(
        filter((ev): ev is NavigationEnd => ev instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((ev) => {
        this.actualizarCanonical(ev.urlAfterRedirects);
      });

    if (isPlatformBrowser(this.platformId) && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }

  private actualizarCanonical(url: string): void {
    const pathLimpio = (url || '/').split('?')[0].split('#')[0] || '/';
    const href = pathLimpio === '/' ? `${BASE_URL}/` : `${BASE_URL}${pathLimpio.startsWith('/') ? pathLimpio : `/${pathLimpio}`}`;
    let link = this.doc.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!link) {
      link = this.doc.createElement('link');
      link.setAttribute('rel', 'canonical');
      this.doc.head.appendChild(link);
    }
    link.setAttribute('href', href);
  }
}
