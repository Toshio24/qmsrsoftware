// Starting content for each roadmap document. Grey "guidance" blocks tell the
// author what a section needs; they never appear in the printed or approved copy.
// Templates are a starting point, not a substitute for the applicable standard.

import type { JSONContent } from "@tiptap/core";
import { catalogByKey, type CatalogEntry } from "./catalog";

type Section = {
  title: string;
  guidance: string;
  /** Column headers of a starter table. */
  table?: string[];
};

const s = (title: string, guidance: string, table?: string[]): Section => ({ title, guidance, table });

const PURPOSE = s("Purpose", "State why this document exists and what decision or activity it supports.");
const SCOPE = s("Scope", "Name the device, variants, software versions and accessories covered, and anything excluded.");
const REFERENCES = s(
  "References",
  "Applicable standards, regulations and related controlled documents (with their document numbers and revisions).",
  ["Document / standard", "Title", "Revision"]
);
const DEFINITIONS = s("Definitions and abbreviations", "Terms a new reader or auditor would need.", ["Term", "Definition"]);
const ROLES = s("Roles and responsibilities", "Who performs, reviews and approves each activity.", [
  "Role",
  "Responsibility",
  "Person / function",
]);

function sop(procedure: Section[]): Section[] {
  return [
    PURPOSE,
    SCOPE,
    REFERENCES,
    DEFINITIONS,
    ROLES,
    ...procedure,
    s("Records generated", "List every record this procedure produces and where it is kept.", ["Record", "Owner", "Retention"]),
    s("Training requirements", "Who must be trained on this procedure before using it."),
  ];
}

const SECTIONS: Record<string, Section[]> = {
  "sop-design": sop([
    s("Applicability", "Which product types this procedure governs: hardware, software, SaMD, accessories."),
    s("Design and development process", "Each stage, its entry and exit criteria, and its outputs.", ["Stage", "Entry criteria", "Activities", "Exit criteria", "Records"]),
    s("Design inputs and outputs", "How inputs are captured, reviewed and approved, and how outputs are traced to them."),
    s("Design reviews", "When reviews happen, required attendees including an independent reviewer, and how actions are closed."),
    s("Verification, validation and transfer", "How V&V is planned, executed and recorded, and how design is transferred to production."),
    s("Design changes", "Change request, impact assessment on risk, V&V and regulatory status, approval before implementation."),
    s("Design Development File", "How the file is compiled and maintained (clause 7.3.10)."),
    s("Integration with risk management and usability", "Where ISO 14971 and IEC 62366-1 activities connect to each design stage."),
  ]),
  "sop-risk": sop([
    s("Risk management policy", "Management's criteria for risk acceptability."),
    s("Risk management process", "Planning, analysis, evaluation, control, residual risk evaluation and review (ISO 14971)."),
    s("Risk estimation scales", "Define each severity and probability level and the acceptability matrix.", ["Level", "Severity definition", "Probability definition"]),
    s("Risk control", "Order of priority: inherent safety by design, protective measures, information for safety."),
    s("Production and post-production information", "How complaints, CAPAs and field data feed back into the risk file."),
  ]),
  "sop-usability": sop([
    s("Usability engineering process", "Use specification, use-related risk analysis, user interface specification, formative and summative evaluation (IEC 62366-1; FDA Human Factors guidance)."),
    s("Critical task identification", "How tasks whose failure could cause serious harm are identified."),
    s("Evaluation methods", "Participant numbers, user groups, environments and acceptance criteria."),
    s("Usability Engineering File", "Records that make up the file."),
  ]),
  "sop-software": sop([
    s("Software safety classification", "How IEC 62304 class A, B or C and FDA Documentation Level are determined."),
    s("Development lifecycle", "Requirements, architecture, detailed design, implementation, unit, integration and system testing.", ["Activity", "Class A", "Class B", "Class C"]),
    s("Configuration and version control", "Repositories, branching, build reproducibility and release tagging."),
    s("SOUP / third-party components", "How they are identified, evaluated, monitored and listed in the SBOM."),
    s("Problem resolution and maintenance", "How anomalies are logged, assessed and resolved."),
    s("Cybersecurity activities", "Secure design, threat modeling, vulnerability monitoring and patching."),
  ]),

  "sop-supplier": sop([
    s("Supplier classification", "How risk decides the level of control.", ["Class", "Criteria", "Qualification needed", "Re-evaluation"]),
    s("Selection and qualification", "Questionnaire, scored comparison, audit and approval before the first order."),
    s("Approved supplier list", "How suppliers are added, made conditional or removed, and who decides."),
    s("Quality agreements", "Which suppliers need one, and the terms it must contain."),
    s("Purchasing information and incoming checks", "What a purchase order states and how purchased product is verified."),
    s("Monitoring and re-evaluation", "Performance measures, audit frequency and what triggers an extra audit."),
    s("Supplier changes and nonconformances", "Change notifications, corrective action requests and escalation to CAPA."),
  ]),
  "supplier-questionnaire": [
    s("Company information", "Legal name, sites, ownership, headcount and contacts."),
    s("Quality system and certificates", "Attach each certificate and note its scope.", ["Certificate", "Number", "Scope", "Expires"]),
    s("Regulatory history", "FDA registration, inspections in the last three years, 483 observations and warning letters.", ["Date", "Inspector", "Outcome"]),
    s("Capabilities", "Processes, clean rooms, sterilization, software and testing, in house or subcontracted.", ["Capability", "In house or subcontracted", "Notes"]),
    s("Experience", "Similar devices made or designed, with references."),
    s("Changes and records", "How changes are notified, how long records are kept and who owns design files, tooling and IP."),
    s("Sub-suppliers", "Critical sub-suppliers and how they are controlled.", ["Sub-supplier", "What they provide", "How controlled"]),
    s("Completed by", "Name, role and date at the supplier."),
  ],
  "supplier-audit-checklist": [
    s("Audit details", "Supplier, site, dates, auditors, type and scope."),
    s("Checklist", "Record the evidence seen for each line. Add lines for this supplier's processes.", ["Area", "What to check", "Evidence", "Result"]),
    s("Quality system", "Document and record control, management review, internal audits, CAPA."),
    s("Design and development", "Design controls, risk management, design transfer and changes, if they design for you."),
    s("Production", "Process validation, traceability, equipment calibration, environment and contamination control."),
    s("Purchasing and nonconformance", "Control of sub-suppliers, incoming inspection, nonconforming product and complaints."),
    s("Findings", "Grade each finding.", ["#", "Finding", "Grade", "Action and due date"]),
    s("Conclusion", "Approve, approve with conditions or do not approve, and when to audit again."),
  ],
  "quality-agreement": [
    s("Parties, products and term", "Both companies, the sites, the products and services covered, and how it ends. Have counsel review before signing."),
    s("Responsibilities", "One owner for every activity.", ["Activity", "Our company", "Supplier"]),
    s("Change notification", "Which changes need written approval before they are made, and how much notice."),
    s("Nonconforming product and complaints", "Notification times, investigation, and who decides disposition and regulatory reporting."),
    s("Audits and inspections", "Our right to audit, notice of regulatory inspections and access for authorities."),
    s("Records and traceability", "What is kept, for how long, and how copies are obtained."),
    s("Ownership and exit", "Design files, tooling, software and IP, and how they are returned."),
    s("Signatures", "Name, role, signature and date for both companies."),
  ],

  ddp: [
    PURPOSE,
    SCOPE,
    s("Device description and intended use", "Summarize the device, intended use, users and use environment."),
    s("Design stages and deliverables", "Phases, their deliverables and exit criteria.", ["Phase", "Key activities", "Deliverables", "Exit criteria", "Target date"]),
    ROLES,
    s("Design reviews", "One per phase. Name the required attendees and the independent reviewer.", ["Review", "Phase", "Required attendees", "Planned date"]),
    s("Verification and validation strategy", "What will be verified and validated, by which methods, and when."),
    s("Interfaces between teams", "How engineering, quality, regulatory, clinical, manufacturing and suppliers communicate."),
    s("Traceability", "How user needs, inputs, outputs, verification, validation and risk are traced."),
    s("Design transfer approach", "Planned path into production."),
    s("Plan maintenance", "When this plan is reviewed and updated."),
  ],
  "risk-plan": [
    PURPOSE,
    SCOPE,
    s("Risk management activities and lifecycle phases", "What is done, when, and by whom.", ["Activity", "Phase", "Responsible", "Output"]),
    ROLES,
    s("Criteria for risk acceptability", "Severity and probability definitions and the acceptability matrix, including how risks with unestimable probability are handled.", ["Severity \\ Probability", "Remote", "Occasional", "Probable"]),
    s("Overall residual risk evaluation", "Method and acceptance criteria."),
    s("Verification of risk controls", "How implementation and effectiveness are each verified."),
    s("Production and post-production information", "Sources, review frequency and triggers for update."),
  ],
  "usability-plan": [
    PURPOSE,
    SCOPE,
    s("Intended users, uses and environments", "Summarize; detail belongs in the Use Specification."),
    s("Usability engineering activities", "Sequence and schedule.", ["Activity", "Method", "Timing", "Output"]),
    s("Formative evaluation strategy", "Rounds planned, prototypes and questions each round answers."),
    s("Summative evaluation strategy", "User groups, sample size, critical tasks, pass/fail approach."),
    ROLES,
    REFERENCES,
  ],

  "adverse-events": [
    PURPOSE,
    s("Search strategy", "Databases, product codes, keywords and date range, so the search can be repeated.", ["Database", "Search terms / product code", "Date range", "Date searched", "Hits"]),
    s("Results", "Relevant events and recalls from MAUDE, recall databases, MHRA, BfArM and literature.", ["Source / ID", "Device", "Event", "Harm", "Relevance"]),
    s("Known hazards and use errors", "Hazards to carry into the risk analysis."),
    s("Conclusions", "Implications for design inputs, risk and usability."),
  ],
  "prelim-hazards": [
    SCOPE,
    s("Intended use and foreseeable misuse", "Including reasonably foreseeable misuse."),
    s("Safety-related characteristics", "Answer the ISO/TR 24971 Annex A questions that apply."),
    s("Preliminary hazard analysis", "Initial list to refine into the FMEAs.", ["ID", "Hazard", "Sequence of events", "Hazardous situation", "Harm", "Severity", "Probability", "Proposed control"]),
    s("Conclusions", "Top risks that must shape design inputs."),
  ],
  prd: [
    PURPOSE,
    s("Intended use and indications for use", "The exact wording to be used in labeling and submissions."),
    s("Intended patient population and users", "Patients, contraindications, user profiles."),
    s("Use environment", "Where and under what conditions."),
    s("User needs", "Each need gets an ID matching its User Need record, and is validated later.", ["ID", "User need", "Source", "Priority", "Validation method"]),
    s("Product requirements", "Measurable requirements traced to needs.", ["ID", "Requirement", "Acceptance criteria", "Traces to need"]),
    s("Out of scope", "What the product deliberately does not do."),
  ],
  "use-spec": [
    s("Medical indication", "Condition treated or diagnosed."),
    s("Patient population", "Age, weight, condition and relevant limitations."),
    s("Intended part of body or tissue", "Where the device interacts."),
    s("Intended user profiles", "Training, experience, physical and cognitive characteristics.", ["User group", "Training", "Key characteristics"]),
    s("Use environment", "Lighting, noise, sterility, space and other users."),
    s("Operating principle", "How the device achieves its purpose."),
  ],
  "task-analysis": [
    PURPOSE,
    s("Method", "Observation, interviews, hierarchical task analysis, PCA analysis."),
    s("Task breakdown", "Every user task with perception, cognition and action demands.", ["Task ID", "Task", "Perception", "Cognition", "Action", "Potential use error", "Potential harm", "Critical?"]),
    s("Critical tasks", "Tasks carried into summative validation."),
  ],
  "system-reqs": [
    PURPOSE,
    SCOPE,
    REFERENCES,
    s("System overview", "Block diagram and subsystem boundaries."),
    s("Functional requirements", "One verifiable statement per row.", ["ID", "Requirement", "Acceptance criteria", "Source", "Verification method"]),
    s("Performance requirements", "Quantified, with tolerances.", ["ID", "Requirement", "Acceptance criteria", "Source", "Verification method"]),
    s("Safety and risk control requirements", "Each traced to a risk control.", ["ID", "Requirement", "Risk control", "Verification method"]),
    s("Usability and user interface requirements", "Derived from use-related risk."),
    s("Environmental, packaging, sterilization and lifetime requirements", "Storage, transport, shelf life and service life."),
    s("Regulatory and standards requirements", "Standards that must be met."),
  ],
  "software-reqs": [
    PURPOSE,
    SCOPE,
    s("Software safety classification", "Class and rationale."),
    s("Functional and capability requirements", "Testable statements.", ["ID", "Requirement", "Traces to", "Verification method"]),
    s("Inputs, outputs and interfaces", "Data, formats, ranges, external systems."),
    s("Alarms, warnings and operator messages", "Triggers and content."),
    s("Security requirements", "Authentication, authorization, integrity, confidentiality, logging, updates."),
    s("Data, database, installation and maintenance requirements", "Including backup and upgrade behavior."),
    s("Risk control requirements implemented in software", "Each traced to the risk file.", ["ID", "Requirement", "Risk control"]),
  ],
  "cyber-plan": [
    PURPOSE,
    SCOPE,
    s("Secure product development framework", "Activities across the lifecycle (FDA premarket cybersecurity guidance; IEC 81001-5-1)."),
    ROLES,
    s("Security risk management", "How it links with safety risk management."),
    s("Vulnerability monitoring and intake", "Sources, triage times and SBOM monitoring."),
    s("Patching and coordinated disclosure", "Timelines for controlled and uncontrolled risk; how customers are told."),
    s("End of support", "End-of-life commitments."),
  ],
  "threat-model": [
    s("System and data flow", "Diagram with trust boundaries."),
    s("Assets", "Data and functions worth protecting.", ["Asset", "Confidentiality", "Integrity", "Availability"]),
    s("Entry points and interfaces", "Every way in, including service and update paths."),
    s("Threat analysis", "Apply a method such as STRIDE to each element.", ["ID", "Element", "Threat", "Attack path", "Mitigation", "Status"]),
    s("Security architecture views", "Global system, multi-patient harm, updateability and use-case views."),
    s("Assumptions", "Anything the model relies on."),
  ],
  "cyber-risk": [
    s("Method and scoring", "Exploitability and severity scales (not probability of attack)."),
    s("Risk assessment", "One row per threat or vulnerability.", ["ID", "Threat / vulnerability", "Exploitability", "Severity", "Controls", "Residual risk", "Safety link"]),
    s("Unresolved anomalies", "Security impact of each."),
    s("Conclusion", "Overall security risk acceptability."),
  ],
  regulatory: [
    s("Device description and intended use", "Basis for classification."),
    s("United States classification", "Product code, regulation number, class, predicate and pathway (510(k), De Novo, PMA, exempt)."),
    s("European Union classification", "MDR rule applied, class and conformity assessment route."),
    s("Other markets", "Only those planned.", ["Market", "Class", "Pathway", "Notes"]),
    s("Applicable standards", "Recognized and harmonized standards.", ["Standard", "Edition", "Applicability"]),
    s("Regulatory strategy and open questions", "Including pre-submission needs."),
  ],

  drawings: [
    SCOPE,
    s("Drawing index", "Upload each drawing and list it here.", ["Drawing number", "Title", "Revision", "File", "Critical dimensions", "Satisfies"]),
    s("Drawing standards and units", "Tolerancing standard and units."),
    s("Critical-to-quality features and acceptance criteria", "What inspection must check."),
  ],
  "sw-architecture": [
    SCOPE,
    s("Architecture overview", "Diagram of software items, interfaces and SOUP."),
    s("Software items", "Each item and its safety class.", ["Item", "Responsibility", "Class", "Satisfies"]),
    s("Segregation", "How safety-relevant items are isolated."),
    s("Security views", "Global system, multi-patient harm, updateability/patchability and security use-case views."),
    s("SOUP", "Third-party components with functional and performance requirements.", ["Component", "Version", "Purpose", "Known anomalies reviewed"]),
  ],
  "sw-design": [
    SCOPE,
    s("Module designs", "Detail enough to implement and test each unit.", ["Unit", "Inputs", "Outputs", "Behavior", "Satisfies"]),
    s("Data structures and interfaces", "Schemas, protocols, message formats."),
    s("Error handling and fault behavior", "Safe states."),
    s("Acceptance criteria", "What unit and integration tests must show."),
  ],
  bom: [
    SCOPE,
    s("Bill of materials", "Upload the controlled export or list parts.", ["Part number", "Description", "Qty", "Supplier", "Material", "Critical?", "Satisfies"]),
    s("Software bill of materials", "Components for every release (NTIA minimum elements).", ["Component", "Supplier", "Version", "License", "Support level", "End of support"]),
    s("Change control of BOM items", "How substitutions are approved."),
  ],
  "sw-release": [
    s("Version and build identification", "Version, commit, build environment and checksum."),
    s("Changes in this release", "Features and fixes.", ["ID", "Change", "Requirement / problem report"]),
    s("Known anomalies", "Each with a safety and security assessment.", ["ID", "Anomaly", "Impact", "Justification"]),
    s("Verification summary", "Test reports supporting release."),
    s("Release checklist", "Activities completed, archive location, release authorization."),
  ],
  "hazard-analysis": [
    SCOPE,
    s("Method and scoring", "Reference the Risk Management Plan's scales."),
    s("Design FMEA", "Failure modes of the design.", ["ID", "Item", "Failure mode", "Cause", "Effect / harm", "S", "P", "Control", "Verification", "S'", "P'"]),
    s("Use FMEA", "Use errors.", ["ID", "Task", "Use error", "Cause", "Harm", "S", "P", "Control", "Verification", "S'", "P'"]),
    s("Software hazard analysis", "If applicable.", ["ID", "Software item", "Failure", "Cause", "Harm", "S", "P", "Control", "Verification"]),
    s("Process FMEA", "Manufacturing failure modes.", ["ID", "Process step", "Failure mode", "Cause", "Effect", "S", "P", "Control"]),
    s("Residual risk and benefit-risk", "Residual risks and how they are disclosed."),
  ],
  labeling: [
    s("Label inventory", "Every label and where it appears.", ["Label", "Location", "Drawing / file", "Language"]),
    s("Symbols and UDI", "Symbols per ISO 15223-1 and UDI carrier content."),
    s("Indications, contraindications, warnings and precautions", "Exactly as printed."),
    s("Instructions for use", "Setup, operation, cleaning, maintenance and disposal."),
    s("Requirements check", "Trace to labeling requirements.", ["Requirement (21 CFR 801 / MDR Annex I §23 / ISO 20417)", "Where met"]),
  ],

  "design-review": [
    s("Review identification", "Phase, date, and documents and revisions reviewed."),
    s("Attendees", "Include at least one reviewer with no direct responsibility for the stage.", ["Name", "Function", "Independent?"]),
    s("Agenda and inputs reviewed", "Phase deliverables, traceability, risk status, open changes."),
    s("Results and issues", "Findings from the discussion.", ["#", "Issue", "Severity", "Decision"]),
    s("Action items", "Each with an owner and due date; update as they close.", ["#", "Action", "Owner", "Due", "Status", "Evidence of closure"]),
    s("Outcome", "Pass, pass with actions, or do not pass, with rationale."),
  ],

  "sw-maintenance": [
    SCOPE,
    s("Feedback intake", "Sources and how problem reports are recorded."),
    s("Problem and modification analysis", "Safety and security impact assessment."),
    s("Implementation and regression testing", "What is repeated for each change."),
    s("Release and communication", "Approval, distribution and user notification."),
    s("SOUP monitoring", "Frequency and responsibility."),
  ],
  "code-reviews": [
    s("Review criteria", "Coding standard and checklist applied."),
    s("Review log", "One row per review.", ["Date", "Change / PR", "Author", "Reviewer", "Findings", "Resolution"]),
    s("Static analysis", "Tool, version and outstanding findings."),
  ],

  "risk-report": [
    PURPOSE,
    s("Execution of the risk management plan", "Confirm each planned activity was done."),
    s("Summary of risks and controls", "Counts by acceptability before and after control."),
    s("Overall residual risk evaluation", "Conclusion with rationale."),
    s("Benefit-risk analysis", "Where required."),
    s("Production and post-production monitoring", "Method in place."),
    s("Conclusion", "Whether residual risk is acceptable."),
  ],
  "usability-report": [
    s("Use specification summary", "Users, uses, environments."),
    s("User interface specification", "Safety-relevant interface characteristics."),
    s("Known use problems", "From adverse event searches and similar devices."),
    s("Use-related risk analysis", "Critical tasks and controls."),
    s("Formative evaluations", "What was learned and changed."),
    s("Summative evaluation results", "Outcomes per critical task and root cause of errors."),
    s("Conclusion", "Whether the interface can be used safely and effectively."),
  ],

  "mfg-readiness": [
    s("Readiness checklist", "Evidence for each item.", ["Item", "Ready?", "Evidence", "Owner"]),
    s("Suppliers", "Qualification status of critical suppliers."),
    s("Process validation status", "Validated processes and any open items."),
    s("Open risks and actions", "With owners.", ["#", "Action", "Owner", "Due"]),
    s("Release decision", "Ready, conditionally ready or not ready."),
  ],
  dmr: [
    s("Device specifications", "Drawings, composition, formulations, software specifications.", ["Document number", "Title", "Revision"]),
    s("Production process specifications", "Equipment, methods, environment."),
    s("Quality assurance procedures and acceptance criteria", "Incoming, in-process and final."),
    s("Packaging and labeling specifications", "Including methods and processes."),
    s("Installation, maintenance and servicing", "Where applicable."),
  ],
  "process-val-plan": [
    PURPOSE,
    SCOPE,
    s("Processes requiring validation", "Those whose output cannot be fully verified.", ["Process", "Rationale", "IQ", "OQ", "PQ"]),
    s("Installation qualification", "Equipment, utilities, calibration."),
    s("Operational qualification", "Parameter ranges and worst cases."),
    s("Performance qualification", "Lots, sample sizes with statistical rationale, acceptance criteria."),
    s("Revalidation triggers", "Changes or trends that require it."),
  ],
  "process-val-report": [
    s("Summary and conclusion", "Validated or not."),
    s("Protocol reference and deviations", "Every departure and its impact.", ["#", "Deviation", "Impact", "Disposition"]),
    s("Results", "IQ, OQ and PQ results against criteria.", ["Qualification", "Criterion", "Result", "Pass / fail"]),
    s("Validated parameters and monitoring", "Ranges to control in production."),
  ],
  "process-flow": [
    SCOPE,
    s("Process flow diagram", "Insert the diagram as an image."),
    s("Process steps and controls", "Each step with inputs and inspections.", ["Step", "Description", "Equipment", "In-process control", "Record"]),
  ],

  eco: [
    s("Change identification", "Change number, requester and date."),
    s("Description and reason", "Current state, proposed state and why."),
    s("Affected items", "Documents, parts, software and records.", ["Item", "Current rev", "New rev"]),
    s("Impact assessment", "Answer every row; 'none' needs a reason.", ["Area", "Impact", "Actions"]),
    s("Verification and validation required", "What will be repeated."),
    s("Regulatory assessment", "Whether a new submission or notification is needed, with rationale."),
    s("Implementation plan", "Effective date and disposition of inventory and devices in the field."),
  ],
  "change-risk": [
    s("Change reference", "ECO number."),
    s("New or changed hazards", "And changed estimates.", ["ID", "Hazard", "Before", "After", "Control"]),
    s("Residual risk conclusion", "Effect on overall residual risk."),
  ],
  "change-usability": [
    s("Change reference", "ECO number."),
    s("Affected user interface and tasks", "Including new critical tasks."),
    s("Evaluation performed", "Method and results."),
    s("Conclusion", "Whether previous validation still holds."),
  ],
  "change-vv": [
    s("Change reference", "ECO number."),
    s("V&V strategy", "What is tested and the rationale for what is not."),
    s("Test cases and results", "Acceptance criteria set before testing.", ["ID", "Test", "Acceptance criteria", "Result", "Pass / fail"]),
    s("Conclusion", "Whether the change is verified and validated."),
  ],
};

/** Extra method guidance per test, shared by its protocol and report. */
const TEST_NOTES: Record<string, string> = {
  "sw-test": "Cover sub-system, integration and system levels and trace every software requirement (IEC 62304).",
  functional: "Trace each test to a design input and its acceptance criteria.",
  durability: "Define service life, cycles, loading and the rationale for any acceleration.",
  environmental: "Operating, storage and transport conditions (for example IEC 60068, ASTM D4169).",
  drop: "Drop heights, orientations, vibration profiles and tumble count with their rationale.",
  formative: "Questions to answer, participants, prototype fidelity and tasks (IEC 62366-1).",
  biocompat: "Contact type and duration, endpoints and evaluation plan (ISO 10993-1).",
  sterility: "Sterilization method and sterility assurance level (ISO 11135, 11137 or 17665).",
  cleaning: "Worst-case soil, cleaning steps and residual limits (AAMI TIR30, ISO 17664).",
  emc: "IEC 60601-1, IEC 60601-1-2 and applicable particular standards, with configurations and operating modes.",
  clinical: "Endpoints, population, sample size, ethics approval and statistical plan (ISO 14155).",
  preclinical: "Model, justification, surgical or use protocol, endpoints and animal welfare approval.",
  summative: "Representative users per group, critical tasks, realistic environment and how use errors are analyzed.",
  pentest: "Scope, tester independence, methods, attack surfaces and severity scale.",
};

function protocolSections(note: string): Section[] {
  return [
    s("Objective", note),
    SCOPE,
    REFERENCES,
    s("Test articles", "Versions, serial or lot numbers and how they represent production units.", ["Article", "Version / lot", "Quantity", "Justification"]),
    s("Equipment and calibration", "Each must be in calibration when used.", ["Equipment", "Asset ID", "Calibration due"]),
    s("Sample size and rationale", "Statistical or risk-based justification."),
    s("Test method", "Numbered, repeatable steps."),
    s("Test cases and acceptance criteria", "Fixed before testing begins.", ["ID", "Test case", "Acceptance criteria", "Traces to"]),
    s("Deviation handling", "How departures and failures are recorded and assessed."),
  ];
}

function reportSections(note: string): Section[] {
  return [
    s("Summary and conclusion", `Pass or fail against the protocol. ${note}`),
    s("Protocol reference", "Protocol document number and revision."),
    s("Test articles and equipment used", "Actual serials, lots and calibration status.", ["Item", "ID / version", "Calibration due"]),
    s("Test dates, location and personnel", "Who performed and witnessed."),
    s("Results", "Every test case, including failures.", ["ID", "Acceptance criteria", "Actual result", "Pass / fail", "Evidence"]),
    s("Deviations and failures", "Impact and disposition of each.", ["#", "Description", "Impact", "Disposition / CAPA"]),
  ];
}

export function sectionsFor(entry: CatalogEntry): Section[] {
  const specific = SECTIONS[entry.key];
  if (specific) return specific;

  const base = entry.key.replace(/-(protocol|report)$/, "");
  const note = TEST_NOTES[base] ?? "State the question this test answers.";
  if (entry.kind === "protocol") return protocolSections(note);
  if (entry.kind === "report") return reportSections(note);
  return [PURPOSE, SCOPE, s("Content", `Record the ${entry.title} here.`), REFERENCES];
}

// ---------- Tiptap JSON builders ----------

const text = (value: string): JSONContent => ({ type: "text", text: value });
const paragraph = (value?: string): JSONContent =>
  value ? { type: "paragraph", content: [text(value)] } : { type: "paragraph" };

function table(columns: string[]): JSONContent {
  const row = (cellType: "tableHeader" | "tableCell", values: string[]): JSONContent => ({
    type: "tableRow",
    content: values.map((v) => ({ type: cellType, content: [paragraph(v || undefined)] })),
  });
  const blank = columns.map(() => "");
  return { type: "table", content: [row("tableHeader", columns), row("tableCell", blank), row("tableCell", blank)] };
}

export function templateContent(catalogKey: string): JSONContent {
  const entry = catalogByKey.get(catalogKey);
  if (!entry) return { type: "doc", content: [{ type: "paragraph" }] };

  const content: JSONContent[] = [];
  for (const section of sectionsFor(entry)) {
    content.push({ type: "heading", attrs: { level: 2 }, content: [text(section.title)] });
    content.push({ type: "guidance", content: [text(section.guidance)] });
    if (section.table) content.push(table(section.table));
    content.push(paragraph());
  }
  return { type: "doc", content };
}
