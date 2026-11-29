// Native printing targets the top document, not the scrolling service iframe.
// Stage only the already-prepared test sheets, on the original click stack.
const PRINT_START_TIMEOUT = 15000;
let clearPendingPrint;

function residentFrame() {
  const frame = window.frameElement;
  return frame?.classList.contains("works-service-frame") ? frame : null;
}

function isActive(frame, target) {
  return !frame.inert && target.location.pathname === "/print/";
}

// Native browser printing (e.g. Cmd+P) should print the same selected sheets.
export function connectResidentPrint(preview, pageSizeStyle, fitSheets, isReady) {
  const frame = residentFrame();
  if (!frame) return;
  const target = window.parent;
  const beforePrint = () => {
    if (!clearPendingPrint && isActive(frame, target) && isReady()) {
      stageSheets(frame, target, preview, pageSizeStyle, fitSheets, true);
    }
  };
  target.addEventListener("beforeprint", beforePrint);
  window.addEventListener("pagehide", () => {
    target.removeEventListener("beforeprint", beforePrint);
    clearPendingPrint?.();
  }, { once: true });
}

export function printCurrentSheets(preview, pageSizeStyle, fitSheets) {
  const frame = residentFrame();
  const target = frame ? window.parent : window;
  if (typeof target.print !== "function") {
    throw new Error("この環境では印刷機能(window.print)がサポートされていません");
  }
  if (!frame) {
    target.print();
    return;
  }
  if (!isActive(frame, target)) return;
  clearPendingPrint?.();
  const clear = stageSheets(frame, target, preview, pageSizeStyle, fitSheets);
  try {
    target.print();
  } catch (error) {
    clear();
    throw error;
  }
}

function stageSheets(frame, target, preview, pageSizeStyle, fitSheets, printStarted = false) {
  fitSheets();
  const sheets = [...preview.children].filter((node) => node.classList.contains("sheet-frame"));
  const source = document.querySelector('link[rel="stylesheet"][href^="/print/print.css"]')?.sheet;
  if (!sheets.length || !source) throw new Error("印刷用の紙面を読み込めませんでした。");

  const host = target.document;
  const output = host.createElement("main");
  output.id = "works-test-print-output";
  output.style.display = "none";
  output.append(...sheets.map((sheet) => host.importNode(sheet, true)));

  const styles = host.createElement("style");
  styles.media = "print";
  // The in-frame print CSS is already loaded; copying its rules avoids a
  // stylesheet request during the click and keeps all paper modes identical.
  styles.textContent = [
    ...[...source.cssRules].map((rule) => rule.cssText),
    pageSizeStyle.textContent,
    `html.works-service-host, html.works-service-host body {
      height: auto !important; overflow: visible !important;
    }
    html.works-service-host body > :not(#works-test-print-output) {
      display: none !important;
    }
    #works-test-print-output {
      display: block !important; width: auto !important;
    }
    #works-test-print-output, #works-test-print-output * {
      box-sizing: border-box;
    }`,
  ].join("\n");

  const media = target.matchMedia("print");
  const watchdog = target.setTimeout(() => {
    // Do not clear live print previews, however long the dialog stays open.
    // Some browsers suppress print without a lifecycle event at all.
    if (!printStarted && !media.matches) clear();
  }, PRINT_START_TIMEOUT);
  const frameObserver = new MutationObserver(() => { if (frame.inert) clear(); });
  function clear() {
    frameObserver.disconnect();
    target.clearTimeout(watchdog);
    target.removeEventListener("beforeprint", onPrintStarted);
    target.removeEventListener("afterprint", clear);
    target.removeEventListener("pagehide", clear);
    media.removeEventListener?.("change", onMediaChange);
    document.removeEventListener("pointerdown", afterInteraction, true);
    document.removeEventListener("keydown", afterInteraction, true);
    output.remove();
    styles.remove();
    if (clearPendingPrint === clear) clearPendingPrint = undefined;
  }
  function onPrintStarted() {
    printStarted = true;
  }
  function onMediaChange(event) {
    if (event.matches) onPrintStarted();
    else clear();
  }
  function afterInteraction() {
    if (!media.matches) clear();
  }

  clearPendingPrint = clear;
  frameObserver.observe(frame, { attributes: true, attributeFilter: ["inert"] });
  target.addEventListener("beforeprint", onPrintStarted);
  target.addEventListener("afterprint", clear);
  target.addEventListener("pagehide", clear);
  media.addEventListener?.("change", onMediaChange);
  // Also clear an unconfirmed request on the next interaction, for engines
  // that do not dispatch a print lifecycle event when the dialog is closed.
  document.addEventListener("pointerdown", afterInteraction, true);
  document.addEventListener("keydown", afterInteraction, true);
  host.head.append(styles);
  host.body.append(output);
  return clear;
}
