export const home = "https://www.naukri.com";
export const roles = [
  "Full Stack Developer",
  "Software Developer",
  "Software Engineer",
  "Frontend Developer",
  "Backend Developer",
  "Web Developer",
  "React.js Developer",
  "Next.js Developer",
  "Node.js Developer",
  "Junior Python Developer",
  "AI Integration Developer",
  "AI Application Developer",
  "Prompt Engineer",
  "API Integration Developer",
  "Software Tester",
  "QA Engineer",
];
export function searchURL(role, years, page = 1) {
  const slug = role
    .toLowerCase()
    .replace(/\./g, "-dot-")
    .replace(/[^a-z0-9]+/g, "-");
  const url = new URL(
    "/" + slug + "-jobs" + (page > 1 ? "-" + page : ""),
    home,
  );
  url.search = new URLSearchParams({
    k: role,
    experience: String(years),
    jobAge: "7",
  });
  return url.href;
}
export function jobID(url) {
  try {
    const u = new URL(url);
    if (u.origin === home && !u.username && !u.password)
      return u.pathname.match(
        /^\/job-listings-[a-z0-9%._~-]+-(\d{9,16})\/?$/i,
      )?.[1];
  } catch {}
}
export function receiptID(url, title) {
  try {
    const u = new URL(url);
    const q = u.searchParams;
    const canonical = (s) =>
      s
        .trim()
        .replace(/\s+/g, " ")
        .replace(/[\u2013\u2014]/g, "-")
        .toLowerCase();
    if (
      u.origin !== home ||
      u.username ||
      u.password ||
      u.pathname !== "/myapply/saveApply" ||
      ["strJobsarr", "applytype", "jobTitle"].some(
        (k) => q.getAll(k).length > 1,
      ) ||
      q.get("applytype") !== "single" ||
      (title &&
        q.has("jobTitle") &&
        canonical(q.get("jobTitle")) !== canonical(title))
    )
      return;
    return q.get("strJobsarr")?.match(/^\[(\d{9,16})\]$/)?.[1];
  } catch {}
}
export function ageHours(text) {
  const t = String(text).toLowerCase().trim();
  if (/^(today|just now|few minutes ago|a few minutes ago)$/.test(t)) return 0;
  if (t === "yesterday") return 24;
  if (/^(?:a )?few hours ago$/.test(t)) return 3;
  if (/^(?:an?|one) (?:hour|minute|day) ago$/.test(t))
    return t.includes("hour") ? 1 : t.includes("day") ? 24 : 1 / 60;
  const m = t.match(/^(\d+)\s*(minutes?|mins?|hours?|hrs?|days?|[mhd])\s+ago$/);
  return m ? Number(m[1]) * { d: 24, h: 1, m: 1 / 60 }[m[2][0]] : Infinity;
}
export function validateProfile(p) {
  if (
    !p?.name?.trim() ||
    !p.resume?.trim() ||
    !p.skills?.length ||
    !Array.isArray(p.skills) ||
    !p.skills.every((s) => typeof s === "string" && s.trim()) ||
    ![p.years, p.current, p.expected, p.noticeDays].every(
      (v) => Number.isFinite(v) && v >= 0,
    )
  )
    throw Error("Missing or invalid local candidate facts");
  return p;
}
export const norm = (s) =>
  String(s)
    .toLowerCase()
    .replace(/\b(react|next|node|vue|angular)[. ]?js\b/g, "$1")
    .replace(/\b(?:restful|rest)\s*apis?\b/g, "rest api")
    .replace(/\b(html|css)\d\b/g, "$1")
    .replace(/\btailwind\s*css\b/g, "tailwind")
    .replace(/\b(ci) ?[/-] ?cd\b/g, "cicd")
    .replace(/\s+/g, " ")
    .trim();
export function sameListing(card, job) {
  const company = (s) => norm(s).replace(/^posted by\s+/, "");
  const title = (s) =>
    norm(s).replace(/\b(full|front|back)[ -]+(stack|end)\b/g, "$1$2");
  return (
    title(card.title) === title(job.title) &&
    (!card.company || company(card.company) === company(job.company))
  );
}
const tech = [
  "React Native",
  "React",
  "Next.js",
  "Node.js",
  "Angular",
  "Vue",
  "JavaScript",
  "TypeScript",
  "HTML",
  "CSS",
  "Tailwind CSS",
  "Bootstrap",
  "Redux",
  "MobX",
  "Web development",
  "Python",
  "Java",
  "Django",
  "Flask",
  "FastAPI",
  "Spring",
  "Spring Boot",
  "C#",
  ".NET",
  "C++",
  "PHP",
  "Laravel",
  "Ruby",
  "Golang",
  "Rust",
  "SQL",
  "MongoDB",
  "MySQL",
  "PostgreSQL",
  "Redis",
  "GraphQL",
  "REST API",
  "API integration",
  "AWS",
  "DevOps",
  "Docker",
  "Kubernetes",
  "CI/CD",
  "Azure",
  "GCP",
  "Jenkins",
  "Terraform",
  "GitHub",
  "Git",
  "Selenium",
  "Cypress",
  "Playwright",
  "Postman",
  "manual testing",
  "automation testing",
  "software testing",
  "LLM",
  "prompt engineering",
  "AI integration",
  "machine learning",
  "LangChain",
  "RAG",
  "TensorFlow",
  "Android",
  "Flutter",
  "Swift",
  "Kotlin",
  "WordPress",
  "Shopify",
  "Figma",
  "Sass",
  "Webpack",
  "jQuery",
  "SSR",
  "SSG",
  "responsive design",
  "software development",
  "database management",
  "Vercel",
  "Gunicorn",
];
const patterns = tech.map((s) => [
  s,
  new RegExp(
    "(^|[^a-z0-9+#])" + norm(s).replace(/[.+]/g, "\\$&") + "(?![a-z0-9+#])",
  ),
]);
export function terms(t) {
  const txt = norm(t);
  return patterns
    .filter(([s, re]) =>
      re.test(s === "React" ? txt.replaceAll("react native", "") : txt),
    )
    .map(([s]) => s);
}
export const india =
  /\b(india|bengaluru|bangalore|gurgaon|gurugram|jaipur|delhi|ncr|noida|hyderabad|pune|mumbai|chennai|ahmedabad|kolkata|indore|surat|ajmer|chandigarh|kochi|coimbatore|lucknow|vadodara|mohali|rajkot|bhopal|nagpur|faridabad|ghaziabad|patna|thane|trivandrum|kerala|odisha|punjab|rajasthan|gujarat|maharashtra|karnataka|goa|tamil nadu|uttar pradesh|west bengal|andhra pradesh|telangana|madhya pradesh|haryana|mysuru|nashik|dehradun|udaipur|bhubaneswar|visakhapatnam|madurai|vijayawada|mangalore|gandhinagar)\b/i;
export const abroad =
  /\b(usa|u\.s\.|dubai|uae|uk|london|canada|singapore|germany|australia|abroad|overseas|europe|foreign|outside india|united states|united kingdom|japan|saudi|bangladesh|pakistan|nepal)\b/i;
export function relevant(title) {
  const t = norm(title);
  if (
    /\b(senior|sr|lead|principal|architect|manager|director|intern(?:ship)?|trainer|sales|walk[ -]?in|freshers? only)\b/.test(
      t,
    )
  )
    return false;
  if (
    /\b(?:qa\s*[/&-]\s*qc|quality control|construction|mechanical|electrical|civil|production engineer|automotive|manufacturing|network engineer|tac support|embedded|interior|pharma|electronics|hardware|civil works|food safety|plant engineer|medical devices)\b/i.test(
      t,
    )
  )
    return false;
  if (
    /^(?:junior |jr\.? |associate )?(?:sde|sdet|web programmer|application developer|software programmer|software tester|test automation engineer|qa analyst|automation tester|python programmer|frontend engineer|full stack engineer|ui developer|backend engineer|web application developer|mern developer|js developer|software quality analyst|application software engineer)(?:$| [|(-])/.test(
      t,
    )
  )
    return true;
  return (
    /\b(?:website (?:developer|programmer)|trainee\s*[-–]?\s*software engineering|ai automation (?:executive|developer)|software quality assurance|software testing|web development|qa automation|test analyst|ui engineer|web application programmer)\b/.test(
      t,
    ) ||
    /^(?:(?:junior|associate) )?developer$/.test(t) ||
    /(?:^|\s)(?:\.net|dotnet)(?: core)? (developer|engineer)\b/.test(t) ||
    /\b(software|front[ -]?end|back[ -]?end|full[ -]?stack|web|ui|react|next|node|javascript|python|ai|llm|prompt|api|qa|quality assurance|test)\b.*\b(dev(eloper)?s?|engineers?|sde|testers?|programmers?|development)\b|\b(sde|sdet|mern stack developer|developer [-–] (react|python|javascript|web))\b/.test(
      t,
    )
  );
}
export function languageRequirement(description, p) {
  for (const [language, fluent] of Object.entries(p.fluency || {})) {
    if (fluent !== false || !/^[a-z]+$/i.test(language)) continue;
    const name = new RegExp("\\b" + language + "\\b", "i");
    for (const line of description.split(/\n|[.;]\s+/)) {
      if (
        name.test(line) &&
        /\bfluen(?:t|cy|tly)\b/i.test(line) &&
        /\b(mandatory|must|required|essential|compulsory|only)\b/i.test(line) &&
        !/\b(not required|not mandatory|or|preferred|optional)\b/i.test(line)
      )
        return "Requires fluency in " + language;
    }
  }
}

export function assess(job, p, { relatedOnly = false } = {}) {
  const supported = new Set(p.skills.map(norm));
  const parts = [...new Set((job.skills || []).map(norm).filter(Boolean))];
  const cues = [
    ...new Set([
      ...terms(job.title).map(norm),
      ...(parts.length ? parts : terms(job.description).map(norm)),
    ]),
  ];
  const hit = cues.filter((s) => supported.has(s));
  const score = cues.length ? Math.floor((hit.length * 100) / cues.length) : 0;
  const reject = (reason) => ({ score, hit, reason });
  if (!relevant(job.title)) return reject("Unrelated or senior title");
  if (ageHours(job.age) > 168) return reject("Missing or stale posting date");
  if (!job.company || !job.description || !job.location || !job.title)
    return reject("Incomplete job details");
  if (
    (!india.test(job.location) &&
      !/\b(jabalpur|tiruchirappalli|raipur|kanpur|agra|meerut|vapi|rajahmundry|vishakhapatnam|mysore|mangaluru|pondicherry|puducherry|gwalior|jodhpur|kota|navi mumbai|trichy|thiruvananthapuram|vadodara|thiruvananthapuram|sahibzada ajit singh nagar|ernakulam|guntur|shillong|guwahati|vijayawada|jamshedpur)\b/i.test(
        job.location,
      ) &&
      !/^remote$/i.test(job.location.trim())) ||
    abroad.test(job.location)
  )
    return reject("India eligibility unclear");
  const exp = job.experience?.match(
    /(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)\s*(?:yrs?|years?)/i,
  );
  if (!exp || +exp[1] > p.years || +exp[2] < p.years)
    return reject("Experience range");
  const desc = job.description;
  const language = languageRequirement(desc, p);
  if (language) return reject(language);
  const future =
    /\b(?:requirements? (?:is |are )?not yet active|once requirements? (?:are |is )?active)\b/i.test(
      desc,
    );
  // A recruiter can explicitly accept Naukri submissions for future openings.
  // A visible Apply button alone is insufficient evidence of that invitation.
  const invited =
    /(?:^|[.!?\n])\s*(?:please|kindly)\s+apply (?:for (?:this|the) (?:job|role) )?(?:in|on|through|via) (?:www\.)?naukri(?:\.com)?(?:[.!?\n]|$)/i.test(
      desc,
    );
  if (
    /\b(?:do not apply|not (?:currently )?accepting applications|position (?:is |has been )?(?:closed|filled))\b/i.test(
      desc,
    ) ||
    (future && !invited)
  )
    return reject("Opening not yet active");
  if (
    /\b(freshers? only|only freshers?|unpaid|registration fee|security deposit|training fee|service bond|current(?:ly)? (?:based|residing)|local candidates? only|work permit|visa required)\b/i.test(
      desc,
    )
  )
    return reject("Special conditions require review");
  if (terms(job.title).some((s) => !supported.has(norm(s))))
    return reject("Unsupported title skill");
  const welcomesRange =
    /\b(?:freshers?|recent graduates?)\b/i.test(desc) &&
    new RegExp(
      "\\bup to\\s+" + Number(exp[2]) + "\\s+(?:years?|yrs?)\\b",
      "i",
    ).test(desc);
  for (const line of desc.split(/\n|[.;]\s+/)) {
    // Separate upper bounds from minimum requirements. Some listings render
    // "0–3" as "03" in the body. Require both the header and prose to agree.
    let overLimit = false;
    const lowerBounds = line.replace(
      /\b(?:up\s*to|at most|max(?:imum)?(?: of)?|no more than|not more than)\s*:?\s*(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\b/gi,
      (_, cap) => {
        if (Number(cap) < p.years) overLimit = true;
        return "";
      },
    );
    if (overLimit && !/\b(preferred|optional)\b/i.test(line))
      return reject("Experience range");
    if (
      welcomesRange &&
      +exp[1] === 0 &&
      new RegExp(
        "^\\s*candidates with 0" +
          Number(exp[2]) +
          " years? of experience\\s*\\.?$",
        "i",
      ).test(line)
    )
      continue;
    const duration = lowerBounds.match(
      /(\d+(?:\.\d+)?)\+?\s*(?:years?|yrs?)\b/i,
    );
    if (
      duration &&
      !/\b(preferred|optional|nice to have|a plus)\b/i.test(line)
    ) {
      const range = line.match(/(\d+)\s*(?:-|to|–)\s*\d+\s*(?:years?|yrs?)/i);
      if (+(range || duration)[1] > p.years)
        return reject("Higher experience required");
      const skillDuration =
        /(?:years?|yrs?)\s+(?:of\s+)?(?:hands[- ]on\s+)?(?:experience\s+)?(?:working\s+)?(?:in|with|using|on|of)\s+/i.test(
          line,
        ) ||
        /\b(?:minimum|at least|must have|required)\b.*\d+\+?\s*(?:years?|yrs?)\b/i.test(
          line,
        ) ||
        terms(line.split(/\d/)[0]).length > 0;
      if (
        +(range || duration)[1] > 0 &&
        terms(line).length &&
        (!relatedOnly || skillDuration) &&
        !terms(line).every((skill) =>
          Object.entries(p.skillYears || {}).some(
            ([name, years]) =>
              norm(name) === norm(skill) &&
              Number.isFinite(years) &&
              years <= p.years &&
              years >= +(range || duration)[1],
          ),
        )
      )
        return reject("Skill duration unverified");
    }
    if (
      /\b(must|required|mandatory|essential|only|minimum|compulsory|non-negotiable)\b/i.test(
        line,
      )
    ) {
      if (terms(line).some((s) => !supported.has(norm(s))))
        return reject("Unverified mandatory skill");
      if (
        (/\b(?:certifi\w+|relocat\w+ abroad|shift|passport|license|clearance|residen\w+|postgraduate|masters?|phd|m\.?c\.?a|b\.?tech|b\.e)\b/i.test(
          line,
        ) ||
          /\bBE\b/.test(
            line.replace(/\b(?:MUST|SHOULD|TO|CAN|WILL) BE\b/g, ""),
          )) &&
        !/\bb\.?c\.?a\b/i.test(line)
      )
        return reject("Mandatory qualification unverified");
      if (
        /^(?:candidate[s]? |you )?must be (?:willing|ready|open) to relocate(?: to [a-z ]+)?$/i.test(
          line.trim(),
        ) &&
        !abroad.test(line) &&
        (india.test(line) || /relocate$/i.test(line.trim()))
      )
        continue;
      if (
        !terms(line).length &&
        !/\b(?:immediate|bca|any graduate|relocation|remote|work from office|hybrid)\b|\d+\s*(?:years?|yrs?)/i.test(
          line,
        ) &&
        !(
          relatedOnly &&
          /^(?:(?:required|essential|mandatory|minimum) (?:skills?|qualifications?|requirements?|experience)|skills? required|must have(?: skills?)?)\s*:?$/i.test(
            line.trim(),
          )
        )
      )
        return reject("Unverified requirement");
    }
  }
  if (
    job.education &&
    !/any graduate|graduation not required|\bb\.?\s?c\.?\s?a\b|any degree/i.test(
      job.education,
    )
  )
    return reject("Degree eligibility unclear");
  if (!relatedOnly && (!hit.length || score < 50))
    return reject("Below 50% skill coverage");
  if (
    relatedOnly &&
    !hit.length &&
    !terms(desc).some((skill) => supported.has(norm(skill))) &&
    (terms(desc).length || parts.length)
  )
    return reject("No resume-supported skill overlap");
  return { score, hit, ...(future ? { future: true } : {}) };
}
