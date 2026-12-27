// InstantPayout is a fictional, offline interface demonstration. Nothing here contacts a real service.
"use strict";

const STORAGE_KEY = "instantPayoutSampleRequests.v1";
const MAX_NAME_LENGTH = 80;
const MAX_REFERENCE_LENGTH = 32;
const MAX_REQUESTS = 100;
const scenarios = {
  success: {
    label: "Sample confirmation path",
    steps: [
      ["Sample request recorded", "Only this page recorded the fictional request."],
      ["Demo review complete", "Illustrative step only; no eligibility or institutional check took place."],
      ["Demo transfer started", "Display state only; no payment request was sent."],
      ["Sample confirmation displayed", "Fictional success branch; no funds were sent or received."]
    ]
  },
  rejected: {
    label: "Rejected during sample review",
    steps: [
      ["Sample request recorded", "Only this page recorded the fictional request."],
      ["Demo review started", "Illustrative step only; nobody reviewed this request."],
      ["Sample request rejected", "Fictional rejection branch; no real application was assessed."]
    ]
  },
  delay: {
    label: "Processing delay",
    steps: [
      ["Sample request recorded", "Only this page recorded the fictional request."],
      ["Demo review complete", "Illustrative step only; no eligibility or institutional check took place."],
      ["Simulated processing delay", "A sample delay is shown; no transfer is processing."],
      ["Demo paused — no confirmation", "This sample path stops without a result; no provider was contacted."]
    ]
  },
  failed: {
    label: "Failed sample transfer",
    steps: [
      ["Sample request recorded", "Only this page recorded the fictional request."],
      ["Demo review complete", "Illustrative step only; no eligibility or institutional check took place."],
      ["Demo transfer started", "Display state only; no payment request was sent."],
      ["Demo transfer failed", "Fictional failure branch; no real payment was attempted."]
    ]
  }
};

const $ = id => document.getElementById(id);
function isLocalhostBackendMode() {
  try {
    const location = window.location;
    return Boolean(location && location.protocol === "http:" && ["localhost", "127.0.0.1", "::1", "[::1]"].includes(location.hostname));
  } catch (_error) {
    return false;
  }
}
const form = $("payoutForm");
const nameInput = $("memberName");
const referenceInput = $("reference");
const amountInput = $("amount");
const channelInput = $("channel");
const scenarioInput = $("scenario");
const emptyState = $("emptyState");
const tracking = $("tracking");
const historyBody = $("historyBody");
const historyEmpty = $("historyEmpty");
const historyTableWrap = $("historyTableWrap");
const advanceButton = $("advanceButton");
const clearButton = $("clearButton");
const clearDialog = $("clearDialog");
const historySearch = $("historySearch");
const statusFilter = $("statusFilter");
const loadExampleButton = $("loadExampleButton");
let requests = [];
let selectedId = null;
let sessionStorageRef = null;
let storageAvailable = false;
let nextId = 1;

function getScenario(request) {
  return scenarios[request.scenario] || scenarios.success;
}

function currentStep(request) {
  const path = getScenario(request).steps;
  const index = Math.max(0, Math.min(request.step, path.length - 1));
  return path[index];
}

function outcomeCategory(request) {
  const isFinal = request.step >= getScenario(request).steps.length - 1;
  if (!isFinal) return "in-progress";
  if (request.scenario === "success") return "confirmation";
  if (request.scenario === "rejected") return "rejected";
  if (request.scenario === "failed") return "failed";
  if (request.scenario === "delay") return "delay";
  return "in-progress";
}

function formatUGX(value) {
  return "UGX " + value.toLocaleString("en-UG");
}

function isValidAmount(raw) {
  // Reject signs, decimals, exponent notation, separators and unsafe integers.
  if (!/^[0-9]+$/.test(raw)) return false;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0;
}

function setError(input, errorId, message) {
  input.setAttribute("aria-invalid", "true");
  $(errorId).textContent = message;
}

function clearError(input, errorId) {
  input.removeAttribute("aria-invalid");
  $(errorId).textContent = "";
}

function validateForm() {
  let firstInvalid = null;
  const name = nameInput.value.trim();
  const reference = referenceInput.value.trim();
  const amount = amountInput.value.trim();
  const referenceExists = requests.some(request => request.reference.toLowerCase() === reference.toLowerCase());

  if (!name) {
    setError(nameInput, "memberNameError", "Enter a fictional name for this sample request.");
    firstInvalid ||= nameInput;
  } else if (name.length > MAX_NAME_LENGTH) {
    setError(nameInput, "memberNameError", `Use no more than ${MAX_NAME_LENGTH} characters.`);
    firstInvalid ||= nameInput;
  } else clearError(nameInput, "memberNameError");

  if (!reference) {
    setError(referenceInput, "referenceError", "Enter a sample reference.");
    firstInvalid ||= referenceInput;
  } else if (reference.length > MAX_REFERENCE_LENGTH) {
    setError(referenceInput, "referenceError", `Use no more than ${MAX_REFERENCE_LENGTH} characters.`);
    firstInvalid ||= referenceInput;
  } else if (referenceExists) {
    setError(referenceInput, "referenceError", "That reference is already used. Choose a unique sample reference.");
    firstInvalid ||= referenceInput;
  } else clearError(referenceInput, "referenceError");

  if (!amount) {
    setError(amountInput, "amountError", "Enter a positive whole-number amount.");
    firstInvalid ||= amountInput;
  } else if (!isValidAmount(amount)) {
    setError(amountInput, "amountError", "Use a positive whole number within JavaScript's safe integer range.");
    firstInvalid ||= amountInput;
  } else clearError(amountInput, "amountError");

  if (firstInvalid) {
    firstInvalid.focus();
    $("formMessage").textContent = "Please fix the highlighted fields. No request was created.";
    return null;
  }
  return { name, reference, amount: Number(amount) };
}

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

