import { JSDOM } from 'jsdom';

/** Install a fresh jsdom document on the Node globals for component tests. */
export function installDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>');
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    Node: dom.window.Node,
    Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent,
    File: dom.window.File,
    Blob: dom.window.Blob,
    FileReader: dom.window.FileReader
  };
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  // jsdom does not implement scrolling APIs; the panel calls them on navigation and quote focus.
  dom.window.HTMLElement.prototype.scrollTo = function scrollTo() {};
  dom.window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return dom;
}

export function buttonByText(root: ParentNode, text: string): HTMLButtonElement {
  const buttons = [...root.querySelectorAll('button')];
  const match = buttons.find((b) => (b.textContent ?? '').includes(text));
  if (!match) throw new Error(`Button not found: ${text}; have: ${buttons.map((b) => b.textContent).join(' | ')}`);
  return match as HTMLButtonElement;
}
