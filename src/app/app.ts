import { Component, OnInit, OnDestroy, signal, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { InfoModalComponent } from './components/info-modal/info-modal.component';
import { StatsModalComponent } from './components/stats-modal/stats-modal.component';
import { SettingsModalComponent } from './components/settings-modal/settings-modal.component';
import { IconComponent } from './shared/icon.component';
import { StorageService } from './services/storage.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, InfoModalComponent, StatsModalComponent, SettingsModalComponent, IconComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App implements OnInit, OnDestroy {
  protected readonly title = signal('Citizenship Daily');
  showInfoModal = signal(false);
  showStatsModal = signal(false);
  showSettingsModal = signal(false);

  private swUpdate = inject(SwUpdate, { optional: true });
  private swSub?: Subscription;

  constructor(private storageService: StorageService) {}

  ngOnInit(): void {
    try {
      const settings = this.storageService.getSettings();
      if (settings.darkMode) {
        document.documentElement.classList.add('dark');
      }
    } catch (error) {
      console.error('Error initializing app:', error);
    }

    if (this.swUpdate?.isEnabled) {
      this.swSub = this.swUpdate.versionUpdates
        .pipe(filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'))
        .subscribe(() => {
          this.swUpdate?.activateUpdate().then(() => document.location.reload());
        });
    }
  }

  ngOnDestroy(): void {
    this.swSub?.unsubscribe();
  }

  openInfo(): void {
    this.showInfoModal.set(true);
  }

  closeInfo(): void {
    this.showInfoModal.set(false);
  }

  openStats(): void {
    this.showStatsModal.set(true);
  }

  closeStats(): void {
    this.showStatsModal.set(false);
  }

  openSettings(): void {
    this.showSettingsModal.set(true);
  }

  closeSettings(): void {
    this.showSettingsModal.set(false);
  }
}
