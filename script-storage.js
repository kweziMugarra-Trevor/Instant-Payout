// Session-only storage helpers for file:// offline mode.
function setStorageNotice(message) {
  $("storageNote").textContent = message;
}

function saveRequests() {
  if (!storageAvailable) return;
  try {
    sessionStorageRef.setItem(STORAGE_KEY, JSON.stringify({ requests, selectedId }));
    setStorageNotice("Sample history is stored in this tab's session only when browser storage is available. It is not durable and is not sent anywhere.");
  } catch (_error) {
    // Keep the current in-memory list usable if the browser blocks or fills session storage.
    storageAvailable = false;
    sessionStorageRef = null;
    setStorageNotice("Temporary in-memory sample history only: this browser blocked session storage. Refreshing or closing the tab may clear it. Nothing is sent anywhere.");
  }
}

function safeLoadRequest(item) {
  if (!item || typeof item !== "object") return null;
  if (typeof item.id !== "string" || typeof item.name !== "string" || typeof item.reference !== "string") return null;
  if (item.name.trim().length < 1 || item.name.length > MAX_NAME_LENGTH) return null;
  if (item.reference.trim().length < 1 || item.reference.length > MAX_REFERENCE_LENGTH) return null;
  if (!Number.isSafeInteger(item.amount) || item.amount <= 0 || !Object.hasOwn(scenarios, item.scenario)) return null;
  const limit = scenarios[item.scenario].steps.length - 1;
  return {
    id: item.id,
    name: item.name.trim(),
    reference: item.reference.trim(),
    amount: item.amount,
    channel: typeof item.channel === "string" ? item.channel.slice(0, 60) : "Sample channel",
    scenario: item.scenario,
    step: Number.isInteger(item.step) ? Math.max(0, Math.min(item.step, limit)) : 0
  };
}

function loadRequests() {
  try {
    sessionStorageRef = window.sessionStorage;
    const saved = sessionStorageRef.getItem(STORAGE_KEY);
    storageAvailable = true;
    if (saved) {
      const parsed = JSON.parse(saved);
      const storedRequests = Array.isArray(parsed) ? parsed : parsed.requests;
      if (Array.isArray(storedRequests)) {
        const seenReferences = new Set();
        requests = storedRequests.slice(0, MAX_REQUESTS).map(safeLoadRequest).filter(Boolean).filter(request => {
          const key = request.reference.toLowerCase();
          if (seenReferences.has(key)) return false;
          seenReferences.add(key);
          return true;
        });
        if (!Array.isArray(parsed) && typeof parsed.selectedId === "string") selectedId = parsed.selectedId;
        if (!requests.some(request => request.id === selectedId)) selectedId = requests[0]?.id || null;
      }
    }
    setStorageNotice("Sample history is stored in this tab's session only when browser storage is available. It is not durable and is not sent anywhere.");
  } catch (_error) {
    storageAvailable = false;
    sessionStorageRef = null;
    setStorageNotice("Temporary in-memory sample history only: this browser blocked session storage. Refreshing or closing the tab may clear it. Nothing is sent anywhere.");
  }
}

