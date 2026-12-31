// The questions asked when auditing a CMO or CDMO (ISO 13485). A starting set:
// quality staff should adapt it to the device and the process being bought.

export const AUDIT_CHECKLIST = [
  {
    area: "Quality system",
    items: [
      "ISO 13485 certificate is current and its scope covers your device and process",
      "Documents and records are controlled, and only current revisions are in use",
      "Management reviews and internal audits are done and their actions closed",
      "CAPAs have root causes, are finished on time and are checked for effectiveness",
      "Staff are trained for their tasks, with records",
    ],
  },
  {
    area: "Design and development",
    items: [
      "Design controls are followed, with reviews, verification and validation records",
      "Risk management (ISO 14971) is applied and kept up to date",
      "Design transfer to production is planned and verified",
      "Design changes are assessed and approved before they are made",
    ],
  },
  {
    area: "Production",
    items: [
      "Special processes (molding, welding, sealing, sterilization) are validated",
      "Each lot can be traced from materials to shipment",
      "Device history records are complete and reviewed before release",
      "Equipment is maintained and calibrated, with nothing overdue",
      "Environment, cleanliness and contamination are controlled",
      "Product is identified, stored and handled so it can't be mixed up or damaged",
    ],
  },
  {
    area: "Purchasing and problems",
    items: [
      "Their own suppliers are qualified and monitored",
      "Incoming materials are inspected against stated criteria",
      "Nonconforming product is segregated, dispositioned and recorded",
      "Complaints reach you quickly and are investigated",
    ],
  },
  {
    area: "Working with you",
    items: [
      "They will tell you before changing materials, processes or sub-suppliers",
      "You can audit them, and they will tell you about regulatory inspections",
      "Records are kept long enough and you can get copies",
      "Ownership of design files, tooling and IP is written down",
    ],
  },
];

export const AUDIT_ITEMS = AUDIT_CHECKLIST.flatMap((group) => group.items);

export const RATINGS = ["Meets", "Minor gap", "Major gap", "Not applicable"] as const;
export type Rating = (typeof RATINGS)[number];

/** Out of 100 over the lines that apply: a minor gap earns half. */
export function auditScore(ratings: (string | undefined)[]) {
  const rated = ratings.filter((r) => r && r !== "Not applicable");
  const minor = rated.filter((r) => r === "Minor gap").length;
  const major = rated.filter((r) => r === "Major gap").length;
  const score = rated.length ? Math.round(((rated.length - major - minor / 2) / rated.length) * 100) : null;
  const verdict = major
    ? "Do not approve until the major gaps are fixed"
    : minor
      ? "Approve with conditions"
      : "Meets the checklist";
  return { score, minor, major, verdict };
}
