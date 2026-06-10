let state = null;
let saveTimer = null;

const $ = (id) => document.getElementById(id);

init();

async function init() {
  state = await getState();
  renderProfileSelect();
  renderFields();

  $("profileSelect").addEventListener("change", async (e) => {
    state.activeProfileId = e.target.value;
    await saveState({ activeProfileId: state.activeProfileId });
    renderFields();
  });

  $("addProfile").addEventListener("click", async () => {
    const name = prompt("Profile name (e.g. Work, Personal):", "New profile");
    if (!name) return;
    const p = newProfile(name);
    state.profiles.push(p);
    state.activeProfileId = p.id;
    await persist();
    renderProfileSelect();
    renderFields();
  });

  $("renameProfile").addEventListener("click", async () => {
    const p = activeProfile();
    const name = prompt("New name:", p.name);
    if (!name) return;
    p.name = name;
    await persist();
    renderProfileSelect();
  });

  $("deleteProfile").addEventListener("click", async () => {
    if (state.profiles.length === 1) {
      alert("Can't delete the last profile.");
      return;
    }
    const p = activeProfile();
    if (!confirm(`Delete profile "${p.name}"?`)) return;
    state.profiles = state.profiles.filter((x) => x.id !== p.id);
    state.activeProfileId = state.profiles[0].id;
    await persist();
    renderProfileSelect();
    renderFields();
  });

  $("addCustom").addEventListener("click", () => {
    activeProfile().fields.push({
      key: "custom_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      label: "",
      value: "",
      terms: [],
      autocomplete: [],
      builtin: false
    });
    renderFields();
  });

  $("saveBtn").addEventListener("click", async () => {
    clearTimeout(saveTimer);
    await persist();
    flashSaved("Saved ✓");
  });
}

function activeProfile() {
  return state.profiles.find((p) => p.id === state.activeProfileId);
}

function renderProfileSelect() {
  const select = $("profileSelect");
  select.innerHTML = "";
  for (const p of state.profiles) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.name;
    if (p.id === state.activeProfileId) opt.selected = true;
    select.appendChild(opt);
  }
}

function renderFields() {
  const tbody = document.querySelector("#fieldsTable tbody");
  tbody.innerHTML = "";
  const profile = activeProfile();

  profile.fields.forEach((f, i) => {
    const tr = document.createElement("tr");

    const tdName = document.createElement("td");
    tdName.className = "field-name";
    if (f.builtin) {
      tdName.textContent = f.label;
    } else {
      const nameInput = document.createElement("input");
      nameInput.placeholder = "Field name (e.g. Partner Number)";
      nameInput.value = f.label;
      nameInput.addEventListener("input", () => {
        f.label = nameInput.value;
        // Match words are derived from the field name automatically.
        f.terms = f.label ? [f.label] : [];
        scheduleSave();
      });
      tdName.appendChild(nameInput);
    }

    const tdValue = document.createElement("td");
    const valueInput = document.createElement("input");
    valueInput.value = f.value;
    valueInput.placeholder = "Leave empty to skip";
    valueInput.addEventListener("input", () => {
      f.value = valueInput.value;
      scheduleSave();
    });
    tdValue.appendChild(valueInput);

    const tdRemove = document.createElement("td");
    tdRemove.className = "remove";
    if (!f.builtin) {
      const btn = document.createElement("button");
      btn.textContent = "✕";
      btn.title = "Remove this custom field";
      btn.addEventListener("click", () => {
        profile.fields.splice(i, 1);
        scheduleSave();
        renderFields();
      });
      tdRemove.appendChild(btn);
    }

    tr.append(tdName, tdValue, tdRemove);
    tbody.appendChild(tr);
  });
}

// Autosave still runs quietly in the background so nothing is ever lost, but the
// Save button is the visible, reassuring action.
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await persist();
    flashSaved("Saved");
  }, 600);
}

function flashSaved(text) {
  const note = $("saveNote");
  note.textContent = text;
  setTimeout(() => { note.textContent = ""; }, 1500);
}

async function persist() {
  await saveState({ profiles: state.profiles, activeProfileId: state.activeProfileId });
}
