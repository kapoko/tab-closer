const DEFAULT_SETTINGS = {
  timeoutHours: 12
};

const ALARM_NAME = "tab-closer-check";
const CHECK_INTERVAL_MINUTES = 5;
const LAST_ACTIVATED_KEY = "lastActivatedAt";
const lastActivationByTab = new Map();

async function getSettings() {
  const stored = await browser.storage.local.get(DEFAULT_SETTINGS);
  return {
    timeoutHours: normalizeTimeoutHours(stored.timeoutHours)
  };
}

function normalizeTimeoutHours(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    return DEFAULT_SETTINGS.timeoutHours;
  }
  return number;
}

async function setTabTouched(tabId, now = Date.now()) {
  try {
    await browser.sessions.setTabValue(tabId, LAST_ACTIVATED_KEY, now);
  } catch (error) {
  }
}

async function ensureTabTracked(tab, now = Date.now()) {
  if (typeof tab.id !== "number") {
    return;
  }

  const lastActivatedAt = await getLastActivatedAt(tab.id);
  if (Number.isFinite(lastActivatedAt)) {
    return lastActivatedAt;
  }

  const initialActivation = lastActivationByTab.get(tab.id) ?? now;
  await setTabTouched(tab.id, initialActivation);
  return initialActivation;
}

async function getLastActivatedAt(tabId) {
  let stored;
  try {
    stored = await browser.sessions.getTabValue(tabId, LAST_ACTIVATED_KEY);
  } catch (error) {
    // The tab may have closed while its session data was being read.
  }
  return lastActivationByTab.get(tabId) ?? Number(stored);
}

async function closeExpiredTabs() {
  const settings = await getSettings();
  const now = Date.now();
  const cutoff = now - settings.timeoutHours * 60 * 60 * 1000;
  const tabs = await browser.tabs.query({});
  const lastActivations = await Promise.all(tabs.map((tab) => ensureTabTracked(tab, now)));
  const expiredTabIds = tabs
    .filter((tab, index) => !tab.pinned && lastActivations[index] <= cutoff)
    .map((tab) => tab.id);
  return closeTabs(expiredTabIds, cutoff);
}

async function closeTabs(tabIds, cutoff) {
  let closed = 0;
  for (const tabId of tabIds) {
    try {
      const lastActivatedAt = cutoff === undefined ? undefined : await getLastActivatedAt(tabId);
      const tab = await browser.tabs.get(tabId);
      if (tab.pinned) {
        continue;
      }

      if (cutoff !== undefined) {
        // An activation can arrive while tabs.get is pending, before its session write completes.
        const latestActivation = lastActivationByTab.get(tabId) ?? lastActivatedAt;
        if (!Number.isFinite(latestActivation) || latestActivation > cutoff) {
          continue;
        }
      }

      await browser.tabs.remove(tabId);
      closed += 1;
    } catch (error) {
      continue;
    }
  }

  return closed;
}

async function getUnpinnedTabIds() {
  const tabs = await browser.tabs.query({ pinned: false });
  return tabs.filter((tab) => typeof tab.id === "number").map((tab) => tab.id);
}

async function getStatus() {
  const settings = await getSettings();
  const tabs = await browser.tabs.query({});
  const now = Date.now();
  const maxAgeMs = settings.timeoutHours * 60 * 60 * 1000;
  let trackedCount = 0;
  let closableOverdueCount = 0;

  for (const tab of tabs) {
    if (typeof tab.id !== "number") {
      continue;
    }

    const lastActivatedAt = await getLastActivatedAt(tab.id);
    if (Number.isFinite(lastActivatedAt)) {
      trackedCount += 1;
    }

    if (!tab.pinned && Number.isFinite(lastActivatedAt) && now - lastActivatedAt >= maxAgeMs) {
      closableOverdueCount += 1;
    }
  }

  return {
    timeoutHours: settings.timeoutHours,
    openTabCount: tabs.length,
    trackedCount,
    closableOverdueCount
  };
}

browser.tabs.onActivated.addListener(({ tabId }) => {
  const now = Date.now();
  lastActivationByTab.set(tabId, now);
  setTabTouched(tabId, now);
});

browser.tabs.onRemoved.addListener((tabId) => {
  lastActivationByTab.delete(tabId);
});

browser.tabs.onCreated.addListener((tab) => {
  ensureTabTracked(tab);
});

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.pinned !== undefined || changeInfo.url !== undefined || changeInfo.title !== undefined) {
    ensureTabTracked(tab);
  }
});

browser.runtime.onMessage.addListener((message) => {
  if (!message || typeof message !== "object") {
    return undefined;
  }

  if (message.type === "get-status") {
    return getStatus();
  }

  if (message.type === "close-overdue") {
    return closeExpiredTabs().then((closedCount) => ({ closedCount }));
  }

  if (message.type === "get-unpinned-tab-ids") {
    return getUnpinnedTabIds();
  }

  if (message.type === "close-unpinned" && Array.isArray(message.tabIds)) {
    return closeTabs(message.tabIds.filter(Number.isInteger)).then((closedCount) => ({ closedCount }));
  }

  return undefined;
});

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    closeExpiredTabs();
  }
});

async function start() {
  await closeExpiredTabs();
  await browser.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL_MINUTES });
}

start();
