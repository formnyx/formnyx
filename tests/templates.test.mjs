import test from "node:test";
import assert from "node:assert/strict";
import { schema, normalize } from "../shared/form.ts";
import { templates, blueprint, importBlueprint } from "../shared/templates.ts";
for (const [name, d] of Object.entries(templates))
  test("Template " + name + " validates and round trips", () => {
    const config = schema.parse(d);
    const values = Object.fromEntries(
      config.fields.map((f) => [
        f.key,
        f.type === "checkbox_group"
          ? [f.options[0]]
          : (f.options?.[0] ??
            {
              consent: true,
              email: "qa@example.org",
              url: "https://example.org",
              date: "2027-01-10",
              number: 12,
            }[f.type] ??
            "Sample"),
      ]),
    );
    assert.ok(normalize(config, values).payload);
    const exported = blueprint({
      ...config,
      origins: ["https://private.example"],
      autoAssign: "private-user-id",
      embed: true,
    });
    assert.ok(
      !JSON.stringify(exported).includes("private-user-id") &&
        !JSON.stringify(exported).includes("private.example"),
    );
    assert.deepEqual(
      importBlueprint(JSON.parse(JSON.stringify(exported))),
      config,
    );
  });
test("Unsupported or malformed templates cannot be imported", () => {
  assert.throws(() => importBlueprint({ version: 2, form: templates.Contact }));
  assert.throws(() =>
    importBlueprint({
      version: 1,
      form: { ...templates.Contact, token: "private" },
    }),
  );
});

test("normalize pasted origins without silently removing access restrictions", () => {
  const config = Object.values(templates)[0];
  const parse = (...origins) => schema.parse({ ...config, origins }).origins;
  assert.deepEqual(
    parse(" https://WWW.Example.org:443/ ", "", "https://www.example.org"),
    ["https://www.example.org"],
  );
  assert.deepEqual(parse("https://[::1]:9443"), ["https://[::1]:9443"]);
  assert.deepEqual(parse(), []);
  for (const value of [
    " ",
    "https://*.example.org",
    "http://example.org",
    "https://example.org/page",
    "https://example.org?token=demo",
    "https://user@example.org",
  ])
    assert.throws(() => parse(value));
});
