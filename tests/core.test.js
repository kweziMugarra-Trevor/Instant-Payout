"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const coreSources = ["script-core.js", "script-storage.js"].map(name => fs.readFileSync(path.join(__dirname, "..", name), "utf8"));

class FakeElement {
  constructor(id) {
    this.id = id;
    this.value = "";
    this.textContent = "";
    this.attributes = new Map();
    this.focusCount = 0;
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  focus() {
    this.focusCount += 1;
  }
}

class MemoryStorage {
  constructor(initial = {}) {
    this.items = new Map(Object.entries(initial));
  }

  getItem(key) {
    return this.items.has(key) ? this.items.get(key) : null;
  }

  setItem(key, value) {
    this.items.set(key, String(value));
  }
}

function createHarness(storage = new MemoryStorage()) {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new FakeElement(id));
      return elements.get(id);
    }
  };
  const context = vm.createContext({ document, window: { sessionStorage: storage } });
  coreSources.forEach((source, index) => vm.runInContext(source, context, { filename: ["script-core.js", "script-storage.js"][index] }));

  return {
    context,
    storage,
    element: id => document.getElementById(id),
    run: expression => vm.runInContext(expression, context),
    api: vm.runInContext(
      "({ getScenario, currentStep, formatUGX, isValidAmount, validateForm, safeLoadRequest, loadRequests, saveRequests })",
      context
    )
  };
}

function normalize(value) {
  return JSON.parse(JSON.stringify(value));
}

function sampleRequest(id, reference, overrides = {}) {
  return {
    id,
    name: "Alex Example",
    reference,
    amount: 55000,
    channel: "Sample channel",
    scenario: "success",
    step: 0,
    ...overrides
  };
}

function setForm(harness, values) {
  for (const [id, value] of Object.entries(values)) harness.element(id).value = value;
}

test("amount validation accepts only positive safe whole-number digit strings", () => {
  const { api } = createHarness();
  for (const raw of ["1", "0005", "9007199254740991"]) {
    assert.equal(api.isValidAmount(raw), true, `${raw} should be valid`);
  }
  for (const raw of ["", "0", "-1", "+1", "1.0", "1e3", "1,000", " 1 ", "9007199254740992"]) {
    assert.equal(api.isValidAmount(raw), false, `${JSON.stringify(raw)} should be invalid`);
  }
});

test("form validation trims fields and returns normalized fictional request details", () => {
  const harness = createHarness();
  setForm(harness, {
    memberName: "  Alex Example  ",
    reference: "  SAMPLE-001  ",
    amount: " 00042 "
  });

  assert.deepEqual(normalize(harness.api.validateForm()), {
    name: "Alex Example",
    reference: "SAMPLE-001",
    amount: 42
  });
  assert.equal(harness.element("formMessage").textContent, "");
});

test("form validation marks missing fields and focuses the first invalid input", () => {
  const harness = createHarness();
  setForm(harness, { memberName: " ", reference: "", amount: "" });

  assert.equal(harness.api.validateForm(), null);
  assert.equal(harness.element("memberName").attributes.get("aria-invalid"), "true");
  assert.equal(harness.element("reference").attributes.get("aria-invalid"), "true");
  assert.equal(harness.element("amount").attributes.get("aria-invalid"), "true");
  assert.equal(harness.element("memberName").focusCount, 1);
  assert.equal(harness.element("reference").focusCount, 0);
  assert.match(harness.element("formMessage").textContent, /No request was created/);
});

test("form validation enforces name/reference limits and rejects duplicate references case-insensitively", () => {
  const harness = createHarness();
  harness.run(`requests = ${JSON.stringify([sampleRequest("existing", "sample-abc")])}`);
  setForm(harness, { memberName: "A".repeat(81), reference: "SAMPLE-ABC", amount: "10" });

  assert.equal(harness.api.validateForm(), null);
  assert.match(harness.element("memberNameError").textContent, /80 characters/);
  assert.match(harness.element("referenceError").textContent, /already used/);

  setForm(harness, { memberName: "A".repeat(80), reference: "R".repeat(33), amount: "10" });
  assert.equal(harness.api.validateForm(), null);
  assert.match(harness.element("referenceError").textContent, /32 characters/);
});

test("scenario lookup falls back safely and current step clamps to the selected path", () => {
  const { api } = createHarness();
  assert.equal(api.getScenario({ scenario: "not-real" }).label, "Sample confirmation path");
  assert.equal(api.currentStep({ scenario: "rejected", step: -3 })[0], "Sample request recorded");
  assert.equal(api.currentStep({ scenario: "rejected", step: 99 })[0], "Sample request rejected");
  assert.match(api.formatUGX(55000), /^UGX\s*55,000$/);
});

test("safe loading trims data, applies defaults, bounds steps, and rejects malformed records", () => {
  const { api } = createHarness();
  const loaded = api.safeLoadRequest(sampleRequest("row-1", " REF-1 ", {
    name: "  Alex  ",
    scenario: "delay",
    step: 99,
    channel: "C".repeat(70)
  }));
  assert.deepEqual(normalize(loaded), {
    id: "row-1",
    name: "Alex",
    reference: "REF-1",
    amount: 55000,
    channel: "C".repeat(60),
    scenario: "delay",
    step: 3
  });

  const withDefaultChannel = api.safeLoadRequest(sampleRequest("row-2", "REF-2", { channel: 7 }));
  assert.equal(withDefaultChannel.channel, "Sample channel");
  for (const invalid of [
    null,
    { ...sampleRequest("row", "REF"), id: 4 },
    { ...sampleRequest("row", "REF"), name: "   " },
    { ...sampleRequest("row", "REF"), reference: "   " },
    { ...sampleRequest("row", "REF"), amount: "55000" },
    { ...sampleRequest("row", "REF"), amount: Number.MAX_SAFE_INTEGER + 1 },
    { ...sampleRequest("row", "REF"), scenario: "unknown" }
  ]) {
    assert.equal(api.safeLoadRequest(invalid), null);
  }
});

test("loading filters malformed and duplicate references, caps history, and repairs selection", () => {
  const key = "instantPayoutSampleRequests.v1";
  const records = [
    sampleRequest("row-1", "REF-A", { scenario: "rejected", step: 99 }),
    sampleRequest("row-2", "ref-a"),
    { ...sampleRequest("bad", "REF-B"), amount: 0 },
    ...Array.from({ length: 105 }, (_, index) => sampleRequest(`row-${index + 3}`, `REF-${index + 3}`))
  ];
  const storage = new MemoryStorage({ [key]: JSON.stringify({ requests: records, selectedId: "missing" }) });
  const harness = createHarness(storage);

  harness.api.loadRequests();
  const state = normalize(harness.run("({ requests, selectedId })"));
  assert.equal(state.requests.length, 98); // The loader caps the first 100 stored rows before filtering invalid/duplicate entries.
  assert.equal(state.requests[0].id, "row-1");
  assert.equal(state.requests[0].step, 2);
  assert.equal(state.requests.some(item => item.id === "row-2"), false);
  assert.equal(state.requests.some(item => item.id === "bad"), false);
  assert.equal(state.selectedId, "row-1");
  assert.match(harness.element("storageNote").textContent, /session only/);
});

test("saving persists the current sample state without introducing duplicate rows", () => {
  const key = "instantPayoutSampleRequests.v1";
  const storage = new MemoryStorage();
  const harness = createHarness(storage);
  harness.api.loadRequests();
  const rows = [sampleRequest("row-1", "REF-1")];
  harness.run(`requests = ${JSON.stringify(rows)}; selectedId = "row-1"`);

  harness.api.saveRequests();
  const firstSave = storage.getItem(key);
  harness.api.saveRequests();
  assert.equal(storage.getItem(key), firstSave);
  assert.deepEqual(JSON.parse(firstSave), { requests: rows, selectedId: "row-1" });
});

test("storage write failure degrades to in-memory mode without throwing", () => {
  const storage = {
    getItem() { return null; },
    setItem() { throw new Error("storage unavailable"); }
  };
  const harness = createHarness(storage);
  harness.api.loadRequests();
  harness.run(`requests = ${JSON.stringify([sampleRequest("row-1", "REF-1")])}; selectedId = "row-1"`);

  assert.doesNotThrow(() => harness.api.saveRequests());
  assert.equal(harness.run("storageAvailable"), false);
  assert.match(harness.element("storageNote").textContent, /in-memory sample history only/);
});
