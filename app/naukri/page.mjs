// Serialized by chrome.scripting into the isolated world of the top frame.
// No global page APIs, tokens, cookies, background endpoints or stored handles.
export function page(cmd) {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const all = (root, sel) => Array.from(root.querySelectorAll(sel));
  const shown = (e) =>
    !!e &&
    e.getClientRects().length > 0 &&
    !e.closest('[hidden],[inert],[aria-hidden="true"]') &&
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const visible = (root, sel) => all(root, sel).filter(shown);
  const first = (root, sel) => visible(root, sel)[0];
  const txt = (e) => clean(e?.innerText || e?.textContent);
  const get = (r, s) => txt(first(r, s));
  const name = (e) =>
    clean(e?.getAttribute("aria-label") || txt(e) || e?.value);
  const buttons = (r, re) =>
    visible(
      r,
      "button,[role=button],input[type=submit],input[type=button]",
    ).filter((e) => re.test(name(e)));
  const refuse = (reason) => ({ kind: "blocked", reason });
  const transient = (reason) => ({ kind: "transient", reason });
  const loading = { kind: "loading" };
  const url = new URL(location.href);
  if (url.origin !== "https://www.naukri.com" || window.top !== window)
    return refuse("Wrong site or frame");
  if (!document.body) return loading;
  const body = document.body.innerText;
  if (
    /captcha|verify (?:that )?you are (?:a )?human|access denied|unusual traffic|verify your identity|enter (?:the )?otp|security check|too many requests|daily (?:apply|application) limit|maximum number of (?:jobs|applications)|application limit (?:has been )?(?:reached|exceeded)|you (?:have|'ve) reached (?:the |your )?.*limit/i.test(
      body,
    ) ||
    first(
      document,
      'iframe[src*="captcha" i],input[type=password],input[autocomplete=one-time-code]',
    ) ||
    /\/(?:login|auth|captcha|registration)\b/i.test(url.pathname) ||
    buttons(document, /^(?:login to apply|login|log in|sign in)$/i).length
  )
    return refuse("Login, security check or platform limit");
  if (
    /oops! something went wrong|there was an error loading|please try again later|temporarily unavailable/i.test(
      body,
    )
  )
    return transient("Naukri page error");
  function scroll(e) {
    if (!shown(e) || e.matches(":disabled,[aria-disabled=true]")) return false;
    e.scrollIntoView({
      block: "center",
      inline: "nearest",
      behavior: "instant",
    });
    const b = e.getBoundingClientRect();
    const hit = document.elementFromPoint(
      b.left + b.width / 2,
      b.top + b.height / 2,
    );
    return e.isConnected && !!hit && e.contains(hit);
  }
  function click(e) {
    if (!scroll(e)) return transient("Control hidden, disabled or covered");
    if (
      e.closest("a[href]") ||
      (e.form &&
        new URL(e.formAction || e.form.action || location.href, location.href)
          .origin !== url.origin)
    )
      return refuse("External action");
    e.click();
    return { kind: "sent" };
  }
  const dialog = first(
    document,
    "[aria-modal=true],[role=dialog],dialog[open],.modal.show",
  );
  if (
    dialog &&
    /are you sure|please confirm|consent|agree (?:to|with)|terms (?:of|and)|declaration|authorize|confirm (?:your|application|submission)/i.test(
      txt(dialog),
    )
  )
    return refuse("Platform confirmation requires attention");
  if (
    dialog &&
    /(?:get|allow|enable|turn on) (?:job |desktop |push )?(?:notifications|alerts)/i.test(
      txt(dialog),
    )
  ) {
    const no = buttons(dialog, /^(not now|maybe later|close)$/i);
    if (no.length === 1)
      return cmd.op === "dismiss"
        ? click(no[0])
        : { kind: "popup", label: name(no[0]) };
  }
  if (cmd.op === "dismiss") return transient("Popup changed");
  if (cmd.view === "profile") {
    if (!/^\/mnjuser\/profile\/?$/.test(url.pathname)) return loading;
    const lines = body.split(/\n+/).map(clean);
    const resume = lines.find((l) => /\.(pdf|docx?|rtf)$/i.test(l));
    if (!resume) return loading;
    return {
      kind: "profile",
      resume,
      matched: lines.some((t) => t.toLowerCase() === cmd.name.toLowerCase()),
      experience:
        clean(body).match(
          /my total work experience is\s*:?\s*(\d+\s*(?:years?|yrs?)(?:\s+\d+\s*(?:months?|mos?))?)/i,
        )?.[1] || "not displayed",
    };
  }
  const ageRe =
    /\b(?:\d+\+?\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?|[mhd])\s+ago|just now|today|yesterday|(?:a )?few (?:minutes|hours) ago|(?:an?|one) (?:hour|minute|day) ago)\b/i;
  if (cmd.view === "recommendations") {
    if (!/^\/mnjuser\/recommendedjobs\/?$/.test(url.pathname)) return loading;
    const root = first(document, "main,[role=main]") || document.body;
    const label = (tab) =>
      clean(txt(tab) || name(tab)).replace(/\s*\(\s*\d+\s*\)\s*$/, "");
    const tabs = visible(root, '[role="tab"]').filter((t) =>
      /^(handpicked for you|applies|preferences|you might like)$/i.test(
        label(t),
      ),
    );
    if (cmd.op) {
      const target = tabs.filter((t) => label(t) === cmd.category);
      if (cmd.op !== "category" || target.length !== 1)
        return transient("Recommendation category changed");
      return click(target[0]);
    }
    const active = tabs.find((t) => t.getAttribute("aria-selected") === "true");
    const cards = [];
    for (const anchor of visible(
      root,
      'article a[href*="/job-listings-"],[role=article] a[href*="/job-listings-"],a[id^="jobTupleTitle-"]',
    )) {
      const article = anchor.closest("article,[role=article]");
      if (!article || !txt(anchor)) continue;
      const age = article.innerText
        .split("\n")
        .map(clean)
        .find((t) => t.length < 30 && ageRe.test(t));
      cards.push({ title: txt(anchor), url: anchor.href, age });
    }
    if (
      !cards.length &&
      !/no (?:recommended )?jobs (?:found|available)/i.test(body)
    )
      return loading;
    return {
      kind: "results",
      cards,
      categories: tabs.map(label),
      active: active ? label(active) : "",
    };
  }
  if (cmd.view === "search") {
    const root = document.querySelector(
      "#search-result-container,main,[role=main]",
    );
    if (!root || !/-jobs(?:-\d+)?\/?$/.test(url.pathname)) return loading;
    if (/no jobs found|no results found|couldn.t find any jobs/i.test(body))
      return { kind: "results", cards: [] };
    const sort = first(root, "#filter-sort");
    if (cmd.op === "sort")
      return sort && !/date/i.test(name(sort))
        ? click(sort)
        : transient("Sort changed");
    const options = visible(
      root,
      "#filter-sort-menu [role=option],#filter-sort-menu li",
    ).filter((e) => /^date$/i.test(txt(e)));
    if (cmd.op === "date")
      return options.length === 1
        ? click(options[0])
        : transient("Date option changed");
    if (options.length === 1) return { kind: "sortMenu" };
    const list = first(root, '[aria-label="Job search results"]') || root;
    const cards = [];
    for (const a of visible(list, 'a[href*="/job-listings-"]')) {
      const card = a.closest(
        "li,[role=listitem],article,.srp-jobtuple-wrapper,.cust-job-tuple,[data-job-id]",
      );
      if (!card || !txt(a) || cards.some((c) => c.url === a.href)) continue;
      const age =
        get(
          card,
          '.job-post-day,[class*="job-post-day"],[class*="postedDate"]',
        ) ||
        card.innerText
          .split("\n")
          .map(clean)
          .find((t) => ageRe.test(t) && t.length < 26);
      cards.push({
        title: clean(a.title || txt(a)),
        company: get(card, 'a.comp-name,a[href*="-jobs-careers-"]'),
        direct: !!buttons(card, /^(?:apply|apply on naukri|easy apply)$/i)
          .length,
        external: !!buttons(
          card,
          /^apply on (?:the )?company (?:site|website)$/i,
        ).length,
        age,
        url: a.href,
      });
    }
    if (!cards.length) return loading;
    const freshness = get(root, "#filter-freshness");
    if (freshness && !/7 days/i.test(freshness))
      return transient("Seven-day filter not applied");
    const years = first(root, '[aria-label="Experience"][aria-valuenow]');
    if (years && Number(years.getAttribute("aria-valuenow")) !== cmd.years)
      return transient("Experience filter changed");
    const more = visible(root, 'a[href*="-jobs-"]').some((a) =>
      /^next$/i.test(name(a)),
    );
    return {
      kind: "results",
      cards: cards.slice(0, 30),
      sort: sort ? name(sort) : "",
      more,
    };
  }

  if (url.pathname === "/myapply/saveApply") {
    if (
      !cmd.started ||
      cmd.op ||
      ["strJobsarr", "applytype", "jobTitle"].some(
        (k) => url.searchParams.getAll(k).length > 1,
      ) ||
      url.searchParams.get("strJobsarr") !== "[" + cmd.id + "]" ||
      url.searchParams.get("applytype") !== "single"
    )
      return refuse("Receipt belongs to another application");
    const proof = "You have successfully applied to";
    const canonical = (s) =>
      clean(s)
        .replace(/[\u2013\u2014]/g, "-")
        .toLowerCase();
    const message = canonical(body).split(proof.toLowerCase());
    if (message.length !== 2)
      return { kind: "loading", reason: "confirmation message" };
    const title = url.searchParams.get("jobTitle");
    const expected = canonical(cmd.receiptTitle || title);
    const subject = message[1].trimStart().replace(/^['"\u2018\u201c]\s*/, "");
    if (
      !expected ||
      (title && canonical(title) !== expected) ||
      !subject.startsWith(expected) ||
      !/^(?:$|\s*['"\u2019\u201d]|[.!](?:\s|$))/.test(
        subject.slice(expected.length),
      )
    )
      return { kind: "loading", reason: "unmatched receipt title" };
    return {
      kind: "confirmed",
      proof: proof + " " + (title || cmd.receiptTitle),
    };
  }
  if (
    !/^\/job-listings-/.test(url.pathname) ||
    url.pathname.match(/-(\d+)\/?$/)?.[1] !== cmd.id
  )
    return refuse("Job identity changed");
  const main = first(document, "main,[role=main]") || document.body;
  const heading =
    first(main, "h1") || first(main, '[role=heading][aria-level="1"]');
  // Naukri uses "jd-header" in the *title* class too. The title itself
  // cannot own its sibling Apply button. Prefer the semantic job header.
  let header = heading?.closest("header");
  const primary = first(main, "#apply-button,#company-site-button");
  if (heading && primary && !header?.contains(primary)) {
    for (
      let node = heading.parentElement;
      node && node !== main;
      node = node.parentElement
    ) {
      if (node.contains(primary) && /posted\s*:/i.test(node.innerText)) {
        header = node;
        break;
      }
    }
  }
  if (!header && heading)
    header = heading.parentElement?.closest(
      '[class*="styles_jhc"],[class*="jd-header"],[class*="jdHeader"]',
    );
  if (
    /job (?:is |has )?(?:expired|closed|no longer available)|no longer accepting|job you are looking for/i.test(
      body,
    )
  )
    return { kind: "skip", reason: "Unavailable job" };
  const application = first(
    document,
    '.chatbot_Drawer,.chatbot-drawer,[class*="chatbot_Drawer"],[class*="chatbot-container"],[class*="chatbot_Modal"],[class*="apply-dialog"],[data-application-form]',
  );
  const panel = application || dialog;
  const receipt =
    /^(?:you (?:have )?(?:successfully )?applied (?:successfully|to this job)|(?:you have )?successfully applied(?: to this job)?|applied successfully|application (?:has been )?(?:submitted|sent)(?: successfully)?|your application has been (?:submitted|sent)(?: successfully)?)[.!\s]*$/i;
  const note = visible(
    document,
    '[role=status],[role=alert],.toast,[class*="apply-message"],[class*="success"],[role=dialog] h2,[role=dialog] h3,.chatbot_Message,.botMsg',
  )
    .map(txt)
    .find((t) => receipt.test(t));
  const applied =
    header &&
    (buttons(header, /^applied$/i).length ||
      /^(?:applied|already applied)(?: on .+)?$/im.test(header.innerText) ||
      (!buttons(header, /^apply$/i).length &&
        visible(header, "span,div,p").some((e) =>
          /^(?:applied|already applied)$/i.test(txt(e)),
        )));
  function fieldsOf(box) {
    const groups = new Map();
    const fields = [];
    const lastText = (selector) =>
      visible(box, selector).map(txt).filter(Boolean).at(-1);
    const chatPrompt =
      lastText(
        '.botMsg,[class*="bot-message"],[class*="botMessage"],[id^="chatList__"] li:not([class*="user" i]):not([class*="reply" i])',
      ) || lastText('.chatbot_Message,[class*="chatbot_Msg"]');
    for (const e of all(
      box,
      "textarea,select,input:not([type=hidden],[type=submit],[type=button]),[contenteditable=true],[role=radio],[role=checkbox]",
    )) {
      if (e.closest(":disabled,[aria-disabled=true]")) continue;
      if (
        e.matches("[role=checkbox],[role=radio]") &&
        e.querySelector("input[type=checkbox],input[type=radio]")
      )
        continue;
      const label =
        Array.from(e.labels || []).find(shown) || e.closest("label");
      const kind = e.isContentEditable
        ? "editable"
        : e.tagName === "SELECT"
          ? "select"
          : e.matches("[role=radio],[role=checkbox]")
            ? e.getAttribute("role")
            : e.type;
      const choice = kind === "radio" || kind === "checkbox";
      const target = choice && shown(label) ? label : shown(e) ? e : null;
      if (!target) continue;
      const container =
        e.closest(
          'fieldset,[role=group],[role=radiogroup],.question,[class*="question-container"],[class*="QuestionContainer"],.form-group',
        ) || box;
      const labelled = (e.getAttribute("aria-labelledby") || "")
        .split(" ")
        .map((id) => txt(document.getElementById(id)))
        .join(" ");
      const prompt =
        (container === box && chatPrompt) ||
        get(
          container,
          'legend,.question-text,[class*="questionText"],[class*="question-title"],[data-question]',
        ) ||
        chatPrompt;
      const caption = clean(
        labelled.trim() || e.getAttribute("aria-label") || txt(label),
      );
      const generic =
        /^(?:(?:type|enter|write) (?:a |your )?)?(?:message|reply|answer)(?: here)?[. ]*$/i.test(
          caption,
        );
      const question = clean(
        (!choice && !generic && caption) || prompt || e.placeholder || "",
      );
      // Each checkbox can have its own name even in a single Yes/No group.
      const key = choice
        ? JSON.stringify([
            kind,
            question,
            kind === "radio" && !chatPrompt ? e.name : "",
          ])
        : null;
      let item = key && groups.get(key);
      if (!item) {
        item = {
          e,
          target,
          choices: [],
          info: {
            question,
            kind,
            required: !/\boptional\b/i.test(question) || !!e.required,
            options: [],
            value: "",
          },
        };
        fields.push(item);
        if (key) groups.set(key, item);
      }
      if (choice) {
        const option =
          txt(label) ||
          clean(e.getAttribute("aria-label")) ||
          clean(labelled) ||
          txt(e) ||
          (e.value && e.value !== "on" ? clean(e.value) : "");
        item.info.options.push(option);
        item.choices.push({ target, e, option });
        if (e.checked || e.matches("[aria-checked=true]"))
          item.info.value = item.info.value ? "[multiple]" : option;
      } else if (kind === "select") {
        item.info.options = Array.from(e.options)
          .filter((o) => !o.disabled && o.value)
          .map(txt);
        if (e.value) item.info.value = txt(e.selectedOptions[0]);
      } else if (
        ["text", "number", "textarea", "editable", "tel"].includes(kind)
      ) {
        item.info.value = e.isContentEditable ? txt(e) : e.value;
      } else item.info.kind = "unsupported";
    }
    return fields;
  }
  if (
    panel &&
    /consent|agree to|terms and conditions|declaration|verify (?:your|that)|confirm (?:your|application)|are you sure/i.test(
      txt(panel),
    )
  )
    return refuse("Manual confirmation");
  const entries = panel ? fieldsOf(panel) : [];
  if (cmd.started && !entries.length && (note || (applied && !panel)))
    return { kind: "confirmed", proof: note || "Applied in job header" };
  const reviewingForm = !!(
    cmd.reviewTitle &&
    application &&
    !cmd.op &&
    txt(heading) === cmd.reviewTitle
  );
  if (
    !cmd.started &&
    (note || applied) &&
    !reviewingForm &&
    !(cmd.inspect && entries.length)
  )
    return { kind: "skip", reason: "Already applied or previous receipt" };
  if (panel) {
    if (
      !cmd.started &&
      !reviewingForm &&
      !(cmd.inspect && !cmd.op && application)
    )
      return { kind: "skip", reason: "Unrelated dialog before Apply" };
    const advanceLabel =
      /^(?:save|save (?:and|&) (?:continue|next)|next|continue|submit|submit application|send|apply now)$/i;
    const controls = buttons(panel, advanceLabel);
    // Naukri chat renders a non-button wrapper with a generated ID and
    // a clickable child containing the visible Save label.
    if (!controls.length) {
      for (const container of visible(panel, '[id^="sendMsg__"]')) {
        if (!advanceLabel.test(txt(container)) || container.closest("a"))
          continue;
        const labels = visible(container, "span,div,p").filter(
          (el) => advanceLabel.test(txt(el)) && !el.closest("a"),
        );
        const leaves = labels.filter(
          (el) => !labels.some((child) => el !== child && el.contains(child)),
        );
        controls.push(...(leaves.length ? leaves : [container]));
      }
    }
    if (!controls.length && entries.length) {
      controls.push(
        ...visible(
          panel,
          '#sendMsg,.sendMsg,[class*="sendMsg"],[aria-label="Send" i]',
        ).filter(
          (e) =>
            !e.closest('a,[id^="sendMsg__"]') &&
            (!name(e) || advanceLabel.test(name(e))),
        ),
      );
    }
    const fields = entries.map((f) => f.info);
    const label = controls.length === 1 ? name(controls[0]) || "Send" : "";
    const canAdvance =
      !!label &&
      !controls[0].closest(
        "a,:disabled,[disabled],[aria-disabled=true],.disabled,[aria-busy=true]",
      ) &&
      getComputedStyle(controls[0]).pointerEvents !== "none";
    const error = get(
      panel,
      "[role=alert],.error-message,.validation-error,[aria-invalid=true]",
    );
    if (error) return { kind: "skip", reason: "Field validation failed" };
    if (
      !fields.length &&
      /thank you for your responses/i.test(txt(panel)) &&
      !/^submit(?: application)?$/i.test(label)
    )
      return { kind: "loading", reason: "waiting for submission receipt" };
    if (!fields.length && !/^submit(?: application)?$/i.test(label))
      return loading;
    const sig = JSON.stringify([
      fields,
      label,
      canAdvance,
      !!application,
      fields.length ? "" : txt(panel),
    ]);
    if (cmd.op === "fill" || cmd.op === "advance") {
      if (cmd.sig !== sig) return transient("Form changed before input");
      if (cmd.op === "advance")
        return canAdvance
          ? click(controls[0])
          : transient("Action unavailable");
      const item = entries[cmd.index];
      if (!item || item.info.kind === "unsupported")
        return refuse("Unsupported field");
      const { e, target, info, choices } = item;
      if (choices.length) {
        const matches = choices.filter((o) => o.option === cmd.value);
        return !info.value && matches.length === 1
          ? click(matches[0].target)
          : transient("Option changed");
      }
      if (!scroll(target) || e.readOnly)
        return transient("Field covered or read-only");
      if (info.kind === "select") {
        const o = Array.from(e.options).find(
          (o) => !o.disabled && txt(o) === cmd.value,
        );
        if (!o) return transient("Option missing");
        e.value = o.value;
      } else if (info.kind === "editable") {
        e.focus({ preventScroll: true });
        e.textContent = cmd.value;
      } else {
        const proto =
          e instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(e, cmd.value);
      }
      e.dispatchEvent(
        info.kind === "editable"
          ? new InputEvent("input", {
              bubbles: true,
              inputType: "insertText",
              data: cmd.value,
            })
          : new Event("input", { bubbles: true }),
      );
      e.dispatchEvent(new Event("change", { bubbles: true }));
      if (e.validity && !e.validity.valid)
        return { kind: "skip", reason: "Value rejected" };
      return { kind: "sent" };
    }
    return {
      kind: "form",
      fields,
      label,
      canAdvance,
      sig,
      applicationPanel: !!application,
    };
  }
  const pending = (reason) => ({ kind: "loading", reason });
  if (!heading || !header)
    return pending(!heading ? "job title" : "job header");
  const title = txt(heading);
  // Agency listings expose a non-navigating employer name followed by
  // a "Posted by ..." link to the agency. Keep the employer as identity.
  const careers = first(
    header,
    'a[href*="-jobs-careers-"],a[title$=" Careers"],a[href*="-overview-"]',
  );
  const employer =
    /^posted by\b/i.test(txt(careers)) &&
    visible(header, "a").find(
      (a) =>
        !!(
          a.compareDocumentPosition(careers) & Node.DOCUMENT_POSITION_FOLLOWING
        ) &&
        !a.getAttribute("href") &&
        txt(a) &&
        !a.matches("[role=button],#smjltButton") &&
        !/^posted by\b|^send me jobs|reviews?$|logo$/i.test(txt(a)) &&
        !heading.contains(a),
    );
  const company =
    txt(employer) ||
    txt(careers) ||
    get(header, '[class*="comp-name"],[class*="company-name"]');
  const actions = buttons(header, /^apply$/i);
  if (
    !actions.length &&
    buttons(header, /company site|external|register to apply/i).length
  )
    return { kind: "skip", reason: "External application" };
  if (actions.length !== 1)
    return pending(actions.length ? "multiple Apply buttons" : "Apply button");
  const detail = first(
    main,
    '[class*="job-desc-cnt"],.job-description,[class*="job-desc-content"],[itemprop=description],[class*="dang-inner-html"],[class*="jobDescription"]',
  );
  const content = main.innerText;
  const bodyPart = content
    .split(/(?:^|\n)\s*job description\s*(?:\n|$)/i)[1]
    ?.split(
      /\n\s*(?:role|industry type|key skills|about company)\s*(?:\n|:)/i,
    )[0];
  const skillGroup = first(main, '[class*="key-skill"],[class*="keySkill"]');
  const skillLinks = skillGroup
    ? visible(skillGroup, 'a,[class*="chip"]').map(txt).filter(Boolean)
    : [];
  // Some employers use plain text tags instead of clickable skill links.
  if (!skillLinks.length) {
    const tags = content
      .split(/\n\s*key skills\s*\n/i)[1]
      ?.split(
        /\n\s*(?:about company|company info|beware of|similar jobs|more jobs|share this job)/i,
      )[0];
    if (tags)
      skillLinks.push(
        ...tags
          .split(/\n|,/)
          .slice(0, 25)
          .map(clean)
          .filter(
            (t) =>
              t &&
              t.length <= 48 &&
              !/preferred keyskills|skills highlighted|^[^\w]+$/i.test(t),
          ),
      );
  }
  const education = content.match(
    /(?:^|\n)\s*education\s*\n([\s\S]{1,650}?)\n\s*(?:key skills|about company|company info)\b/i,
  )?.[1];
  const text = header.innerText.replace(/\s+/g, " ");
  const job = {
    title,
    company,
    experience: text.match(
      /\d+(?:\.\d+)?\s*(?:-|–|to)\s*\d+(?:\.\d+)?\s*(?:years?|yrs?)/i,
    )?.[0],
    location:
      get(
        header,
        '[class*="location"],[class*="loc-wrap"],[class*="locWdth"]',
      ) || visible(header, 'a[href*="jobs-in-"]').map(txt).join(", "),
    age: text
      .split(/posted\s*:/i)[1]
      ?.trim()
      .match(ageRe)?.[0],
    description: (detail?.innerText || bodyPart || "").trim().slice(0, 30000),
    education:
      clean(education) || get(main, '[class*="education"],[class*="edu-grp"]'),
    skills: [...new Set(skillLinks)],
  };
  const missing = [
    "description",
    "company",
    "age",
    "location",
    "experience",
  ].filter((k) => !job[k]);
  if (missing.length) return pending("missing " + missing.join(", "));
  if (cmd.op === "apply") {
    if (cmd.started || JSON.stringify(job) !== cmd.sig)
      return transient("Job changed before Apply");
    return click(actions[0]);
  }
  return { kind: "detail", job, sig: JSON.stringify(job) };
}
