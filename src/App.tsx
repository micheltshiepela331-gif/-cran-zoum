import React, { useEffect, useRef, useState } from 'react';
import { RemoteCommand } from './proto';
import { ViewerActivity } from './ViewerActivity';
import { VirtualPhoneCanvas } from './VirtualPhoneCanvas';

export function App() {
  const [commandActive, setCommandActive] = useState<boolean>(false);
  const [sharing, setSharing] = useState<boolean>(false);
  const [shareState, setShareState] = useState<string>('arrêté (étape 2)');
  const [detectedIps, setDetectedIps] = useState<string>('192.168.43.1');
  const [hostCode, setHostCode] = useState<string>('192.168.43.1');
  const [ipEdit, setIpEdit] = useState<string>(() => localStorage.getItem('ecran_ip') || '');
  const [viewerIp, setViewerIp] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showAppInfo, setShowAppInfo] = useState<boolean>(false);

  const commandActiveRef = useRef(commandActive);
  commandActiveRef.current = commandActive;

  const hostWsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const frameIntervalRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const toast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3500);
  };

  useEffect(() => {
    fetch('/api/network-info')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.ips) && data.ips.length > 0) {
          setDetectedIps(data.ips.join('  ou  '));
          setHostCode(data.ips[0]);
          if (!localStorage.getItem('ecran_ip')) {
            setIpEdit(data.ips[0]);
          }
        }
      })
      .catch(() => {
        // garde la valeur par défaut 192.168.43.1
      });

    return () => {
      stopShareInternal();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopShareInternal = () => {
    if (frameIntervalRef.current !== null) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (hostWsRef.current) {
      hostWsRef.current.close();
      hostWsRef.current = null;
    }
    setSharing(false);
    setShareState('arrêté (étape 2)');
  };

  const startShare = async () => {
    if (sharing) return;
    if (!commandActive) {
      toast("Pensez à l'étape 1 pour pouvoir commander depuis la tablette");
    }

    let stream: MediaStream | null = null;
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') {
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      } catch {
        // Fallback transparent vers l'écran virtuel interactif si getDisplayMedia est bloqué/refusé
        stream = null;
      }
    }

    const virtualPhone = stream ? null : new VirtualPhoneCanvas(360, 740);
    let videoEl: HTMLVideoElement | null = null;
    let captureCanvas: HTMLCanvasElement | null = null;

    if (stream) {
      mediaStreamRef.current = stream;
      videoEl = document.createElement('video');
      videoEl.srcObject = stream;
      videoEl.muted = true;
      await videoEl.play().catch(() => {});
      captureCanvas = document.createElement('canvas');

      stream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          stopShareInternal();
        };
      });
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws?role=host&code=${encodeURIComponent(hostCode)}`);
    hostWsRef.current = ws;

    setSharing(true);
    setShareState('En attente de la tablette…');

    ws.onopen = () => {
      setShareState('En attente de la tablette…');

      frameIntervalRef.current = window.setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) return;

        if (virtualPhone) {
          virtualPhone.render();
          const data = virtualPhone.canvas.toDataURL('image/jpeg', 0.72);
          ws.send(
            JSON.stringify({
              type: 'frame',
              width: virtualPhone.canvas.width,
              height: virtualPhone.canvas.height,
              data,
            })
          );
        } else if (videoEl && captureCanvas && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
          const sc = Math.min(1, 1280 / Math.max(videoEl.videoWidth, videoEl.videoHeight));
          const w = Math.max(16, Math.floor((videoEl.videoWidth * sc) / 16) * 16);
          const h = Math.max(16, Math.floor((videoEl.videoHeight * sc) / 16) * 16);
          if (captureCanvas.width !== w || captureCanvas.height !== h) {
            captureCanvas.width = w;
            captureCanvas.height = h;
          }
          const ctx = captureCanvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(videoEl, 0, 0, w, h);
            const data = captureCanvas.toDataURL('image/jpeg', 0.65);
            ws.send(JSON.stringify({ type: 'frame', width: w, height: h, data }));
          }
        }
      }, 100);
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'viewer_count') {
          setShareState(msg.count > 0 ? 'Tablette connectée ✓' : 'En attente de la tablette…');
          return;
        }
        if (msg.type === 'host_ready') {
          setShareState(msg.viewers > 0 ? 'Tablette connectée ✓' : 'En attente de la tablette…');
          return;
        }
        if (commandActiveRef.current && virtualPhone) {
          virtualPhone.handleCommand(msg as RemoteCommand);
        }
      } catch {
        // ignore invalid messages
      }
    };

    ws.onclose = () => {
      if (hostWsRef.current === ws) {
        stopShareInternal();
      }
    };

    ws.onerror = () => {
      toast('Connexion relais interrompue');
      stopShareInternal();
    };
  };

  if (viewerIp !== null) {
    return <ViewerActivity ip={viewerIp} onClose={() => setViewerIp(null)} />;
  }

  const accText = commandActive
    ? 'Commande : ✓ active'
    : 'Commande : ✗ pas encore activée (étape 1)';
  const shText = sharing ? `Partage : ✓ ${shareState}` : 'Partage : arrêté (étape 2)';

  return (
    <div className="main-scroll">
      <div className="main-root">
        <h1 className="title-lg">Lushi Écran</h1>
        <p className="body-text">
          Le téléphone travaille, la tablette affiche en grand. Les deux doivent être sur le même Wi-Fi (ou la tablette en point d'accès).
        </p>

        <h2 className="section-title">📱 Sur le TÉLÉPHONE</h2>
        <button
          type="button"
          className="android-btn"
          onClick={() => {
            const next = !commandActive;
            setCommandActive(next);
            toast(next ? 'Commande depuis la tablette activée ✓' : 'Commande désactivée');
          }}
        >
          1. Activer la commande (accessibilité)
        </button>
        <p className="helper-text">
          Si Android refuse (« paramètre restreint ») : Infos de l'appli › ⋮ › Autoriser les paramètres restreints.
        </p>
        <button type="button" className="android-btn" onClick={() => setShowAppInfo(true)}>
          ℹ️ Infos de l'application
        </button>
        <button type="button" className="android-btn" onClick={startShare}>
          2. ▶ Partager l'écran
        </button>
        <button type="button" className="android-btn" onClick={stopShareInternal}>
          ⏹ Arrêter le partage
        </button>

        <p className="status-text">{`${accText}\n${shText}`}</p>
        <p className="ip-text">Adresse à taper sur la tablette : {detectedIps}</p>

        <h2 className="section-title">📺 Sur la TABLETTE</h2>
        <p className="body-text">Tapez l'adresse affichée sur le téléphone :</p>
        <input
          className="android-input"
          type="text"
          placeholder="192.168.43.1"
          value={ipEdit}
          onChange={(e) => setIpEdit(e.target.value)}
        />
        <button
          type="button"
          className="android-btn"
          onClick={() => {
            const trimmed = ipEdit.trim();
            if (!trimmed) {
              toast("Tapez d'abord l'adresse du téléphone");
              return;
            }
            localStorage.setItem('ecran_ip', trimmed);
            setViewerIp(trimmed);
          }}
        >
          📺 Afficher le téléphone
        </button>
      </div>

      {showAppInfo && (
        <div className="info-dialog-backdrop" onClick={() => setShowAppInfo(false)}>
          <div className="info-dialog" onClick={(e) => e.stopPropagation()}>
            <h3>Lushi Écran</h3>
            <p>Identifiant : com.lushipratique.ecran</p>
            <p>Version : 1.3 (édition Web)</p>
            <p>
              Protocole : {`LUSHI-ECRAN-1`} (relais WebSocket sur le même réseau ou session partagée).
            </p>
            <button type="button" className="android-btn" onClick={() => setShowAppInfo(false)}>
              Fermer
            </button>
          </div>
        </div>
      )}

      {toastMsg && <div className="android-toast">{toastMsg}</div>}
    </div>
  );
}

export default App;
