import { extractPageFromDocument } from '../capture/readabilityExtractor';

let lastCapturedUrl = '';

function captureAndSend(force = false): void {
  const currentUrl = window.location.href;
  if (!force && currentUrl === lastCapturedUrl) return;
  if (!document.body || (document.body.innerText || '').trim().length < 40) return;

  lastCapturedUrl = currentUrl;
  const payload = extractPageFromDocument(document, currentUrl);

  chrome.runtime.sendMessage(
    {
      type: 'PAGE_CAPTURED',
      payload,
      force,
    },
    () => {
      // Ignore disconnect errors if service worker is waking up
      void chrome.runtime.lastError;
    }
  );
}

// Delay slightly so SPAs finish initial hydration
setTimeout(() => {
  captureAndSend(false);
}, 1200);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'EXTRACT_NOW') {
    const payload = extractPageFromDocument(document, window.location.href);
    sendResponse({ ok: true, payload });
    return true;
  }
  return false;
});

