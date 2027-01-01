import { z } from "zod";
import { choices, field, schema, types } from "../shared/form.ts";

export const textInstruction =
  "Compact form JSON in the user's language. Match all requested fields exactly. Use native types, concise labels and specific button text. Omit required unless true. Include unique options for select, radio and checkbox_group only. No secrets, payment details or markup.";

export const instruction =
  'Return compact JSON only, in the requested language. Follow the brief exactly. Example: {"name":"RSVP","description":"Join us","fields":[{"label":"Email","type":"email","required":true},{"label":"Session","type":"radio","options":["AM","PM"]}],"submit":"Register","success":"You’re registered","theme":"light"}. Use 1-15 distinct fields. Omit required when false. Types: ' +
  types.join(",") +
  ". Options only for radio,select,checkbox_group. Light or dark theme. No markup, secrets or payment details.";

// Keep the model contract smaller than a Formnyx configuration. Only the
// server assigns field identifiers, publishing policy and integration settings.
const text = { type: "string" };
export const guide = {
  type: "object",
  additionalProperties: false,
  required: ["name", "fields", "submit", "success"],
  properties: {
    name: text,
    description: text,
    submit: text,
    success: text,
    theme: { type: "string", enum: ["light", "dark"] },
    fields: {
      type: "array",
      minItems: 1,
      maxItems: 15,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "type"],
        properties: {
          label: text,
          type: { type: "string", enum: types },
          required: { type: "boolean" },
          options: { type: "array", items: text },
        },
      },
    },
  },
};

// Normalize only unambiguous spellings. Unsupported controls must never
// silently become free-text inputs or lose their choice constraints.
const aliases = new Map([
  ["tel", "phone"],
  ["telephone", "phone"],
  ["phone_number", "phone"],
  ["email_address", "email"],
  ["e_mail", "email"],
  ["text_area", "textarea"],
  ["long_text", "textarea"],
  ["short_text", "text"],
  ["dropdown", "select"],
  ["radio_group", "radio"],
  ["checkboxes", "checkbox_group"],
  ["multiselect", "checkbox_group"],
  ["multi_select", "checkbox_group"],
]);
const nativeType = z
  .string()
  .transform((value) => {
    const type = value.trim().toLowerCase().replace(/[ -]+/g, "_");
    return aliases.get(type) ?? type;
  })
  .pipe(field.shape.type);
const suggestion = z.object({
  name: z.string(),
  description: z.string().default(""),
  fields: z
    .array(
      field
        .omit({ key: true })
        .extend({
          type: nativeType,
          required: z
            .union([
              z.boolean(),
              z.enum(["true", "false"]).transform((v) => v === "true"),
            ])
            .default(false),
        })
        .strip(),
    )
    .min(1)
    .max(15),
  submit: z.string().default("Submit"),
  success: z.string().default("Thanks for your response."),
  theme: z.enum(["light", "dark", "system"]).default("light"),
});

const unsafeCopy =
  /<\/?[a-z][^>]*>|[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e]|\b(?:passwords?|passcodes?|cvv|cvc|(?:credit|debit) card number|card number|api key|private key|seed phrase|social security number|one[- ]time (?:code|password))\b/iu;
const placeholder =
  /^(?:field|question|option|label|untitled|lorem ipsum)(?:\s*#?\d+)?[.?!]?$/i;
export function parseDraft(raw: unknown) {
  if (typeof raw === "string") {
    const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(raw.trim());
    raw = JSON.parse(fenced?.[1] ?? raw);
  }
  const draft = suggestion.parse(raw);
  const labels = new Set<string>(),
    keys = new Set<string>();
  const norm = (s: string) =>
    s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const copy = [draft.name, draft.description, draft.submit, draft.success];
  const fields = draft.fields.map(({ label, type, required, options }, i) => {
    const id = norm(label);
    if (labels.has(id)) throw Error("Repeated label");
    labels.add(id);
    copy.push(label);
    const base = id
      .normalize("NFKD")
      .replace(/\p{Mark}/gu, "")
      .replace(/[^a-z0-9]+/g, "_")
      .slice(0, 56)
      .replace(/^_+|_+$/g, "");
    let key =
      /^[a-z]/.test(base) &&
      ![
        "constructor",
        "prototype",
        "submit",
        "action",
        "reset",
        "elements",
        "method",
        "length",
      ].includes(base)
        ? base
        : "field_" + (i + 1);
    while (keys.has(key)) key += "_" + (i + 1);
    keys.add(key);
    if (options?.length && type === "checkbox") type = "checkbox_group";
    if (!choices(type)) {
      if (options?.length) throw Error("Unexpected choices");
      return { key, label, type, required };
    }
    if (!options?.length || new Set(options.map(norm)).size !== options.length)
      throw Error("Invalid choices");
    copy.push(...options);
    return { key, label, type, required, options };
  });
  if (
    copy.some(
      (value) => unsafeCopy.test(norm(value)) || placeholder.test(norm(value)),
    )
  )
    throw Error("Review generated copy");
  return schema.parse({
    ...draft,
    fields,
    hosted: true,
    embed: false,
    strict: true,
    discoverable: false,
    origins: [],
    autoAssign: null,
  });
}
