import React, { useEffect, useRef, useState } from 'react';
import { Proto, RemoteCommand } from './proto';

interface ViewerActivityProps {
  ip: string;
  onClose: () => void;
}

/** Sur la tablette : affiche l'écran du téléphone et renvoie les touchers (porté de ViewerActivity.java). */
export const ViewerActivity: React.FC<ViewerActivityProps> = ({ ip, onClose }) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const [infoText, setInfoText] = useState<string>('Connexion au téléphone…');
  const [infoVisible, setInfoVisible] = useState<boolean>(true);
  const [textRowOpen, setTextRowOpen] = useState<boolean>(false);
  const [textValue, setTextValue] = useState<string>('');
  const [videoSize, setVideoSize] = useState<{ w: number; h: number }>({ w: 360, h: 740 });
  const [displaySize, setDisplaySize] = useState<{ w: number; h: number }>({ w: 360, h: 640 });

  const downPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastMoveAtRef = useRef<number>(0);

  // Garde les proportions de l'écran du téléphone dans la place disponible (fit()).
  useEffect(() => {
    const updateFit = () => {
      const box = boxRef.current;
      if (!box || videoSize.w === 0 || videoSize.h === 0) return;
      const cw = box.clientWidth;
      const ch = box.clientHeight;
      if (cw === 0 || ch === 0) return;
      const sc = Math.min(cw / videoSize.w, ch / videoSize.h);
      setDisplaySize({
        w: Math.max(1, Math.round(videoSize.w * sc)),
        h: Math.max(1, Math.round(videoSize.h * sc)),
      });
    };

    updateFit();
    const ro = new ResizeObserver(updateFit);
    if (boxRef.current) ro.observe(boxRef.current);
    window.addEventListener('resize', updateFit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateFit);
    };
  }, [videoSize]);

  // Reconnexion automatique toutes les 2 secondes (porté de run() / stream()).
  useEffect(() => {
    let closed = false;
    let attempt = 0;
    let reconnectTimer: number | undefined;
    let silenceTimer: number | undefined;
    let wasConnected = false;

    const connect = () => {
      if (closed) return;
      wasConnected = false;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws?role=viewer&code=${encodeURIComponent(ip)}`);
      wsRef.current = ws;

      const resetSilenceTimeout = () => {
        if (silenceTimer) window.clearTimeout(silenceTimer);
        silenceTimer = window.setTimeout(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.close(4000, 'liaison muette');
          }
        }, 8000);
      };

      ws.onmessage = (ev) => {
        resetSilenceTimeout();
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'hello') {
            if (msg.magic !== Proto.MAGIC) {
              ws.close(4001, "ce n'est pas Lushi Écran");
              return;
            }
            wasConnected = true;
            setVideoSize({ w: msg.width || 360, h: msg.height || 740 });
            setInfoVisible(false);
          } else if (msg.type === 'waiting_for_host') {
            setInfoText(
              `En attente du téléphone (${ip})…\n\nVérifiez que « 2. ▶ Partager l'écran » est lancé sur le téléphone.\nTouchez ✕ pour quitter.`
            );
            setInfoVisible(true);
          } else if (msg.type === 'host_disconnected') {
            setInfoText(
              `Partage arrêté sur le téléphone.\nNouvelle tentative…\n\nTouchez ✕ pour quitter.`
            );
            setInfoVisible(true);
          } else if (msg.type === 'resize') {
            if (msg.width >= 16 && msg.height >= 16) {
              setVideoSize({ w: msg.width, h: msg.height });
            }
          } else if (msg.type === 'frame' && msg.data) {
            wasConnected = true;
            setInfoVisible(false);
            if (msg.width && msg.height) {
              setVideoSize((prev) =>
                prev.w === msg.width && prev.h === msg.height ? prev : { w: msg.width, h: msg.height }
              );
            }
            const img = new Image();
            img.onload = () => {
              const canvas = canvasRef.current;
              if (!canvas) return;
              if (canvas.width !== img.width || canvas.height !== img.height) {
                canvas.width = img.width;
                canvas.height = img.height;
              }
              const ctx = canvas.getContext('2d');
              ctx?.drawImage(img, 0, 0);
            };
            img.src = msg.data;
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = (ev) => {
        if (silenceTimer) window.clearTimeout(silenceTimer);
        if (closed) return;
        attempt = wasConnected ? 1 : attempt + 1;
        const why = ev.reason || 'liaison coupée';
        setInfoText(
          `Connexion perdue (${why}).\nNouvelle tentative… (${attempt})\n\nVérifiez le Wi-Fi et que le partage est lancé sur le téléphone.\nTouchez ✕ pour quitter.`
        );
        setInfoVisible(true);
        reconnectTimer = window.setTimeout(connect, 2000);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (silenceTimer) window.clearTimeout(silenceTimer);
      wsRef.current?.close();
    };
  }, [ip]);

  const sendCommand = (cmd: RemoteCommand) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(cmd));
    }
  };

  const getNormalizedCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / w));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / h));
    return { x, y, w, h };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = getNormalizedCoords(e);
    downPointRef.current = { x, y };
    lastMoveAtRef.current = performance.now();
    sendCommand({ type: 'pointer', action: Proto.DOWN, x, y });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!downPointRef.current) return;
    const now = performance.now();
    if (now - lastMoveAtRef.current >= 16) {
      lastMoveAtRef.current = now;
      const { x, y } = getNormalizedCoords(e);
      sendCommand({ type: 'pointer', action: Proto.MOVE, x, y });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!downPointRef.current) return;
    const { x, y, w, h } = getNormalizedCoords(e);
    const start = downPointRef.current;
    const still = Math.hypot((x - start.x) * w, (y - start.y) * h) < 10;
    sendCommand({
      type: 'pointer',
      action: Proto.UP,
      x: still ? start.x : x,
      y: still ? start.y : y,
    });
    downPointRef.current = null;
  };

  const sendText = () => {
    if (!textValue) return;
    sendCommand({ type: 'text', text: textValue });
    setTextValue('');
  };

  return (
    <div className="viewer-root">
      <div className="viewer-box" ref={boxRef}>
        <canvas
          ref={canvasRef}
          className="viewer-surface"
          style={{ width: `${displaySize.w}px`, height: `${displaySize.h}px` }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
        {infoVisible && <div className="viewer-info">{infoText}</div>}
      </div>

      {textRowOpen && (
        <div className="viewer-text-row">
          <input
            className="viewer-text-input"
            type="text"
            placeholder="Texte à écrire dans le téléphone"
            value={textValue}
            onChange={(e) => setTextValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                sendText();
              }
            }}
          />
          <button type="button" className="viewer-text-btn" onClick={sendText}>
            Envoyer
          </button>
          <button
            type="button"
            className="viewer-text-btn"
            onClick={() => sendCommand({ type: 'backspace' })}
          >
            ⌫
          </button>
          <button
            type="button"
            className="viewer-text-btn"
            onClick={() => sendCommand({ type: 'enter' })}
          >
            ↵
          </button>
        </div>
      )}

      <div className="viewer-nav">
        <button
          type="button"
          className="viewer-nav-btn"
          title="Retour"
          onClick={() => sendCommand({ type: 'global', action: Proto.BACK })}
        >
          ◀
        </button>
        <button
          type="button"
          className="viewer-nav-btn"
          title="Accueil"
          onClick={() => sendCommand({ type: 'global', action: Proto.HOME })}
        >
          ●
        </button>
        <button
          type="button"
          className="viewer-nav-btn"
          title="Récents"
          onClick={() => sendCommand({ type: 'global', action: Proto.RECENTS })}
        >
          ▢
        </button>
        <button
          type="button"
          className="viewer-nav-btn"
          title="Notifications"
          onClick={() => sendCommand({ type: 'global', action: Proto.NOTIFICATIONS })}
        >
          🔔
        </button>
        <button
          type="button"
          className="viewer-nav-btn"
          title="Clavier"
          onClick={() => setTextRowOpen((v) => !v)}
        >
          ⌨
        </button>
        <button type="button" className="viewer-nav-btn" title="Fermer" onClick={onClose}>
          ✕
        </button>
      </div>
    </div>
  );
};
