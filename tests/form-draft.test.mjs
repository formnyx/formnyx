import assert from "node:assert/strict";
import test from "node:test";
import { normalize, types } from "../shared/form.ts";
import { parseDraft, guide } from "../worker/form-draft.ts";

const fixtures = [
  ["Full name", "text", "Jay"],
  ["Message", "textarea", "A question"],
  ["Email", "email", "jay@example.org"],
  ["Telephone", "phone", "+123456789"],
  ["Portfolio", "url", "https://example.org"],
  ["Guests", "number", 2],
  ["Date", "date", "2027-04-03"],
  ["Subscribe", "checkbox", true],
  ["I agree", "consent", true],
  ["Time", "radio", "AM", ["AM", "PM"]],
  ["Meal", "select", "Vegan", ["Vegan", "Other"]],
  ["Days", "checkbox_group", ["Sat"], ["Fri", "Sat"]],
];
const fields = fixtures.map(([label, type, , options]) => ({
  label,
  type,
  options,
  required: true,
}));
const sample = { name: "Workshop", fields };

test("Generated controls accept HTML and API responses for every native type", () => {
  assert.deepEqual(
    fields.map((f) => f.type),
    types,
  );
  assert.deepEqual(guide.properties.fields.items.properties.type.enum, types);
  const draft = parseDraft(JSON.stringify(sample));
  const input = Object.fromEntries(
    draft.fields.map((f, i) => [f.key, fixtures[i][2]]),
  );
  const { payload } = normalize(draft, input);
  assert.deepEqual(JSON.parse(payload), input);
  assert.equal(
    normalize(
      draft,
      { ...input, guests: "2", days: "Sat", i_agree: "on", subscribe: "on" },
      true,
    ).payload,
    payload,
  );
  assert.ok(normalize(draft, { ...input, meal: "Missing" }).errors.meal);
  assert.ok(normalize(draft, { ...input, extra: "Other" }).errors);
});

test("Only content crosses the model boundary, including with multilingual labels and colliding slugs", () => {
  const draft = parseDraft({
    ...sample,
    embed: true,
    origins: ["https://example.com"],
    rules: [{}],
    autoAssign: "someone",
    discoverable: true,
    fields: [
      "姓名",
      "E-mail",
      "E mail",
      "Prototype",
      "Téléphone",
      "123",
      "Submit",
    ].map((label) => ({
      label,
      type: "text",
      key: "constructor",
    })),
  });
  assert.deepEqual(
    draft.fields.map((f) => f.key),
    [
      "field_1",
      "e_mail",
      "e_mail_3",
      "field_4",
      "telephone",
      "field_6",
      "field_7",
    ],
  );
  assert.ok(draft.fields.every((f) => !f.required && !f.options));
  assert.ok(
    draft.hosted &&
      draft.strict &&
      !draft.embed &&
      !draft.discoverable &&
      !draft.rules &&
      !draft.autoAssign,
  );
  assert.deepEqual(draft.origins, []);
  assert.deepEqual(
    parseDraft("```json\n" + JSON.stringify(sample) + "\n```"),
    parseDraft(sample),
  );
});

test("Model spelling variants map to native fields without losing choices", () => {
  const draft = parseDraft({
    ...sample,
    fields: [
      { label: "Contact", type: "Tel", required: "false" },
      { label: "Comment", type: "long text" },
      { label: "Dates", type: "checkbox", options: ["Tue", "Fri"] },
      { label: "Services", type: "multi-select", options: ["A", "B"] },
    ],
  });
  assert.deepEqual(
    draft.fields.map((f) => f.type),
    ["phone", "textarea", "checkbox_group", "checkbox_group"],
  );
  assert.equal(draft.fields[0].required, false);
  assert.deepEqual(draft.fields[2].options, ["Tue", "Fri"]);
});

test("Incomplete, ambiguous, placeholder or sensitive drafts fail without partial forms", () => {
  for (const raw of [
    "",
    "{}{}",
    '{"name":',
    null,
    [],
    { ...sample, name: "<b>Title</b>" },
  ])
    assert.throws(() => parseDraft(raw));
  for (const invalid of [
    [],
    [...fields, ...fields],
    [fields[0], { ...fields[0], label: "FULL   NAME" }],
    [{ type: "radio", label: "Time" }],
    [{ type: "select", label: "Meal", options: ["Veg", " veg "] }],
    [{ type: "file", label: "Resume" }],
    [{ type: "text", label: "Meal", options: ["Veg", "Other"] }],
    [{ type: "text", label: "Name", required: "yes" }],
    ...[
      "Field 1",
      "Question 2",
      "Password",
      "Card number",
      "API key",
      "<script>",
      " ",
    ].map((label) => [{ type: "text", label }]),
  ])
    assert.throws(() => parseDraft({ ...sample, fields: invalid }));
});
