// How a CMO, CDMO or other supplier is compared and what is still missing
// before it can be relied on (ISO 13485 clauses 4.1.5 and 7.4).

export const VENDOR_KINDS = {
  CDMO: "CDMO (design and manufacturing)",
  CMO: "CMO (manufacturing)",
  COMPONENT: "Component or material supplier",
  TEST_LAB: "Test lab or sterilizer",
  OTHER: "Other service",
} as const;
export type VendorKind = keyof typeof VENDOR_KINDS;

/** Weights add up to 100. */
export const CRITERIA = [
  { key: "quality", label: "Quality system", weight: 20, low: "No certified system", high: "ISO 13485 certificate covering your device and process" },
  { key: "regulatory", label: "Regulatory history", weight: 15, low: "Open warning letter or serious findings", high: "FDA registered, clean inspections" },
  { key: "experience", label: "Relevant experience", weight: 15, low: "New to this kind of device", high: "Ships similar devices today" },
  { key: "design", label: "Design and engineering", weight: 10, low: "Build to print only", high: "Strong design controls and engineering team" },
  { key: "change", label: "Change notification and agreement", weight: 15, low: "Won't commit to notifying changes", high: "Accepts notification, audit and record terms" },
  { key: "ownership", label: "IP and record ownership", weight: 10, low: "Vendor keeps files, tooling or IP", high: "You own them and can take them with you" },
  { key: "capacity", label: "Capacity and lead time", weight: 10, low: "Can't meet your schedule", high: "Capacity reserved, can scale" },
  { key: "cost", label: "Cost", weight: 5, low: "Far above budget", high: "Competitive and transparent" },
] as const;

/** Where a candidate is in the search, in order. */
export const STAGES = [
  "Identified",
  "Contacted",
  "NDA signed",
  "Questionnaire sent",
  "Questionnaire received",
  "Quote received",
  "Audit",
  "Selected",
  "Not proceeding",
];

export const CONTACT_METHODS = ["Email", "Call", "Meeting", "Site visit", "Other"];

export type Question = {
  key: string;
  label: string;
  kind: "text" | "long" | "date" | "choice" | "email";
  options?: string[];
  /** Asked about the search itself, not about the company. */
  tracking?: boolean;
};

export const QUESTIONS: Question[] = [
  { key: "stage", label: "Stage", kind: "choice", options: STAGES, tracking: true },
  { key: "contactName", label: "Contact person", kind: "text", tracking: true },
  { key: "email", label: "Email", kind: "email", tracking: true },
  { key: "phone", label: "Phone", kind: "text", tracking: true },
  { key: "followUp", label: "Follow up on", kind: "date", tracking: true },
  { key: "nextStep", label: "Next step", kind: "text", tracking: true },
  { key: "website", label: "Website or location", kind: "text" },
  { key: "isoNumber", label: "ISO 13485 certificate number", kind: "text" },
  { key: "isoExpiry", label: "Certificate expires", kind: "date" },
  { key: "isoScope", label: "Certificate scope", kind: "long" },
  { key: "fdaNumber", label: "FDA registration (FEI) number", kind: "text" },
  { key: "inspections", label: "Inspection history (483s, warning letters)", kind: "long" },
  { key: "changeNotice", label: "Will notify you before changing materials, processes or sub-suppliers", kind: "choice", options: ["Yes", "No", "Not asked"] },
  { key: "ownership", label: "Who owns design files, tooling and IP", kind: "long" },
  { key: "sterilization", label: "Sterilization capability", kind: "choice", options: ["In house", "Subcontracted", "None", "Not needed"] },
  { key: "software", label: "Software capability", kind: "choice", options: ["In house", "Subcontracted", "None", "Not needed"] },
  { key: "subSuppliers", label: "Critical sub-suppliers", kind: "long" },
  { key: "agreementSigned", label: "Quality agreement signed by both companies on", kind: "date" },
  { key: "notes", label: "Notes, risks and open questions", kind: "long" },
];

export type Evaluation = {
  kind: VendorKind;
  scores: Record<string, number>;
  answers: Record<string, string>;
};

export const emptyEvaluation = (kind: VendorKind = "CMO"): Evaluation => ({ kind, scores: {}, answers: {} });

/** Out of 100. A criterion nobody has scored counts as nothing, and is reported. */
export function scoreOf(scores: Record<string, number>) {
  const scored = CRITERIA.filter((c) => scores[c.key]);
  const total = Math.round(scored.reduce((sum, c) => sum + (c.weight * scores[c.key]) / 5, 0));
  return { total, scored: scored.length, of: CRITERIA.length };
}

/** The things a candidate either has or hasn't, shown at a glance. */
export function checksOf(answers: Record<string, string>, audits: number, today: string) {
  return [
    { label: "ISO 13485", ok: !!answers.isoNumber && !!answers.isoExpiry && answers.isoExpiry >= today },
    { label: "FDA registered", ok: !!answers.fdaNumber },
    { label: "Change notice", ok: answers.changeNotice === "Yes" },
    { label: "Audited", ok: audits > 0 },
    { label: "Quality agreement", ok: !!answers.agreementSigned },
  ];
}

export const stageOf = (answers: Record<string, string>) => answers.stage || STAGES[0];

const DAY = 86_400_000;

/** What still stands between this vendor and being relied on. Dates are YYYY-MM-DD. */
export function openItems(input: { evaluation: Evaluation; audits: { date: string; gaps: boolean }[]; today: string }): string[] {
  const { answers, scores } = input.evaluation;
  const items: string[] = [];
  const { scored, of } = scoreOf(scores);
  if (scored < of) items.push(`${of - scored} of ${of} criteria not scored`);
  if (!answers.isoNumber) items.push("No ISO 13485 certificate on file");
  else if (!answers.isoExpiry) items.push("Certificate expiry date missing");
  else {
    const days = (Date.parse(answers.isoExpiry) - Date.parse(input.today)) / DAY;
    if (days < 0) items.push("ISO 13485 certificate has expired");
    else if (days <= 90) items.push("ISO 13485 certificate expires within 90 days");
  }
  if (answers.changeNotice !== "Yes") items.push("No commitment to notify changes");
  const last = [...input.audits].sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!last) items.push("No supplier audit recorded");
  else if (last.gaps) items.push("Gaps from the last audit need corrective action");
  if (!answers.agreementSigned) items.push("Quality agreement not signed");
  return items;
}
