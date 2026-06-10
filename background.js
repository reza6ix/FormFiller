importScripts("common.js");

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "formfiller-fill",
    title: "Fill form with FormFiller",
    contexts: ["page", "editable"]
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "formfiller-fill" && tab) fillTab(tab);
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === "fill-form" && tab) fillTab(tab);
});

async function fillTab(tab) {
  if (!tab.id || !tab.url || tab.url.startsWith("chrome://")) return;
  const { profiles, activeProfileId } = await getState();
  const profile = profiles.find((p) => p.id === activeProfileId);
  const entries = fillEntries(profile);
  if (!entries.length) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
    await chrome.tabs.sendMessage(tab.id, { action: "fill", entries });
  } catch (e) {
    // Page doesn't allow injection (web store, PDFs, etc.) — nothing to do.
  }
}
