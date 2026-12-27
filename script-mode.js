function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

const backendMode = isLocalhostBackendMode();
let backendReady = !backendMode;
let backendLoading = false;
let mutationInFlight = false;
let backendError = "";
const createButton = $("createButton");
const modeStatus = $("modeStatus");
const backendRefreshButton = $("backendRefreshButton");

function renderModeStatus() {
  const clearDialogText = $("clearDialogText");
  const reconciliationScope = $("reconciliationScope");
  if (backendMode) {
    clearDialogText.textContent = "This permanently clears all fictional sample records from the shared local SQLite database. Every tab using this database will lose its history. This cannot be undone.";
    reconciliationScope.textContent = "Counts cover all fictional requests in the shared local SQLite database across tabs, not just filtered rows. No real funds are sent, held, or reconciled.";
  } else {
    clearDialogText.textContent = "This clears sample requests from this browser tab's session only. It does not affect other tabs or the local database. This cannot be undone.";
    reconciliationScope.textContent = "Counts cover fictional requests in this browser tab's session only, not just filtered rows. No real funds are sent, held, or reconciled.";
  }
  if (!backendMode) {
    modeStatus.textContent = "Local offline mode — no server or network requests. History is kept only for this browser tab's session.";
    modeStatus.className = "mode-status mode-offline";
    $("storageNote").textContent = "Offline file mode: history is stored in this tab's session when available. It is temporary and is not sent anywhere.";
  } else if (backendReady) {
    modeStatus.textContent = "Local backend connected — fictional records are stored in this demo's SQLite database until cleared. No real data or payments.";
    modeStatus.className = "mode-status mode-connected";
    $("storageNote").textContent = "Connected local mode: the server stores fictional records in SQLite and they persist across refreshes until you clear them. Data is not sent to an external service.";
  } else if (backendLoading) {
    modeStatus.textContent = "Connecting to the local demo backend…";
    modeStatus.className = "mode-status mode-connecting";
    $("storageNote").textContent = "Waiting for the local server. No browser-storage fallback is being used.";
  } else {
    modeStatus.textContent = `Local backend unavailable. No offline fallback is being used. ${backendError || "Refresh to try again."}`;
    modeStatus.className = "mode-status mode-error";
    $("storageNote").textContent = "The local server is unavailable. The app will not show or modify cached sample records; use Refresh local data to retry.";
  }
  backendRefreshButton.classList.toggle("hidden", !backendMode);
  backendRefreshButton.disabled = backendLoading || mutationInFlight;
  updateActionAvailability();
}

function updateActionAvailability() {
  const locked = backendMode && (!backendReady || backendLoading || mutationInFlight);
  createButton.disabled = Boolean(locked);
  advanceButton.disabled = Boolean(locked) || advanceButton.dataset.ended === "true";
  clearButton.disabled = Boolean(locked) || requests.length === 0;
}
