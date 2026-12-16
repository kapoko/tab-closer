const timeoutHours = document.querySelector("#timeout-hours");
const openTabCount = document.querySelector("#open-tab-count");
const trackedCount = document.querySelector("#tracked-count");
const overdueCount = document.querySelector("#overdue-count");
const cleanupActions = document.querySelector("#cleanup-actions");
const closeOverdueButton = document.querySelector("#close-overdue");
const closeUnpinnedButton = document.querySelector("#close-unpinned");
const confirmation = document.querySelector("#close-unpinned-confirmation");
const confirmationPrompt = document.querySelector("#close-unpinned-prompt");
const cancelButton = document.querySelector("#cancel-close-unpinned");
const confirmButton = document.querySelector("#confirm-close-unpinned");
const status = document.querySelector("#status");

let unpinnedTabIds = [];

async function refreshStatus() {
  const data = await browser.runtime.sendMessage({ type: "get-status" });
  timeoutHours.textContent = `${data.timeoutHours}h`;
  openTabCount.textContent = data.openTabCount;
  trackedCount.textContent = data.trackedCount;
  overdueCount.textContent = data.closableOverdueCount;
}

function setActionsDisabled(disabled) {
  closeOverdueButton.disabled = disabled;
  closeUnpinnedButton.disabled = disabled;
}

async function showConfirmation() {
  setActionsDisabled(true);
  status.textContent = "";

  try {
    unpinnedTabIds = await browser.runtime.sendMessage({ type: "get-unpinned-tab-ids" });
    const count = unpinnedTabIds.length;
    if (count === 0) {
      status.textContent = "No unpinned tabs to close.";
      return;
    }

    confirmationPrompt.textContent = `Close ${count} unpinned tab${count === 1 ? "" : "s"} across all windows?`;
    cleanupActions.hidden = true;
    confirmation.hidden = false;
  } catch (error) {
    status.textContent = "Could not check which tabs are unpinned.";
  } finally {
    setActionsDisabled(false);
    if (!confirmation.hidden) {
      cancelButton.focus();
    }
  }
}

function hideConfirmation() {
  confirmation.hidden = true;
  cleanupActions.hidden = false;
  unpinnedTabIds = [];
  closeUnpinnedButton.focus();
}

async function runCleanup(message) {
  setActionsDisabled(true);
  status.textContent = "Closing tabs…";

  let summary;
  try {
    const { closedCount } = await browser.runtime.sendMessage(message);
    summary = `Closed ${closedCount} tab${closedCount === 1 ? "" : "s"}.`;
    status.textContent = summary;
    await refreshStatus();
  } catch (error) {
    status.textContent = summary ? `${summary} Could not refresh tab counts.` : "Could not complete cleanup.";
  } finally {
    setActionsDisabled(false);
  }
}

closeOverdueButton.addEventListener("click", () => runCleanup({ type: "close-overdue" }));
closeUnpinnedButton.addEventListener("click", showConfirmation);
cancelButton.addEventListener("click", hideConfirmation);
confirmButton.addEventListener("click", () => {
  const tabIds = unpinnedTabIds;
  hideConfirmation();
  runCleanup({ type: "close-unpinned", tabIds });
});
refreshStatus().catch(() => {
  if (!status.textContent) {
    status.textContent = "Could not load tab counts.";
  }
});
