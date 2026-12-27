"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const test = require("node:test");
const root = path.join(__dirname, "..");
const { createPage, waitFor } = require("./integration-harness");

let serverProcess;
let baseUrl;
let serverOutput = "";
let serverTempDir;

test.before(async () => {
  serverTempDir = fs.mkdtempSync(path.join(os.tmpdir(), "instantpayout-integration-"));
  const boot = [
    "import os, backend_server",
    "service = backend_server.RequestService(os.environ['INSTANTPAYOUT_TEST_DB'])",
    "server = backend_server.create_server(service, port=0)",
    "print('PORT=' + str(server.server_port), flush=True)",
    "server.serve_forever()"
  ].join("; ");
  serverProcess = spawn("python", ["-u", "-c", boot], {
    cwd: root,
    env: { ...process.env, INSTANTPAYOUT_TEST_DB: path.join(serverTempDir, "integration.sqlite3"), PYTHONPATH: root },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let bootBuffer = "";
  const port = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Backend did not start. Output: ${bootBuffer}`)), 8000);
    serverProcess.stdout.on("data", chunk => {
      bootBuffer += chunk.toString();
      const match = bootBuffer.match(/PORT=(\d+)/);
      if (match) { clearTimeout(timeout); resolve(Number(match[1])); }
    });
    serverProcess.stderr.on("data", chunk => { serverOutput += chunk.toString(); });
    serverProcess.once("exit", code => { clearTimeout(timeout); reject(new Error(`Backend exited (${code}): ${serverOutput}`)); });
  });
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(() => {
  if (serverProcess && serverProcess.exitCode === null) serverProcess.kill("SIGTERM");
  if (serverTempDir) fs.rmSync(serverTempDir, { recursive: true, force: true });
});

test("real frontend-to-SQLite API integration: create, advance, filter, reload, error, clear", async () => {
  const page = createPage(baseUrl);
  const $ = page.element;
  await waitFor(() => $("modeStatus").textContent.includes("backend connected"), "initial backend connection");
  assert.equal(page.callLog.filter(call => call.url.endsWith("/api/requests") && call.method === "GET").length, 1);
  assert.equal($("storageNote").textContent.includes("SQLite"), true);
  assert.match($("clearDialogText").textContent, /shared local SQLite database/i);
  assert.match($("clearDialogText").textContent, /Every tab using this database will lose its history/i);
  assert.match($("reconciliationScope").textContent, /shared local SQLite database across tabs/i);

  const createSample = (reference, name, amount = "55000") => {
    $("memberName").value = name;
    $("reference").value = reference;
    $("amount").value = amount;
    $("scenario").value = "success";
    $("payoutForm").dispatch("submit");
  };
  createSample("INTEG-SAMPLE-A", "Integration Sample");
  await waitFor(() => page.run("requests.length") === 1, "create response");
  assert.equal(page.run("requests[0].reference"), "INTEG-SAMPLE-A");
  assert.match($("formMessage").textContent, /created in the local demo database/i);
  const createdId = page.run("requests[0].id");
  assert.match(createdId, /^REQ-[A-F0-9]{16}$/);
  const createCall = page.callLog.find(call => call.method === "POST" && call.url.endsWith("/api/requests"));
  assert.equal(createCall.headers["content-type"], "application/json");

  // Simulate a second local client adding a record after this page's GET. The
  // stale page doesn't know this reference; the server must reject it cleanly.
  const externalResponse = await fetch(`${baseUrl}/api/requests`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl, "Sec-Fetch-Site": "same-origin" },
    body: JSON.stringify({ name: "Concurrent Sample", reference: "INTEG-EXTERNAL", amount: 1000, channel: "MTN Mobile Money (sample)", scenario: "success", step: 0 })
  });
  assert.equal(externalResponse.status, 201);
  createSample("INTEG-EXTERNAL", "Stale Page Sample");
  await waitFor(() => $("modeStatus").textContent.includes("HTTP 409"), "server conflict message");
  assert.equal(page.run("requests.length"), 0, "failed mutation clears stale rows rather than showing unconfirmed state");
  assert.match($("formMessage").textContent, /did not confirm/i);
  $("backendRefreshButton").click();
  await waitFor(() => page.run("requests.length") === 2 && $("modeStatus").textContent.includes("backend connected"), "refresh after conflict");
  const originalRow = page.run(`requests.findIndex(item => item.id === ${JSON.stringify(createdId)})`);
  $("historyBody").dispatch("click", { target: $("historyBody").children[originalRow].children[5].children[0] });

  $("advanceButton").click();
  await waitFor(() => page.run(`requests.find(item => item.id === ${JSON.stringify(createdId)}).step`) === 1, "advance response");
  assert.equal($("currentStatus").textContent, "Demo review complete");
  const advanceCall = page.callLog.find(call => call.method === "POST" && call.url.endsWith(`/api/requests/${createdId}/advance`));
  assert.ok(advanceCall, "advance endpoint called");
  assert.equal(advanceCall.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(advanceCall.body), { expected_step: 0 }, "advance sends the displayed step for backend replay protection");

  $("historySearch").value = "INTEG-SAMPLE-A";
  $("historySearch").dispatch("input");
  assert.equal($("historyBody").children.length, 1);
  $("historySearch").value = "no-such-sample";
  $("historySearch").dispatch("input");
  assert.equal($("historyBody").children.length, 0);
  assert.equal($("historyNoMatches").classList.contains("hidden"), false);

  // A fresh frontend instance performs a fresh GET and sees the advanced SQLite row.
  const reloaded = createPage(baseUrl);
  await waitFor(() => reloaded.run("requests.length") === 2, "reload persistence");
  const reloadedRow = reloaded.run(`requests.findIndex(item => item.id === ${JSON.stringify(createdId)})`);
  assert.equal(reloaded.run(`requests.find(item => item.id === ${JSON.stringify(createdId)}).step`), 1);
  reloaded.element("historyBody").dispatch("click", { target: reloaded.element("historyBody").children[reloadedRow].children[5].children[0] });
  assert.equal(reloaded.element("currentStatus").textContent, "Demo review complete");

  reloaded.element("clearButton").click();
  assert.equal(reloaded.element("clearDialog").open, true);
  assert.match(reloaded.element("clearDialogText").textContent, /shared local SQLite database/i);
  assert.match(reloaded.element("clearDialogText").textContent, /Every tab using this database will lose its history/i);
  reloaded.element("confirmClear").click();
  await waitFor(() => reloaded.run("requests.length") === 0, "clear response");
  assert.match(reloaded.element("formMessage").textContent, /history cleared from the demo database/i);
  assert.equal(reloaded.callLog.some(call => call.method === "DELETE" && call.url.endsWith("/api/requests")), true);
  const finalList = await (await fetch(`${baseUrl}/api/requests`)).json();
  assert.deepEqual(finalList.requests, []);
});

test("file:// offline mode uses session storage only and never calls fetch", () => {
  const forbiddenFetch = async () => { throw new Error("offline mode must not call fetch"); };
  const page = createPage(null, forbiddenFetch);
  assert.match(page.element("modeStatus").textContent, /offline mode/i);
  page.element("memberName").value = "Offline Sample";
  page.element("reference").value = "OFFLINE-SAMPLE";
  page.element("amount").value = "100";
  page.element("payoutForm").dispatch("submit");
  assert.equal(page.run("requests.length"), 1);
  assert.equal(page.callLog.length, 0);
  assert.match(page.element("reconciliationScope").textContent, /this browser tab's session only/i);
  page.element("clearButton").click();
  assert.equal(page.element("clearDialog").open, true);
  assert.match(page.element("clearDialogText").textContent, /this browser tab's session only/i);
  assert.match(page.element("clearDialogText").textContent, /does not affect other tabs or the local database/i);
});

test("local backend unavailable is visible and does not fall back to session data", async () => {
  const page = createPage("http://127.0.0.1:1", async () => { throw new Error("connection refused"); });
  await waitFor(() => page.element("modeStatus").textContent.includes("backend unavailable"), "unavailable state");
  assert.equal(page.run("requests.length"), 0);
  assert.equal(page.element("createButton").disabled, true);
  assert.match(page.element("storageNote").textContent, /will not show or modify cached/i);
});
