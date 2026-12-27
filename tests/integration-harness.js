"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const sources = ["script-core.js", "script-storage.js", "script-mode.js", "script-view.js", "script-api.js", "script.js"]
  .map(name => fs.readFileSync(path.join(root, name), "utf8"));

class Classes {
  constructor(element) { this.element = element; }
  values() { return new Set(this.element.className.split(/\s+/).filter(Boolean)); }
  add(...items) { const set = this.values(); items.forEach(item => set.add(item)); this.element.className = [...set].join(" "); }
  remove(...items) { const set = this.values(); items.forEach(item => set.delete(item)); this.element.className = [...set].join(" "); }
  contains(item) { return this.values().has(item); }
  toggle(item, force) { const add = force === undefined ? !this.contains(item) : Boolean(force); (add ? this.add : this.remove).call(this, item); return add; }
}

class Element {
  constructor(tagName = "DIV") {
    Object.assign(this, { tagName, value: "", textContent: "", className: "", attributes: new Map(), dataset: {}, children: [], listeners: new Map(), disabled: false, open: false, selectedIndex: 0 });
    this.classList = new Classes(this);
  }
  setAttribute(key, value) { this.attributes.set(key, String(value)); }
  removeAttribute(key) { this.attributes.delete(key); }
  getAttribute(key) { return this.attributes.has(key) ? this.attributes.get(key) : null; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
  dispatch(type, event = {}) { const e = { target: this, preventDefault() { this.defaultPrevented = true; }, ...event }; for (const fn of this.listeners.get(type) || []) fn.call(this, e); return e; }
  click() { return this.dispatch("click"); }
  focus() {}
  reset() {}
  showModal() { this.open = true; }
  close() { this.open = false; }
  closest(selector) { return selector === "button[data-request-id]" && this.dataset.requestId ? this : null; }
}

function createPage(baseUrl, fetchFn = global.fetch) {
  const elements = new Map();
  const defaults = { channel: "MTN Mobile Money (sample)", scenario: "success", statusFilter: "all" };
  const document = {
    getElementById(id) {
      if (!elements.has(id)) {
        const element = new Element(id === "payoutForm" ? "FORM" : "DIV");
        if (defaults[id]) element.value = defaults[id];
        elements.set(id, element);
      }
      return elements.get(id);
    },
    createElement(tag) { return new Element(tag.toUpperCase()); }
  };
  const callLog = [];
  const browserFetch = async (resource, options = {}) => {
    const url = new URL(resource, baseUrl);
    const headers = new Headers(options.headers || {});
    if (baseUrl) {
      headers.set("Origin", baseUrl.replace(/\/$/, ""));
      headers.set("Sec-Fetch-Site", "same-origin");
    }
    callLog.push({ url: url.toString(), method: options.method || "GET", headers: Object.fromEntries(headers.entries()), body: options.body });
    return fetchFn(url, { ...options, headers });
  };
  const context = vm.createContext({
    document,
    window: { sessionStorage: { getItem() { return null; }, setItem() {} }, location: baseUrl ? new URL(baseUrl) : { protocol: "file:", hostname: "" } },
    fetch: browserFetch,
    Date,
    Headers,
    URL,
    console
  });
  for (const [index, source] of sources.entries()) vm.runInContext(source, context, { filename: ["script-core.js", "script.js"][index] });
  return { element: id => document.getElementById(id), run: expression => vm.runInContext(expression, context), callLog };
}

const waitFor = async (check, label, timeoutMs = 5000) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for ${label}`);
};

module.exports = { createPage, waitFor };
