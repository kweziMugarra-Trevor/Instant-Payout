// Form, tracking, filter, and clear event handlers.
loadExampleButton.addEventListener("click", () => {
  nameInput.value = "Alex Example";
  referenceInput.value = nextExampleReference();
  amountInput.value = "55000";
  channelInput.selectedIndex = 0;
  scenarioInput.value = "success";
  [nameInput, referenceInput, amountInput].forEach((input, index) => clearError(input, ["memberNameError", "referenceError", "amountError"][index]));
  setFormMessage("Fictional example loaded in the form. Review it and choose Create sample request to add it; nothing was submitted.");
});

historySearch.addEventListener("input", renderHistory);
statusFilter.addEventListener("change", renderHistory);
backendRefreshButton.addEventListener("click", refreshBackend);

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (backendMode && (!backendReady || backendLoading || mutationInFlight)) {
    setFormMessage("Connect to the local demo backend before creating a sample request. Nothing was created.");
    return;
  }
  const details = validateForm();
  if (!details) return;
  if (requests.length >= MAX_REQUESTS) {
    setFormMessage("This demo keeps at most 100 sample requests. Clear history before adding more.");
    return;
  }
  const request = {
    id: newRequestId(),
    ...details,
    channel: channelInput.value,
    scenario: Object.hasOwn(scenarios, scenarioInput.value) ? scenarioInput.value : "success",
    step: 0
  };
  if (backendMode) {
    const payload = { name: request.name, reference: request.reference, amount: request.amount, channel: request.channel, scenario: request.scenario, step: 0 };
    const succeeded = await runBackendMutation("/api/requests", "POST", payload, "create");
    if (!succeeded) return;
  } else {
    requests.unshift(request);
    selectedId = request.id;
    saveRequests();
    renderHistory();
    setFormMessage("Sample request created. Nothing was sent to a real service.");
  }
  form.reset();
  amountInput.value = "55000";
  [nameInput, referenceInput, amountInput].forEach((input, index) => clearError(input, ["memberNameError", "referenceError", "amountError"][index]));
});

[nameInput, referenceInput, amountInput].forEach((input, index) => {
  input.addEventListener("input", () => clearError(input, ["memberNameError", "referenceError", "amountError"][index]));
});

advanceButton.addEventListener("click", async () => {
  const request = requests.find(item => item.id === selectedId);
  if (!request || request.step >= getScenario(request).steps.length - 1 || mutationInFlight) return;
  if (backendMode) {
    await runBackendMutation(`/api/requests/${encodeURIComponent(request.id)}/advance`, "POST", { expected_step: request.step }, "advance");
  } else {
    request.step += 1;
    saveRequests();
    renderHistory();
  }
});

historyBody.addEventListener("click", event => {
  const button = event.target.closest("button[data-request-id]");
  if (!button) return;
  selectedId = button.dataset.requestId;
  if (!backendMode) saveRequests();
  renderHistory();
});

function closeClearDialog() {
  if (typeof clearDialog.close === "function" && clearDialog.open) clearDialog.close();
}
clearButton.addEventListener("click", () => {
  if (clearButton.disabled) return;
  if (typeof clearDialog.showModal === "function") clearDialog.showModal();
  else if (window.confirm("Clear all sample requests from this tab?")) clearHistory();
});
$("cancelClear").addEventListener("click", closeClearDialog);
$("confirmClear").addEventListener("click", async () => {
  if (backendMode) {
    const succeeded = await runBackendMutation("/api/requests", "DELETE", null, "clear");
    if (succeeded) closeClearDialog();
    else closeClearDialog();
  } else {
    clearHistory();
    closeClearDialog();
  }
});

function clearHistory() {
  requests = [];
  selectedId = null;
  historySearch.value = "";
  statusFilter.value = "all";
  saveRequests();
  renderHistory();
  setFormMessage("Sample history cleared from this tab.");
}

if (backendMode) {
  backendReady = false;
  backendLoading = false;
  requests = [];
  selectedId = null;
  renderModeStatus();
  renderHistory();
  refreshBackend();
} else {
  loadRequests();
  renderHistory();
  renderModeStatus();
}
