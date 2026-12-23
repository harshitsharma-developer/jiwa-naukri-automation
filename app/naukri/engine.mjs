import {
  home,
  roles,
  searchURL,
  jobID,
  receiptID,
  ageHours,
  assess,
  relevant,
  norm,
  validateProfile,
  sameListing,
} from "./policy.mjs";
import { answer } from "./answers.mjs";

export class Pause extends Error {}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Older versions did not retain the card after some pre-Apply declines.
// Require both the canonical URL and the matching review in this session.
function reviewedCard(session, id) {
  const review = session.history.findLast(
    (h) => h.id === id && h.action === "Check eligibility",
  );
  const open = session.history.findLast(
    (h) => h.action === "Open job" && jobID(h.url) === id && h.at <= review?.at,
  );
  if (!review?.title || !review.company || !open) return;
  return {
    id,
    title: review.title,
    company: review.company,
    url: open.url,
    age: review.posted,
  };
}

export function correctedReviews(session) {
  if (session.reviewRulesUpdated) return [];
  return Object.entries(session.skipped)
    .filter(
      ([id, reason]) =>
        ["Higher experience required", "Opening not yet active"].includes(
          reason,
        ) &&
        !session.ledger[id] &&
        !session.queue.some((c) => c.id === id) &&
        !session.confirmed.some((c) => c.id === id) &&
        !session.history.some(
          (h) =>
            h.id === id &&
            [
              "Apply",
              "Continue open questionnaire",
              "Submit application",
            ].includes(h.action),
        ),
    )
    .map(([id]) => reviewedCard(session, id))
    .filter(Boolean)
    .sort((a, b) => ageHours(a.age) - ageHours(b.age));
}
function recordOpenReceipt(session, item, id, proof) {
  const { title, company, url } = item,
    at = Date.now();
  session.confirmed.push({
    id,
    title,
    company,
    url,
    proof,
    at,
    source: "Open Naukri receipt",
  });
  session.ledger[id] = "confirmed";
  delete session.skipped[id];
  if (session.followUp) delete session.followUp[id];
  session.history.push({
    at,
    action: "Verified open receipt",
    confirmed: session.confirmed.length,
    id,
    title,
    company,
    proof,
  });
}
// A user can finish the same job during review or after a skip. Keep these
// independent receipts distinct from submissions dispatched by Jiwa.
export async function reconcileReceipt(
  session,
  candidate,
  tab,
  observeReceipt,
) {
  if (
    !session ||
    tab?.incognito ||
    session.candidate !== candidate.name ||
    session.resume !== candidate.resume ||
    !tab?.url
  )
    return false;
  const id = receiptID(tab.url);
  if (!id) return false;
  const item =
    session.followUp?.[id] ||
    session.queue.find((c) => c.id === id) ||
    reviewedCard(session, id);
  const pending = session.ledger[id] === "unconfirmed";
  const evidence = session.history.some(
    (h) =>
      h.id === id &&
      (pending
        ? ["Apply", "Continue open questionnaire"].includes(h.action)
        : [
            "Review job",
            "Check eligibility",
            "Reviewed without applying",
          ].includes(h.action) &&
          h.title &&
          item &&
          sameListing(item, h)),
  );
  if (
    !item?.title ||
    jobID(item.url) !== id ||
    receiptID(tab.url, item.title) !== id ||
    (session.ledger[id] && !pending) ||
    session.confirmed.some((c) => c.id === id) ||
    !evidence
  )
    return false;
  const receipt = await observeReceipt({
    view: "job",
    id,
    started: true,
    receiptTitle: item.title,
  });
  if (receipt?.kind !== "confirmed" || !receipt.proof) return false;
  recordOpenReceipt(session, item, id, receipt.proof);
  session.queue = session.queue.filter((c) => c.id !== id);
  if (session.current?.id === id) session.current = null;
  if (session.confirmed.length >= session.target)
    session.status = "target reached";
  return true;
}

export function newSession(candidate, ledger = {}) {
  validateProfile(candidate);
  return {
    objective: "Apply to eligible recent Naukri jobs",
    target: 20,
    reviewRulesUpdated: true,
    confirmed: [],
    ledger: { ...ledger },
    skipped: {},
    queue: [],
    history: [],
    remaining: [...new Set([...roles, ...(candidate.extraRoles || [])])],
    extraPages: [],
    pageVisits: {},
    candidate: candidate.name,
    resume: candidate.resume,
    page: "",
    status: "ready",
    current: null,
  };
}

function schedulePage(state, role, pageNumber) {
  const pages = (state.extraPages ??= []);
  if (!pages.some((p) => p.role === role && p.pageNumber === pageNumber))
    pages.push({ role, pageNumber });
}

// Older sessions stopped scheduling pages beyond page 3. Only probe for a
// continuation where the earlier search returned a full third page.
function restorePages(state) {
  if (state.pageVisits) return;
  state.pageVisits = {};
  for (const { action, role, pageNumber, results } of state.history) {
    if (
      action === "Search complete" &&
      pageNumber === 3 &&
      results >= 20 &&
      role
    )
      schedulePage(state, role, 4);
  }
}

// Naukri rounds the 7th day to "1 week ago" on some job headers. Use
// the boundary only for a result seen in today's validated 7-day search.
const indianDay = (ms) => new Date(ms + 19800000).toISOString().slice(0, 10);
export function fromRecentSearch(job, card, now = Date.now()) {
  if (
    /^1 week ago$/i.test(job.age) &&
    Number.isFinite(card.filteredAt) &&
    card.filteredAt <= now &&
    indianDay(card.filteredAt) === indianDay(now) &&
    (!card.age || /^1 week ago$/i.test(card.age) || ageHours(card.age) <= 168)
  ) {
    return { ...job, age: "7 days ago" };
  }
  return job;
}
function recoverDateReads(state) {
  if (state.recheckedDates) return;
  state.recheckedDates = true;
  for (const item of Object.values(state.followUp || {})) {
    const { id, url, reason } = item;
    if (
      !id ||
      jobID(url) !== id ||
      state.ledger[id] ||
      !/^Timed out waiting for job . missing age$/i.test(reason) ||
      state.queue.some((c) => c.id === id)
    )
      continue;
    const open = state.history.findLast(
      (h) => h.action === "Open job" && h.url === url,
    );
    const filteredAt = state.history.findLast(
      (h) =>
        h.action === "Open search" &&
        h.at <= open?.at &&
        /[?&]jobAge=7(?:&|$)/.test(h.url),
    )?.at;
    if (!filteredAt || indianDay(filteredAt) !== indianDay(Date.now()))
      continue;
    state.queue.push({ ...item, filteredAt });
    delete state.skipped[id];
    delete state.followUp[id];
  }
}

// Resume a known, unanswered first question only when new verified facts
// resolve it. Never replay a Save, Submit, lost response or uncertain click.
export function resumableQuestions(state, p) {
  return Object.values(state?.followUp || {}).filter(
    ({ id, url, reason, question }) => {
      if (
        !p ||
        !id ||
        jobID(url) !== id ||
        state.ledger[id] !== "unconfirmed" ||
        reason !== "Cannot verify a required or prefilled field" ||
        !question ||
        state.reopened?.[id] ||
        state.confirmed.some((c) => c.id === id)
      )
        return false;
      const events = state.history.filter((h) => h.id === id);
      const unanswered = events.find(
        (h) =>
          h.action === "Unverified screening answer" && h.question === question,
      );
      return (
        !!unanswered &&
        events.filter((h) => h.action === "Apply").length === 1 &&
        !events.some((h) =>
          [
            "Fill answer",
            "Send verified answers",
            "Submit application",
            "Confirmed",
          ].includes(h.action),
        ) &&
        !!answer(
          {
            question,
            kind: unanswered.element || "text",
            options: unanswered.choices,
          },
          p,
        )
      );
    },
  );
}

// Revisit only decisions made before Apply. Never replay an uncertain dispatch.
function restoreReviews(state) {
  if (state.followUp) return;
  state.followUp = {};
  const urls = new Map(),
    seen = new Set(state.queue.map((c) => c.id));
  for (const event of state.history) {
    if (event.url && jobID(event.url)) urls.set(jobID(event.url), event.url);
    const { id, title, company, question } = event;
    const url = urls.get(id),
      reason = state.skipped[id];
    if (
      !url ||
      !title ||
      !reason ||
      seen.has(id) ||
      state.ledger[id] === "confirmed"
    )
      continue;
    if (
      !state.ledger[id] &&
      relevant(title) &&
      /Below 50%|Listing changed|Skill duration unverified|Unverified requirement|India eligibility unclear|Timed out/.test(
        reason,
      )
    ) {
      state.queue.push({ id, title, company, url });
      seen.add(id);
      delete state.skipped[id];
    } else if (
      /External application|Timed out/.test(reason) ||
      state.ledger[id]
    ) {
      state.followUp[id] = {
        id,
        title,
        company,
        url,
        reason,
        question: question || state.followUp[id]?.question,
      };
    }
  }
}

export async function run({
  browser,
  candidate: p,
  state,
  signal,
  save,
  sleep = wait,
  paceMs = 5000,
}) {
  validateProfile(p);
  const pace = [5000, 8000, 12000].includes(paceMs) ? paceMs : 5000;
  const check = () => {
    if (signal.aborted) throw new Pause("Stopped");
  };
  async function dwell(ms = pace) {
    check();
    if (sleep !== wait) await sleep(ms);
    else
      await new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, ms);
        signal.addEventListener("abort", done, { once: true });
      });
    check();
  }
  async function log(action, detail = {}) {
    state.history.push({
      at: Date.now(),
      action,
      confirmed: state.confirmed.length,
      ...detail,
    });
    if (state.history.length > 500) state.history.shift();
    try {
      await save(state);
    } catch {
      throw new Pause("Cannot save progress. Stopped before another action.");
    }
  }
  async function send(command) {
    check();
    const result = await browser.execute(command);
    if (result?.kind === "blocked") throw new Pause(result.reason);
    if (result?.kind === "transient" || result?.kind === "skip")
      throw Object.assign(Error(result.reason), { kind: result.kind });
    return result;
  }
  async function observe(req, accept = () => true, limit = 60) {
    let dismissed = false,
      reason;
    const started = Date.now();
    for (let i = 0; i < limit; i++) {
      check();
      let view;
      try {
        view = await send(req);
      } catch (e) {
        if (!req.started || e.kind !== "transient" || reason === "transient")
          throw e;
        await log("Recheck application status", {
          id: req.id,
          error: e.message,
        });
        reason = "transient";
        await dwell(1000);
        continue;
      }
      reason = view?.reason || view?.kind;
      if (req.view === "job" && !req.started && view?.reason && i === 3)
        await log("Waiting for job details", { missing: view.reason });
      if (view?.kind === "popup" && !dismissed) {
        dismissed = true;
        await log("Dismiss notification prompt", { element: view.label });
        await send({ ...req, op: "dismiss" });
      } else if (view && view.kind !== "loading" && accept(view)) return view;
      if (Date.now() - started > (req.started ? 25000 : 15000)) break;
      await sleep(i < 5 ? 150 : req.started ? 450 : 280);
    }
    throw Error(
      "Timed out waiting for " + req.view + " — " + (reason || "no response"),
    );
  }
  async function visit(url, req) {
    for (let attempt = 0; attempt < 2; attempt++) {
      check();
      state.page = url;
      await log(attempt ? "Retry navigation" : "Open " + req.view, { url });
      try {
        check();
        await browser.navigate(url);
        return await observe(req);
      } catch (e) {
        if (e instanceof Pause) throw e;
        if (e.kind === "skip") {
          await log("Review job status", {
            title: state.current?.title,
            reason: e.message,
          });
          // External, closed and already-applied jobs have no reading or input
          // step. Keep the selected reading time for actionable job details.
          if (
            !/^(External application|Unavailable job|Already applied or previous receipt)$/.test(
              e.message,
            )
          )
            await dwell();
          throw e;
        }
        if (attempt) throw e;
        await log("Read failed", { error: e.message });
        await sleep(350);
      }
    }
  }
  async function collect(role, pageNumber = 1) {
    const req = { view: "search", years: p.years };
    let result = await visit(searchURL(role, p.years, pageNumber), req);
    if (result.kind !== "results") throw Error("Unexpected results page");
    const cards = [...result.cards];
    const fingerprint = cards
      .map((c) => jobID(c.url))
      .filter(Boolean)
      .sort()
      .join(",");
    const visits = (state.pageVisits[role] ??= {});
    const repeated = Object.entries(visits).some(
      ([n, key]) => Number(n) !== pageNumber && key === fingerprint,
    );
    visits[pageNumber] = fingerprint;
    if (result.more && fingerprint && !repeated && pageNumber < 50)
      schedulePage(state, role, pageNumber + 1);
    if (pageNumber === 1 && result.sort && !/^date$/i.test(result.sort)) {
      try {
        await log("Sort by date", { element: "Sort by", role });
        await send({ ...req, op: "sort" });
        await observe(req, (r) => r.kind === "sortMenu", 12);
        await send({ ...req, op: "date" });
        result = await observe(
          req,
          (r) => r.kind === "results" && /^date$/i.test(r.sort),
        );
        await sleep(300);
        result = await observe(
          req,
          (r) => r.kind === "results" && /^date$/i.test(r.sort),
        );
        cards.push(...result.cards);
      } catch (e) {
        if (e instanceof Pause) throw e;
        await log("Use verified results before sort", {
          role,
          error: e.message,
        });
      }
    }
    const added = enqueue(cards, true);
    await log("Search complete", {
      role,
      pageNumber,
      results: new Set(cards.map((c) => jobID(c.url))).size,
      added,
      remaining: state.queue.length,
      ...(repeated ? { reason: "Repeated results, ending this search" } : {}),
    });
    if (added) await dwell(Math.min(1500, pace));
  }
  function enqueue(cards, filtered) {
    const seen = new Set(state.queue.map((c) => c.id));
    const before = seen.size;
    for (const card of cards) {
      const id = jobID(card.url);
      if (
        !id ||
        seen.has(id) ||
        state.ledger[id] ||
        state.skipped[id] ||
        (ageHours(card.age) > 168 &&
          (!filtered || (card.age && !/^1 week ago$/i.test(card.age)))) ||
        !relevant(card.title)
      )
        continue;
      seen.add(id);
      state.queue.push({
        ...card,
        id,
        ...(filtered ? { filteredAt: Date.now() } : {}),
        url: home + new URL(card.url).pathname,
      });
    }
    // Deprioritize likely external links without ever assuming an employer
    // or an ID pattern guarantees the route. Always verify the live header.
    const externalCompanies = new Set(
      Object.values(state.followUp || {})
        .filter((c) => c.company && c.reason === "External application")
        .map((c) => norm(c.company)),
    );
    const tier = (c) =>
      c.direct
        ? 0
        : c.external || (c.company && externalCompanies.has(norm(c.company)))
          ? 2
          : 1;
    state.queue.sort(
      (a, b) => tier(a) - tier(b) || ageHours(a.age) - ageHours(b.age),
    );
    return seen.size - before;
  }
  async function recommendations() {
    const req = { view: "recommendations" };
    let view = await visit(home + "/mnjuser/recommendedjobs", req);
    const initial = view.active || view.categories[0];
    for (const category of [
      initial,
      ...view.categories.filter((c) => c !== initial),
    ]) {
      if (category !== initial) {
        await log("Read recommendations", { element: category });
        const previous = view.cards.map((c) => c.url).join(",");
        try {
          await send({ ...req, op: "category", category });
          view = await observe(
            req,
            (v) =>
              v.kind === "results" &&
              (!v.active || v.active === category) &&
              v.cards.map((c) => c.url).join(",") !== previous,
            26,
          );
        } catch (e) {
          if (e instanceof Pause) throw e;
          await log("Category unavailable", { category, error: e.message });
          continue;
        }
      }
      // Wait for rendering to finish, including the larger "You might like"
      // list. Only open individual links, never the bulk Apply control.
      await dwell();
      const current = await observe(req, (v) => v.kind === "results");
      if (current.active && current.active !== category)
        throw new Pause("Recommendation category changed");
      view = current;
      const added = enqueue(view.cards, false);
      await log("Recommendations checked", {
        category: category || "Recommended jobs",
        results: view.cards.length,
        added,
        remaining: state.queue.length,
      });
    }
  }
  async function apply(card) {
    const { id, url } = card;
    const req = { view: "job", id, started: false };
    let view = await visit(url, req);
    if (view.kind !== "detail") throw Error("Missing job header");
    const initialMatch = assess(fromRecentSearch(view.job, card), p, {
      relatedOnly: true,
    });
    const reviewMs = initialMatch.reason ? Math.min(1500, pace) : pace;
    await log("Review job", {
      id,
      title: view.job.title,
      company: view.job.company,
      seconds: reviewMs / 1000,
    });
    await dwell(reviewMs);
    const reviewed = view.job;
    const reviewTitle = sameListing(card, reviewed)
      ? reviewed.title
      : undefined;
    view = await observe({ ...req, reviewTitle });
    if (reviewTitle && view.kind === "confirmed" && view.proof) {
      recordOpenReceipt(state, card, id, view.proof);
      try {
        await save(state);
      } catch {
        throw new Pause("Cannot save receipt. Stopped before another action.");
      }
      return;
    }
    const opened = reviewTitle && view.kind === "form" && view.applicationPanel;
    if (!opened && view.kind !== "detail")
      throw Error("Job changed during review");
    const job = opened ? reviewed : view.job;
    const meta = { id, title: job.title, company: job.company };
    if (!sameListing(card, job))
      throw Error("Listing changed to " + job.title + " at " + job.company);
    const match = assess(fromRecentSearch(job, card), p, { relatedOnly: true });
    await log("Check eligibility", {
      ...meta,
      score: match.score,
      posted: job.age,
      skills: match.hit,
      reason: match.reason,
      ...(match.future
        ? { note: "Recruiter accepts Naukri applications for future openings" }
        : {}),
    });
    if (match.reason) throw Error(match.reason);
    // Persist intent BEFORE an irreversible click. Losing the panel, connection
    // or response must never turn an ambiguous result into another Apply.
    state.ledger[id] = "unconfirmed";
    if (opened) await log("Continue open questionnaire", meta);
    else {
      await log("Apply", { ...meta, element: "Apply" });
      const sent = await send({ ...req, op: "apply", sig: view.sig });
      if (sent?.kind !== "sent") throw Error("Apply changed before dispatch");
    }
    req.started = true;
    req.receiptTitle = job.title;
    const advanced = new Set();
    const stepKey = (r) =>
      JSON.stringify([r.fields.map((f) => f.question), r.label]);
    let last, pending;
    for (let step = 0; step < 30; step++) {
      const ready = (r) =>
        r.kind === "confirmed" ||
        (r.kind === "form" && r.sig !== last && !advanced.has(stepKey(r)));
      view = pending || (await observe(req, ready));
      pending = null;
      // Some pages change Apply to Applied before revealing a questionnaire.
      if (view.kind === "form" || view.proof === "Applied in job header") {
        await dwell(view.kind === "form" ? 850 : pace);
        const settled = await observe(req, ready);
        if (settled.kind !== view.kind || settled.sig !== view.sig) {
          pending = settled;
          continue;
        }
        view = settled;
      }
      if (view.kind === "confirmed") {
        if (!view.proof) throw Error("No submission receipt");
        state.ledger[id] = "confirmed";
        if (!state.confirmed.some((a) => a.id === id))
          state.confirmed.push({
            ...meta,
            url,
            proof: view.proof,
            at: Date.now(),
          });
        await log("Confirmed", { ...meta, proof: view.proof });
        if (view.proof !== "Applied in job header") await dwell();
        return;
      }
      const { fields, sig, label } = view;
      const answers = fields.map((f) => answer(f, p, match));
      const unknown = fields.find(
        (f, i) => answers[i] === undefined && (f.required || f.value),
      );
      if (unknown) {
        await log("Unverified screening answer", {
          ...meta,
          question: unknown.question,
          element: unknown.kind,
          choices: unknown.options,
        });
        await dwell();
        throw Object.assign(
          Error("Cannot verify a required or prefilled field"),
          { question: unknown.question },
        );
      }
      const index = fields.findIndex(
        (f, i) => answers[i] !== undefined && f.value !== answers[i],
      );
      if (index >= 0) {
        const field = fields[index],
          value = answers[index];
        if (field.value && ["checkbox", "radio"].includes(field.kind))
          throw Error("Conflicting selection");
        await log("Fill answer", {
          ...meta,
          element: field.kind,
          question: field.question,
          answer: value,
        });
        const r = await send({ ...req, op: "fill", sig, index, value });
        if (r?.kind !== "sent") throw Error("Field changed");
        const after = await observe(
          req,
          (v) => v.kind === "confirmed" || (v.kind === "form" && v.sig !== sig),
          16,
        );
        if (
          after.kind === "form" &&
          after.fields[index]?.question === field.question &&
          after.fields[index].value !== value
        )
          throw Error("Value did not persist");
        pending = after;
        last = sig;
        continue;
      }
      const finalStep =
        advanced.size > 0 &&
        view.applicationPanel &&
        !fields.length &&
        /^submit(?: application)?$/i.test(label);
      if (!finalStep && !answers.some((a) => a !== undefined))
        throw Error("No verified screening action");
      if (!label || view.canAdvance === false) {
        pending = await observe(
          req,
          (v) =>
            ready(v) &&
            (v.kind === "confirmed" ||
              (v.sig !== sig &&
                (stepKey(v) !== stepKey(view) || v.canAdvance !== false))),
        );
        continue;
      }
      const fingerprint = stepKey(view);
      if (advanced.has(fingerprint)) throw Error("Repeated screening step");
      advanced.add(fingerprint);
      await log(finalStep ? "Submit application" : "Send verified answers", {
        ...meta,
        element: label,
        answers: fields.map((f, i) => ({
          question: f.question,
          answer: answers[i],
        })),
      });
      const action = await send({ ...req, op: "advance", sig });
      if (action?.kind !== "sent") throw Error("Screening action changed");
      last = sig;
    }
    throw Error("Screening step limit");
  }
  try {
    if (state.candidate !== p.name || state.resume !== p.resume)
      throw new Pause("Candidate changed. Start a new session.");
    restoreReviews(state);
    restorePages(state);
    recoverDateReads(state);
    const revised = correctedReviews(state);
    for (const item of revised) {
      delete state.skipped[item.id];
      delete state.followUp[item.id];
    }
    state.queue.unshift(...revised);
    state.reviewRulesUpdated = true;
    if (revised.length)
      await log("Recheck previous eligibility decisions", {
        jobs: revised.length,
      });
    for (const item of resumableQuestions(state, p)) {
      (state.reopened ??= {})[item.id] = true;
      state.queue.unshift({ ...item, reopen: true });
    }
    state.status = "running";
    const profile = await visit(home + "/mnjuser/profile", {
      view: "profile",
      name: p.name,
    });
    if (!profile.matched || norm(profile.resume) !== norm(p.resume))
      throw new Pause(
        "Naukri name or attached résumé does not match local facts",
      );
    await log("Verified profile and attached filename", {
      candidate: p.name,
      resume: p.resume,
      profileExperience: profile.experience,
      totalYears: p.years,
    });
    await dwell();
    if (
      browser.recommendations &&
      !state.recommendationsRead &&
      state.confirmed.length < state.target
    ) {
      try {
        await recommendations();
      } catch (e) {
        if (e instanceof Pause) throw e;
        await log("Recommendations unavailable", { error: e.message });
      }
      state.recommendationsRead = true;
    }
    while (
      state.confirmed.length < state.target &&
      (state.remaining.length || state.queue.length || state.extraPages?.length)
    ) {
      check();
      if (!state.queue.length) {
        // Process this role's jobs before navigating to another search.
        const extra = !state.remaining.length;
        const { role, pageNumber } = extra
          ? state.extraPages[0]
          : { role: state.remaining[0], pageNumber: 1 };
        try {
          await collect(role, pageNumber);
        } catch (e) {
          if (e instanceof Pause) throw e;
          await log("Search failed", { role, error: e.message });
        }
        if (extra) state.extraPages.shift();
        else state.remaining.shift();
        continue;
      }
      const card = (state.current = state.queue[0]);
      if (card.reopen && state.ledger[card.id] === "unconfirmed") {
        // The next visit still has to find a fresh, exact Apply button for
        // the same job. Consume this one-time resumption before navigation.
        delete card.reopen;
        delete state.ledger[card.id];
        delete state.skipped[card.id];
        delete state.followUp[card.id];
        await log("Resume unanswered screening", {
          id: card.id,
          title: card.title,
        });
      }
      if (!state.ledger[card.id] && !state.skipped[card.id]) {
        try {
          await apply(card);
        } catch (e) {
          if (e instanceof Pause) throw e;
          state.skipped[card.id] = e.message;
          if (
            state.ledger[card.id] ||
            /External application|Timed out|Listing changed|Unverified|unclear|review|covered|dialog/i.test(
              e.message,
            )
          )
            state.followUp[card.id] = {
              ...card,
              reason: e.message,
              question: e.question,
            };
          await log(
            state.ledger[card.id] ? "Unconfirmed" : "Reviewed without applying",
            {
              id: card.id,
              title: card.title,
              company: card.company,
              error: e.message,
              question: e.question,
            },
          );
        }
      }
      state.queue.shift();
      state.current = null;
    }
    state.status =
      state.confirmed.length >= state.target
        ? "target reached"
        : "searches exhausted";
    await log(state.status);
  } catch (e) {
    state.status = "paused";
    await log("Paused", { error: e.message });
  }
  return state;
}
