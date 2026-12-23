import { connect } from "./chrome.mjs";
import {
  newSession,
  run,
  resumableQuestions,
  reconcileReceipt,
  correctedReviews,
} from "./engine.mjs";
import { validateProfile, jobID, receiptID, assess } from "./policy.mjs";
import { answer } from "./answers.mjs";
import { page } from "./page.mjs";
const el = (id) => document.getElementById(id);
let candidate, state, controller;
const resumable = (s) =>
  ["running", "paused"].includes(s?.status) ||
  (s?.status === "searches exhausted" &&
    (!s.followUp ||
      !s.pageVisits ||
      !s.recheckedDates ||
      !s.recommendationsRead ||
      correctedReviews(s).length ||
      resumableQuestions(s, candidate).length));
function paint() {
  el("start").disabled = !!controller || !candidate;
  el("stop").disabled = !controller;
  el("inspect").disabled = !!controller || !candidate;
  el("background").disabled = !!controller;
  el("pace").disabled = !!controller;
  el("import").disabled = !!controller;
  el("resume").hidden = !!controller || !candidate || !resumable(state);
  if (candidate) {
    el("candidate").textContent = candidate.name + " · " + candidate.resume;
    el("facts").textContent = [
      candidate.years + " years total",
      "CTC " + candidate.current + " → " + candidate.expected + " LPA",
      candidate.noticeDays + " days' notice",
      ...Object.entries(candidate.fluency || {}).map(
        ([name, fluent]) => name + " fluency " + (fluent ? "Yes" : "No"),
      ),
      candidate.skills.join(", "),
    ].join(" · ");
  }
  const n = state?.confirmed.length || 0;
  el("score").textContent = n + " / 20";
  el("meter").value = n;
  if (!state) return;
  el("receipts").hidden = !n;
  el("receiptCount").textContent = "Confirmed applications (" + n + ")";
  el("receiptList").replaceChildren(
    ...state.confirmed
      .slice()
      .reverse()
      .map((item) => {
        const li = document.createElement("li"),
          a = document.createElement("a");
        a.textContent = [item.title, item.company].filter(Boolean).join(" · ");
        if (jobID(item.url) === item.id) a.href = item.url;
        a.rel = "noopener noreferrer";
        a.target = "_blank";
        if (item.source) li.append(item.source + " \n");
        li.append(
          a,
          "\n" + new Date(item.at).toLocaleString() + " · " + item.proof,
        );
        return li;
      }),
  );
  el("current").textContent = [
    state.history.at(-1)?.action,
    state.current?.title,
    state.current?.company,
  ]
    .filter(Boolean)
    .join(" · ");
  const items = Object.values(state.followUp || {}).filter(
    (item) => jobID(item.url) === item.id,
  );
  const groups = { follow: [], external: [], eligibility: [] };
  for (const item of items) {
    if (state.ledger[item.id] || item.question) groups.follow.push(item);
    else if (item.reason === "External application") groups.external.push(item);
    else if (
      /unverified|unclear|qualification|eligibility|special conditions/i.test(
        item.reason,
      )
    )
      groups.eligibility.push(item);
    else groups.follow.push(item);
  }
  for (const [id, heading] of [
    ["follow", "Needs attention"],
    ["external", "Company-site jobs"],
    ["eligibility", "Eligibility review"],
  ]) {
    const list = groups[id];
    el(id === "follow" ? "followUp" : id).hidden = !list.length;
    el(id + "Count").textContent = heading + " (" + list.length + ")";
    el(id + "List").replaceChildren(
      ...list.reverse().map((item) => {
        const li = document.createElement("li"),
          a = document.createElement("a");
        a.textContent = [item.title, item.company].filter(Boolean).join(" · ");
        a.href = item.url;
        a.rel = "noopener noreferrer";
        a.target = "_blank";
        li.append(
          a,
          " — " + [item.reason, item.question].filter(Boolean).join(" · "),
        );
        return li;
      }),
    );
  }
  el("status").textContent =
    (state.status === "running" && !controller ? "Interrupted" : state.status) +
    " · " +
    state.queue.length +
    " queued · " +
    Object.keys(state.skipped).length +
    " skipped or unconfirmed";
  el("events").replaceChildren(
    ...state.history
      .slice(-100)
      .reverse()
      .map((entry) => {
        const li = document.createElement("li"),
          title = document.createElement("b");
        const { at, action, confirmed, ...data } = entry;
        title.textContent =
          new Date(at).toLocaleTimeString() +
          " · " +
          action +
          " · " +
          confirmed +
          "/20";
        li.append(title);
        li.append(
          Object.entries(data)
            .filter(([, v]) => v !== undefined)
            .map(
              ([key, v]) =>
                key + " — " + (typeof v === "object" ? JSON.stringify(v) : v),
            )
            .join("\n"),
        );
        return li;
      }),
  );
}
function error(e) {
  el("status").textContent = e.message;
}
function clearInspection() {
  el("inspection").textContent = "";
}
chrome.tabs.onActivated.addListener(clearInspection);
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (tab.active && (change.url || change.status === "loading"))
    clearInspection();
});
el("inspect").onclick = async () => {
  const output = el("inspection");
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab?.url && new URL(tab.url).pathname === "/myapply/saveApply") {
      await navigator.locks.request(
        "jiwa-naukri",
        { ifAvailable: true },
        async (lock) => {
          if (!lock) throw Error("Wait for the running session to pause.");
          const { session } = await chrome.storage.local.get("session");
          const existing = session?.confirmed.find(
            (c) => c.id === receiptID(tab.url, c.title),
          );
          if (
            existing &&
            session.candidate === candidate.name &&
            session.resume === candidate.resume
          ) {
            output.textContent = "Already counted for " + existing.title;
            return;
          }
          const recorded = await reconcileReceipt(
            session,
            candidate,
            tab,
            async (command) => {
              const [frame] = await chrome.scripting.executeScript({
                target: { tabId: tab.id, frameIds: [0] },
                world: "ISOLATED",
                func: page,
                args: [command],
              });
              return frame?.frameId === 0 ? frame.result : undefined;
            },
          );
          if (!recorded)
            throw Error(
              "Could not verify this receipt against a job reviewed in the current session.",
            );
          await chrome.storage.local.set({ session });
          state = session;
          paint();
          output.textContent =
            "Confirmed from the open Naukri receipt for " +
            session.confirmed.at(-1).title;
        },
      );
      return;
    }
    const id = jobID(tab?.url);
    if (!id || tab.incognito)
      throw Error("Select an open Naukri job detail page.");
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [0] },
      world: "ISOLATED",
      func: page,
      args: [{ view: "job", id, started: false, inspect: true }],
    });
    if (result.kind === "form") {
      output.textContent =
        result.fields
          .map(
            (field) =>
              field.question +
              " \u2014 " +
              (answer(field, candidate) ?? "Needs a verified answer"),
          )
          .join(" \u00b7 ") || "Waiting for a question";
      return;
    }
    if (result.kind !== "detail")
      throw Error(result.reason || "Waiting for the job page");
    const job = result.job,
      match = assess(job, candidate, { relatedOnly: true });
    output.textContent = [
      job.title,
      job.company,
      job.age,
      job.experience,
      job.location,
      "Apply detected",
      match.score + "% skill coverage",
      match.reason || "Eligible",
    ].join(" · ");
  } catch (e) {
    output.textContent = e.message;
  }
};
async function start(resume) {
  if (controller || !candidate) return;
  clearInspection();
  await navigator.locks.request(
    "jiwa-naukri",
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw Error("A Jiwa session is already running");
      controller = new AbortController();
      paint();
      let browser;
      try {
        const saved = await chrome.storage.local.get("session");
        const previous = saved.session;
        if (resume && !resumable(previous)) throw Error("No paused session");
        browser = await connect(chrome, controller.signal, {
          background: el("background").checked,
        });
        state = resume
          ? previous
          : newSession(
              candidate,
              previous?.candidate === candidate.name ? previous.ledger : {},
            );
        await run({
          browser,
          candidate,
          state,
          paceMs: Number(el("pace").value),
          signal: controller.signal,
          save: async (session) => {
            await chrome.storage.local.set({ session });
            paint();
          },
        });
      } finally {
        browser?.close();
        controller = null;
        paint();
      }
    },
  );
}
el("start").onclick = () => start(false).catch(error);
el("resume").onclick = () => start(true).catch(error);
el("stop").onclick = () => controller?.abort();
el("pace").onchange = () =>
  chrome.storage.local.set({ pace: el("pace").value }).catch(error);
window.addEventListener("pagehide", () => controller?.abort());
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") controller?.abort();
});
el("import").onchange = async (e) => {
  try {
    const profile = validateProfile(JSON.parse(await e.target.files[0].text()));
    await chrome.storage.local.set({ profile });
    candidate = profile;
    paint();
  } catch (e) {
    error(e);
  }
};
try {
  const stored = await chrome.storage.local.get(["session", "profile", "pace"]);
  if (["5000", "8000", "12000"].includes(stored.pace))
    el("pace").value = stored.pace;
  state = stored.session;
  candidate = validateProfile(
    stored.profile || (await (await fetch("profile.local.json")).json()),
  );
  paint();
} catch {
  el("candidate").textContent =
    "Import a verified candidate JSON file before starting.";
}
