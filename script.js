function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderTimeline(request) {
  const timeline = $("timeline");
  timeline.replaceChildren();
  const path = getScenario(request).steps;
  path.forEach((entry, index) => {
    const item = makeElement("li", index <= request.step ? "done" : "");
    if (index === request.step) item.classList.add("current");
    const dot = document.createElement("span");
    dot.setAttribute("aria-hidden", "true");
    const text = document.createElement("div");
    text.append(makeElement("strong", "", entry[0]), makeElement("small", "", entry[1]));
    item.append(dot, text);
    timeline.append(item);
  });
}

function renderTracking() {
  const request = requests.find(item => item.id === selectedId);
  if (!request) {
    selectedId = null;
    tracking.classList.add("hidden");
    emptyState.classList.remove("hidden");
    return;
  }
  emptyState.classList.add("hidden");
  tracking.classList.remove("hidden");
  $("trackReference").textContent = request.reference;
  $("trackAmount").textContent = formatUGX(request.amount);
  $("trackChannel").textContent = request.channel;
  $("trackScenario").textContent = getScenario(request).label;
  const path = getScenario(request).steps;
  const step = currentStep(request);
  $("currentStatus").textContent = step[0];
  renderTimeline(request);
  const ended = request.step >= path.length - 1;
  advanceButton.disabled = ended;
  advanceButton.textContent = ended ? "This sample path has ended" : "Advance sample status";
  $("advanceHint").textContent = ended
    ? "This simulated path has no further steps. No real-world outcome is implied."
    : "This changes only the sample display; it cannot contact an institution or move money.";
}

function renderHistory() {
  historyBody.replaceChildren();
  historyEmpty.classList.toggle("hidden", requests.length > 0);
  historyTableWrap.classList.toggle("hidden", requests.length === 0);
  clearButton.disabled = requests.length === 0;
  requests.forEach(request => {
    const row = document.createElement("tr");
    if (request.id === selectedId) row.setAttribute("aria-current", "true");
    const values = [request.reference, request.name, formatUGX(request.amount), getScenario(request).label];
    values.forEach(value => row.append(makeElement("td", "", value)));
    const statusCell = document.createElement("td");
    const badge = makeElement("span", "status-badge", currentStep(request)[0]);
    if (request.step >= getScenario(request).steps.length - 1) badge.classList.add("is-final");
    statusCell.append(badge);
    row.append(statusCell);
    const actionCell = document.createElement("td");
    const selectButton = makeElement("button", "select-request", request.id === selectedId ? "Selected" : "Track request");
    selectButton.type = "button";
    selectButton.dataset.requestId = request.id;
    selectButton.setAttribute("aria-label", `Track sample request ${request.reference}`);
    selectButton.setAttribute("aria-pressed", String(request.id === selectedId));
    actionCell.append(selectButton);
    row.append(actionCell);
    historyBody.append(row);
  });
  renderTracking();
}

function newRequestId() {
  // A local row key only; it is not a transaction or provider reference.
  return `${Date.now().toString(36)}-${(nextId++).toString(36)}`;
}

form.addEventListener("submit", event => {
  event.preventDefault();
  const details = validateForm();
  if (!details) return;
  if (requests.length >= MAX_REQUESTS) {
    $("formMessage").textContent = "This demo keeps at most 100 sample requests. Clear history before adding more.";
    return;
  }
  const request = {
    id: newRequestId(),
    ...details,
    channel: channelInput.value,
    scenario: Object.hasOwn(scenarios, scenarioInput.value) ? scenarioInput.value : "success",
    step: 0
  };
  requests.unshift(request);
  selectedId = request.id;
  saveRequests();
  renderHistory();
  form.reset();
  amountInput.value = "55000";
  [nameInput, referenceInput, amountInput].forEach((input, index) => clearError(input, ["memberNameError", "referenceError", "amountError"][index]));
  $("formMessage").textContent = "Sample request created. Nothing was sent to a real service.";
});

[nameInput, referenceInput, amountInput].forEach((input, index) => {
  input.addEventListener("input", () => clearError(input, ["memberNameError", "referenceError", "amountError"][index]));
});

advanceButton.addEventListener("click", () => {
  const request = requests.find(item => item.id === selectedId);
  if (!request || request.step >= getScenario(request).steps.length - 1) return;
  request.step += 1;
  saveRequests();
  renderHistory();
});

historyBody.addEventListener("click", event => {
  const button = event.target.closest("button[data-request-id]");
  if (!button) return;
  selectedId = button.dataset.requestId;
  saveRequests();
  renderHistory();
});

function closeClearDialog() {
  if (typeof clearDialog.close === "function" && clearDialog.open) clearDialog.close();
}
clearButton.addEventListener("click", () => {
  if (typeof clearDialog.showModal === "function") clearDialog.showModal();
  else if (window.confirm("Clear all sample requests from this tab?")) clearHistory();
});
$("cancelClear").addEventListener("click", closeClearDialog);
$("confirmClear").addEventListener("click", () => {
  clearHistory();
  closeClearDialog();
});

function clearHistory() {
  requests = [];
  selectedId = null;
  saveRequests();
  renderHistory();
  $("formMessage").textContent = "Sample history cleared from this tab.";
}

loadRequests();
renderHistory();
