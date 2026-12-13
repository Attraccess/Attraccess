import { useEffect, useState } from 'react';

/** Why there is no picture. `decoder` is set by the scanner itself, when the QR decoder could not be loaded. */
export type CameraProblem = 'insecure' | 'denied' | 'missing' | 'busy' | 'decoder';

export interface Camera {
  id: string;
  /** Empty until the person has allowed the camera once. */
  label: string;
}

const REMEMBERED_CAMERA = 'attraccess.qr-scanner.camera';

const PROBLEM_BY_ERROR: Record<string, CameraProblem> = {
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  NotFoundError: 'missing',
  OverconstrainedError: 'missing',
};

function rememberedCamera(): string | null {
  try {
    return localStorage.getItem(REMEMBERED_CAMERA);
  } catch {
    return null;
  }
}

function rememberCamera(id: string) {
  try {
    localStorage.setItem(REMEMBERED_CAMERA, id);
  } catch {
    // Without storage the choice lasts as long as the scanner is open.
  }
}

/**
 * Full HD, as small codes on device labels are unreadable in the 640 × 480 a browser picks on its own. A chosen camera is
 * `exact`: with `ideal`, Chrome may open another one that offers more pixels.
 */
function constraintsFor(cameraId: string | null): MediaStreamConstraints {
  return {
    audio: false,
    video: {
      ...(cameraId ? { deviceId: { exact: cameraId } } : { facingMode: { ideal: 'environment' } }),
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    },
  };
}

const stopAll = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop());

/**
 * Opens a camera while `enabled` and lists the others. Starts with the camera the person chose last in this browser,
 * otherwise with the one facing away from them. The camera is switched off on unmount, when no longer enabled, and before another one opens.
 */
export function useCamera(enabled: boolean) {
  const [wanted, setWanted] = useState(rememberedCamera);
  const [attempt, setAttempt] = useState(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [problem, setProblem] = useState<CameraProblem | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const media = navigator.mediaDevices as MediaDevices | undefined;
    if (!globalThis.isSecureContext || !media) {
      setProblem('insecure');
      return;
    }
    let closed = false;
    let opened: MediaStream | null = null;
    setProblem(null);

    const list = async () => {
      const devices = await media.enumerateDevices().catch(() => []);
      if (closed) return;
      setCameras(
        devices
          .filter((device) => device.kind === 'videoinput' && device.deviceId !== '')
          .map((device) => ({ id: device.deviceId, label: device.label })),
      );
    };

    const open = async () => {
      try {
        const next = await media.getUserMedia(constraintsFor(wanted));
        if (closed) {
          stopAll(next);
          return;
        }
        opened = next;
        // Fires when the camera is unplugged or taken away, not when it is stopped here.
        next.getVideoTracks()[0]?.addEventListener('ended', () => !closed && setProblem('busy'));
        setStream(next);
      } catch (error) {
        if (closed) return;
        const { name } = error as Error;
        if (wanted !== null && name === 'OverconstrainedError') {
          // The remembered camera is not connected today: start with the default one.
          setWanted(null);
          return;
        }
        setProblem(PROBLEM_BY_ERROR[name] ?? 'busy');
      }
      // Only now: browsers name the cameras after the person has allowed one.
      await list();
    };

    void open();
    media.addEventListener('devicechange', list);
    return () => {
      closed = true;
      media.removeEventListener('devicechange', list);
      stopAll(opened);
      setStream(null);
    };
  }, [enabled, wanted, attempt]);

  const settings = stream?.getVideoTracks()[0]?.getSettings();
  return {
    stream,
    cameras,
    problem,
    cameraId: settings?.deviceId ?? wanted,
    /** Webcams and selfie cameras show a mirror image, so that moving a code left moves it left on the screen. */
    mirrored: settings !== undefined && settings.facingMode !== 'environment',
    choose: (id: string) => {
      rememberCamera(id);
      setWanted(id);
    },
    retry: () => setAttempt((count) => count + 1),
  };
}
