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
