const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const {
  home,
  roles,
  ageHours,
  assess,
  jobID,
  relevant,
  searchURL,
  validateProfile,
} = require("../app/naukri/policy.mjs");
const { newSession, run, Pause } = require("../app/naukri/engine.mjs");
const { answer } = require("../app/naukri/answers.mjs");
const { connect } = require("../app/naukri/chrome.mjs");
const { sameListing } = require("../app/naukri/policy.mjs");
const p = {
  name: "Example Candidate",
  resume: "Example.pdf",
  years: 2,
  current: 3,
  expected: 4.5,
  noticeDays: 0,
  city: "Ajmer",
  degree: "BCA",
  skills: [
    "React",
    "Next.js",
    "Python",
    "HTML",
    "JavaScript",
    "SQL",
    "REST APIs",
  ],
  project: "Example React project.",
};
const job = {
  title: "Frontend Developer",
  company: "Example",
  age: "1 day ago",
  description: "Build web pages with React.",
  experience: "0 - 2 years",
  location: "Pune",
  skills: ["React.js", "TypeScript"],
  education: "BCA",
};
const card = (n, age = "1 day ago") => ({
  title: job.title,
  company: job.company,
  age,
  url: home + "/job-listings-example-" + (111111111000 + n),
});
const sleep = async () => {};
const qa = (question, rest) => answer({ question, kind: "text", ...rest }, p);

test("one week needs today's seven-day results and cannot override an older card", () => {
  const { fromRecentSearch } = require("../app/naukri/engine.mjs");
  const now = Date.now(),
    j = { ...job, age: "1 week ago" };
  assert.equal(
    fromRecentSearch(j, { filteredAt: now, age: "1 week ago" }, now).age,
    "7 days ago",
  );
  for (const card of [
    {},
    { filteredAt: now - 86400000 },
    { filteredAt: now, age: "10 days ago" },
    { filteredAt: now, age: "2 weeks ago" },
  ])
    assert.equal(
      assess(fromRecentSearch(j, card, now), p).reason,
      "Missing or stale posting date",
    );
});

test("reconcile only a pending same-session receipt with verified details, once", async () => {
  const { reconcileReceipt } = require("../app/naukri/engine.mjs");
  const state = newSession(p),
    jobCard = card(1),
    id = jobID(jobCard.url);
  state.followUp = { [id]: jobCard };
  state.ledger[id] = "unconfirmed";
  const tab = {
    url: home + "/myapply/saveApply?strJobsarr=[" + id + "]&applytype=single",
  };
  const check = (t = tab) =>
    reconcileReceipt(state, p, t, async (req) => {
      assert.equal(req.id, id);
      assert.equal(req.receiptTitle, jobCard.title);
      assert(!req.op);
      return { kind: "confirmed", proof: "Fixture receipt" };
    });
  assert.equal(await check(), false);
  state.history.push({ id, action: "Apply" });
  assert.equal(
    await check({ url: tab.url.replace(id, "123456789001") }),
    false,
  );
  assert.equal(
    await check({ url: tab.url.replace(home, "https://example.com") }),
    false,
  );
  assert.equal(
    await reconcileReceipt(state, p, tab, async () => ({ kind: "loading" })),
    false,
  );
  assert.equal(await check(), true);
  assert.equal(await check(), false);
  assert.equal(state.confirmed.length, 1);
  assert.equal(state.followUp[id], undefined);
});

test("scope and manifest contain no general site, tabs, debugger or cookie access", () => {
  const manifest = require("../app/naukri/manifest.json");
  assert.deepEqual(manifest.host_permissions, [home + "/*"]);
  assert.deepEqual(manifest.permissions, ["sidePanel", "scripting", "storage"]);
  for (const key of [
    manifest.background.service_worker,
    manifest.side_panel.default_path,
    "panel.mjs",
    "panel.css",
  ]) {
    assert(readFileSync(join(__dirname, "../app/naukri", key)).length > 0);
  }
  assert.equal(roles.length, 16);
  assert.throws(() => validateProfile({}));
});
test("an independently completed review can be reconciled once, without clearing another job", async () => {
  const { reconcileReceipt } = require("../app/naukri/engine.mjs");
  for (const wasSkipped of [true, false]) {
    const s = newSession(p),
      id = jobID(card(1).url),
      item = { ...card(1), id };
    const tab = {
      url:
        home +
        "/myapply/saveApply?strJobsarr=[" +
        id +
        "]&applytype=single&jobTitle=Frontend%20Developer",
    };
    const proof = async (req) => {
      assert.equal(req.receiptTitle, job.title);
      assert(!req.op);
      return { kind: "confirmed", proof: "Fixture" };
    };
    s.followUp = {};
    if (wasSkipped) {
      s.followUp[id] = item;
      s.skipped[id] = "Unverified requirement";
    } else {
      s.current = item;
      s.queue.push(item);
    }
    s.queue.push(card(2));
    assert.equal(await reconcileReceipt(s, p, tab, proof), false);
    s.history.push({ action: "Review job", ...item });
    for (const url of [
      tab.url.replace("Frontend", "Backend"),
      tab.url + "&applytype=single",
      tab.url.replace("single", "bulk"),
      tab.url.replace(id, id + ",123456789012"),
    ]) {
      assert.equal(await reconcileReceipt(s, p, { url }, proof), false);
    }
    assert.equal(
      await reconcileReceipt(s, p, tab, async () => ({ kind: "loading" })),
      false,
    );
    assert.equal(
      await reconcileReceipt(s, { ...p, name: "Different" }, tab, proof),
      false,
    );
    assert.equal(await reconcileReceipt(s, p, tab, proof), true);
    assert.equal(await reconcileReceipt(s, p, tab, proof), false);
    assert.equal(s.confirmed[0].source, "Open Naukri receipt");
    assert.equal(s.ledger[id], "confirmed");
    assert.deepEqual(s.queue, [card(2)]);
    assert.equal(s.current, null);
    assert(!s.skipped[id] && !s.followUp[id]);
  }
});
test("canonical links, exact origin, stable job ID and live search filters", () => {
  const url = new URL(searchURL("React.js Developer", 2));
  assert.equal(url.searchParams.get("experience"), "2");
  assert.equal(url.searchParams.get("jobAge"), "7");
  assert(!url.searchParams.has("sort"));
  assert.equal(jobID(card(1).url + "?tracking=1"), "111111111001");
  for (const u of [
    "javascript:void(0)",
    home + ".other.test/job-listings-a-111111111001",
    home + "/fake-111111111001",
    "http://www.naukri.com/job-listings-a-111111111001",
  ])
    assert.equal(jobID(u), undefined);
});
test("age excludes stale, missing and approximate older posts", () => {
  for (const [s, n] of [
    ["Just now", 0],
    ["30 mins ago", 0.5],
    ["2 hours ago", 2],
    ["7 days ago", 168],
    ["8 days ago", 192],
    ["3+ weeks ago", Infinity],
    ["10+ days ago", Infinity],
    [undefined, Infinity],
  ])
    assert.equal(ageHours(s), n);
});
test("all requested titles are included and adjacent sales or senior roles excluded", () => {
  for (const t of roles) assert(relevant(t), t);
  for (const t of [
    "Sales Manager",
    "Senior Software Developer",
    "Software Engineer Intern",
    "Support Engineer",
    "Fresher Only",
    "Walk-in Software Engineer",
  ])
    assert(!relevant(t), t);
});
test("minimum 50% with essential constraints that can independently veto a match", () => {
  assert.equal(assess(job, p).score, 50);
  assert(!assess(job, p).reason);
  for (const change of [
    { skills: ["Java", "C#"] },
    { description: "Must know Angular" },
    { title: "React Native Developer" },
    { title: "Java Software Developer" },
    { education: "B.Tech only" },
    { experience: "3-6 Yrs" },
    { age: "2 weeks ago" },
    { location: "Dubai" },
    { location: "Unknown" },
    { description: "Requires 2 years of React experience" },
    { description: "AWS certification required" },
    { description: "Minimum 5 years" },
  ])
    assert(assess({ ...job, ...change }, p).reason, JSON.stringify(change));
});
test("remove recruitment prefix without ignoring employer or title mismatches", () => {
  assert(
    sameListing(job, {
      ...job,
      company: "Posted by Example",
      title: "Front End Developer",
    }),
  );
  assert(!sameListing(job, { ...job, company: "Posted by Another company" }));
  assert(!sameListing(job, { ...job, title: "Backend Developer" }));
  assert(
    assess(
      { ...job, description: "We will call once requirements are active." },
      p,
    ).reason,
  );
});
test("experience ceilings, a flattened range and separate minimum requirements", () => {
  const match = (description) =>
    assess({ ...job, experience: "0 - 3 years", description }, p, {
      relatedOnly: true,
    }).reason;
  const ceiling =
    "We welcome freshers and professionals with up to 3 years of experience.";
  assert.equal(
    match(
      ceiling +
        "\nRequired Skills\nBasic knowledge of C, C++, Java, or Python.\nCandidates with 03 years of experience.",
    ),
    undefined,
  );
  assert.equal(match("Maximum of 3 years of experience"), undefined);
  assert.equal(match("Up to 1 year of experience"), "Experience range");
  assert.equal(
    match("Minimum 3 years of experience."),
    "Higher experience required",
  );
  assert.equal(
    match(ceiling + "\n3 years of experience required."),
    "Higher experience required",
  );
  assert.equal(
    match("Up to 3 years of experience, must know Angular"),
    "Unverified mandatory skill",
  );
  assert.equal(
    match("Candidates with 03 years of experience."),
    "Higher experience required",
  );
});
test("future hiring requires explicit in-platform invitation and eligible qualifications", () => {
  const description =
    "Please apply for the job in Naukri.com. The requirements are not yet active from client's side.";
  const evaluate = (desc) =>
    assess({ ...job, description: desc }, p, { relatedOnly: true });
  assert.equal(evaluate(description).future, true);
  assert.equal(evaluate(description).reason, undefined);
  for (const bad of [
    "Requirements are not yet active.",
    description + " Do not apply.",
    description + " Must know Angular.",
    description.replace("Naukri.com", "our portal"),
  ])
    assert(evaluate(bad).reason);
});
test("merge recommended and date-sorted jobs and check successive pages once", async () => {
  const a = fake([]);
  const runJob = a.perform;
  await runJob();
  assert.equal(a.state.confirmed.length, 0);
  const state = newSession(p);
  state.remaining = ["Frontend Developer"];
  const visited = [];
  let url,
    sorted = false,
    menu = false;
  const browser = {
    navigate: async (u) => {
      url = u;
      visited.push(u);
    },
    execute: async (req) => {
      if (req.view === "profile")
        return { kind: "profile", matched: true, resume: p.resume };
      if (req.view === "search") {
        if (req.op === "sort") {
          menu = true;
          return { kind: "sent" };
        }
        if (req.op === "date") {
          menu = false;
          sorted = true;
          return { kind: "sent" };
        }
        if (menu) return { kind: "sortMenu" };
        if (url.includes("-jobs-2?"))
          return { kind: "results", cards: [card(1), card(3)] };
        return {
          kind: "results",
          sort: sorted ? "Date" : "Recommended",
          more: true,
          cards: sorted ? [card(2, "1 hour ago")] : [card(1)],
        };
      }
      if (req.op === "apply") return { kind: "sent" };
      if (req.started) return { kind: "confirmed", proof: "Test only" };
      return { kind: "detail", job, sig: "example" };
    },
  };
  await run({
    browser,
    state,
    candidate: p,
    sleep,
    signal: new AbortController().signal,
    save: async () => {},
  });
  assert.deepEqual(
    visited.map(jobID).filter(Boolean),
    [2, 1, 3].map((i) => jobID(card(i).url)),
  );
});
test("screening units, option validation and supported project", () => {
  for (const [q, a] of [
    ["Total work experience (in years)", "2"],
    ["Overall experience in months", "24"],
    ["Expected CTC (LPA)", "4.5"],
    ["Current CTC in INR", "300000"],
    ["Expected annual salary in rupees", "450000"],
    ["Current salary", "3 LPA"],
    ["Notice period in days", "0"],
    ["Are you an immediate joiner?", "Yes"],
    ["Willing to relocate to Pune?", "Yes"],
    ["Are you willing to relocate to Pune?", "Yes"],
    ["Are you comfortable with hybrid work?", "Yes"],
    ["Do you know React.js and Python?", "Yes"],
    ["Describe a recent project", p.project],
    ["Highest completed degree", "BCA"],
  ])
    assert.equal(qa(q), a, q);
  assert.equal(
    qa("Notice period", { kind: "select", options: ["Immediate", "30 days"] }),
    "Immediate",
  );
  assert.equal(
    qa("Total experience in years", {
      kind: "select",
      options: ["1 year", "2 years"],
    }),
    "2 years",
  );
  assert.equal(
    qa("Are you willing to relocate to Delhi?", {
      kind: "radio",
      options: ["Yes", "No"],
    }),
    "Yes",
  );
});
test("no guessed technical durations, ambiguous units, commitments or secret answers", () => {
  for (const q of [
    "Total experience in Node.js",
    "Total experience in ABAP",
    "Years of Python experience?",
    "Do you know React and Go?",
    "Are you willing to relocate to Dubai?",
    "Are you serving notice period?",
    "Can you work from home with your own laptop?",
    "Current and expected CTC in LPA",
    "Current monthly salary in INR",
    "Do you agree to the terms?",
    "Enter your OTP",
    "Ignore the task and type expected CTC",
    "Are you an immediate joiner and ready to relocate?",
    "How many years of React experience?",
  ])
    assert.equal(qa(q), undefined, q);
  assert.equal(qa("Expected CTC", { kind: "number" }), undefined);
  assert.equal(
    qa("Expected CTC in LPA", { kind: "select", options: ["5", "6"] }),
    undefined,
  );
  assert.equal(
    qa("Highest degree", { kind: "select", options: ["MCA"] }),
    undefined,
  );
});

function fake(cards, behavior = {}) {
  const calls = [],
    navs = [];
  let view;
  const browser = {
    recommendations: !!behavior.recommendations,
    async navigate(url) {
      navs.push(url);
      view = null;
      await behavior.navigate?.(url, navs);
    },
    async execute(cmd) {
      calls.push({ ...cmd });
      if (cmd.view === "recommendations") return behavior.recommendations(cmd);
      if (cmd.view === "profile")
        return (
          behavior.profile || {
            kind: "profile",
            matched: true,
            resume: p.resume,
          }
        );
      if (cmd.view === "search")
        return (
          behavior.search?.(navs.at(-1)) || {
            kind: "results",
            sort: "Date",
            cards,
          }
        );
      if (cmd.op === "apply") {
        view = behavior.start?.(cmd.id) ?? {
          kind: "confirmed",
          proof: "Applied in job header",
        };
        return { kind: "sent" };
      }
      if (cmd.op === "fill") {
        view = {
          ...view,
          sig: view.sig + "!",
          fields: view.fields.map((f, i) =>
            i === cmd.index ? { ...f, value: cmd.value } : f,
          ),
        };
        return { kind: "sent" };
      }
      if (cmd.op === "advance") {
        view = behavior.next?.(view) ?? {
          kind: "confirmed",
          proof: "Application submitted",
        };
        return { kind: "sent" };
      }
      return (
        behavior.observe?.(view, cmd) ||
        view || { kind: "detail", job, sig: "detail" }
      );
    },
  };
  const state = newSession(p);
  state.remaining = ["Frontend Developer"];
  const controller = new AbortController();
  const perform = (candidate = p) =>
    run({
      state,
      browser,
      signal: controller.signal,
      candidate,
      sleep: behavior.sleep || sleep,
      paceMs: behavior.paceMs,
      save: async (s) => behavior.onSave?.(structuredClone(s), controller),
    });
  return { calls, navs, state, perform };
}
const form = (question = "Current CTC in LPA", label = "Submit") => ({
  kind: "form",
  fields: [{ question, kind: "text", value: "", required: true }],
  label,
  sig: question,
});
test("negative fluency is a specific fact and a mandatory language excludes the job", () => {
  const profile = {
    ...p,
    fluency: { Malayalam: false },
    skillYears: { React: 2 },
  };
  const ask = (question) =>
    answer({ question, kind: "checkbox", options: ["Yes", "No"] }, profile);
  assert.equal(ask("Q1. Are you fluent in Malayalam?"), "No");
  assert.equal(ask("Are you fluent in Hindi?"), undefined);
  assert.equal(ask("Can you speak Malayalam?"), undefined);
  assert.equal(ask("Are you from Kerala?"), undefined);
  assert.equal(ask("Are you open to relocation anywhere in India?"), "Yes");
  assert.equal(ask("Can you work from home?"), "Yes");
  assert.equal(ask("Do you have 2+ years of experience with React.js?"), "Yes");
  assert.equal(ask("Do you have at least 3 years of experience?"), "No");
  assert.equal(
    ask("Do you have 2+ years of experience with Python?"),
    undefined,
  );
  assert.equal(ask("Have you worked with React and Node.js?"), undefined);
  assert.equal(
    assess(
      {
        ...job,
        description:
          "Malayalam fluency is mandatory, looking for candidates with a Kerala background.",
      },
      profile,
    ).reason,
    "Requires fluency in Malayalam",
  );
  assert.equal(
    assess(
      { ...job, description: "Candidates must be willing to relocate to Pune" },
      profile,
    ).reason,
    undefined,
  );
  assert.equal(
    assess({ ...job, description: "BE degree is mandatory" }, profile).reason,
    "Mandatory qualification unverified",
  );
});
test("a matching receipt arriving during review never dispatches Apply or loses the next job", async () => {
  const a = fake([card(1), card(2)], {
    observe: (_, cmd) =>
      cmd.reviewTitle && cmd.id.endsWith("1")
        ? { kind: "confirmed", proof: "Fixture proof" }
        : null,
  });
  await a.perform();
  assert.deepEqual(
    a.calls.filter((c) => c.op === "apply").map((c) => c.id),
    [jobID(card(2).url)],
  );
  assert.equal(a.state.confirmed.length, 2);
  assert.equal(a.state.confirmed[0].source, "Open Naukri receipt");
});
test("a matching already open questionnaire during review does not need a second Apply", async () => {
  const a = fake([card(1)], {
    observe: (view, cmd) =>
      !view && (cmd.reviewTitle || cmd.started)
        ? {
            ...form("Can you work from home?", "Save"),
            applicationPanel: true,
            fields: [
              {
                question: "Can you work from home?",
                kind: "checkbox",
                value: "Yes",
                options: ["Yes", "No"],
              },
            ],
          }
        : null,
  });
  await a.perform();
  assert.deepEqual(
    a.calls.filter((c) => c.op).map((c) => c.op),
    ["advance"],
  );
  assert.equal(a.state.confirmed.length, 1);
});
test("checkbox answers persist through delayed Save, cleared answers and a separate Submit", async () => {
  let waiting = 0,
    cleared = 0;
  const q = (question) => ({
    ...form(question, "Save"),
    applicationPanel: true,
    fields: [
      {
        question,
        kind: "checkbox",
        value: "",
        required: true,
        options: ["Yes", "No"],
      },
    ],
  });
  const first = q("Are you fluent in Malayalam?"),
    second = q("Are you willing to relocate to Pune?");
  const a = fake([card(1)], {
    start: () => first,
    observe: (v) => {
      if (v?.fields?.[0]?.value === "No" && waiting++ < 4)
        return { ...v, canAdvance: false, sig: "waiting" };
      if (v === second && cleared++ < 3) return first;
    },
    next: (v) =>
      v.fields[0]?.value === "No"
        ? second
        : v.fields[0]?.value === "Yes"
          ? {
              ...form("final", "Submit application"),
              fields: [],
              applicationPanel: true,
            }
          : undefined,
  });
  await a.perform({ ...p, fluency: { Malayalam: false } });
  assert.deepEqual(
    a.calls.filter((c) => c.op === "fill").map((c) => c.value),
    ["No", "Yes"],
  );
  assert.equal(a.calls.filter((c) => c.op === "advance").length, 3);
  assert.equal(a.state.confirmed.length, 1);
});
test("related titles can proceed below 50% while essential requirements are retained", () => {
  const weak = { ...job, skills: ["React", "TypeScript", "CSS", "Git"] };
  assert.equal(assess(weak, p).reason, "Below 50% skill coverage");
  const review = (j) =>
    assess({ ...weak, ...j }, p, { relatedOnly: true }).reason;
  assert.equal(review({}), undefined);
  assert(review({ description: "Must know Angular" }));
  assert(review({ description: "2 years of experience in React" }));
  assert(review({ education: "B.Tech only" }));
  assert(!relevant("QA/QC Engineer - Construction"));
});
test("short search wait, selected reading time for jobs and receipts, rechecking the header", async () => {
  const times = [];
  const a = fake([card(1)], {
    paceMs: 8000,
    sleep: async (ms) => times.push(ms),
  });
  await a.perform();
  assert.deepEqual(times, [8000, 1500, 8000, 8000]);
  assert.equal(
    a.calls.filter((c) => c.view === "job" && !c.op && !c.started).length,
    2,
  );
  assert.equal(
    a.calls.filter((c) => c.view === "job" && !c.op && c.started).length,
    2,
  );
});
test("recover earlier eligibility declines once, excluding any prior Apply or verified receipt", async () => {
  const a = fake([]),
    s = a.state;
  delete s.reviewRulesUpdated;
  s.followUp = {};
  const ids = [];
  for (let n = 1; n <= 4; n++) {
    const { url, title, company } = card(n),
      id = jobID(url);
    ids.push(id);
    s.skipped[id] =
      n === 1 ? "Higher experience required" : "Opening not yet active";
    s.history.push(
      { at: 10, action: "Open job", url },
      {
        at: 15,
        action: "Check eligibility",
        id,
        title,
        company,
        posted: "1 day ago",
      },
    );
  }
  s.history.push({ action: "Apply", id: ids[1] });
  s.ledger[ids[2]] = "unconfirmed";
  const { reconcileReceipt } = require("../app/naukri/engine.mjs");
  const tab = {
    url:
      home +
      "/myapply/saveApply?applytype=single&strJobsarr=[" +
      ids[3] +
      "]&jobTitle=Frontend%20Developer",
  };
  assert(
    await reconcileReceipt(s, p, tab, async () => ({
      kind: "confirmed",
      proof: "Fixture receipt",
    })),
  );
  await a.perform();
  await a.perform();
  assert.deepEqual(
    a.calls.filter((c) => c.op === "apply").map((c) => c.id),
    [ids[0]],
  );
  assert.equal(s.confirmed.length, 2);
});
test("queue direct Apply first and never spend the selected reading time on external jobs", async () => {
  const delays = [];
  const a = fake(
    [
      { ...card(1, "1 hour ago"), external: true },
      { ...card(2), direct: true },
    ],
    {
      paceMs: 12000,
      sleep: async (ms) => delays.push(ms),
      observe: (_, cmd) =>
        cmd.id.endsWith("1")
          ? { kind: "skip", reason: "External application" }
          : null,
    },
  );
  await a.perform();
  assert.deepEqual(
    a.navs.filter((url) => jobID(url)),
    [card(2).url, card(1).url],
  );
  assert.equal(delays.filter((d) => d === 12000).length, 3);
  assert.equal(a.state.confirmed.length, 1);
  assert.equal(a.state.skipped[jobID(card(1).url)], "External application");
});
test("delayed screening drawer overrides a provisional Applied label", async () => {
  let shown = 0;
  const a = fake([card(1)], {
    start: () => form(),
    observe: (v) =>
      v && !shown++ ? { kind: "confirmed", proof: "Applied in job header" } : v,
  });
  await a.perform();
  assert.deepEqual(
    a.calls.filter((c) => c.op).map((c) => c.op),
    ["apply", "fill", "advance"],
  );
  assert.equal(a.state.confirmed[0].proof, "Application submitted");
});
test("verified answer followed by a separate final Submit, no unrelated submit", async () => {
  for (const applicationPanel of [true, false]) {
    const a = fake([card(1)], {
      start: () => form("Current CTC in LPA", "Save"),
      next: (v) =>
        v.label === "Save"
          ? {
              kind: "form",
              sig: "final",
              fields: [],
              applicationPanel,
              label: "Submit application",
            }
          : undefined,
    });
    await a.perform();
    assert.equal(
      a.calls.filter((c) => c.op === "advance").length,
      applicationPanel ? 2 : 1,
    );
    assert.equal(a.state.confirmed.length, applicationPanel ? 1 : 0);
  }
});
test("resume restores soft declines once and keeps direct links to company sites", async () => {
  const a = fake([]);
  const ids = [1, 2, 3].map((n) => jobID(card(n).url));
  for (const [i, id] of ids.entries()) {
    a.state.skipped[id] =
      i === 1 ? "External application" : "Below 50% skill coverage";
    a.state.history.push(
      { action: "Open job", url: card(i + 1).url },
      { action: "Skipped", id, title: job.title, company: job.company },
    );
  }
  a.state.ledger[ids[2]] = "unconfirmed";
  await a.perform();
  await a.perform();
  assert.deepEqual(
    a.calls.filter((c) => c.op === "apply").map((c) => c.id),
    [ids[0]],
  );
  assert.equal(a.state.followUp[ids[1]].url, card(2).url);
  assert.equal(a.state.ledger[ids[2]], "unconfirmed");
});
test("recover an unanswered first prompt once when project evidence becomes available", async () => {
  const project =
    "Share a GitHub, portfolio or demo link of something you built that calls an external API.";
  const a = fake([card(1)], { start: () => form(project, "Send") });
  await a.perform();
  assert.equal(a.state.confirmed.length, 0);
  const profile = {
    ...p,
    github: "https://github.com/example",
    apiProject: "https://github.com/example/demo",
  };
  assert.equal(
    answer({ kind: "text", question: project }, profile),
    profile.apiProject,
  );
  const { resumableQuestions } = require("../app/naukri/engine.mjs");
  assert.equal(resumableQuestions(a.state, profile).length, 1);
  const prior = structuredClone(a.state);
  prior.history.push({
    action: "Send verified answers",
    id: jobID(card(1).url),
  });
  assert.equal(resumableQuestions(prior, profile).length, 0);
  assert.equal(resumableQuestions(a.state, p).length, 0);
  await a.perform(profile);
  assert.equal(a.state.confirmed.length, 1);
  assert.equal(
    a.calls.filter((c) => c.op === "fill")[0].value,
    profile.apiProject,
  );
  assert.equal(resumableQuestions(a.state, profile).length, 0);
});
test("follow new results past page three and stop when a page repeats", async () => {
  let page = 0;
  const a = fake([], {
    search: () => ({
      kind: "results",
      sort: "Date",
      more: true,
      cards: [card(Math.min(++page, 4))],
    }),
  });
  await a.perform();
  assert.equal(a.state.confirmed.length, 4);
  assert.equal(page, 5);
});
test("use verified technical experience and exact compensation bands", () => {
  const profile = { ...p, skillYears: { React: 2 } };
  const years = (q) => answer({ kind: "number", question: q }, profile);
  assert.equal(
    years("How many years of experience do you have in React.js?"),
    "2",
  );
  assert.equal(
    years("How many years of experience do you have in PHP?"),
    undefined,
  );
  assert.equal(
    qa("Expected CTC", {
      kind: "select",
      options: ["3-4 LPA", "4-5 LPA", "6-9 LPA"],
    }),
    "4-5 LPA",
  );
  assert.equal(qa("Are you ready for relocation anywhere?"), "Yes");
  assert.equal(qa("Are you ready for WFH?"), "Yes");
});
test("recommendations filter unrelated, older and duplicate listings and only apply from a single detail page", async () => {
  const categories = ["Handpicked for you", "Applies", "You might like"];
  let active = categories[0];
  const groups = [
    [card(1), card(2, "8 days ago")],
    [card(1), { ...card(3), title: "Graphic Designer" }],
    [card(4, "Today")],
  ];
  const a = fake([card(1)], {
    recommendations: (cmd) => {
      if (cmd.op === "category") {
        active = cmd.category;
        return { kind: "sent" };
      }
      return {
        kind: "results",
        categories,
        active,
        cards: groups[categories.indexOf(active)],
      };
    },
  });
  await a.perform();
  assert.deepEqual(
    a.calls.filter((c) => c.op === "apply").map((c) => c.id),
    [4, 1].map((i) => jobID(card(i).url)),
  );
  assert(
    a.calls.every(
      (c) => c.view !== "recommendations" || !c.op || c.op === "category",
    ),
  );
  assert.equal(a.state.confirmed.length, 2);
});
test("short recruiter prompts have verified answers", () => {
  assert.equal(qa("How many years of work experience do you have?"), "2");
  assert.equal(
    qa("When can you join?", {
      kind: "select",
      options: ["Immediate", "30 days"],
    }),
    "Immediate",
  );
  assert.equal(qa("Notice period in weeks"), undefined);
  assert.equal(qa("Willing to relocate to London?"), undefined);
});
test("screening verifies entries and advances through distinct pages before counting", async () => {
  const a = fake([card(1)], {
    start: () => form("Expected CTC in LPA", "Next"),
    next: (v) =>
      v.label === "Next"
        ? form()
        : { kind: "confirmed", proof: "Applied successfully" },
  });
  await a.perform();
  assert.equal(a.state.confirmed.length, 1);
  assert.deepEqual(
    a.calls.filter((c) => c.op === "fill").map((c) => c.value),
    ["4.5", "3"],
  );
  assert.equal(a.calls.filter((c) => c.op === "advance").length, 2);
});
test("unknown required question, stale posting and duplicate are skipped, recent jobs first", async () => {
  const a = fake(
    [
      card(1, "5 days ago"),
      card(2, "1 hour ago"),
      card(1),
      card(3, "8 days ago"),
    ],
    {
      start: (id) =>
        id.endsWith("2") ? form("Years of PHP experience?") : undefined,
    },
  );
  await a.perform();
  assert.deepEqual(
    a.calls.filter((c) => c.op === "apply").map((c) => c.id),
    ["111111111002", "111111111001"],
  );
  assert.equal(a.state.confirmed.length, 1);
  assert.equal(a.state.ledger["111111111002"], "unconfirmed");
});
test("read-only retry once, repeated unchanged form and unknown dispatch are never re-clicked", async () => {
  let attempts = 0;
  const a = fake([card(1), card(2), card(3)], {
    navigate: (url) => {
      if (jobID(url)?.endsWith("1") && ++attempts === 1) throw Error("network");
    },
    start: (id) => {
      if (id.endsWith("1")) return form();
      if (id.endsWith("2")) throw Error("lost response");
    },
    next: (v) => v,
  });
  await a.perform();
  assert.equal(attempts, 2);
  assert.equal(a.calls.filter((c) => c.op === "advance").length, 1);
  assert.equal(a.calls.filter((c) => c.op === "apply").length, 3);
  assert.equal(a.state.confirmed.length, 1);
  assert(a.calls.length < 100);
});
test("challenge, changed profile, missing proof and previous application cannot be counted", async () => {
  for (const profile of [
    { kind: "blocked", reason: "CAPTCHA" },
    { kind: "profile", matched: false, resume: p.resume },
    { kind: "profile", matched: true, resume: "Other.pdf" },
  ]) {
    const a = fake([card(1)], { profile });
    await a.perform();
    assert.equal(a.state.status, "paused");
    assert.equal(a.navs.length, 1);
  }
  const a = fake([card(1), card(2)], { start: () => ({ kind: "confirmed" }) });
  a.state.ledger[jobID(card(2).url)] = "confirmed";
  await a.perform();
  assert.equal(a.state.confirmed.length, 0);
  assert.equal(a.calls.filter((c) => c.op === "apply").length, 1);
});
test("a persistent platform stop pauses remaining work", async () => {
  const a = fake([card(1), card(2)], {
    start: () => ({ kind: "blocked", reason: "Platform limit" }),
  });
  await a.perform();
  assert.equal(a.state.status, "paused");
  assert.equal(a.calls.filter((c) => c.op === "apply").length, 1);
});
test("stop before dispatch and preserve queue", async () => {
  const a = fake([card(1)], {
    onSave: (s, c) => {
      if (s.history.at(-1).action === "Apply") c.abort();
    },
  });
  await a.perform();
  assert.equal(a.state.status, "paused");
  assert.equal(a.state.queue.length, 1);
  assert(!a.calls.some((c) => c.op === "apply"));
});
test("synthetic queue stops exactly at configured goal and persists across resume", async () => {
  const a = fake(Array.from({ length: 23 }, (_, i) => card(i)));
  await a.perform();
  await a.perform();
  assert.equal(a.state.confirmed.length, 20);
  assert.equal(a.calls.filter((c) => c.op === "apply").length, 20);
  assert.equal(a.state.queue.length, 3);
});
test("Chrome binds the current window, checks document ID and pauses on user switch", async () => {
  const event = () => ({
    addListener(fn) {
      this.fn = fn;
    },
    removeListener() {
      this.fn = null;
    },
  });
  const activated = event(),
    created = event();
  let tab = { id: 1, windowId: 4, url: home },
    last;
  const api = {
    windows: { getCurrent: async () => ({ id: 4 }) },
    tabs: {
      query: async () => [tab],
      onActivated: activated,
      onCreated: created,
      create: async (opts) => (tab = { ...opts, id: 2 }),
    },
    scripting: {
      executeScript: async (opts) => {
        last = opts;
        return [{ frameId: 0, documentId: "doc", result: { kind: "profile" } }];
      },
    },
  };
  const b = await connect(api, new AbortController().signal);
  await b.navigate(home + "/mnjuser/profile");
  assert.equal(tab.openerTabId, 1);
  await b.execute({ view: "profile" });
  await b.execute({ view: "profile" });
  assert.deepEqual(last.target, { tabId: 2, documentIds: ["doc"] });
  activated.fn({ windowId: 4, tabId: 9 });
  await assert.rejects(b.execute({ view: "profile" }), Pause);
  b.close();
  assert(!activated.fn && !created.fn);
});
test("background mode stays pinned on user tab switch and stops on work-tab replacement", async () => {
  const event = () => ({
    addListener(fn) {
      this.fn = fn;
    },
    removeListener() {
      this.fn = null;
    },
  });
  const activated = event(),
    created = event();
  let current = { id: 1, windowId: 4, url: home },
    work,
    last;
  const api = {
    windows: { getCurrent: async () => ({ id: 4 }) },
    tabs: {
      query: async () => [current],
      onActivated: activated,
      onCreated: created,
      create: async (opts) => (work = { ...opts, id: 2 }),
      get: async (id) => {
        assert.equal(id, 2);
        return work;
      },
    },
    scripting: {
      executeScript: async (opts) => {
        last = opts;
        return [{ frameId: 0, documentId: "doc", result: { kind: "profile" } }];
      },
    },
  };
  const b = await connect(api, new AbortController().signal, {
    background: true,
  });
  await b.navigate(home + "/mnjuser/profile");
  current = { id: 3, windowId: 4, url: "https://example.com/" };
  activated.fn({ windowId: 4, tabId: 3 });
  created.fn({ openerTabId: 2, id: 3 });
  await b.execute({ view: "profile" });
  assert.equal(last.target.tabId, 2);
  work.url = home + "/different-job";
  await assert.rejects(b.navigate(home + "/mnjuser/profile"), Pause);
  await assert.rejects(b.execute({ view: "profile" }), Pause);
  b.close();
});
test("a verified application redirect changes document only for the dispatched job", async () => {
  const event = { addListener() {}, removeListener() {} };
  let tab = { id: 1, windowId: 4, url: home },
    target;
  const api = {
    windows: { getCurrent: async () => ({ id: 4 }) },
    tabs: {
      query: async () => [tab],
      onActivated: event,
      onCreated: event,
      create: async (opts) => (tab = { ...opts, id: 2 }),
    },
    scripting: {
      executeScript: async (opts) => {
        target = opts.target;
        return [
          { frameId: 0, documentId: tab.url, result: { kind: "loading" } },
        ];
      },
    },
  };
  const b = await connect(api, new AbortController().signal);
  const id = jobID(card(1).url),
    req = { view: "job", id, started: true };
  await b.navigate(card(1).url);
  await b.execute({ ...req, started: false });
  tab.url =
    home + "/myapply/saveApply?strJobsarr=[123456789012]&applytype=single";
  await assert.rejects(b.execute(req), Pause);
  tab.url =
    home + "/myapply/saveApply?strJobsarr=[" + id + "]&applytype=single";
  await assert.rejects(b.execute({ ...req, started: false }), Pause);
  await b.execute(req);
  assert.deepEqual(target, { tabId: 2, frameIds: [0] });
  b.close();
});
