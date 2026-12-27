function setFormMessage(message) {
  $("formMessage").textContent = message;
}

function setBackendUnavailable(error) {
  backendReady = false;
  backendError = error;
  requests = [];
  selectedId = null;
  renderModeStatus();
  renderHistory();
}

function describeApiError(error) {
  if (error && error.status) return `The local server returned HTTP ${error.status}. Refresh to try again.`;
  if (error && /returned|confirm|unknown|duplicate|invalid/i.test(error.message || "")) {
    return "The local server response could not be verified. Refresh to check the saved sample data.";
  }
  return "The local backend request failed. Make sure the demo server is running, then refresh.";
}

async function apiJson(path, options) {
  if (typeof fetch !== "function") throw new Error("Fetch is unavailable");
  const response = await fetch(path, options);
  if (!response || !response.ok) {
    const error = new Error("Local API request failed");
    error.status = response && response.status;
    throw error;
  }
  return response.json();
}

function validateApiRequest(item) {
  const request = safeLoadRequest(item);
  if (!request) throw new Error("The local server returned an invalid sample request.");
  return request;
}

function validateApiList(data) {
  if (!data || !Array.isArray(data.requests) || data.requests.length > MAX_REQUESTS) {
    throw new Error("The local server returned an invalid request list.");
  }
  const seenIds = new Set();
  const seenReferences = new Set();
  const loaded = data.requests.map(validateApiRequest);
  loaded.forEach(request => {
    const ref = request.reference.toLowerCase();
    if (seenIds.has(request.id) || seenReferences.has(ref)) throw new Error("The local server returned duplicate sample requests.");
    seenIds.add(request.id);
    seenReferences.add(ref);
  });
  return loaded;
}

function installBackendRequests(list) {
  requests = list;
  if (!requests.some(request => request.id === selectedId)) selectedId = requests[0]?.id || null;
  backendReady = true;
  backendLoading = false;
  backendError = "";
  renderModeStatus();
  renderHistory();
}

async function refreshBackend() {
  if (!backendMode || backendLoading || mutationInFlight) return;
  backendLoading = true;
  backendError = "";
  renderModeStatus();
  try {
    const data = await apiJson("/api/requests", { method: "GET", headers: { Accept: "application/json" } });
    installBackendRequests(validateApiList(data));
  } catch (error) {
    setBackendUnavailable(error.message === "The local server returned an invalid sample request." || error.message.includes("invalid request") || error.message.includes("duplicate")
      ? "The local server returned invalid demo data. Refresh to try again."
      : describeApiError(error));
  } finally {
    backendLoading = false;
    renderModeStatus();
  }
}

function beginMutation() {
  if (mutationInFlight || (backendMode && (!backendReady || backendLoading))) return false;
  mutationInFlight = true;
  renderModeStatus();
  renderHistory();
  return true;
}

function finishMutation() {
  mutationInFlight = false;
  renderModeStatus();
  renderHistory();
}

async function runBackendMutation(path, method, body, action) {
  if (!beginMutation()) return false;
  try {
    const data = await apiJson(path, {
      method,
      headers: body ? { Accept: "application/json", "Content-Type": "application/json" } : { Accept: "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    if (action === "create" || action === "advance") {
      const updated = validateApiRequest(data && data.request);
      if (action === "create") {
        if (requests.some(item => item.id === updated.id || item.reference.toLowerCase() === updated.reference.toLowerCase())) {
          throw new Error("The local server returned a duplicate sample request.");
        }
        requests.unshift(updated);
        selectedId = updated.id;
      } else {
        if (!requests.some(item => item.id === updated.id)) throw new Error("The local server returned an unknown sample request.");
        requests = requests.map(item => item.id === updated.id ? updated : item);
      }
    } else if (action === "clear") {
      if (!data || data.ok !== true) throw new Error("The local server did not confirm clearing the sample history.");
      requests = [];
      selectedId = null;
      historySearch.value = "";
      statusFilter.value = "all";
    }
    backendReady = true;
    backendError = "";
    if (action === "create") setFormMessage("Sample request created in the local demo database. No real service was contacted and no payment occurred.");
    if (action === "advance") setFormMessage("Sample status updated by the local demo backend. No real-world outcome is implied.");
    if (action === "clear") setFormMessage("Local sample history cleared from the demo database. No real data or payments were involved.");
    renderModeStatus();
    renderHistory();
    return true;
  } catch (error) {
    setBackendUnavailable(describeApiError(error));
    setFormMessage("The local server did not confirm that action. Refresh the connection to check the saved sample data before retrying.");
    return false;
  } finally {
    finishMutation();
  }
}
