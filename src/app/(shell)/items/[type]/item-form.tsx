"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { useUnsavedWarning } from "@/components/use-unsaved-warning";
import type { FieldConfig } from "@/lib/domain/itemTypes";
import { toEditableHtml } from "@/lib/domain/richText";
import { RichTextEditor } from "@/components/rich-text-editor";

export type ItemFormState = { error?: string };

const inputClass =
  "mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900";

function toDateInputValue(value: unknown): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value as string);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

function FieldInput({
  field,
  defaultValue,
  suggestions,
}: {
  field: FieldConfig;
  defaultValue?: unknown;
  suggestions?: string[];
}) {
  if (field.computed) {
    // Derived from other fields on save (see FieldConfig.computed) — never
    // editable, so there's nothing to submit here, just a preview of the
    // last-saved value (blank until the item is first saved).
    return (
      <div>
        <label className="text-sm font-medium">{field.label}</label>
        <p className="input mt-1 w-full">
          {defaultValue === null || defaultValue === undefined || defaultValue === ""
            ? "Computed on save"
            : String(defaultValue)}
        </p>
        {field.helpText && <p className="mt-1 text-xs text-muted">{field.helpText}</p>}
      </div>
    );
  }

  if (field.kind === "boolean") {
    return (
      <div className="flex items-center gap-2">
        <input
          id={field.key}
          name={field.key}
          type="checkbox"
          defaultChecked={Boolean(defaultValue)}
          className="h-4 w-4"
        />
        <label htmlFor={field.key} className="text-sm font-medium">
          {field.label}
        </label>
      </div>
    );
  }

  const label = (
    <label htmlFor={field.key} className="text-sm font-medium">
      {field.label}
      {field.required && <span className="text-red-500"> *</span>}
    </label>
  );

  if (field.kind === "select" || (field.kind === "number" && field.options)) {
    return (
      <div>
        {label}
        <select
          id={field.key}
          name={field.key}
          required={field.required}
          defaultValue={defaultValue === null || defaultValue === undefined ? "" : String(defaultValue)}
          className={`${inputClass} bg-white`}
        >
          <option value="" disabled>
            Select…
          </option>
          {field.options?.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {field.helpText && <p className="mt-1 text-xs text-muted">{field.helpText}</p>}
      </div>
    );
  }

  if (field.kind === "textarea") {
    return (
      <div>
        {label}
        <div className="mt-1">
          <RichTextEditor
            id={field.key}
            name={field.key}
            defaultValue={toEditableHtml(defaultValue)}
            required={field.required}
          />
        </div>
        {field.helpText && <p className="mt-1 text-xs text-muted">{field.helpText}</p>}
      </div>
    );
  }

  // Note: field.kind === "url" intentionally renders as a plain text input,
  // not type="url" — the browser's native URL validation requires a full
  // scheme (https://...) and silently blocks submission otherwise, which is
  // exactly the "it won't let me save the link" bug this avoids. The scheme
  // is normalized server-side instead (see lib/domain/itemForm.ts).
  const inputType = field.kind === "date" ? "date" : field.kind === "number" ? "number" : "text";
  const value = field.kind === "date" ? toDateInputValue(defaultValue) : ((defaultValue as string | number) ?? "");
  const datalistId = suggestions?.length ? `${field.key}-suggestions` : undefined;

  return (
    <div>
      {label}
      <input
        id={field.key}
        name={field.key}
        type={inputType}
        inputMode={field.kind === "url" ? "url" : undefined}
        required={field.required}
        defaultValue={value}
        list={datalistId}
        autoComplete="off"
        className={inputClass}
      />
      {datalistId && (
        <datalist id={datalistId}>
          {suggestions!.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      {field.helpText && <p className="mt-1 text-xs text-muted">{field.helpText}</p>}
    </div>
  );
}

/** Repeatable name+link rows, submitted as same-named fields
 * (attachmentName[]/attachmentUrl[]) so the server can zip them by position. */
function AttachmentFields() {
  const [rowIds, setRowIds] = useState<number[]>([]);
  const nextId = useRef(0);

  return (
    <div className="rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
      <p className="text-sm font-medium">Attachments (optional)</p>
      <p className="mt-1 text-xs text-muted">
        Reference links — Google Docs, etc. You can also add these later from the item&rsquo;s
        page.
      </p>

      {rowIds.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {rowIds.map((id) => (
            <div key={id} className="flex gap-2">
              <input name="attachmentName" placeholder="Name" className={inputClass} />
              <input name="attachmentUrl" placeholder="docs.google.com/…" className={inputClass} />
              <button
                type="button"
                onClick={() => setRowIds((rows) => rows.filter((r) => r !== id))}
                className="shrink-0 self-start text-xs text-muted underline-offset-2 hover:underline"
                aria-label="Remove attachment row"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => setRowIds((rows) => [...rows, nextId.current++])}
        className="mt-3 text-sm underline-offset-2 hover:underline"
      >
        + Add attachment
      </button>
    </div>
  );
}

/** Repeatable label+value rows for ad-hoc fields not covered by this type's
 * fixed schema (e.g. a one-off "Date"), submitted as same-named fields
 * (customFieldLabel[]/customFieldValue[]) so the server can zip them by
 * position — same pattern as AttachmentFields above. */
function CustomFieldFields() {
  const [rowIds, setRowIds] = useState<number[]>([]);
  const nextId = useRef(0);

  return (
    <div className="rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
      <p className="text-sm font-medium">Additional fields (optional)</p>
      <p className="mt-1 text-xs text-muted">
        Anything this form doesn&rsquo;t already ask for — a label and a value. You can also add
        these later from the item&rsquo;s page.
      </p>

      {rowIds.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {rowIds.map((id) => (
            <div key={id} className="flex gap-2">
              <input name="customFieldLabel" placeholder="Label, e.g. Date" className={inputClass} />
              <textarea
                name="customFieldValue"
                placeholder="Value"
                rows={1}
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => setRowIds((rows) => rows.filter((r) => r !== id))}
                className="shrink-0 self-start text-xs text-muted underline-offset-2 hover:underline"
                aria-label="Remove field row"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => setRowIds((rows) => [...rows, nextId.current++])}
        className="mt-3 text-sm underline-offset-2 hover:underline"
      >
        + Add field
      </button>
    </div>
  );
}

export function ItemForm({
  fields,
  action,
  defaultValues,
  submitLabel,
  allowAttachments = false,
  allowCustomFields = false,
  cancelHref,
  linkPicker,
  fieldSuggestions,
  baseVersion,
}: {
  fields: FieldConfig[];
  action: (prevState: ItemFormState, formData: FormData) => Promise<ItemFormState>;
  defaultValues?: Record<string, unknown>;
  submitLabel: string;
  allowAttachments?: boolean;
  allowCustomFields?: boolean;
  cancelHref?: string;
  linkPicker?: React.ReactNode;
  baseVersion?: number;
  fieldSuggestions?: Record<string, string[]>;
}) {
  const [state, formAction, pending] = useActionState(action, {});

  const [dirty, setDirty] = useState(false);
  useUnsavedWarning(dirty && !pending);

  return (
    <form
      className="flex max-w-2xl flex-col gap-4"
      onInput={() => setDirty(true)}
      action={formAction}
      // React resets a form after its action; refusing keeps what was typed
      // when the server rejects a field.
      onReset={(e) => e.preventDefault()}
    >
      {baseVersion !== undefined && <input type="hidden" name="baseVersion" value={baseVersion} />}
      {fields.map((field) => (
        <FieldInput
          key={field.key}
          field={field}
          defaultValue={defaultValues?.[field.key]}
          suggestions={fieldSuggestions?.[field.key]}
        />
      ))}

      {allowCustomFields && <CustomFieldFields />}
      {allowAttachments && <AttachmentFields />}
      {linkPicker}

      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-primary"
        >
          {pending ? "Saving…" : submitLabel}
        </button>
        {cancelHref && (
          <Link href={cancelHref} className="text-sm text-muted hover:underline">
            Cancel
          </Link>
        )}
      </div>
    </form>
  );
}
