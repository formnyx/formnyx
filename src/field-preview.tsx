import { choices, type Field } from "../shared/form";
export function Input({ field: f }: { field: Field }) {
  const props = { name: f.key, required: f.required };
  if (choices(f.type) && f.type !== "select")
    return (
      <fieldset>
        <legend>{f.label}</legend>
        {f.options?.map((o, i) => (
          <label className="check" key={i}>
            <input
              name={f.key}
              type={f.type === "radio" ? "radio" : "checkbox"}
              value={o}
            />
            {o}
          </label>
        ))}
      </fieldset>
    );
  if (["consent", "checkbox"].includes(f.type))
    return (
      <label className="check">
        <input {...props} type="checkbox" />
        {f.label}
      </label>
    );
  return (
    <label>
      {f.label}
      {f.required ? " *" : ""}
      {f.type === "textarea" ? (
        <textarea {...props} rows={4} />
      ) : f.type === "select" ? (
        <select {...props}>
          <option value="">Select…</option>
          {f.options?.map((o, i) => (
            <option key={i}>{o}</option>
          ))}
        </select>
      ) : (
        <input {...props} type={f.type === "phone" ? "tel" : f.type} />
      )}
    </label>
  );
}
