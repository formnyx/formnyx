import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { accountUsage, cycleStart } from "../worker/account-usage.ts";

test("new forms inherit project routes, restricted clients receive only matching jobs and pause cancels pending work", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const file of readdirSync("migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    db.exec(readFileSync("migrations/" + file, "utf8"));
  db.exec(`INSERT INTO orgs VALUES('o','Agency');
 INSERT INTO projects VALUES('p','o','Project');
 INSERT INTO forms(id,project,public,name,draft,created) VALUES ('a','p','aa','A','{}',0),('b','p','bb','B','{}',0);
 INSERT INTO versions VALUES('v','a','{}',0),('w','b','{}',0);
 INSERT INTO destinations(id,project,channel,secret,state,created,forms_json) VALUES ('client','p','email','fake','active',0,'["a"]'),('all','p','email','fake','active',0,null),('off','p','email','fake','active',0,'[]');
 INSERT INTO submissions(id,project,form,version,test,payload,created) VALUES ('first','p','a','v',0,'{}',1),('second','p','b','w',0,'{}',2),('test','p','a','v',1,'{}',3);`);
  const pending = () =>
    db
      .prepare(
        "select destination,submission from deliveries where state='pending' order by destination,submission",
      )
      .all()
      .map((r) => [r.destination, r.submission]);
  assert.deepEqual(pending(), [
    ["all", "first"],
    ["all", "second"],
    ["client", "first"],
  ]);
  db.exec("update destinations set forms_json='[]' where id='client'");
  assert.deepEqual(pending(), [
    ["all", "first"],
    ["all", "second"],
  ]);
  assert.equal(
    db.prepare("select state from deliveries where destination='client'").get()
      .state,
    "cancelled",
  );
});
test("account totals use all workers, preserve unknowns and clamp short billing months", async () => {
  const now = Date.UTC(2028, 1, 29, 5);
  assert.equal(cycleStart(now, 31), Date.UTC(2028, 1, 29));
  assert.equal(cycleStart(Date.UTC(2028, 2, 1), 31), Date.UTC(2028, 1, 29));
  let calls = 0;
  const request = async (url, opts) => {
    calls++;
    const { query } = JSON.parse(opts.body);
    assert.equal(url, "https://api.cloudflare.com/client/v4/graphql");
    assert.doesNotMatch(query, /scriptName|databaseId|queueId|private-token/);
    if (query.includes("d1Analytics")) return Response.json({ errors: [{}] });
    return Response.json({
      data: {
        viewer: {
          accounts: [
            {
              totals: [
                { sum: { requests: 412, billableOperations: 29 }, count: 16 },
              ],
            },
          ],
        },
      },
    });
  };
  const missing = await accountUsage({}, now, request);
  assert.equal(missing.requests, null);
  assert.equal(calls, 0);
  const data = await accountUsage(
    {
      USAGE_ACCOUNT_ID: "a".repeat(32),
      USAGE_ANALYTICS_TOKEN: "private-token",
      USAGE_PLAN: "paid",
      USAGE_BILLING_DAY: "31",
    },
    now,
    request,
  );
  assert.equal(data.requests, 412);
  assert.equal(data.reads, null);
  assert.equal(data.dailyMail, 16);
  assert.equal(data.operations, 29);
  assert.equal(calls, 5);
  assert.ok(!JSON.stringify(data).includes("private-token"));
});

test("Free and Paid without a billing day use UTC today and isolate analytics failures", async () => {
  const now = Date.UTC(2028, 5, 16, 18);
  const env = {
    USAGE_ACCOUNT_ID: "f".repeat(32),
    USAGE_ANALYTICS_TOKEN: "private-token",
  };
  for (const plan of ["free", "paid"]) {
    const queries = [];
    const result = await accountUsage(
      { ...env, USAGE_PLAN: plan, USAGE_EMAIL_DAILY_LIMIT: "-1" },
      now,
      async (_, opts) => {
        const { query } = JSON.parse(opts.body);
        queries.push(query);
        if (query.includes("workersInvocations")) throw Error("timeout");
        if (query.includes("emailSending"))
          return Response.json({}, { status: 403 });
        return Response.json({
          data: { viewer: { accounts: [{ totals: [] }] } },
        });
      },
    );
    assert.equal(result.paid, plan === "paid");
    assert.equal(result.billingDay, null);
    assert.equal(result.dailyLimit, null);
    assert.equal(result.cycleMail, null);
    assert.equal(result.dailyMail, null);
    assert.equal(result.requests, null);
    assert.equal(result.reads, 0);
    assert.equal(result.operations, 0);
    assert.equal(queries.length, 4);
    assert.ok(queries.every((q) => q.includes("2028-06-16T00:00:00Z")));
    assert.ok(queries.some((q) => q.includes("sum { billableOperations }")));
    assert.ok(queries.some((q) => q.includes("isVerifiedRecipient:0")));
  }
});
