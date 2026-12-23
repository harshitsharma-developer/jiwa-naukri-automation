import { Pause } from "./engine.mjs";
import { home, jobID, receiptID } from "./policy.mjs";
import { page } from "./page.mjs";

// Bound to this side panel's Chrome window. Only the tab Jiwa creates
// during Start can be navigated. Never retarget the user's newly selected tab.
export async function connect(api, signal, { background = false } = {}) {
  const win = await api.windows.getCurrent();
  const selected = async () =>
    (await api.tabs.query({ windowId: win.id, active: true }))[0];
  const initial = await selected();
  const allowed = (u) => {
    try {
      return new URL(u).origin === home;
    } catch {
      return false;
    }
  };
  if (!initial || initial.incognito || !allowed(initial.url))
    throw new Pause(
      "Select a signed-in www.naukri.com tab in this Chrome window",
    );
  let tabId,
    expected,
    documentId,
    inputStarted = false,
    interrupted = false,
    opened = false;
  const check = () => {
    if (signal.aborted || interrupted)
      throw new Pause("Stopped or tab changed");
  };
  async function active() {
    check();
    let tab;
    try {
      tab = background && tabId ? await api.tabs.get(tabId) : await selected();
    } catch {
      throw new Pause("Jiwa's work tab closed");
    }
    if (
      tab?.id !== (tabId ?? initial.id) ||
      tab?.windowId !== win.id ||
      tab.incognito
    )
      throw new Pause("Active tab changed");
    check();
    return tab;
  }
  function onActive(info) {
    if (
      !background &&
      tabId &&
      info.windowId === win.id &&
      info.tabId !== tabId
    )
      interrupted = true;
  }
  function onCreated(tab) {
    // Chrome also reports an opener for a manually opened tab. While we
    // only read listings, background mode must stay on its pinned work tab.
    if (tabId && tab.openerTabId === tabId && (!background || inputStarted))
      opened = true;
  }
  api.tabs.onActivated.addListener(onActive);
  api.tabs.onCreated.addListener(onCreated);
  return {
    recommendations: true,
    async navigate(url) {
      const dest = new URL(url);
      if (
        !allowed(url) ||
        (!jobID(url) &&
          !/^\/(?:mnjuser\/(?:profile|recommendedjobs)|[a-z0-9-]+-jobs(?:-\d+)?)$/.test(
            dest.pathname,
          ))
      )
        throw new Pause("Unexpected destination");
      const source = await active();
      if (
        tabId &&
        (!allowed(source.url) ||
          opened ||
          source.pendingUrl ||
          new URL(source.url).pathname.replace(/\/$/, "") !==
            expected.pathname.replace(/\/$/, ""))
      )
        throw new Pause("The work tab changed or a new tab opened");
      expected = dest;
      inputStarted = false;
      documentId = null;
      if (!tabId) {
        const tab = await api.tabs.create({
          windowId: win.id,
          active: true,
          openerTabId: initial.id,
          url,
        });
        tabId = tab.id;
      } else {
        check();
        await api.tabs.update(tabId, { url });
      }
    },
    async execute(command) {
      const current = await active();
      if (command.started || ["apply", "fill", "advance"].includes(command.op))
        inputStarted = true;
      if (opened) throw new Pause("New tab opened. Review it before resuming.");
      if (current.status === "loading" || current.pendingUrl)
        return { kind: "loading", reason: "Chrome navigation" };
      if (!allowed(current.url))
        throw new Pause("Left the Naukri site or login required");
      const actual = new URL(current.url);
      // The candidate may finish a job during the review delay. Allow only
      // a read of that job's receipt. Never send a form action on a redirect.
      if (actual.pathname === "/myapply/saveApply") {
        const title = command.reviewTitle || command.receiptTitle;
        if (
          command.view !== "job" ||
          !command.id ||
          command.op ||
          (!command.started && !command.reviewTitle) ||
          (jobID(expected.href) !== command.id &&
            receiptID(expected.href, title) !== command.id) ||
          receiptID(current.url, title) !== command.id
        )
          throw new Pause("Unexpected application receipt");
        if (expected.href !== actual.href) documentId = null;
        expected = actual;
        command = { ...command, started: true, receiptTitle: title };
      }
      if (
        actual.pathname.replace(/\/$/, "") !==
          expected.pathname.replace(/\/$/, "") ||
        (command.view === "search" &&
          ["k", "experience", "jobAge"].some(
            (key) =>
              actual.searchParams.get(key) !== expected.searchParams.get(key),
          ))
      )
        throw new Pause("Unexpected page or search filters changed");
      check();
      let result;
      try {
        [result] = await api.scripting.executeScript({
          target: documentId
            ? { tabId, documentIds: [documentId] }
            : { tabId, frameIds: [0] },
          world: "ISOLATED",
          func: page,
          args: [command],
        });
      } catch (e) {
        // Document replacement can race a read. Never replay an input.
        if (
          command.started &&
          !command.op &&
          /frame|document|context|removed/i.test(e.message)
        )
          return { kind: "loading", reason: "waiting for confirmation page" };
        throw e;
      }
      if (!result?.result || result.frameId !== 0 || !result.documentId)
        throw Error("Missing document observation");
      if (documentId && documentId !== result.documentId)
        throw new Pause("Page changed during action");
      documentId = result.documentId;
      return result.result;
    },
    close() {
      api.tabs.onActivated.removeListener(onActive);
      api.tabs.onCreated.removeListener(onCreated);
    },
  };
}
