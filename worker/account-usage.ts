export type UsageConfig = {
  USAGE_ACCOUNT_ID?: string;
  USAGE_ANALYTICS_TOKEN?: string;
  USAGE_PLAN?: string;
  USAGE_BILLING_DAY?: string;
  USAGE_EMAIL_DAILY_LIMIT?: string;
};
export function cycleStart(now: number, day: number) {
  const date = new Date(now);
  const start = (offset: number) => {
    const y = date.getUTCFullYear(),
      m = date.getUTCMonth() + offset;
    return Date.UTC(
      y,
      m,
      Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()),
    );
  };
  return start(0) > now ? start(-1) : start(0);
}
export async function accountUsage(
  env: UsageConfig,
  now: number,
  request = fetch,
) {
  const { USAGE_ACCOUNT_ID: id, USAGE_ANALYTICS_TOKEN: token } = env;
  const paid = env.USAGE_PLAN === "paid";
  const connected = !!token && !!id && /^[a-f0-9]{32}$/i.test(id);
  const day = Number(env.USAGE_BILLING_DAY);
  const billingDay =
    Number.isInteger(day) && day >= 1 && day <= 31 ? day : null;
  const start = Math.floor(now / 86400000) * 86400000;
  const period = paid && billingDay ? cycleStart(now, billingDay) : start;
  const cap = Number(env.USAGE_EMAIL_DAILY_LIMIT);
  const dailyLimit = Number.isSafeInteger(cap) && cap > 0 ? cap : null;
  async function query(
    dataset: string,
    fields: string,
    from: number,
    extra = "",
  ) {
    if (!connected) return null;
    const filter =
      'datetime_geq:"' +
      new Date(from).toISOString().slice(0, 19) +
      'Z",datetime_leq:"' +
      new Date(now).toISOString().slice(0, 19) +
      'Z"' +
      extra;
    const query = `query Usage { viewer { accounts(filter:{accountTag:"${id}"}){ totals:${dataset}(limit:1,filter:{${filter}}){${fields}} } } }`;
    try {
      const r = await request("https://api.cloudflare.com/client/v4/graphql", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(6000),
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query }),
      });
      if (!r.ok) return null;
      type Result = {
        errors?: unknown[];
        data?: {
          viewer?: {
            accounts?: {
              totals?: { count?: number; sum?: Record<string, number> }[];
            }[];
          };
        };
      };
      const body = (await r.json()) as Result;
      const rows = body.data?.viewer?.accounts?.[0]?.totals;
      if (body.errors?.length || !Array.isArray(rows)) return null;
      if (!rows.length)
        return {
          count: 0,
          sum: {
            requests: 0,
            rowsRead: 0,
            rowsWritten: 0,
            billableOperations: 0,
          },
        };
      return rows[0];
    } catch {
      return null;
    }
  }
  const mail = (from: number) =>
    query(
      "emailSendingAdaptiveGroups",
      "count",
      from,
      ",isVerifiedRecipient:0",
    );
  const [worker, db, queue, today, month] = await Promise.all([
    query("workersInvocationsAdaptive", "sum { requests }", period),
    query("d1AnalyticsAdaptiveGroups", "sum { rowsRead rowsWritten }", period),
    query(
      "queueMessageOperationsAdaptiveGroups",
      "sum { billableOperations }",
      period,
    ),
    mail(start),
    paid && billingDay ? mail(period) : null,
  ]);
  const amount = (n?: number) =>
    typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
  return {
    connected,
    paid,
    billingDay,
    period,
    dailyLimit,
    requests: amount(worker?.sum?.requests),
    reads: amount(db?.sum?.rowsRead),
    writes: amount(db?.sum?.rowsWritten),
    operations: amount(queue?.sum?.billableOperations),
    dailyMail: amount(today?.count),
    cycleMail: amount(month?.count),
  };
}
