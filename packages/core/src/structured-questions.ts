// SPDX-License-Identifier: Apache-2.0

export type StructuredQuestion = {
  id: string;
  title: string;
  prompt: string;
  options: { value: string | boolean; label: string; description?: string }[];
  multiSelect: boolean;
  allowOther: boolean;
  required: boolean;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Preserve schema property IDs and option values; labels are display-only. */
export function questionsFromSchema(schema: unknown): StructuredQuestion[] {
  const form = record(schema);
  const required = Array.isArray(form.required) ? form.required : [];
  return Object.entries(record(form.properties)).map(([id, value]) => {
    const property = record(value);
    const multiSelect = property.type === "array";
    const choices = multiSelect ? record(property.items) : property;
    const alternatives = Array.isArray(choices.oneOf) ? choices.oneOf : choices.anyOf;
    const options = Array.isArray(alternatives)
      ? alternatives.flatMap((item) => {
          const option = record(item);
          return typeof option.const === "string"
            ? [
                {
                  value: option.const,
                  label: typeof option.title === "string" ? option.title : option.const,
                  ...(typeof option.description === "string"
                    ? { description: option.description }
                    : {}),
                },
              ]
            : [];
        })
      : property.type === "boolean"
        ? [
            { value: true, label: "true" },
            { value: false, label: "false" },
          ]
        : Array.isArray(choices.enum)
          ? choices.enum
              .filter((item): item is string => typeof item === "string")
              .map((item) => ({ value: item, label: item }))
          : [];
    return {
      id,
      title: typeof property.title === "string" ? property.title : id,
      prompt: typeof property.description === "string" ? property.description : "",
      options,
      multiSelect,
      allowOther:
        property.type === "string" &&
        (options.length === 0 ||
          record(record(property._meta).codex).isOther === true ||
          Object.hasOwn(record(form.properties), `${id}_custom`)),
      required: required.includes(id),
    };
  });
}
