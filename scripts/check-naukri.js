// Offline browser harness. There is no network, extension API or candidate data.
// Use the production page function, with a fixture URL and an in-page DOM.
const { writeFileSync, mkdirSync } = require("node:fs");
const { resolve } = require("node:path");
const { page } = require("../app/naukri/page.mjs");
const out = resolve(__dirname, "../node_modules/.cache");
mkdirSync(out, { recursive: true });

async function exercise(page) {
  const box = document.getElementById("fixture");
  const passed = [];
  function check(ok, test) {
    if (!ok) throw Error(test);
    passed.push(test);
  }
  const origin = "https://www.naukri.com";
  const id = "123456789012";
  const jobUrl = origin + "/job-listings-frontend-developer-" + id;
  let url = origin + "/mnjuser/profile";
  const read = (cmd) => page({ href: url }, cmd);
  const job = (cmd = {}) => read({ view: "job", id, ...cmd });
  const form = (cmd = {}) => job({ started: true, ...cmd });
  const search = (cmd = {}) => read({ view: "search", years: 2, ...cmd });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    box.innerHTML = "<h1>Test Only</h1><p>Example.pdf</p>";
    check(
      read({ view: "profile", name: "Test Only" }).matched,
      "Profile and résumé filename",
    );
    url = origin + "/mnjuser/recommendedjobs";
    box.innerHTML =
      '<main><button>Apply</button><div role="tablist"><button role="tab" aria-selected="true">Handpicked for you (1)</button><button role="tab">You might like (2)</button></div><article><a id="jobTupleTitle-1" href="' +
      jobUrl +
      '">Frontend Engineer</a><p>2-5 Yrs</p><p>6 Days Ago</p></article></main>';
    let bulk = 0;
    box.querySelector("button").onclick = () => bulk++;
    const rec = { view: "recommendations" };
    const recommendations = read(rec);
    check(
      recommendations.active === "Handpicked for you" &&
        recommendations.cards[0].age === "6 Days Ago" &&
        recommendations.cards[0].url === jobUrl,
      "Read recommended job dates and links",
    );
    check(
      read({ ...rec, op: "category", category: "Apply" }).kind ===
        "transient" && !bulk,
      "Never use recommendation bulk Apply",
    );
    check(
      read({ ...rec, op: "category", category: "You might like" }).kind ===
        "sent" && !bulk,
      "Select only a named recommendation category",
    );
    url =
      origin +
      "/software-developer-jobs?k=Software+Developer&jobAge=7&experience=2";
    box.innerHTML =
      '<main id="search-result-container"><button id="filter-sort">Recommended</button><button id="filter-freshness">Last 7 days</button><ul id="filter-sort-menu" hidden><li>Date</li></ul><ul aria-label="Job search results"></ul></main>';
    const sort = box.querySelector("#filter-sort");
    const menu = box.querySelector("#filter-sort-menu");
    sort.onclick = () => (menu.hidden = false);
    menu.firstChild.onclick = () => {
      menu.hidden = true;
      sort.textContent = "Date";
    };
    check(search().kind === "loading", "Empty dynamic list waits");
    setTimeout(() => {
      box.querySelector("ul:last-child").innerHTML =
        '<li><h2><a href="' +
        jobUrl +
        '">Frontend Developer</a></h2><a class="comp-name">Example</a><span class="job-post-day">1 day ago</span></li>';
    }, 20);
    await wait(60);
    check(search().cards?.[0]?.url === jobUrl, "Read delayed listing");
    check(
      search({ op: "sort" }).kind === "sent" && search().kind === "sortMenu",
      "Open sort dropdown",
    );
    check(
      search({ op: "date" }).kind === "sent" && search().sort === "Date",
      "Verify selected date order",
    );
    url = jobUrl;
    box.innerHTML =
      '<section class="chatbot_Drawer"><span class="botMsg">Notice period in days?</span><div role="textbox" aria-label="Type a message" contenteditable="true"> </div><button id="sendMsg"></button></section>';
    const chat = form();
    check(
      chat.applicationPanel &&
        chat.fields[0].question === "Notice period in days?" &&
        chat.label === "Send",
      "Identify current chatbot question",
    );
    check(
      form({ op: "fill", sig: chat.sig, index: 0, value: "0" }).kind ===
        "sent" && form().fields[0].value === "0",
      "Verify editable answer",
    );
    box.innerHTML =
      '<section class="chatbot_Drawer"><ul id="chatList__testMessages"><li class="botMsg">Share your GitHub profile</li></ul><div id="userInput__testInputBox"><div contenteditable="true"></div></div><div id="sendMsg__testInputBox"><div><span>Save</span></div></div></section>';
    const saveButton = box.querySelector('[id^="sendMsg__"] div');
    let saves = 0;
    saveButton.onclick = () => {
      saves++;
      box.querySelector('[id^="userInput__"]').remove();
      box.querySelector("li").textContent = "Thank you for your responses.";
    };
    const link = "https://github.com/example";
    const initial = form();
    check(
      initial.label === "Save" && initial.fields[0].kind === "editable",
      "Detect Naukri's generated Save control",
    );
    check(
      form({ op: "fill", index: 0, sig: initial.sig, value: link }).kind ===
        "sent" && form().fields[0].value === link,
      "Read back the typed project URL",
    );
    check(
      form({ op: "advance", sig: form().sig }).kind === "sent" && saves === 1,
      "Click nested Save exactly once",
    );
    check(
      form().kind === "loading",
      "A chat acknowledgement alone is not a receipt",
    );
    box.innerHTML =
      '<section class="chatbot_Drawer"><ul id="chatList__msgs"><li class="botMsg">Kindly answer all the recruiter questions.</li><li>Are you fluent in Malayalam?</li></ul><div id="userInput__current"><label><input hidden type="checkbox" name="yes">Yes</label><input id="negative" hidden type="checkbox" name="no"><label for="negative">No</label></div><div id="sendMsg__save" aria-disabled="true"><span>Save</span></div></section>';
    const question = form(),
      save = box.querySelector('[id^="sendMsg__"]');
    check(
      question.fields?.length === 1 &&
        question.fields[0].question === "Are you fluent in Malayalam?" &&
        question.fields[0].options.join(",") === "Yes,No",
      "Group distinct checkbox names under the latest question",
    );
    check(
      job({ inspect: true }).kind === "form" && job().kind === "skip",
      "Inspect an open chatbot without dispatch",
    );
    check(
      form({ op: "fill", sig: question.sig, index: 0, value: "No" }).kind ===
        "sent" &&
        form().fields[0].value === "No" &&
        !box.querySelector("input").checked,
      "Select and verify just the negative answer",
    );
    check(
      !form().canAdvance &&
        form({ op: "advance", sig: form().sig }).kind === "transient",
      "Reject disabled Save",
    );
    save.removeAttribute("aria-disabled");
    let submitted = 0;
    save.onclick = () => {
      submitted++;
      box.querySelector('[id^="userInput__"]').replaceChildren();
    };
    check(
      form().canAdvance &&
        form({ op: "advance", sig: form().sig }).kind === "sent" &&
        submitted === 1 &&
        form().kind === "loading",
      "Wait across a cleared chat prompt after Save",
    );
    box
      .querySelector("ul")
      .insertAdjacentHTML(
        "beforeend",
        '<li class="botMsg">Can you work from home?</li>',
      );
    box.querySelector('[id^="userInput__"]').innerHTML =
      '<div role="checkbox" aria-label="Yes" aria-checked="false">Yes</div><div role="checkbox" aria-checked="false" aria-labelledby="noLabel"><span id="noLabel">No</span></div>';
    const ariaYes = box.querySelector("[role=checkbox]");
    ariaYes.onclick = () => ariaYes.setAttribute("aria-checked", "true");
    check(
      form().fields[0].question === "Can you work from home?" &&
        form({ op: "fill", sig: form().sig, index: 0, value: "Yes" }).kind ===
          "sent" &&
        form().fields[0].value === "Yes",
      "Follow the next prompt and verify an ARIA checkbox",
    );
    box.innerHTML =
      "<section data-application-form><button>Submit application</button></section>";
    check(
      form().applicationPanel &&
        form().fields.length === 0 &&
        form().label === "Submit application",
      "Detect final application step",
    );
    for (const zoom of [0.8, 1, 1.25, 1.5]) {
      box.style.zoom = zoom;
      box.innerHTML =
        '<main><header><h1>Frontend Developer</h1><a href="' +
        origin +
        '/example-jobs-careers-123">Example</a><p>0 - 2 years</p><a href="' +
        origin +
        '/jobs-in-pune">Pune</a><p>Posted: 1 day ago</p><button>Save</button><div style="height:125vh"></div><button id="apply">Apply</button></header><section class="job-description">Build web pages with React</section><div class="key-skill"><a>React.js</a></div><aside><button>Apply</button></aside></main>';
      let applied = 0;
      const apply = box.querySelector("#apply");
      box.querySelector("h1").className = "styles_jd-header-title__example";
      const companyLink = box.querySelector("header a");
      companyLink.insertAdjacentHTML(
        "afterend",
        '<a id="smjltButton" role="button">Send me jobs like this</a>',
      );
      if (zoom === 1.25) {
        companyLink.textContent = "Posted by Example Recruiter";
        companyLink.insertAdjacentHTML("beforebegin", "<a>Example</a>");
      }
      apply.id = "apply-button";
      apply.onclick = () => {
        applied++;
      };
      const observed = job();
      check(
        observed.job?.company === "Example",
        "Separate employer, recruiter and job alert at " + zoom,
      );
      check(
        observed.job?.age === "1 day ago" &&
          observed.job?.location === "Pune" &&
          observed.job.skills.includes("React.js"),
        "Read job details at " + zoom,
      );
      check(
        job({ op: "apply", sig: "stale" }).kind === "transient" && !applied,
        "Refuse stale observation at " + zoom,
      );
      check(
        job({ op: "apply", sig: observed.sig }).kind === "sent" &&
          applied === 1,
        "Scroll and click only header Apply at " + zoom,
      );
      check(
        form().kind !== "confirmed",
        "No receipt for click alone at " + zoom,
      );
      apply.textContent = "Applied";
      check(
        job().kind === "skip" && form().kind === "confirmed",
        "Prior versus new Applied at " + zoom,
      );
    }
    box.style.zoom = 1;
    box.querySelector("#apply-button").textContent = "Apply on company site";
    check(job().kind === "skip", "Block external application");
    box.querySelector("#apply-button").textContent = "Apply";
    const posted = box.querySelector("header p:last-of-type");
    posted.textContent = "Posted: Few hours ago";
    check(
      job().job?.age === "Few hours ago",
      "Read the live Few hours ago label",
    );
    posted.textContent = "Posted: 1 week ago";
    check(
      job().job?.age === "1 week ago",
      "Recognize Naukri's rounded 7-day posting label",
    );
    box.insertAdjacentHTML(
      "beforeend",
      '<div role="dialog"><label for="ctc">Expected CTC in LPA</label><input id="ctc" type="number" step=".5"><fieldset><legend>Notice period</legend><select><option value="">Choose</option><option>Immediate</option></select></fieldset><fieldset><legend>Are you willing to relocate to Jaipur?</legend><label><input type="radio" name="move">Yes</label><label><input type="radio" name="move">No</label></fieldset><fieldset><legend>Can you work from home?</legend><label><input type="checkbox">Yes</label></fieldset><button>Save</button></div>',
    );
    const modal = box.querySelector("[role=dialog]");
    let count = 0;
    modal.addEventListener("change", () => count++);
    const values = ["4.5", "Immediate", "Yes", "Yes"];
    for (let index = 0; index < values.length; index++) {
      const before = form();
      check(
        before.fields?.length === 4 && !!before.fields[index].question,
        "Identify field " + index,
      );
      check(
        form({ op: "fill", sig: before.sig, index, value: values[index] })
          .kind === "sent" && form().fields[index].value === values[index],
        "Verify field " + index,
      );
    }
    check(count === 4, "Input and change events");
    const previous = form();
    modal.querySelector("button").textContent = "Submit";
    check(
      form({ op: "advance", sig: previous.sig }).kind === "transient",
      "Recheck dynamic submit",
    );
    modal.querySelector("button").onclick = () => {
      modal.remove();
      box.insertAdjacentHTML(
        "beforeend",
        '<p role="status">Application submitted successfully</p>',
      );
    };
    check(
      form({ op: "advance", sig: form().sig }).kind === "sent" &&
        form().kind === "confirmed",
      "Verify new receipt after submission",
    );
    check(
      job({ id: "999999999999" }).kind === "blocked",
      "Stop on wrong job ID",
    );
    url =
      origin +
      "/myapply/saveApply?strJobsarr=[" +
      id +
      "]&applytype=single&jobTitle=Frontend%20Developer";
    box.textContent = "Apply Confirmation";
    check(form().kind === "loading", "A redirect alone is insufficient");
    box.textContent = "You have successfully applied to 'Frontend Developer'";
    check(
      job().kind === "blocked",
      "Ignore an unrelated previous confirmation",
    );
    check(
      form({ id: "999999999999" }).kind === "blocked",
      "Reject another job's receipt",
    );
    check(
      form().kind === "confirmed",
      "Match single-application confirmation to ID and title",
    );
    box.textContent =
      "You have successfully applied to 'Another role'. Suggested jobs include Frontend Developer";
    check(
      form({ receiptTitle: "Frontend Developer" }).kind === "loading",
      "Ignore a title in recommendations below the receipt",
    );
    box.innerHTML =
      "<div>You have successfully applied to</div><div>'</div><div>Frontend Developer</div><div>'</div>";
    check(
      form({ receiptTitle: "Frontend Developer" }).kind === "confirmed",
      "Match a split receipt heading",
    );
    check(
      form({ receiptTitle: "Backend Developer" }).kind === "loading",
      "Ignore a different reviewed title",
    );
    url = jobUrl;
    box.innerHTML =
      '<div role="dialog">Enable notifications<button>Not now</button></div>';
    box.querySelector("button").onclick = () => box.replaceChildren();
    check(
      job().kind === "popup" &&
        job({ op: "dismiss" }).kind === "sent" &&
        !box.children.length,
      "Dismiss notification popup",
    );
    box.innerHTML =
      '<div role="dialog">Are you sure?<button>Submit</button></div>';
    check(form().kind === "blocked", "Leave platform confirmation untouched");
    box.textContent = "Verify you are human";
    check(job().kind === "blocked", "Stop on security check");
    box.textContent = "Oops! Something went wrong";
    check(job().kind === "transient", "Recognize recoverable page failure");
    box.textContent = "";
    document.title = "PASS — Jiwa browser tests";
    document.getElementById("report").textContent =
      passed.length +
      " checks passed. Offline fixtures only.\n" +
      passed.join("\n");
  } catch (error) {
    document.title = "FAIL — Jiwa browser tests";
    document.getElementById("report").textContent =
      "Failed after " +
      passed.length +
      " checks: " +
      error.message +
      "\n" +
      error.stack;
  }
  window.scrollTo(0, 0);
}
const testFile = resolve(out, "jiwa-naukri-test.html");
writeFileSync(
  testFile,
  [
    '<!doctype html><html><head><meta charset="UTF-8">',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'\">",
    '<title>Jiwa browser tests</title></head><body><h2>Jiwa · Naukri browser tests</h2><pre id="report"></pre><div id="fixture"></div><script>',
    "(" +
      exercise.toString() +
      ")(function fixture(location,cmd){return (" +
      page.toString() +
      ")(cmd);});",
    "</script></body></html>",
  ].join("\n"),
);
console.log(
  "Offline browser checks ready. Open in the existing Chrome window:",
  testFile,
);
