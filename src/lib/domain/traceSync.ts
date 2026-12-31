// Reads the records out of a document's tables. Pure: no database, no editor.

import type { JSONContent } from "@tiptap/core";
import { ItemType, LinkType } from "@/generated/prisma/enums";
import { textOf } from "@/lib/editor/content";
import { isValidLink } from "./linkRules";
import { computeRpn, PROBABILITY_LEVELS, SEVERITY_LEVELS } from "./riskMatrix";

export type Row = {
  key: string;
  type: ItemType;
  /** Only the fields the row actually fills in. */
  data: Record<string, unknown>;
  /** IDs of other rows or records this one points to. */
  refs: string[];
  /** Used only when the record is first made. */
  defaults?: Record<string, unknown>;
  note?: string;
};
export type Skipped = { key: string; reason: string };

const cellText = (cell: JSONContent | undefined): string =>
  (cell?.content ?? []).map(textOf).join("\n").replaceAll("\u200B", "").trim();

export const rowKeyOf = (id: string) => id.trim().replace(/\s+/g, " ").toUpperCase();

/** "UN-1, UN-2 and UN-3" or one per line. */
const splitRefs = (value: string) =>
  value
    .split(/[,;\n/&]|\band\b/i)
    .map(rowKeyOf)
    .filter(Boolean);

function level(value: string, levels: { value: number; label: string }[]): number | null {
  const v = value.trim().toLowerCase();
  if (!v) return null;
  const number = /^[1-5]\b/.exec(v);
  if (number) return Number(number[0]);
  return levels.find((l) => l.label.toLowerCase().endsWith(v))?.value ?? null;
}

const METHODS = ["TEST", "ANALYSIS", "INSPECTION", "DEMONSTRATION"];
const CONTROL_TYPES = ["DESIGN", "PROTECTIVE", "INFORMATION"];

export function parseTables(doc: JSONContent, { validation }: { validation: boolean }) {
  const rows: Row[] = [];
  const skipped: Skipped[] = [];
  const seen = new Set<string>();
  let heading = "";

  const add = (row: Row) => {
    if (seen.has(row.key)) skipped.push({ key: row.key, reason: "This ID is used twice. Give each row its own." });
    else {
      seen.add(row.key);
      rows.push(row);
    }
  };

  const readTable = (table: JSONContent) => {
    const [head, ...body] = table.content ?? [];
    const headers = (head?.content ?? []).map((c) => cellText(c).toLowerCase());
    const at = (...names: string[]) => names.map((n) => headers.indexOf(n)).find((i) => i >= 0) ?? -1;

    const output = at("satisfies") >= 0;
    const risk = at("hazard", "failure mode", "use error", "failure");
    const requirement = at("requirement", "user need");
    const test = at("acceptance criteria") >= 0 ? at("test case", "test") : -1;
    const kind = output
      ? ItemType.DESIGN_OUTPUT
      : risk >= 0
        ? ItemType.RISK_ITEM
        : at("user need") >= 0
          ? ItemType.USER_NEED
          : requirement >= 0
            ? ItemType.DESIGN_INPUT
            : test >= 0
              ? validation
                ? ItemType.VALIDATION_TEST
                : ItemType.VERIFICATION_TEST
              : null;
    const id = output ? at("id", "drawing number", "part number", "unit", "item") : at("id");
    if (!kind || id < 0) return;

    for (const line of body) {
      const cells = (line.content ?? []).map(cellText);
      if (!cells.some((c, i) => c && i !== id)) continue;
      const get = (...names: string[]) => names.map((n) => cells[headers.indexOf(n)] ?? "").find(Boolean) ?? "";
      const key = rowKeyOf(cells[id] ?? "");
      if (!key) {
        skipped.push({ key: cells.filter(Boolean).join(" · ").slice(0, 80), reason: "The row has no ID." });
        continue;
      }
      const data: Record<string, unknown> = {};
      const put = (field: string, value: unknown) => {
        if (value !== "" && value !== null && value !== undefined) data[field] = value;
      };
      const need = (fields: [string, string][]) => {
        const missing = fields.filter(([f]) => data[f] === undefined).map(([, label]) => label);
        if (missing.length) skipped.push({ key, reason: `Fill in: ${missing.join(", ")}.` });
        return missing.length === 0;
      };

      if (kind === ItemType.USER_NEED) {
        put("needText", get("user need"));
        put("source", get("source"));
        if (need([["needText", "User need"]])) add({ key, type: kind, data, refs: [] });
      } else if (kind === ItemType.DESIGN_INPUT) {
        put("requirementText", get("requirement"));
        put("acceptanceCriteria", get("acceptance criteria"));
        const method = get("verification method").toUpperCase();
        if (METHODS.includes(method)) put("verificationMethod", method);
        const refs = splitRefs([get("traces to need"), get("traces to"), get("source"), get("risk control")].join("\n"));
        if (need([["requirementText", "Requirement"]])) {
          add({ key, type: kind, data, refs, defaults: { category: heading || null } });
        }
      } else if (kind === ItemType.DESIGN_OUTPUT) {
        put("specText", get("specification", "behavior", "responsibility", "description", "title") || cells[id]);
        if (headers[id] === "drawing number" || headers[id] === "part number") put("implementationRef", cells[id]!.trim());
        add({ key, type: kind, data, refs: splitRefs(get("satisfies")) });
      } else if (kind === ItemType.RISK_ITEM) {
        put("hazard", get("hazard", "failure mode", "use error", "failure"));
        put("hazardousSituation", get("hazardous situation", "cause", "sequence of events"));
        put("harm", get("harm", "effect / harm", "effect"));
        put("severityInitial", level(get("severity", "s"), SEVERITY_LEVELS));
        put("probabilityInitial", level(get("probability", "p"), PROBABILITY_LEVELS));
        put("severityResidual", level(get("s'", "residual severity"), SEVERITY_LEVELS));
        put("probabilityResidual", level(get("p'", "residual probability"), PROBABILITY_LEVELS));
        const complete = need([
          ["hazard", "Hazard"],
          ["hazardousSituation", "Hazardous situation or cause"],
          ["harm", "Harm"],
          ["severityInitial", "Severity (1 to 5)"],
          ["probabilityInitial", "Probability (1 to 5)"],
        ]);
        if (!complete) continue;
        data.rpnInitial = computeRpn(data.severityInitial as number, data.probabilityInitial as number);
        if (data.severityResidual && data.probabilityResidual) {
          data.rpnResidual = computeRpn(data.severityResidual as number, data.probabilityResidual as number);
        }
        add({ key, type: kind, data, refs: [] });
        const control = get("control", "proposed control");
        if (control && !/^(none|n\/a|-|—)$/i.test(control)) {
          const stated = get("control type").toUpperCase();
          const controlKey = `${key} CONTROL`;
          add({
            key: controlKey,
            type: ItemType.RISK_CONTROL,
            data: { description: control, ...(CONTROL_TYPES.includes(stated) ? { controlType: stated } : {}) },
            refs: [key],
            defaults: { controlType: "DESIGN", effectivenessVerified: false },
            note: CONTROL_TYPES.includes(stated) ? undefined : "Control type set to Design. Change it on the record if not.",
          });
        }
      } else {
        put("procedure", get("test case", "test"));
        put("acceptanceCriteria", get("acceptance criteria"));
        const complete = need([
          ["procedure", "Test case"],
          ["acceptanceCriteria", "Acceptance criteria"],
        ]);
        if (complete) add({ key, type: kind, data, refs: splitRefs(get("traces to")) });
      }
    }
  };

  for (const block of doc.content ?? []) {
    if (block.type === "heading") heading = textOf(block).trim();
    if (block.type === "table") readTable(block);
  }
  return { rows, skipped };
}

/** The relationship two record types have, when one points at the other. */
export function linkTypeFor(source: ItemType, target: ItemType): LinkType | null {
  const specific = Object.values(LinkType).find((t) => t !== LinkType.REFERENCES && isValidLink(t, source, target));
  return specific ?? (isValidLink(LinkType.REFERENCES, source, target) ? LinkType.REFERENCES : null);
}
