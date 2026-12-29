export const emailGuides = {
  E_SENDER_DOMAIN_NOT_AVAILABLE:
    "Use your account’s workers.dev sender with the EMAIL binding or verify your sending domain in Cloudflare.",
  E_SENDER_DOMAIN_NOT_CONFIGURED:
    "Check your sender domain. A workers.dev sender requires the Worker binding. The REST API needs an onboarded domain.",
  E_EMAIL_SENDING_NOT_READY:
    "Cloudflare is still preparing your sender. Wait before testing again.",
  E_RECIPIENT_PLAN_RESTRICTED:
    "Verify this inbox in Cloudflare → Email Service → Email Routing → Destination Addresses, then request another code.",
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
