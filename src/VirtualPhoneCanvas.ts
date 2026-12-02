import { Proto, RemoteCommand } from './proto';

/**
 * Écran de téléphone virtuel utilisé automatiquement si la capture d'écran système
 * (getDisplayMedia) est refusée ou indisponible dans l'environnement navigateur.
 * Réagit aux gestes (DOWN/MOVE/UP), au clavier (TEXT/BACKSPACE/ENTER) et aux
 * actions globales (BACK/HOME/RECENTS/NOTIFICATIONS).
 */
export class VirtualPhoneCanvas {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private screen: 'home' | 'notes' | 'recents' = 'home';
  private notifOpen = false;
  private noteText = 'Bonjour depuis la tablette !';
  private touchMarker: { x: number; y: number; active: boolean; label?: string } = {
    x: 0.5,
    y: 0.5,
    active: false,
  };
  private lastActionLabel = 'Prêt · touchez ou glissez sur la tablette';

  constructor(width = 360, height = 740) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponible');
    this.ctx = ctx;
    this.render();
  }

  handleCommand(cmd: RemoteCommand) {
    if (cmd.type === 'pointer') {
      const px = Math.max(0, Math.min(1, cmd.x));
      const py = Math.max(0, Math.min(1, cmd.y));
      this.touchMarker = {
        x: px,
        y: py,
        active: cmd.action !== Proto.UP,
      };
      if (cmd.action === Proto.DOWN) {
        this.onTap(px, py);
      }
    } else if (cmd.type === 'global') {
      if (cmd.action === Proto.HOME) {
        this.screen = 'home';
        this.notifOpen = false;
        this.lastActionLabel = 'Action : Accueil ●';
      } else if (cmd.action === Proto.BACK) {
        if (this.notifOpen) this.notifOpen = false;
        else if (this.screen !== 'home') this.screen = 'home';
        this.lastActionLabel = 'Action : Retour ◀';
      } else if (cmd.action === Proto.RECENTS) {
        this.notifOpen = false;
        this.screen = this.screen === 'recents' ? 'home' : 'recents';
        this.lastActionLabel = 'Action : Récents ▢';
      } else if (cmd.action === Proto.NOTIFICATIONS) {
        this.notifOpen = !this.notifOpen;
        this.lastActionLabel = 'Action : Notifications 🔔';
      }
    } else if (cmd.type === 'text') {
      if (this.screen !== 'notes') this.screen = 'notes';
      this.noteText += cmd.text;
      this.lastActionLabel = `Texte reçu : "${cmd.text}"`;
    } else if (cmd.type === 'backspace') {
      if (this.noteText.length > 0) {
        this.noteText = this.noteText.slice(0, -1);
      }
      this.lastActionLabel = 'Touche : ⌫';
    } else if (cmd.type === 'enter') {
      if (this.screen !== 'notes') this.screen = 'notes';
      this.noteText += '\n';
      this.lastActionLabel = 'Touche : ↵';
    }
    this.render();
  }

  private onTap(x: number, y: number) {
    if (this.notifOpen) {
      if (y > 0.6) {
        this.notifOpen = false;
      }
      return;
    }

    if (this.screen === 'home') {
      // Notes app icon zone
      if (x >= 0.1 && x <= 0.45 && y >= 0.24 && y <= 0.4) {
        this.screen = 'notes';
        this.lastActionLabel = 'Ouverture de Notes';
      } else if (x >= 0.55 && x <= 0.9 && y >= 0.24 && y <= 0.4) {
        this.notifOpen = true;
        this.lastActionLabel = 'Panneau notifications';
      } else {
        this.lastActionLabel = `Toucher (${Math.round(x * 100)}%, ${Math.round(y * 100)}%)`;
      }
    } else if (this.screen === 'recents') {
      this.screen = 'notes';
      this.lastActionLabel = 'Application Notes reprise';
    } else if (this.screen === 'notes') {
      if (x <= 0.22 && y >= 0.06 && y <= 0.14) {
        this.screen = 'home';
        this.lastActionLabel = 'Retour Accueil';
      } else {
        this.lastActionLabel = `Toucher Notes (${Math.round(x * 100)}%, ${Math.round(y * 100)}%)`;
      }
    }
  }

  render() {
    const { ctx } = this;
    const w = this.canvas.width;
    const h = this.canvas.height;

    // Background wallpaper
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#102a43');
    grad.addColorStop(1, '#243b53');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Android status bar
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(0, 0, w, 34);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px sans-serif';
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    ctx.fillText(timeStr, 14, 22);
    ctx.textAlign = 'right';
    ctx.fillText('Wi-Fi · Lushi Écran', w - 14, 22);
    ctx.textAlign = 'left';

    if (this.screen === 'home') {
      // Clock widget
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 46px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(timeStr, w / 2, 118);
      ctx.font = '14px sans-serif';
      ctx.fillStyle = '#bcccdc';
      ctx.fillText('Écran du téléphone partagé en direct', w / 2, 145);
      ctx.textAlign = 'left';

      // App Icon 1: Notes
      this.drawIcon(w * 0.275, h * 0.32, '#f7b924', '📝', 'Bloc-notes');
      // App Icon 2: Notifications
      this.drawIcon(w * 0.725, h * 0.32, '#2bb0ed', '🔔', 'Alertes');

      // Info card
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(20, h * 0.48, w - 40, 120);
      ctx.fillStyle = '#f0f4f8';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('Mode démonstration interactif', 34, h * 0.48 + 28);
      ctx.font = '13px sans-serif';
      ctx.fillStyle = '#d9e2ec';
      ctx.fillText('• Touchez "Bloc-notes" pour tester le clavier', 34, h * 0.48 + 56);
      ctx.fillText('• Utilisez ◀ ● ▢ 🔔 en bas de la tablette', 34, h * 0.48 + 80);
      ctx.fillText(`• ${this.lastActionLabel}`, 34, h * 0.48 + 104);
    } else if (this.screen === 'notes') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 34, w, h - 34);

      // App bar
      ctx.fillStyle = '#00796b';
      ctx.fillRect(0, 34, w, 54);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('←  Bloc-notes (Téléphone)', 16, 68);

      // Text area
      ctx.fillStyle = '#212121';
      ctx.font = '16px sans-serif';
      const lines = this.noteText.split('\n');
      let y = 122;
      for (const line of lines) {
        const chunks = line.match(/.{1,34}/g) || [''];
        for (const c of chunks) {
          ctx.fillText(c, 20, y);
          y += 24;
          if (y > h - 80) break;
        }
      }

      ctx.fillStyle = '#757575';
      ctx.font = '12px sans-serif';
      ctx.fillText('Ouvrez ⌨ sur la tablette pour écrire ici.', 20, h - 42);
    } else if (this.screen === 'recents') {
      ctx.fillStyle = '#1f2933';
      ctx.fillRect(0, 34, w, h - 34);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Applications récentes', w / 2, 74);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(48, 110, w - 96, h - 220);
      ctx.fillStyle = '#00796b';
      ctx.fillRect(48, 110, w - 96, 44);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText('Bloc-notes', w / 2, 137);
      ctx.fillStyle = '#333333';
      ctx.font = '13px sans-serif';
      ctx.fillText('Touchez pour reprendre', w / 2, h / 2);
      ctx.textAlign = 'left';
    }

    if (this.notifOpen) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillRect(0, 34, w, h - 34);
      ctx.fillStyle = '#f5f5f5';
      ctx.fillRect(14, 48, w - 28, 170);
      ctx.fillStyle = '#212121';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText('Lushi Écran · Partage actif', 28, 78);
      ctx.font = '13px sans-serif';
      ctx.fillStyle = '#424242';
      ctx.fillText("L'écran est partagé avec la tablette.", 28, 106);
      ctx.fillText('Aucune donnée envoyée hors du réseau local.', 28, 130);
      ctx.fillStyle = '#00796b';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('Touchez en bas pour fermer', 28, 194);
    }

    // Touch indicator
    if (this.touchMarker.active) {
      ctx.beginPath();
      ctx.arc(this.touchMarker.x * w, this.touchMarker.y * h, 18, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 188, 212, 0.45)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }

  private drawIcon(cx: number, cy: number, color: string, glyph: string, label: string) {
    const { ctx } = this;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(cx - 32, cy - 32, 64, 64, 16);
    ctx.fill();
    ctx.font = '28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(glyph, cx, cy + 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = '13px sans-serif';
    ctx.fillText(label, cx, cy + 52);
    ctx.textAlign = 'left';
  }
}
