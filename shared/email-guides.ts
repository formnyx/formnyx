export const emailGuides = {
  E_SENDER_DOMAIN_NOT_AVAILABLE:
    "Connect the sender domain in Cloudflare Email and check its DNS records.",
  E_SENDER_DOMAIN_NOT_CONFIGURED:
    "Finish configuring the sender domain in Cloudflare Email.",
  E_EMAIL_SENDING_NOT_READY:
    "Cloudflare is still preparing your sender. Wait before testing again.",
  E_RECIPIENT_PLAN_RESTRICTED:
    "Choose a verified destination permitted on this account.",
  E_RECIPIENT_NOT_ALLOWED:
    "Verify this recipient in Cloudflare and check the Worker binding restrictions.",
  E_RATE_LIMIT_EXCEEDED:
    "Cloudflare rate limit reached. Wait before requesting another verification.",
  E_RECIPIENT_SUPPRESSED:
    "Check the recipient suppression in Cloudflare or choose another verified inbox.",
  E_VALIDATION_ERROR:
    "Check the sender and recipient addresses before reconnecting.",
  E_FIELD_MISSING: "Reconnect with both sender and recipient addresses.",
  E_ACCOUNT_SUSPENDED:
    "Check the sending account status in Cloudflare before retrying.",
} as const;
