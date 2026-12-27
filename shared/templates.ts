import { schema, type Field, type Config } from "./form.ts";
import { z } from "zod";
export const base: Config = {
  name: "Contact us",
  description: "Leave a message and we’ll be in touch.",
  success: "Thanks for reaching out.",
  submit: "Send message",
  theme: "system",
  hosted: true,
  embed: false,
  strict: true,
  origins: [],
  autoAssign: null,
  fields: [
    { label: "Full name", key: "name", type: "text", required: true },
    { label: "Email address", key: "email", type: "email", required: true },
    { label: "Message", key: "message", type: "textarea", required: true },
  ],
};

const [person, email, message] = base.fields;
const field = (
  key: string,
  label: string,
  type: Field["type"] = "text",
  required = true,
): Field => ({ key, label, type, required });
const pick = (key: string, label: string, options: string[]): Field => ({
  ...field(key, label, "select"),
  options,
});
const hosted = (
  name: string,
  description: string,
  submit: string,
  fields: Field[],
): Config => ({
  ...base,
  name,
  description,
  submit,
  fields,
  success: "Thank you. Your response has been received.",
});
export const templates: Record<string, Config> = {
  Contact: base,
  Waitlist: {
    ...base,
    name: "Join our waitlist",
    description: "Be the first to hear when we launch.",
    submit: "Join waitlist",
    fields: [base.fields[1]],
  },
  Feedback: {
    ...base,
    name: "Share feedback",
    description: "How did we do?",
    submit: "Share feedback",
    fields: [
      {
        key: "rating",
        label: "Experience",
        type: "radio",
        required: true,
        options: ["Great", "Good", "Needs work"],
      },
      base.fields[2],
    ],
  },
  Quote: {
    ...base,
    name: "Request a quote",
    description: "Tell us about your project.",
    submit: "Request quote",
    fields: [
      ...base.fields,
      {
        key: "budget",
        label: "Estimated budget",
        type: "number",
        required: false,
      },
    ],
  },
  Survey: {
    ...base,
    name: "Quick survey",
    description: "Help us plan what’s next.",
    submit: "Submit response",
    fields: [
      {
        key: "channel",
        label: "How did you find us?",
        type: "select",
        required: true,
        options: ["Search", "Social media", "Referral", "Other"],
      },
      base.fields[2],
    ],
  },

  "Event registration": hosted(
    "Reserve your seat",
    "Select how you plan to attend.",
    "Register",
    [
      person,
      email,
      pick("attendance", "Attendance", ["In person", "Online"]),
      field("questions", "Questions for the speakers", "textarea", false),
    ],
  ),
  "Bug report": hosted(
    "Report a bug",
    "Help us reproduce the issue. Leave out passwords and private data.",
    "Report bug",
    [
      field("summary", "What went wrong?"),
      field("steps", "Steps to reproduce", "textarea"),
      field("expected", "What did you expect?", "textarea"),
      field("browser", "Browser and version", "text", false),
      { ...email, required: false },
    ],
  ),
  "Feature request": hosted(
    "Request a feature",
    "Tell the product team about a problem.",
    "Send idea",
    [
      field("idea", "Feature idea"),
      field("problem", "What would this help you do?", "textarea"),
      field("workaround", "Current workaround", "textarea", false),
    ],
  ),
  "Job application": hosted(
    "Apply to join us",
    "Tell us what you would like to work on.",
    "Apply",
    [
      person,
      email,
      field("role", "Role"),
      field("portfolio", "Portfolio URL", "url", false),
      field("motivation", "Why this role?", "textarea"),
    ],
  ),
  "Project brief": hosted(
    "Start a project",
    "Give us a few details about your goals.",
    "Send brief",
    [
      person,
      email,
      field("company", "Organization"),
      field("goals", "Goals and deliverables", "textarea"),
      field("deadline", "Target date", "date", false),
    ],
  ),
  Newsletter: hosted(
    "Get product news",
    "Sign up for our product updates.",
    "Sign up",
    [email, field("subscribe", "I agree to receive email updates", "consent")],
  ),
  "Support ticket": {
    ...hosted(
      "Get support",
      "Describe the issue without sharing credentials.",
      "Open ticket",
      [
        email,
        pick("topic", "Topic", ["Account", "Billing", "Technical", "Other"]),
        field("subject", "Subject"),
        message,
      ],
    ),
    rules: [
      {
        field: "topic",
        op: "equals",
        value: "Billing",
        action: "tag",
        target: "Billing",
      },
    ],
  },
  "Refund request": hosted(
    "Request a refund",
    "Provide your order reference only. Never enter card or bank details.",
    "Request review",
    [
      email,
      field("reference", "Order reference"),
      pick("reason", "Reason", [
        "Duplicate order",
        "Item issue",
        "Changed my mind",
        "Other",
      ]),
      { ...message, required: false },
    ],
  ),
  "Book a demo": hosted(
    "Schedule a demo",
    "We will confirm availability by email.",
    "Request demo",
    [
      person,
      email,
      field("company", "Company"),
      field("date", "Preferred day", "date"),
      field("timezone", "Time zone"),
    ],
  ),
  "Volunteer signup": hosted(
    "Join the volunteer team",
    "Tell us where you can help.",
    "Volunteer",
    [
      person,
      email,
      {
        ...field("interests", "Areas of interest", "checkbox_group"),
        options: ["Events", "Outreach", "Mentoring", "Operations"],
      },
      field("availability", "Availability"),
    ],
  ),
  "Product research": hosted(
    "Research participants",
    "Let us know how you use the product.",
    "Join research",
    [
      email,
      pick("frequency", "How often do you use it?", [
        "Daily",
        "Weekly",
        "Monthly",
        "Rarely",
      ]),
      field("goal", "Main use case", "textarea"),
      field("permission", "You may contact me about research", "consent"),
    ],
  ),
  "Speaker proposal": hosted(
    "Propose a talk",
    "Share a session idea for our next event.",
    "Submit proposal",
    [
      person,
      email,
      field("title", "Talk title"),
      field("abstract", "Session abstract", "textarea"),
      pick("level", "Audience", ["Beginner", "Intermediate", "Advanced"]),
    ],
  ),
  Endpoint: {
    ...base,
    name: "Website form",
    description: "",
    hosted: false,
    strict: false,
    fields: [],
  },
};

// Project bindings and publication settings never travel between installations.
export function blueprint(config: Config) {
  const {
    name,
    description,
    fields,
    success,
    submit,
    theme,
    rules,
    strict,
    hosted,
  } = schema.parse(config);
  return {
    version: 1,
    form: {
      name,
      description,
      fields,
      success,
      submit,
      theme,
      rules,
      strict,
      hosted,
    },
  };
}
export function importBlueprint(input: unknown) {
  const { form } = z
    .object({ version: z.literal(1), form: z.record(z.string(), z.unknown()) })
    .strict()
    .parse(input);
  return schema.parse({ ...form, autoAssign: null, origins: [], embed: false });
}
