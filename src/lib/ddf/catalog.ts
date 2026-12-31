// The Design Development File map (ISO 13485:2016 clause 7.3), following
// Batista MedTech Consulting's "Design & Development File" roadmap (April 2026).
// "Report & Protocol" lines are two controlled documents here: the protocol is
// approved before testing starts, and the report cannot be submitted until it is.

export type Trait = "hardware" | "electrical" | "software" | "patientContact";

export const TRAIT_LABELS: Record<Trait, string> = {
  hardware: "Hardware / mechanical",
  electrical: "Electrical / powered",
  software: "Software / firmware",
  patientContact: "Patient contact / sterile",
};

export type DocKind = "sop" | "plan" | "record" | "protocol" | "report";

export type Element = {
  clause: string;
  title: string;
  requirement: string;
};

export const ELEMENTS: Element[] = [
  {
    clause: "7.3.1",
    title: "Design and Development Procedures",
    requirement:
      "Documented procedures for design and development that define scope and applicability (hardware, software, SaMD, accessories) and integration with risk management.",
  },
  {
    clause: "7.3.2",
    title: "Design and Development Planning",
    requirement:
      "Stages and phases, roles and responsibilities, required reviews, verification and validation strategies, and team interfaces. Reviewed and updated as the project progresses.",
  },
  {
    clause: "7.3.3",
    title: "Design Inputs",
    requirement:
      "Intended use and user needs; functional, performance, safety and regulatory requirements; risk control requirements (ISO 14971); usability and UI inputs.",
  },
  {
    clause: "7.3.4",
    title: "Design Outputs",
    requirement:
      "Outputs meet input requirements, inform manufacturing and service, include acceptance criteria and enable verification and validation.",
  },
  {
    clause: "7.3.5",
    title: "Design Review",
    requirement:
      "Systematic, cross-functional reviews with documented results, issues, required actions and follow-up.",
  },
  {
    clause: "7.3.6",
    title: "Design Verification",
    requirement: "Demonstrates that design outputs meet design inputs.",
  },
  {
    clause: "7.3.7",
    title: "Design Validation",
    requirement: "Demonstrates that the final device meets user needs and intended use.",
  },
  {
    clause: "7.3.8",
    title: "Design Transfer",
    requirement: "Demonstrates the design is correctly translated into production.",
  },
  {
    clause: "7.3.9",
    title: "Design Changes",
    requirement:
      "Impact of each change on risk, V&V and regulatory status is assessed and approved before implementation, and traceability is updated.",
  },
];

export type CatalogEntry = {
  key: string;
  clause: string;
  title: string;
  /** Short code used in document numbers. */
  abbr: string;
  kind: DocKind;
  /** Company-wide procedures are not tied to a product. */
  scope: "company" | "product";
  /** Whether the record goes to the regulator, as stated in the roadmap. */
  fda: string;
  eu: string;
  /** Applies when the product has at least one of these traits. Omit = always. */
  requires?: Trait[];
  /** For reports: the protocol that must be approved first. */
  protocolKey?: string;
};

type Extra = Partial<Pick<CatalogEntry, "scope" | "requires">>;

function doc(
  clause: string,
  key: string,
  abbr: string,
  title: string,
  kind: DocKind,
  fda: string,
  eu: string,
  extra: Extra = {}
): CatalogEntry {
  return { clause, key, abbr, title, kind, fda, eu, scope: "product", ...extra };
}

/** A "Report & Protocol" line from the roadmap. */
function pair(
  clause: string,
  key: string,
  abbr: string,
  name: string,
  fda: string,
  eu: string,
  extra: Extra = {}
): CatalogEntry[] {
  return [
    doc(clause, `${key}-protocol`, `${abbr}-P`, `${name} Protocol`, "protocol", fda, eu, extra),
    {
      ...doc(clause, `${key}-report`, `${abbr}-R`, `${name} Report`, "report", fda, eu, extra),
      protocolKey: `${key}-protocol`,
    },
  ];
}

const SW: Extra = { requires: ["software"] };
const HW: Extra = { requires: ["hardware"] };
const PATIENT: Extra = { requires: ["patientContact"] };
const COMPANY: Extra = { scope: "company" };

const SUMMARY = "Summary only, in the HFE Summary Report";
const WITH_USABILITY = "Yes, part of the usability file";
const CONFORMITY = "Reviewed in conformity assessment";
const IF_SIGNIFICANT = "Yes, if the change is significant";
const IF_AUTHORIZATION = "Only if the change needs authorization";

export const CATALOG: CatalogEntry[] = [
  doc("7.3.1", "sop-design", "SOP-DD", "Design and Development SOP", "sop", "No", CONFORMITY, COMPANY),
  doc("7.3.1", "sop-risk", "SOP-RM", "Risk Management SOP", "sop", "No", CONFORMITY, COMPANY),
  doc("7.3.1", "sop-usability", "SOP-UE", "Usability Engineering SOP", "sop", "No", CONFORMITY, COMPANY),
  doc("7.3.1", "sop-software", "SOP-SW", "Software Engineering SOP", "sop", "No", CONFORMITY, COMPANY),

  doc("7.3.2", "ddp", "DDP", "Design and Development Plan", "plan", "No", "No"),
  doc("7.3.2", "risk-plan", "RMP", "Risk Management Plan", "plan", "No", "Yes"),
  doc("7.3.2", "usability-plan", "UEP", "Usability Engineering Plan", "plan", "No", "Yes"),

  doc("7.3.3", "adverse-events", "AE", "Adverse Events / Known Hazards Search", "record", SUMMARY, WITH_USABILITY),
  doc("7.3.3", "prelim-hazards", "PHA", "Preliminary Risk and Hazards Analysis", "record", "No", "Yes"),
  doc("7.3.3", "prd", "PRD", "Product Requirements / User Needs", "record", "No", "Yes"),
  doc("7.3.3", "use-spec", "USE", "Use Specification", "record", SUMMARY, WITH_USABILITY),
  doc("7.3.3", "task-analysis", "TA", "Task Analysis", "record", "Yes", WITH_USABILITY),
  doc("7.3.3", "system-reqs", "SYRS", "System Requirements Specification", "record", "Yes", "Yes"),
  doc("7.3.3", "software-reqs", "SRS", "Software Requirements Specification", "record", "Yes", "Yes", SW),
  doc("7.3.3", "cyber-plan", "CSMP", "Cybersecurity Management Plan", "plan", "Yes", "Yes", SW),
  doc("7.3.3", "threat-model", "TM", "Threat Model", "record", "Yes", "Yes", SW),
  doc("7.3.3", "cyber-risk", "CSRA", "Cybersecurity Risk Assessment", "record", "Yes", "Yes", SW),
  doc("7.3.3", "regulatory", "REG", "Regulatory Assessment / Classification", "record", "No", "No"),

  doc("7.3.4", "drawings", "DWG", "Engineering Drawings", "record", "Yes", "Yes", HW),
  doc("7.3.4", "sw-architecture", "SAD", "Software Architecture (with security views)", "record", "Yes", "Yes", SW),
  doc("7.3.4", "sw-design", "SDS", "Software Design Specification", "record", "Yes", "Yes", SW),
  doc("7.3.4", "bom", "BOM", "Bills of Materials (BOM / SBOM)", "record", "Yes", "Yes"),
  doc("7.3.4", "sw-release", "SRD", "Software Release Description", "record", "No", "No", SW),
  doc("7.3.4", "hazard-analysis", "FMEA", "Risk and Hazards Analysis (FMEAs)", "record", "Yes", "Yes"),
  doc("7.3.4", "labeling", "IFU", "Labeling and Instructions for Use", "record", "Yes", "Yes"),

  doc("7.3.5", "design-review", "DR", "Design Review Report", "record", "No", "No"),

  doc("7.3.6", "sw-maintenance", "SMP", "Software Maintenance Plan", "plan", "IEC 62304 compliance accepted instead", "Yes", SW),
  ...pair("7.3.6", "sw-test", "SWT", "Software Test (Sub-system, System, Integration)", "Yes, depends on Documentation Level", "Yes", SW),
  doc("7.3.6", "code-reviews", "CR", "Code Reviews", "record", "No", "Yes", SW),
  doc("7.3.6", "unit-test", "UT", "Unit Test Report", "report", "No", "Yes", SW),
  ...pair("7.3.6", "functional", "FPT", "Functional and Performance Test", "Yes", "Yes"),
  ...pair("7.3.6", "durability", "DUR", "Durability Test", "Yes", "Yes", HW),
  ...pair("7.3.6", "environmental", "ENV", "Environmental / Stress Test", "Yes", "Yes", HW),
  ...pair("7.3.6", "drop", "DVT", "Drop, Vibration and Tumble Test", "Yes", "Yes", HW),
  ...pair("7.3.6", "formative", "FUT", "Formative Usability Test", SUMMARY, "Yes"),
  ...pair("7.3.6", "biocompat", "BIO", "Biocompatibility Test", "Yes", "Yes", PATIENT),
  ...pair("7.3.6", "sterility", "STE", "Sterility Test", "Yes", "Yes", PATIENT),
  ...pair("7.3.6", "cleaning", "CLN", "Cleaning Validation", "Yes", "Yes", PATIENT),
  ...pair("7.3.6", "emc", "EMC", "Electrical Safety / EMC Test", "Yes", "Yes", { requires: ["electrical"] }),

  ...pair("7.3.7", "clinical", "CLV", "Clinical Validation", "Yes", "Yes"),
  ...pair("7.3.7", "preclinical", "PCM", "Preclinical Model Testing", "Yes", "Yes"),
  doc("7.3.7", "risk-report", "RMR", "Risk Management Report", "report", "No", "No"),
  ...pair("7.3.7", "summative", "HFS", "Human Factors / Summative Usability", "Yes", "Yes"),
  doc("7.3.7", "usability-report", "UER", "Usability Engineering Report", "report", "Yes", "Yes"),
  ...pair("7.3.7", "pentest", "PEN", "Penetration Test", "Yes", "Yes", SW),

  doc("7.3.8", "mfg-readiness", "MRR", "Manufacturing Readiness Review", "record", "No", "No"),
  doc("7.3.8", "dmr", "DMR", "Device Master Record", "record", "No", "No"),
  doc("7.3.8", "process-val-plan", "PVP", "Process Validation Plan", "plan", "Yes, if PMA", "Yes"),
  {
    ...doc("7.3.8", "process-val-report", "PVR", "Process Validation Report", "report", "Yes, if PMA", "Yes"),
    protocolKey: "process-val-plan",
  },
  doc("7.3.8", "process-flow", "MPF", "Manufacturing Process Flow Diagrams", "record", "Yes, if PMA", "Yes"),

  doc("7.3.9", "eco", "ECO", "Engineering Change Order", "record", "No", "No"),
  doc("7.3.9", "change-risk", "URMF", "Updated Risk Management File", "record", "No", IF_SIGNIFICANT),
  doc("7.3.9", "change-usability", "UUEF", "Updated Usability Engineering File", "record", "No", IF_SIGNIFICANT),
  doc("7.3.9", "change-vv", "CVV", "Change V&V Plan and Test Report", "record", IF_AUTHORIZATION, IF_AUTHORIZATION),
];

/** Supplier control is outside the design file, so it has its own list. */
export const SUPPLIER_ELEMENT: Element = {
  clause: "7.4",
  title: "Supplier Controls",
  requirement: "Suppliers are evaluated, selected, monitored and re-evaluated in proportion to the risk they carry.",
};

export const SUPPLIER_CATALOG: CatalogEntry[] = [
  doc("7.4", "sop-supplier", "SOP-SC", "Supplier Qualification and Control SOP", "sop", "No", CONFORMITY, COMPANY),
  doc("7.4", "supplier-questionnaire", "SQ", "Supplier Questionnaire", "record", "No", "No", COMPANY),
  doc("7.4", "supplier-audit-checklist", "SAC", "Supplier Audit Checklist and Report", "record", "No", "No", COMPANY),
  doc("7.4", "quality-agreement", "QA", "Quality Agreement", "record", "No", CONFORMITY, COMPANY),
];

export const CUSTOM_KEY = "custom";

export const catalogByKey: ReadonlyMap<string, CatalogEntry> = new Map([...CATALOG, ...SUPPLIER_CATALOG].map((e) => [e.key, e]));

export type ProductTraits = {
  hasHardware: boolean;
  hasElectrical: boolean;
  hasSoftware: boolean;
  hasPatientContact: boolean;
};

export function traitsOf(product: ProductTraits): Trait[] {
  return [
    product.hasHardware && ("hardware" as const),
    product.hasElectrical && ("electrical" as const),
    product.hasSoftware && ("software" as const),
    product.hasPatientContact && ("patientContact" as const),
  ].filter((t): t is Trait => Boolean(t));
}

export function appliesByDefault(entry: CatalogEntry, product: ProductTraits): boolean {
  if (!entry.requires) return true;
  const traits = traitsOf(product);
  return entry.requires.some((t) => traits.includes(t));
}

export function revisionLabel(revisionNumber: number): string {
  let n = revisionNumber;
  let label = "";
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}
