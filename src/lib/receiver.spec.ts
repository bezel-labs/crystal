import { startLivePreviewReceiver, DEFAULT_STYLE_ID } from './receiver';
import { LIVE_PREVIEW_CSS_TYPE, LIVE_PREVIEW_GOOGLE_FONTS_TYPE, LIVE_PREVIEW_READY_TYPE } from './protocol';
import { GOOGLE_FONTS_MARKER } from './google-fonts';
import { DEFAULT_PARENT_ORIGINS } from './origins';

const ALLOWED = 'https://app.example.com';

let previewWindow: Window;

const dispatchCss = (css: unknown, origin: string) => {
  previewWindow.dispatchEvent(
    new MessageEvent('message', { data: { type: LIVE_PREVIEW_CSS_TYPE, css }, origin })
  );
};

const dispatchFonts = (fonts: unknown, origin: string) => {
  previewWindow.dispatchEvent(
    new MessageEvent('message', { data: { type: LIVE_PREVIEW_GOOGLE_FONTS_TYPE, fonts }, origin })
  );
};

describe('startLivePreviewReceiver', () => {
  let receiver: { stop: () => void } | null = null;

  let iframe: HTMLIFrameElement;

  beforeEach(() => {
    iframe = document.createElement('iframe');
    document.body.appendChild(iframe);
    previewWindow = iframe.contentWindow!;
  });

  afterEach(() => {
    receiver?.stop();
    receiver = null;
    iframe.remove();
    document.getElementById(DEFAULT_STYLE_ID)?.remove();
    document.head.querySelectorAll(`[${GOOGLE_FONTS_MARKER}]`).forEach((el) => el.remove());
  });

  it('does not attach a listener or apply updates in a standalone page', () => {
    const addListener = jest.spyOn(window, 'addEventListener');
    const postMessage = jest.spyOn(window, 'postMessage');
    const onApply = jest.fn();
    const onGoogleFontsApply = jest.fn();
    try {
      receiver = startLivePreviewReceiver({ allowedOrigins: [ALLOWED], onApply, onGoogleFontsApply });

      window.dispatchEvent(new MessageEvent('message', {
        data: { type: LIVE_PREVIEW_CSS_TYPE, css: '.x { color: red; }' }, origin: ALLOWED,
      }));
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: LIVE_PREVIEW_GOOGLE_FONTS_TYPE, fonts: [{ family: 'Poppins' }] }, origin: ALLOWED,
      }));

      expect(addListener).not.toHaveBeenCalledWith('message', expect.any(Function));
      expect(postMessage).not.toHaveBeenCalled();
      expect(onApply).not.toHaveBeenCalled();
      expect(onGoogleFontsApply).not.toHaveBeenCalled();
      expect(document.getElementById(DEFAULT_STYLE_ID)).toBeNull();
      expect(document.head.querySelector(`[${GOOGLE_FONTS_MARKER}]`)).toBeNull();
      expect(() => receiver?.stop()).not.toThrow();
    } finally {
      addListener.mockRestore();
      postMessage.mockRestore();
    }
  });

  it('announces readiness to the embedding parent', () => {
    const postMessage = jest.spyOn(window, 'postMessage').mockImplementation(() => {});
    try {
      receiver = startLivePreviewReceiver({ source: previewWindow, allowedOrigins: [ALLOWED] });
      expect(postMessage).toHaveBeenCalledWith({ type: LIVE_PREVIEW_READY_TYPE }, '*');
    } finally {
      postMessage.mockRestore();
    }
  });

  it('throws on an empty allowlist', () => {
    expect(() => startLivePreviewReceiver({ allowedOrigins: [] })).toThrow();
  });

  it('defaults to DEFAULT_PARENT_ORIGINS (bezel.new only, no localhost/"*")', () => {
    expect(DEFAULT_PARENT_ORIGINS).toEqual([
      'https://bezel.new',
      'https://*.bezel.new',
    ]);
  });

  it('accepts a nested bezel.new subdomain under the default allowlist', () => {
    receiver = startLivePreviewReceiver({ source: previewWindow });

    dispatchCss('.x { color: red; }', 'https://app.bezel.new');
    dispatchCss('.y { color: blue; }', 'https://dev.app.bezel.new');

    expect(document.getElementById(DEFAULT_STYLE_ID)?.textContent).toBe('.y { color: blue; }');
  });

  it('ignores non-bezel origins under the default allowlist', () => {
    receiver = startLivePreviewReceiver({ source: previewWindow });

    dispatchCss('.x { color: red; }', 'https://evilbezel.new');
    dispatchCss('.x { color: red; }', 'https://bezel.new.evil.com');
    dispatchCss('.x { color: red; }', 'http://localhost:4200');

    expect(document.getElementById(DEFAULT_STYLE_ID)).toBeNull();
  });

  it('injects valid CSS from an allowed origin into one style node', () => {
    const onApply = jest.fn();
    receiver = startLivePreviewReceiver({ source: previewWindow, allowedOrigins: [ALLOWED], onApply });

    dispatchCss('.x { color: red; }', ALLOWED);

    const style = document.getElementById(DEFAULT_STYLE_ID);
    expect(style).toBeInstanceOf(HTMLStyleElement);
    expect(style?.textContent).toBe('.x { color: red; }');
    expect(onApply).toHaveBeenCalledWith('.x { color: red; }');
  });

  it('reuses the same style node on repeated updates', () => {
    receiver = startLivePreviewReceiver({ source: previewWindow, allowedOrigins: [ALLOWED] });

    dispatchCss('.x { color: red; }', ALLOWED);
    dispatchCss('.x { color: blue; }', ALLOWED);

    expect(document.querySelectorAll(`#${DEFAULT_STYLE_ID}`)).toHaveLength(1);
    expect(document.getElementById(DEFAULT_STYLE_ID)?.textContent).toBe('.x { color: blue; }');
  });

  it('ignores messages from a disallowed origin', () => {
    receiver = startLivePreviewReceiver({ source: previewWindow, allowedOrigins: [ALLOWED] });

    dispatchCss('.x { color: red; }', 'https://evil.example.com');

    expect(document.getElementById(DEFAULT_STYLE_ID)).toBeNull();
  });

  it('rejects unsafe CSS via onReject without injecting', () => {
    const onReject = jest.fn();
    receiver = startLivePreviewReceiver({ source: previewWindow, allowedOrigins: [ALLOWED], onReject });

    dispatchCss('.x{}</style><script>alert(1)</script>', ALLOWED);

    expect(onReject).toHaveBeenCalled();
    expect(document.getElementById(DEFAULT_STYLE_ID)).toBeNull();
  });

  it('stops listening after stop()', () => {
    receiver = startLivePreviewReceiver({ source: previewWindow, allowedOrigins: [ALLOWED] });
    receiver.stop();
    receiver = null;

    dispatchCss('.x { color: red; }', ALLOWED);

    expect(document.getElementById(DEFAULT_STYLE_ID)).toBeNull();
  });

  it('loads Google Fonts from an allowed origin', () => {
    const onGoogleFontsApply = jest.fn();
    receiver = startLivePreviewReceiver({ source: previewWindow, allowedOrigins: [ALLOWED], onGoogleFontsApply });

    dispatchFonts([{ family: 'Poppins', weights: [400] }], ALLOWED);

    const sheet = document.head.querySelector(`link[${GOOGLE_FONTS_MARKER}="stylesheet"]`);
    expect(sheet?.getAttribute('href')).toContain('family=Poppins:wght@400');
    expect(onGoogleFontsApply).toHaveBeenCalledWith([{ family: 'Poppins', weights: [400] }]);
  });

  it('ignores Google Fonts from a disallowed origin', () => {
    receiver = startLivePreviewReceiver({ source: previewWindow, allowedOrigins: [ALLOWED] });

    dispatchFonts([{ family: 'Poppins' }], 'https://evil.example.com');

    expect(document.head.querySelector(`link[${GOOGLE_FONTS_MARKER}="stylesheet"]`)).toBeNull();
  });

  it('rejects unsafe font families via onReject', () => {
    const onReject = jest.fn();
    receiver = startLivePreviewReceiver({ source: previewWindow, allowedOrigins: [ALLOWED], onReject });

    dispatchFonts([{ family: 'Roboto&display=block' }], ALLOWED);

    expect(onReject).toHaveBeenCalled();
    expect(document.head.querySelector(`link[${GOOGLE_FONTS_MARKER}="stylesheet"]`)).toBeNull();
  });

  it('does not load fonts when loadGoogleFonts is disabled', () => {
    receiver = startLivePreviewReceiver({ source: previewWindow, allowedOrigins: [ALLOWED], loadGoogleFonts: false });

    dispatchFonts([{ family: 'Poppins' }], ALLOWED);

    expect(document.head.querySelector(`link[${GOOGLE_FONTS_MARKER}="stylesheet"]`)).toBeNull();
  });
});
