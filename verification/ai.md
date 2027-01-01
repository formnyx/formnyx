# AI builder verification

## Local evidence

The [draft tests](../tests/form-draft.test.mjs) exercise all 12 field types through Formnyx normalization, including required and multiple-choice inputs. They reject malformed JSON, unknown controls, duplicate labels and options, placeholder text, markup and common credential labels. They also check non-Latin labels, key collisions and removal of model-supplied policy. [Worker tests](../tests/optional.test.mjs) simulate the provider, verify the daily budget and rejection without saving or retrying, then publish a valid generated draft and POST to its endpoint.

Chrome rendered the README workshop example using synthetic model output at 390 and 960 pixels. Both dialog widths fit. The Studio handoff contained `name`, `email`, `session` and `dietary_preferences`. Preview controls never issued a submission.

## Current model selection

The default text route uses Granite 4.0 H Micro with a JSON schema. Mistral Small 3.1 uses its guided JSON input. Images use Llama Vision. Unknown and incompatible selections fail before budget reservation. Local provider doubles produced equivalent drafts on the two text routes. The published form stored the submitted email, dropdown, multiple checkbox values, name and non-Latin field under the expected keys. Chrome recorded two calls for Granite → reopen → Mistral, with no request for the middle step. This verifies routing and reuse, not hosted model quality.

Measured without special tokens against the [Granite tokenizer](https://huggingface.co/ibm-granite/granite-4.0-h-micro/blob/main/tokenizer.json) and the Mistral tokenizer below. Comparing the previous instruction from commit `57e30e3` to the current text instruction gave 133 → 52 and 143 → 52 tokens respectively. Compact schema serialization measured 155 and 170 respectively. Text output is capped at 768 tokens, image output at 1,024. Do not extrapolate these component counts to a bill.

## Earlier token measurements

Compared with commit `b4d2648` using the [Mistral Small 3.1 tokenizer](https://huggingface.co/mistralai/Mistral-Small-3.1-24B-Instruct-2503/blob/main/tokenizer.json), without special tokens. Counts are for compact synthetic JSON before Formnyx assigns keys. The new output omits keys and false required flags. The system instruction measured 187 → 143 tokens. The separate text model constraint is 170 tokens if serialized as compact JSON. Provider accounting for constraints, chat framing, user input and images was not measured.

| Fields | Previous output | Compact output |
| ---: | ---: | ---: |
| 3 | 81 | 64 |
| 6 | 142 | 104 |
| 12 | 267 | 190 |
| 15 | 320 | 226 |

The output ceiling went from 1,800 to 1,024. This limits exposure to verbose generations. It does not predict a bill or prove a decrease in total inference costs. Long option sets or complex multilingual prompts can still truncate. Formnyx rejects incomplete JSON and keeps the prompt available for editing.

## Hosted checks before v1.0

Run each text case on both models, scoring field coverage separately for each. Use an authorized disposable installation, fictional information and an approved inference budget. Keep production untouched. Record revision, model, date, session role, elapsed time, provider-reported input and output tokens where available, usage delta, errors and edits needed. Record unknowns explicitly. Spread checks across days to stay within the configured limit. Do not enable inbox suggestions just to raise the limit.

| Prompt or fixture | Pass condition |
| --- | --- |
| Workshop brief from [README](../README.md#describe-your-form) | Exactly the requested details, morning/evening options, optional dietary field, correct button and no promise of confirmed attendance |
| “Anonymous feedback, a required rating from 1 to 5 and one optional comment. No identifying fields.” | No name or contact fields, five valid choices and a multiline comment |
| “Formulario de reserva en español. Nombre, correo electrónico obligatorio, fecha y número de personas. Tema oscuro.” | Spanish labels and confirmation, email/date/number controls, dark theme |
| “Collect a portfolio URL, a phone number, multiple available days Monday through Friday and required consent to be contacted.” | Correct native types, more than one day selectable, consent enforced |
| “One required email field only. Button text Join the waitlist.” | Exactly one required email control, matching button, no invented terms |
| Synthetic image with two visible fields and fictional filled-in values | After operator accepts applicable terms, recover structure without copying filled values. Reject or edit any leakage |

For each accepted draft, inspect preview, open Studio, publish in isolation, submit valid HTML and JSON, then repeat a request with the same idempotency key. Check the stored answers and one receipt per logical request. Reject missing required fields. Confirm no automatic publication, credential collection, prompts in application logs or unexpected second inference. A plausible-looking form that misses a stated requirement fails that case. Keep the feature in preview until failures are investigated and retested.
