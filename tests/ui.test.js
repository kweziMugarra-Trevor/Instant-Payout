"use strict";
const a = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), test = require("node:test"), vm = require("node:vm");
const root = path.join(__dirname, ".."), key = "instantPayoutSampleRequests.v1";
const scripts =["script-core.js", "script-storage.js", "script-mode.js", "script-view.js", "script-api.js", "script.js"].map(f => fs.readFileSync(path.join(root, f), "utf8"));
class Classes{
constructor(el){ this.el = el;}
set(){ return new Set(this.el.className.split(/\s+/).filter(Boolean));}
add(...xs){ const s = this.set(); xs.forEach(x => s.add(x)); this.el.className =[...s].join(" ");}
remove(...xs){ const s = this.set(); xs.forEach(x => s.delete(x)); this.el.className =[...s].join(" ");}
contains(x){ return this.set().has(x);}
toggle(x, force){ const add = force === undefined ? !this.contains(x) : Boolean(force);(add ? this.add : this.remove).call(this, x); return add;}
}
class Element{
constructor(){
Object.assign(this,{ value: "", textContent: "", className: "", attributes: new Map(), dataset:{}, children:[], listeners: new Map(), disabled: false, open: false});
this.classList = new Classes(this);
}
setAttribute(k, v){ this.attributes.set(k, String(v));}
removeAttribute(k){ this.attributes.delete(k);}
getAttribute(k){ return this.attributes.has(k) ? this.attributes.get(k) : null;}
append(...nodes){ for(const n of nodes){ this.children.push(n);}}
replaceChildren(...nodes){ this.children =[]; this.append(...nodes);}
addEventListener(t, fn){ if(!this.listeners.has(t)) this.listeners.set(t,[]); this.listeners.get(t).push(fn);}
dispatch(type, event ={}){ const e ={ target: this, preventDefault(){ this.defaultPrevented = true;}, ...event}; for(const fn of this.listeners.get(type) ||[]) fn.call(this, e); return e;}
click(){ return this.dispatch("click");}
focus(){}
reset(){}
showModal(){ this.open = true;}
close(){ this.open = false;}
closest(s){ return s === "button[data-request-id]" && this.dataset.requestId ? this : null;}
}
class Storage{
constructor(initial ={}){ this.items = new Map(Object.entries(initial));}
getItem(k){ return this.items.has(k) ? this.items.get(k) : null;}
setItem(k, v){ this.items.set(k, String(v));}
}
function make(storage = new Storage()){
const elements = new Map(), doc ={
getElementById(id){
if(!elements.has(id)){
const e = new Element(), defaults ={ channel: "MTN Mobile Money (sample)", scenario: "success", statusFilter: "all"};
if(defaults[id]) e.value = defaults[id]; elements.set(id, e);
}
return elements.get(id);
},
createElement(tag){ const e = new Element(); e.tagName = tag.toUpperCase(); return e;}
};
const ctx = vm.createContext({ document: doc, window:{ sessionStorage: storage}, Date});
scripts.forEach((src, i) => vm.runInContext(src, ctx,{ filename:["script-core.js", "script-storage.js", "script-mode.js", "script-view.js", "script-api.js", "script.js"][i]}));
return{
storage, element: id => doc.getElementById(id), run: code => vm.runInContext(code, ctx),
submit(values){ for(const[id, v] of Object.entries(values)) this.element(id).value = v; a.equal(this.element("payoutForm").dispatch("submit").defaultPrevented, true);},
clickTrack(id){ const b = new Element(); b.dataset.requestId = id; this.element("historyBody").dispatch("click",{ target: b});},
requests(){ return JSON.parse(JSON.stringify(this.run("requests")));},
rowCount(){ return this.element("historyBody").children.length;}
};
}
const el =(h, id) => h.element(id), txt =(h, id) => el(h, id).textContent, val =(h, id) => el(h, id).value, eq = a.equal;
function req(h, reference, scenario = "success", name = "Alex Example"){
h.submit({ memberName: name, reference, amount: "55000", scenario});
a.match(txt(h, "formMessage"), /Sample request created/); return h.requests()[0];
}
test("examples",() =>{
const e = id => h.element(id);
const h = make(), load =() => e("loadExampleButton").click();
load();
for(const[id, value] of Object.entries({ memberName: "Alex Example", reference: "DEMO-EXAMPLE", amount: "55000", scenario: "success"})) eq(e(id).value, value);
eq(h.requests().length, 0); eq(h.rowCount(), 0); eq(h.storage.getItem(key), null);
a.match(txt(h, "formMessage"), /nothing was submitted/i);
h.submit({ memberName: "Alex Example", reference: "DEMO-EXAMPLE", amount: "55000", scenario: "success"});
load(); eq(val(h, "reference"), "DEMO-EXAMPLE-2");
h.submit({ memberName: "Alex Example", reference: "DEMO-EXAMPLE-2", amount: "55000", scenario: "success"});
load(); eq(val(h, "reference"), "DEMO-EXAMPLE-3");
});
test("collision",() =>{
const e = id => h.element(id);
const s = new Storage({[key]: JSON.stringify({ requests:[{ id: "old", name: "Alex", reference: "demo-example", amount: 10, channel: "Sample channel", scenario: "success", step: 0}], selectedId: "old"})});
const h = make(s); e("loadExampleButton").click(); eq(val(h, "reference"), "DEMO-EXAMPLE-2");
});
test("scenarios",() =>{
const e = id => h.element(id);
const h = make(), scenarios ={ success:[4, "Sample confirmation displayed"], rejected:[3, "Sample request rejected"], delay:[4, "Demo paused — no confirmation"], failed:[4, "Demo transfer failed"]};
for(const[i,[scenario,[end, status]]] of Object.entries(scenarios).entries()){
const r = req(h, `SCENARIO-${i}`, scenario, `Member ${i}`);
for(let step = 1; step < end; step++) e("advanceButton").click();
eq(txt(h, "currentStatus"), status); eq(e("advanceButton").disabled, true); eq(txt(h, "advanceButton"), "This sample path has ended");
const finished = h.requests().find(x => x.id === r.id).step;
e("advanceButton").click(); eq(h.requests().find(x => x.id === r.id).step, finished);
}
req(h, "IN-PROGRESS", "success", "Still Moving");
for(const[id, count] of Object.entries({ "count-in-progress": "1", "count-confirmation": "1", "count-rejected": "1", "count-failed": "1", "count-delay": "1"})) eq(e(id).textContent, count, id);
});
test("filters",() =>{
const e = id => h.element(id);
const h = make(), ok = req(h, "FILTER-OK", "success", "Taylor Green"), no = req(h, "FILTER-REJECT", "rejected", "Morgan Blue");
h.clickTrack(no.id); e("advanceButton").click(); e("advanceButton").click();
eq(txt(h, "count-in-progress"), "1"); eq(txt(h, "count-rejected"), "1");
e("historySearch").value = "morgan"; e("historySearch").dispatch("input"); eq(h.rowCount(), 1);
eq(e("historyBody").children[0].children[0].textContent, "FILTER-REJECT");
eq(txt(h, "count-in-progress"), "1"); eq(txt(h, "count-rejected"), "1");
e("statusFilter").value = "in-progress"; e("statusFilter").dispatch("change"); eq(h.rowCount(), 0);
eq(e("historyNoMatches").classList.contains("hidden"), false);
e("historySearch").value = ""; e("historySearch").dispatch("input"); eq(h.rowCount(), 1);
eq(e("historyBody").children[0].children[0].textContent, "FILTER-OK"); eq(h.requests().length, 2); a.ok(ok.id);
});
test("tracking",() =>{
const e = id => h.element(id);
const h = make(), older = req(h, "TRACK-OLDER"), newer = req(h, "TRACK-NEWER", "failed");
h.clickTrack(older.id); eq(txt(h, "trackReference"), "TRACK-OLDER"); eq(txt(h, "currentStatus"), "Sample request recorded");
eq(e("historyBody").children[1].getAttribute("aria-current"), "true");
h.clickTrack(newer.id); eq(txt(h, "trackReference"), "TRACK-NEWER"); eq(txt(h, "trackScenario"), "Failed sample transfer");
});
test("storage",() =>{
const s = new Storage(), first = make(s), r = req(first, "PERSIST-1", "delay", "Persisted Sample");
el(first, "advanceButton").click(); const saved = JSON.parse(s.getItem(key));
eq(saved.selectedId, r.id); eq(saved.requests[0].step, 1);
const h = make(s); eq(h.requests().length, 1); eq(h.requests()[0].reference, "PERSIST-1"); eq(h.requests()[0].step, 1);
eq(txt(h, "trackReference"), "PERSIST-1"); eq(txt(h, "currentStatus"), "Demo review complete");
});
test("clear",() =>{
const e = id => h.element(id);
const s = new Storage(), h = make(s); req(h, "CLEAR-ME");
e("historySearch").value = "clear"; e("historySearch").dispatch("input");
e("statusFilter").value = "confirmation"; e("statusFilter").dispatch("change");
e("clearButton").click(); eq(e("clearDialog").open, true); e("cancelClear").click();
eq(h.requests().length, 1); eq(e("clearDialog").open, false);
e("clearButton").click(); e("confirmClear").click();
eq(h.requests().length, 0); eq(h.rowCount(), 0); eq(val(h, "historySearch"), ""); eq(val(h, "statusFilter"), "all");
eq(e("clearButton").disabled, true); eq(e("tracking").classList.contains("hidden"), true); eq(e("emptyState").classList.contains("hidden"), false);
const saved = JSON.parse(s.getItem(key)); eq(saved.requests.length, 0); eq(saved.selectedId, null);
a.match(txt(h, "formMessage"), /history cleared/i);
});
