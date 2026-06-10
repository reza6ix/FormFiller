let state = null;
let capturedFields = [];

const $ = (id) => document.getElementById(id);

init();

async function init() {
  state = await getState();
  const select = $("profileSelect");
  select.innerHTML = "";
  for (const p of state.profiles) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.name;
    if (p.id === state.activeProfileId) opt.selected = true;
    select.appendChild(opt);
  }

  select.addEventListener("change", async () => {
    state.activeProfileId = select.value;
    await saveState({ activeProfileId: select.value });
  });

  $("openOptions").addEventListener("click", (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  $("fillBtn").addEventListener("click", fill);
  $("captureBtn").addEventListener("click", capture);
  $("saveCaptured").addEventListener("click", saveCaptured);
}

function activeProfile() {
  return state.profiles.find((p) => p.id === state.activeProfileId);
}

function setStatus(text, isError = false) {
  const el = $("status");
  el.textContent = text;
  el.className = isError ? "error" : "";
}

async function withContentScript(fn) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || tab.url.startsWith("chrome://") || tab.url.startsWith("chrome-web-store")) {
    setStatus("Can't run on this page.", true);
    return null;
  }
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
  return fn(tab);
}

async function fill() {
  const entries = fillEntries(activeProfile());
  if (!entries.length) {
    setStatus("This profile is empty — add your info under Manage.", true);
    return;
  }
  await withContentScript(async (tab) => {
    const res = await chrome.tabs.sendMessage(tab.id, { action: "fill", entries });
    if (!res) { setStatus("No response from page.", true); return; }
    const parts = [];
    if (res.filled) parts.push(`🟩 ${res.filled} filled`);
    if (res.uncertain) parts.push(`🟨 ${res.uncertain} to check`);
    if (res.unmatched) parts.push(`🟥 ${res.unmatched} for you`);
    let msg = parts.join("  ·  ");
    if (!res.filled && !res.uncertain) {
      msg = res.unmatched
        ? "Couldn't match anything — the colored boxes show the fields to fill yourself."
        : "No fillable fields found on this page.";
    }
    if (res.skipped) msg += `  (left ${res.skipped} already-filled)`;
    setStatus(msg);
  });
}

async function capture() {
  const entries = fillEntries(activeProfile());
  await withContentScript(async (tab) => {
    const res = await chrome.tabs.sendMessage(tab.id, { action: "capture", entries });
    if (!res || !res.fields.length) {
      setStatus("No new typed values found. Fill the form manually first, then capture.");
      $("captureResults").classList.add("hidden");
      return;
    }
    capturedFields = res.fields;
    const list = $("captureList");
    list.innerHTML = "";
    res.fields.forEach((f, i) => {
      const row = document.createElement("label");
      row.className = "capture-row";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.dataset.index = i;
      const div = document.createElement("div");
      const lab = document.createElement("span");
      lab.className = "cap-label";
      lab.textContent = f.label;
      const val = document.createElement("span");
      val.className = "cap-value";
      val.textContent = f.value;
      div.append(lab, val);
      row.append(cb, div);
      list.appendChild(row);
    });
    $("captureResults").classList.remove("hidden");
    setStatus("");
  });
}

async function saveCaptured() {
  const profile = activeProfile();
  const checked = [...document.querySelectorAll("#captureList input:checked")];
  if (!checked.length) { setStatus("Nothing selected.", true); return; }
  for (const cb of checked) {
    const f = capturedFields[Number(cb.dataset.index)];
    profile.fields.push({
      key: "custom_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      label: f.label,
      value: f.value,
      terms: [f.label],
      autocomplete: [],
      builtin: false
    });
  }
  await saveState({ profiles: state.profiles });
  $("captureResults").classList.add("hidden");
  setStatus(`Saved ${checked.length} field${checked.length === 1 ? "" : "s"} to "${profile.name}".`);
}
