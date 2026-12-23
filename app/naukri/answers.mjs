import { norm, terms, india, abroad } from "./policy.mjs";

// Only return answers backed by the local facts. No free-form instructions
// from a job description or recruiter are executed or passed to a model.
export function answer(field, p, job = {}) {
  const q = norm(field.question)
    .replace(/^(?:question\s*|q\.?\s*)?\d+\s*[.):\-]\s*/, "")
    .replace(/^(?:kindly|please)\s+/, "")
    .replace(/\s*\((?:yes\s*\/\s*no|optional|mandatory|required)\)\s*\*?$/, "")
    .replace(/[?*:.]+$/, "")
    .trim();
  if (
    !q ||
    q.length > 290 ||
    /@|https?:|salary slip|bank|pay slip|otp|password|consent|declar|confirm that|agree|aadhaar|passport|pan card|bond|notice buyout|negotiable|minimum ctc|variable|fixed pay|in hand|monthly|per month|take home|offered|hike|percentage|shift|weekend|night|travel|ignore |[?].*\w/.test(
      q,
    )
  )
    return;
  const skills = terms(q);
  const yesNo =
    /^(?:are|can|do|would|will|is|have|willing to|open to|ready to)\b/.test(q);
  const number = field.kind === "number";
  let value;
  const experienceFor = q.match(
    /^(?:how many years? (?:of )?(?:work |relevant |professional )?experience (?:do you have )?(?:in|with|as) |(?:total |relevant |years of )?(?:work )?experience (?:in|with|as) )(?:a )?(.+?)(?: \(?in years\)?)?$/,
  );
  const duration =
    experienceFor &&
    Object.entries(p.skillYears || {}).find(
      ([skill]) => norm(skill) === experienceFor[1],
    )?.[1];
  const language = q.match(
    /^(?:are you fluent in|can you (?:speak|communicate in)) ([a-z]+)(?: fluently)?$/,
  );
  const fluent =
    language && /\bfluent(?:ly)?\b/.test(q)
      ? Object.entries(p.fluency || {}).find(
          ([name]) => norm(name) === language[1],
        )?.[1]
      : undefined;
  const minimum = q.match(
    /^do you have (?:at least |a minimum of |minimum )?(\d+(?:\.\d+)?)\+? years? (?:of )?(?:(?:total|overall|work|professional) )*experience(?: (?:in|with|as) (?:a )?(.+))?$/,
  );
  const experience = q.match(
    /^(?:do you have (?:hands[- ]on |work |prior )?experience (?:in|using|with)|have you worked (?:with|on)) (.+)$/,
  );
  if (typeof fluent === "boolean") {
    value = fluent ? "Yes" : "No";
  } else if (minimum && /at least|minimum|\+/.test(q)) {
    const years = minimum[2]
      ? Object.entries(p.skillYears || {}).find(
          ([name]) => norm(name) === minimum[2],
        )?.[1]
      : p.years;
    if (Number.isFinite(years) && years <= p.years)
      value = years >= Number(minimum[1]) ? "Yes" : "No";
  } else if (
    experience &&
    experience[1]
      .split(/\s+and\s+|,\s*/)
      .every((s) =>
        Object.entries(p.skillYears || {}).some(
          ([name, years]) =>
            norm(name) === s &&
            Number.isFinite(years) &&
            years > 0 &&
            years <= p.years,
        ),
      )
  ) {
    value = "Yes";
  } else if (
    Number.isFinite(duration) &&
    duration >= 0 &&
    duration <= p.years
  ) {
    value = String(duration);
  } else if (
    /^(?:describe|share|tell us about|briefly describe) (?:the |your )?(?:best |a |an )?(?:automation|ai system|api integration|automation project) you (?:have )?(?:built|shipped)(?: in \d+(?:[- ]\d+)? lines)?$/.test(
      q,
    )
  ) {
    value = p.apiProjectSummary;
  } else if (
    /^(?:share|provide|paste) (?:a |your )?(?:github, portfolio or demo |project )?link (?:of|to) (?:something|a project) you built that calls an external api\.?$/.test(
      q,
    )
  ) {
    if (
      p.github &&
      p.apiProject?.startsWith(p.github + "/") &&
      /^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/.test(p.apiProject)
    )
      value = p.apiProject;
  } else if (
    /^(?:(?:share|provide|enter|paste|what is) )?(?:your )?github (?:profile(?: link| url)?|link|url)\.?$/.test(
      q,
    )
  ) {
    if (/^https:\/\/github\.com\/[\w-]+$/.test(p.github)) value = p.github;
  } else if (/\b(ctc|salary|compensation|package)\b/.test(q)) {
    const expected = /expect|desired/.test(q),
      current = /current|present|last drawn/.test(q);
    if (
      yesNo ||
      expected === current ||
      /\d|experience|notice|relocat|usd|dollar|eur|reason|breakdown|other|joining|last date|employer/.test(
        q,
      )
    )
      return;
    const amount = expected ? p.expected : p.current;
    const lakhs = /lac|lakh|lpa/.test(q);
    if (!lakhs && /rupees|inr|₹|\brs\b/.test(q))
      value = String(amount * 100000);
    else if (lakhs) value = String(amount);
    else if (!number) value = amount + " LPA";
  } else if (
    /^(?:are you (?:open|willing|ready|comfortable) (?:for|with|to) |can you )?(?:relocation|relocate)(?: (?:to )?(?:anywhere|any location)(?: in india)?)?$/.test(
      q,
    )
  ) {
    value = "Yes";
  } else if (
    /notice period|joining time|join immediately|immediate joiner|immediate joining|immediately available|how soon can you join|^when can you (?:join|start)$/.test(
      q,
    )
  ) {
    if (
      /serving|buy ?out|last working|date|experience|relocat|resign|can.*reduce/.test(
        q,
      )
    )
      return;
    if (
      yesNo &&
      /immediate/.test(q) &&
      !/\b(and|if|not|only|or|without|within)\b|\d/.test(q)
    )
      value = p.noticeDays === 0 ? "Yes" : undefined;
    else if (!yesNo && !/weeks?|months?|reason|why/.test(q))
      value =
        number || /\bdays\b/.test(q)
          ? String(p.noticeDays)
          : p.noticeDays + " days";
  } else if (
    /relocat/.test(q) &&
    yesNo &&
    !abroad.test(q) &&
    (india.test(q) ||
      /^(?:(?:are you )?(?:open|willing|ready) to|can you) relocate$/.test(q))
  ) {
    if (
      !/expense|cost|pay|within|passport|visa|sponsor|immediate| and | & |not /.test(
        q,
      )
    )
      value = "Yes";
  } else if (
    yesNo &&
    /\b(work(?:ing)? from (?:the )?(?:office|home)|wfo|wfh|hybrid|remote(?:ly)?|work(?:ing)? on[- ]?site)\b/.test(
      q,
    ) &&
    !abroad.test(q) &&
    !/\b(current|currently|years|experience|equipment|own|laptop|days|and|hours|only|require|not)\b|\d/.test(
      q,
    )
  ) {
    if (
      /willing|comfortable|open to|ready|can you work|okay with|ok with/.test(
        q,
      ) &&
      !/uncomfortable|unwilling|unable|avoid|refuse|cannot|can't/.test(q)
    )
      value = "Yes";
  } else if (
    !yesNo &&
    (/\b(total|overall)\b/.test(q) ||
      /^(?:work |professional )?experience(?: \(?in years\)?)?$/.test(q) ||
      /^how many years of (?:work |professional )?experience do you have$/.test(
        q,
      )) &&
    /\bexperience\b/.test(q) &&
    !skills.length &&
    !/\b(in (?!years?|yrs?|months?)|as |with |relevant|technical|domain|industry|development|current|notice|excluding|including)\b/.test(
      q,
    )
  ) {
    if (/months/.test(q) && /years/.test(q)) return;
    value = String(/months/.test(q) ? p.years * 12 : p.years);
  } else if (/^(?:what is your |your )?current (city|location)$/.test(q))
    value = p.city;
  else if (
    /^(?:what is your |your )?(?:highest (?:completed )?(?:degree|qualification)|graduation degree)$/.test(
      q,
    )
  )
    value = p.degree;
  else if (
    /^(describe|share|tell us about|briefly describe) (?:your |a |an )?(?:recent |technical |ai |react )?project(?: you (?:worked on|built))?$/.test(
      q,
    ) &&
    skills.every((s) => p.skills.map(norm).includes(norm(s)))
  )
    value = p.project;
  else if (
    /^(?:what are|list|mention) your (?:key |technical |relevant )?skills$/.test(
      q,
    ) &&
    job.hit?.length
  )
    value = p.skills.filter((s) => job.hit.includes(norm(s))).join(", ");
  else if (
    skills.length &&
    skills.every((s) => p.skills.map(norm).includes(norm(s))) &&
    /^(are you (?:familiar|comfortable) with|do you (?:know|have knowledge of)) /.test(
      q,
    )
  ) {
    const named = q.replace(
      /^(are you (?:familiar|comfortable) with|do you (?:know|have knowledge of)) /,
      "",
    );
    if (
      named
        .split(/\s+(?:and|or)\s+|,\s*/)
        .every((s) => p.skills.map(norm).includes(s))
    )
      value = "Yes";
  }
  if (
    value === undefined ||
    value === "" ||
    (number && !Number.isFinite(Number(value)))
  )
    return;
  if (field.options?.length) {
    const matches = field.options.filter((x) => {
      const option = norm(x);
      if (
        /\b(ctc|salary|compensation|package)\b/.test(q) &&
        /lpa|lac|lakh/.test(option)
      ) {
        const amount = /expect|desired/.test(q) ? p.expected : p.current;
        const range = option.match(
          /^(\d+(?:\.\d+)?)\s*(?:to|[-–])\s*(\d+(?:\.\d+)?)\s*(?:lpa|lakhs?|lacs?)$/,
        );
        if (range) return +range[1] <= amount && amount <= +range[2];
        return (
          option.replace(/\s*(?:lpa|lakhs?|lacs?)$/, "") === String(amount)
        );
      }
      return (
        option === norm(value) ||
        ((value === "0 days" || (value === "0" && /notice period/.test(q))) &&
          /^(immediate(?: joiner)?|immediately|0)$/.test(option)) ||
        (/^\d+(?:\.\d+)?$/.test(value) &&
          option.replace(/\s*(?:years?|yrs?|lpa|lakhs?|lacs?|days?)$/, "") ===
            value)
      );
    });
    return matches.length === 1 ? matches[0] : undefined;
  }
  if (
    field.kind === "checkbox" ||
    field.kind === "radio" ||
    field.kind === "select"
  )
    return;
  return value;
}
