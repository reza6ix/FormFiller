// Shared between popup, options, and background (via importScripts).

const BUILTIN_FIELDS = [
  { key: "firstName",  label: "First name",     autocomplete: ["given-name"],
    terms: ["first name", "firstname", "fname", "given name", "prenom", "prénom"] },
  { key: "lastName",   label: "Last name",      autocomplete: ["family-name"],
    terms: ["last name", "lastname", "lname", "family name", "surname", "nom de famille"] },
  { key: "fullName",   label: "Full name",      autocomplete: ["name"],
    terms: ["full name", "fullname", "your name", "nom complet", "name"] },
  { key: "email",      label: "Email",          autocomplete: ["email"],
    terms: ["email", "e-mail", "email address", "e-mail address", "courriel", "adresse courriel"] },
  { key: "phone",      label: "Phone",          autocomplete: ["tel", "tel-national"],
    terms: ["phone", "telephone", "phone number", "mobile", "cell", "téléphone", "telephone"] },
  { key: "address",    label: "Street address", autocomplete: ["street-address", "address-line1"],
    terms: ["address", "street address", "address line 1", "street", "adresse"] },
  { key: "address2",   label: "Address line 2", autocomplete: ["address-line2"],
    terms: ["address line 2", "apt", "apartment", "suite", "unit", "appartement"] },
  { key: "city",       label: "City",           autocomplete: ["address-level2"],
    terms: ["city", "town", "ville"] },
  { key: "region",     label: "Province/State", autocomplete: ["address-level1"],
    terms: ["province", "state", "region", "état"] },
  { key: "postalCode", label: "Postal code",    autocomplete: ["postal-code"],
    terms: ["postal code", "postcode", "zip", "zip code", "code postal"] },
  { key: "country",    label: "Country",        autocomplete: ["country", "country-name"],
    terms: ["country", "pays"] },
  { key: "company",    label: "Company",        autocomplete: ["organization"],
    terms: ["company", "organization", "organisation", "employer", "entreprise", "société"] },
  { key: "jobTitle",   label: "Job title",      autocomplete: ["organization-title"],
    terms: ["job title", "title", "position", "occupation", "role", "poste"] },
  { key: "birthDate",  label: "Date of birth",  autocomplete: ["bday"],
    terms: ["date of birth", "birth date", "birthdate", "dob", "birthday", "date de naissance"] },
  { key: "website",    label: "Website",        autocomplete: ["url"],
    terms: ["website", "web site", "url", "site web", "homepage"] }
];

function newProfile(name) {
  return {
    id: "p_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name,
    fields: BUILTIN_FIELDS.map((f) => ({
      key: f.key,
      label: f.label,
      value: "",
      terms: f.terms.slice(),
      autocomplete: (f.autocomplete || []).slice(),
      builtin: true
    }))
  };
}

async function getState() {
  const data = await chrome.storage.local.get(["profiles", "activeProfileId"]);
  let { profiles, activeProfileId } = data;
  if (!profiles || !profiles.length) {
    profiles = [newProfile("Me")];
    activeProfileId = profiles[0].id;
    await chrome.storage.local.set({ profiles, activeProfileId });
  }
  if (!profiles.some((p) => p.id === activeProfileId)) {
    activeProfileId = profiles[0].id;
  }
  return { profiles, activeProfileId };
}

async function saveState(state) {
  await chrome.storage.local.set(state);
}

// Entries the content script matches against: only fields that have a value.
function fillEntries(profile) {
  return profile.fields
    .filter((f) => f.value && f.value.trim() !== "")
    .map((f) => ({
      key: f.key,
      value: f.value,
      terms: f.terms,
      autocomplete: f.autocomplete || []
    }));
}
