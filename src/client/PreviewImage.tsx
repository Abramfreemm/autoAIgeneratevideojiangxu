import * as React from 'react';
import { isPreviewSource } from './thumb-cache.ts';
import type { Translate } from './translations.ts';

type PreviewProps = { src: string; label: string; close: () => void; t: Translate };
const h = React.createElement;

export function PreviewImage({ src, label, close, t }: PreviewProps) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const dismiss = React.useRef<HTMLButtonElement>(null);
  React.useLayoutEffect(() => {
    const el = dialog.current!;
    const returnFocus = el.ownerDocument.activeElement;
    el.showModal();
    dismiss.current?.focus({ preventScroll: true });
    return () => {
      el.close();
      if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    };
  }, []);
  return h(
    'dialog',
    {
      className: 'jx-preview',
      ref: dialog,
      'aria-label': label,
      onCancel: (event: React.SyntheticEvent) => {
        event.preventDefault();
        close();
      },
      onClick: (event: React.MouseEvent) => {
        if (event.target === event.currentTarget) close();
      }
    },
    h(ZoomView, { key: src, src, label, t, close, dismiss })
  );
}

function ZoomView({ src, label, t, close, dismiss }: PreviewProps & { dismiss: React.RefObject<HTMLButtonElement> }) {
  const stage = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState<{ width: number; height: number }>();
  const [fit, setFit] = React.useState(1);
  const [zoom, setZoom] = React.useState<number | null>(null);
  const [broken, setBroken] = React.useState(() => !isPreviewSource(src));
  const [attempt, retry] = React.useReducer((n: number) => n + 1, 0);
  const scale = zoom ?? fit;
  const min = Math.min(fit, 0.1);
  const center = React.useRef({ x: 0.5, y: 0.5 });

  React.useLayoutEffect(() => {
    const el = stage.current;
    if (!el || !size) return;
    const measure = () => {
      if (el.clientWidth && el.clientHeight)
        setFit(Math.min(1, el.clientWidth / size.width, el.clientHeight / size.height));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [size]);

  // Keep the point at the center of the viewport visible during successive zooms.
  function change(next: number | null) {
    const el = stage.current;
    if (!size || !el) return;
    center.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight
    };
    setZoom(next === null ? null : Math.min(8, Math.max(min, next)));
  }
  React.useLayoutEffect(() => {
    const el = stage.current;
    if (!el || !size) return;
    el.scrollLeft = center.current.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = center.current.y * el.scrollHeight - el.clientHeight / 2;
  }, [scale, size]);

  const shortcuts: Record<string, () => void> = {
    '+': () => change(scale * 1.25),
    '=': () => change(scale * 1.25),
    '-': () => change(scale / 1.25),
    '0': () => change(null),
    '1': () => change(1)
  };
  const keyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
    const action = shortcuts[e.key];
    if (action) {
      e.preventDefault();
      e.stopPropagation();
      action();
    }
  };
  const control = (name: string, key: string, text = name, disabled = false) =>
    h(
      'button',
      {
        type: 'button',
        className: 'jx-btn',
        title: `${name} (${key})`,
        'aria-label': name,
        disabled: !size || disabled,
        onClick: shortcuts[key]
      },
      text
    );
  return h(
    React.Fragment,
    null,
    h(
      'div',
      { className: 'jx-preview-header', onKeyDown: keyDown },
      h('strong', { title: label }, label),
      !broken &&
        h(
          'div',
          { className: 'jx-preview-tools' },
          control(t('zoomOut'), '-', '−', scale <= min),
          h('output', null, size ? `${Math.round(scale * 100)}%` : '—'),
          control(t('zoomIn'), '+', '+', scale >= 8),
          control(t('zoomFit'), '0'),
          control(t('zoomActual'), '1')
        ),
      h(
        'button',
        { type: 'button', ref: dismiss, className: 'jx-btn', title: `${t('close')} (Esc)`, onClick: close },
        t('close')
      )
    ),
    h(
      'div',
      { className: 'jx-preview-stage', ref: stage, tabIndex: 0, onKeyDown: keyDown, 'aria-label': label },
      broken
        ? h(
            'p',
            { className: 'jx-warn', role: 'alert' },
            t('broken'),
            ' ',
            isPreviewSource(src) &&
              h(
                'button',
                {
                  className: 'jx-btn',
                  type: 'button',
                  onClick: () => {
                    setBroken(false);
                    retry();
                    dismiss.current?.focus();
                  }
                },
                t('imageRetry')
              )
          )
        : h(
            React.Fragment,
            null,
            !size && h('p', { className: 'jx-muted', role: 'status' }, t('imageLoading')),
            h('img', {
              key: attempt,
              alt: label,
              referrerPolicy: 'no-referrer',
              decoding: 'async',
              src,
              style: size ? { width: Math.max(1, Math.floor(size.width * scale)) } : { display: 'none' },
              onLoad: (e: React.SyntheticEvent<HTMLImageElement>) => {
                const { naturalWidth: width, naturalHeight: height } = e.currentTarget;
                if (width && height) setSize({ width, height });
                else setBroken(true);
              },
              onError: () => setBroken(true)
            })
          )
    )
  );
}
