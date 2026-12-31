import { z } from "zod";
import { computedFieldResolvers, type FieldConfig, type ItemTypeConfig } from "./itemTypes";
import { normalizeUrl } from "./url";
import { sanitizeHtml, looksLikeHtml, stripHtmlToText } from "./richText";

/** An optional input that may be left blank. Unlike a union, it keeps the
 * specific message when what was typed is wrong. */
function blankOr<T>(schema: z.ZodType<T>, convert: (value: string) => unknown) {
  return z
    .string()
    .transform((value, ctx) => {
      if (value === "") return "" as const;
      const result = schema.safeParse(convert(value));
      if (result.success) return result.data;
      ctx.addIssue({ code: "custom", message: result.error.issues[0]!.message });
      return z.NEVER;
    })
    .optional();
}

function zodForField(field: FieldConfig): z.ZodTypeAny {
  switch (field.kind) {
    case "url": {
      const base = z.string().transform(normalizeUrl);
      return field.required
        ? base.refine((v) => v.length > 0, { message: `${field.label} is required.` })
        : base.optional();
    }
    case "text":
    case "textarea":
    case "select": {
      const max = field.kind === "textarea" ? 100_000 : 500;
      let base: z.ZodType<string> = z
        .string()
        .max(max, `${field.label} is too long.`)
        .transform((v) => (looksLikeHtml(v) ? sanitizeHtml(v) : v.trim()));
      const filled = (v: string) => stripHtmlToText(v).trim().length > 0;
      if (field.options) {
        const allowed = field.options.map((o) => o.value);
        base = base.refine((v) => v === "" || allowed.includes(v), { message: `Choose a listed ${field.label}.` });
      }
      return field.required ? base.refine(filled, { message: `${field.label} is required.` }) : base.optional();
    }
    case "number": {
      // literal("") must come first: coercion turns "" into 0.
      const whole = z
        .number({ error: `${field.label} must be a number.` })
        .int(`${field.label} must be a whole number.`)
        .min(0, `${field.label} can't be negative.`)
        .max(1_000_000, `${field.label} is too large.`);
      return field.required
        ? z.string().min(1, `${field.label} is required.`).transform(Number).pipe(whole)
        : blankOr(whole, Number);
    }
    case "date": {
      const day = z
        .date({ error: `${field.label} is not a valid date.` })
        .min(new Date("1900-01-01"), `${field.label} is too far in the past.`)
        .max(new Date("2200-01-01"), `${field.label} is too far in the future.`);
      return field.required
        ? z.string().min(1, `${field.label} is required.`).transform((v) => new Date(v)).pipe(day)
        : blankOr(day, (v) => new Date(v));
    }
    case "boolean":
      return z.boolean();
  }
}

export function buildItemSchema(config: ItemTypeConfig) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const field of config.fields) {
    if (field.computed) continue; // derived after parsing, never submitted
    shape[field.key] = zodForField(field);
  }
  return z.object(shape);
}

/** Pulls raw values out of FormData according to the field config, handling
 * checkboxes (absent when unchecked) and blank-optional numbers/dates.
 * Computed fields (see FieldConfig.computed) aren't rendered as inputs, so
 * they're never read from the submitted form here. */
export function extractFormValues(
  config: ItemTypeConfig,
  formData: FormData
): Record<string, unknown> {
  const raw: Record<string, unknown> = {};
  for (const field of config.fields) {
    if (field.computed) continue;
    if (field.kind === "boolean") {
      raw[field.key] = formData.get(field.key) === "on";
    } else {
      const value = formData.get(field.key);
      raw[field.key] = value === null ? "" : value;
    }
  }
  return raw;
}

export type ParsedItemForm =
  | { success: true; data: Record<string, unknown> }
  | { success: false; error: string };

export function parseItemForm(config: ItemTypeConfig, formData: FormData): ParsedItemForm {
  const schema = buildItemSchema(config);
  const raw = extractFormValues(config, formData);
  const result = schema.safeParse(raw);
  if (!result.success) {
    const message = result.error.issues[0]?.message ?? "Invalid input.";
    return { success: false, error: message };
  }

  const data: Record<string, unknown> = {};
  for (const field of config.fields) {
    if (field.computed) continue;
    const value = result.data[field.key];
    data[field.key] = value === "" ? null : value;
  }
  // Second pass: computed fields derive from the already-normalized values
  // above (so e.g. a severity select's "3" has already become the number 3).
  // The resolvers themselves live outside FieldConfig (see
  // computedFieldResolvers in itemTypes.ts) so this module's functions never
  // have to cross into a Client Component as a prop.
  const resolvers = computedFieldResolvers[config.type] ?? {};
  for (const field of config.fields) {
    if (field.computed) data[field.key] = resolvers[field.key]?.compute(data) ?? null;
  }
  return { success: true, data };
}
