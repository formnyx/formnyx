export function submissionExample(endpoint: string) {
  return `function prepareSubmission(form) {
  const data = new FormData(form);
  data.set("_form_nonce", crypto.randomUUID());
  return async function send() {
    const response = await fetch(${JSON.stringify(endpoint)}, {
      method: "POST",
      credentials: "omit",
      headers: { Accept: "application/json" },
      body: data
    });
    const receipt = await response.json();
    if (!response.ok || receipt.status !== "accepted" || !receipt.id) {
      throw new Error(receipt.error?.message || "Check Inbox before retrying.");
    }
    return receipt;
  };
}
// Once per completed form: const send = prepareSubmission(form);
// Call await send() again only for the same unchanged submission.`;
}
