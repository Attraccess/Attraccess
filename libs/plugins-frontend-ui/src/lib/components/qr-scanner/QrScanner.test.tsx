import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QrScanner } from './QrScanner';
import { QrScannerModal } from './QrScannerModal';
import type { FoundCode } from './types';

const decoder = vi.hoisted(() => ({ decodeFrame: vi.fn(), prepareDecoder: vi.fn() }));
vi.mock('./decodeFrame', () => decoder);

const REMEMBERED = 'attraccess.qr-scanner.camera';
const FRAME = { width: 1280, height: 720 };

/** A square code of 100 pixels with its top left corner at `x`, `y`. */
const code = (text: string, x = 100, y = 100): FoundCode => ({
  text,
  corners: [
    { x, y },
    { x: x + 100, y },
    { x: x + 100, y: y + 100 },
    { x, y: y + 100 },
  ],
});

const stop = vi.fn();
const getUserMedia = vi.fn();
let devices: Array<Partial<MediaDeviceInfo>>;
let track: EventTarget & { getSettings: () => MediaTrackSettings; stop: () => void };

function cameraStream(settings: MediaTrackSettings) {
  track = Object.assign(new EventTarget(), { getSettings: () => settings, stop });
  return { getTracks: () => [track], getVideoTracks: () => [track] };
}

beforeEach(() => {
  devices = [
    { kind: 'videoinput', deviceId: 'front', label: 'FaceTime HD Camera (05ac:8600)' },
    { kind: 'audioinput', deviceId: 'mic', label: 'Microphone' },
    { kind: 'videoinput', deviceId: 'usb', label: '' },
  ];
  getUserMedia.mockImplementation(async () => cameraStream({ deviceId: 'front' }));
  decoder.decodeFrame.mockResolvedValue([]);
  decoder.prepareDecoder.mockResolvedValue(undefined);
  vi.stubGlobal('isSecureContext', true);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: Object.assign(new EventTarget(), { getUserMedia, enumerateDevices: async () => devices }),
  });
  for (const [name, value] of Object.entries({ readyState: 4, videoWidth: FRAME.width, videoHeight: FRAME.height }))
    vi.spyOn(HTMLVideoElement.prototype, name as 'readyState', 'get').mockReturnValue(value as 4);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockReturnValue(undefined);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => undefined,
    getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
  } as never);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const usable = () => document.querySelectorAll('[data-cy="qr-scanner-code-ok"]');
const unusable = () => document.querySelectorAll('[data-cy="qr-scanner-code-wrong"]');

describe('QrScanner', () => {
  it('outlines a usable code in green, then hands it over once', async () => {
    decoder.decodeFrame.mockResolvedValue([code('yes')]);
    const onScan = vi.fn();
    render(<QrScanner onScan={onScan} />);

    await waitFor(() => expect(usable()).toHaveLength(1));
    expect(onScan).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('QR code found');
    await waitFor(() => expect(onScan).toHaveBeenCalledExactlyOnceWith('yes'));
  });

  it('says next to each unusable code why, and keeps looking', async () => {
    decoder.decodeFrame.mockResolvedValue([code('a'), code('b', 600, 500)]);
    const onScan = vi.fn();
    render(<QrScanner onScan={onScan} findProblem={(text) => (text === 'good' ? null : `Not usable: ${text}`)} />);

    await waitFor(() => expect(unusable()).toHaveLength(2));
    expect(unusable()[0]).toHaveTextContent('Not usable: a');
    expect(unusable()[1]).toHaveTextContent('Not usable: b');
    expect(screen.getByRole('status')).toHaveTextContent('Not usable: a');
    expect(onScan).not.toHaveBeenCalled();

    decoder.decodeFrame.mockResolvedValue([code('a'), code('good', 600, 500)]);
    await waitFor(() => expect(onScan).toHaveBeenCalledWith('good'));
    expect(unusable()).toHaveLength(0);
  });

  it('takes the usable code nearest to the middle of the picture', async () => {
    decoder.decodeFrame.mockResolvedValue([code('edge', 0, 0), code('middle', 590, 310)]);
    const onScan = vi.fn();
    render(<QrScanner onScan={onScan} />);
    await waitFor(() => expect(onScan).toHaveBeenCalledWith('middle'));
  });

  it('takes a closer look at the middle when the whole picture shows no code, and outlines it where it is', async () => {
    decoder.decodeFrame.mockResolvedValueOnce([]).mockResolvedValue([code('a', 600, 300)]);
    render(<QrScanner onScan={vi.fn()} />);
    await waitFor(() => expect(usable()).toHaveLength(1));
    expect(decoder.decodeFrame).toHaveBeenCalledTimes(2);
    // Left edge 600 in the double-size middle part is 320 + 300 in the picture, which a webcam mirrors.
    const [first] =
      document
        .querySelector('path')
        ?.getAttribute('d')
        ?.match(/[\d.]+/g) ?? [];
    expect(Math.abs(Number(first) - (FRAME.width - 620))).toBeLessThan(10);
  });

  it('removes the outline after the code left the picture', async () => {
    decoder.decodeFrame.mockResolvedValue([code('a')]);
    render(<QrScanner onScan={vi.fn()} findProblem={() => 'Wrong'} />);
    await waitFor(() => expect(unusable()).toHaveLength(1));
    decoder.decodeFrame.mockResolvedValue([]);
    await waitFor(() => expect(unusable()).toHaveLength(0));
  });

  it.each([
    ['mirrors a webcam', undefined, 1080],
    ['does not mirror the camera on the back', 'environment', 200],
  ])('%s, picture and outlines alike', async (_label, facingMode, x) => {
    getUserMedia.mockImplementation(async () => cameraStream({ deviceId: 'front', facingMode }));
    decoder.decodeFrame.mockResolvedValue([code('a')]);
    render(<QrScanner onScan={vi.fn()} findProblem={() => 'Wrong'} />);
    await waitFor(() => expect(unusable()).toHaveLength(1));
    // The outline's top right corner, or top left when mirrored, stands off the code by a few pixels.
    const [first] =
      document
        .querySelector('path')
        ?.getAttribute('d')
        ?.match(/[\d.]+/g) ?? [];
    expect(Math.abs(Number(first) - (facingMode ? x - 100 : x + 100))).toBeLessThan(10);
    expect(screen.getByLabelText('Camera preview').className.includes('-scale-x-100')).toBe(!facingMode);
  });

  it('asks for the back camera in full HD, and lets the person choose another one, which it remembers', async () => {
    render(<QrScanner onScan={vi.fn()} />);
    const trigger = await screen.findByRole('button', { name: /camera/i });
    expect(getUserMedia.mock.calls[0][0].video).toMatchObject({
      facingMode: { ideal: 'environment' },
      width: { ideal: 1920 },
    });
    expect(trigger).toHaveTextContent('FaceTime HD Camera');
    expect(trigger).not.toHaveTextContent('05ac');

    fireEvent.click(trigger);
    // The microphone is no camera; a nameless camera gets a number.
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'FaceTime HD Camera',
      'Camera 2',
    ]);
    fireEvent.click(screen.getByRole('option', { name: 'Camera 2' }));

    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    expect(getUserMedia.mock.calls[1][0].video).toMatchObject({ deviceId: { exact: 'usb' } });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(REMEMBERED)).toBe('usb');
  });

  it('starts with the default camera when the remembered one is not connected', async () => {
    localStorage.setItem(REMEMBERED, 'gone');
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'OverconstrainedError' }));
    render(<QrScanner onScan={vi.fn()} />);
    await waitFor(() => expect(decoder.decodeFrame).toHaveBeenCalled());
    expect(getUserMedia.mock.calls.map(([{ video }]) => video.deviceId)).toEqual([{ exact: 'gone' }, undefined]);
  });

  it('offers no choice with a single camera', async () => {
    devices = devices.slice(0, 1);
    render(<QrScanner onScan={vi.fn()} />);
    await waitFor(() => expect(decoder.decodeFrame).toHaveBeenCalled());
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['NotAllowedError', 'Camera access denied'],
    ['NotFoundError', 'No camera found'],
    ['NotReadableError', 'Camera not available'],
  ])('explains %s, offers the fallback and can try again', async (name, title) => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('x'), { name }));
    render(<QrScanner onScan={vi.fn()} fallbackHint="Type the code instead." />);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(title));
    // Once for everybody, once for screen readers.
    expect(screen.getAllByText(title)).toHaveLength(2);
    expect(screen.getByText(/Type the code instead\.$/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Camera preview')).toBeInTheDocument();
    await waitFor(() => expect(decoder.decodeFrame).toHaveBeenCalled());
  });

  it('says so without a secure context, where trying again cannot help', async () => {
    vi.stubGlobal('isSecureContext', false);
    render(<QrScanner onScan={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The camera cannot be used here'));
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('says so when the camera is unplugged or the decoder cannot be loaded', async () => {
    render(<QrScanner onScan={vi.fn()} />);
    await waitFor(() => expect(decoder.decodeFrame).toHaveBeenCalled());
    act(() => void track.dispatchEvent(new Event('ended')));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Camera not available'));

    decoder.prepareDecoder.mockRejectedValue(new Error('offline'));
    stop.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The scanner could not be loaded'));
    // Nobody looks at the picture any more: the camera light must go out.
    expect(stop).toHaveBeenCalled();
  });

  it('goes on after a frame that cannot be decoded, and gives up when none can', async () => {
    decoder.decodeFrame.mockRejectedValueOnce(new Error('bad frame')).mockResolvedValue([code('yes')]);
    const onScan = vi.fn();
    const { unmount } = render(<QrScanner onScan={onScan} />);
    await waitFor(() => expect(onScan).toHaveBeenCalledWith('yes'));
    unmount();

    decoder.decodeFrame.mockRejectedValue(new Error('broken'));
    render(<QrScanner onScan={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The scanner could not be loaded'), {
      timeout: 4000,
    });
  });

  it('switches the camera off when it closes, also while it is still starting', async () => {
    const { unmount } = render(<QrScanner onScan={vi.fn()} />);
    await waitFor(() => expect(decoder.decodeFrame).toHaveBeenCalled());
    unmount();
    expect(stop).toHaveBeenCalledTimes(1);

    let start: (stream: unknown) => void = () => undefined;
    getUserMedia.mockReturnValueOnce(new Promise((resolve) => (start = resolve)));
    render(<QrScanner onScan={vi.fn()} />).unmount();
    await act(async () => start(cameraStream({})));
    expect(stop).toHaveBeenCalledTimes(2);
  });
});

describe('QrScannerModal', () => {
  it('closes itself after a usable code', async () => {
    decoder.decodeFrame.mockResolvedValue([code('yes')]);
    const onScan = vi.fn();
    const onOpenChange = vi.fn();
    render(<QrScannerModal isOpen title="Scan it" onOpenChange={onOpenChange} onScan={onScan} />);
    expect(screen.getByRole('dialog', { name: 'Scan it' })).toBeInTheDocument();
    await waitFor(() => expect(onScan).toHaveBeenCalledWith('yes'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('drops a code that was found in the moment the person closed it', async () => {
    decoder.decodeFrame.mockResolvedValue([code('yes')]);
    const onScan = vi.fn();
    const { rerender } = render(<QrScannerModal isOpen title="Scan it" onOpenChange={vi.fn()} onScan={onScan} />);
    await waitFor(() => expect(usable()).toHaveLength(1));
    rerender(<QrScannerModal isOpen={false} title="Scan it" onOpenChange={vi.fn()} onScan={onScan} />);
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(onScan).not.toHaveBeenCalled();
  });
});
