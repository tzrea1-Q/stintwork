// SPDX-License-Identifier: Apache-2.0

type Value = string | number | boolean | string[];
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Validate the actual ACP field IDs and values; labels never go over the wire. */
export function questionContent(
  schema: Record<string, unknown>,
  input: unknown,
): Record<string, Value> | null {
  if (
    !object(input) ||
    !object(schema.properties) ||
    (schema.type !== undefined && schema.type !== "object") ||
    (schema.required != null && !Array.isArray(schema.required))
  )
    return null;
  const properties = schema.properties;
  const normalized: Record<string, unknown> = { ...input };
  // The two providers encode Other as a companion field. Preserve those wire keys.
  for (const [key, property] of Object.entries(properties)) {
    if (!object(property) || typeof normalized[key] !== "string") continue;
    const choices = Array.isArray(property.oneOf)
      ? property.oneOf
      : Array.isArray(property.anyOf)
        ? property.anyOf
        : [];
    const values = Array.isArray(property.enum)
      ? property.enum
      : choices.map((entry: unknown) => (object(entry) ? entry.const : undefined));
    if (!values.length || values.includes(normalized[key])) continue;
    const meta = object(property._meta) && object(property._meta.codex) ? property._meta.codex : {};
    const noteKey = meta.isOther === true ? `${key}_note` : `${key}_custom`;
    if (!object(properties[noteKey]) || properties[noteKey].type !== "string") continue;
    const custom = normalized[key];
    if (normalized[noteKey] !== undefined && normalized[noteKey] !== custom) return null;
    normalized[noteKey] = custom;
    const other = values.find(
      (entry: unknown) => typeof entry === "string" && /^none of the above$/i.test(entry),
    );
    if (meta.isOther === true && other !== undefined) normalized[key] = other;
    else if (
      noteKey.endsWith("_custom") &&
      !(Array.isArray(schema.required) && schema.required.includes(key))
    )
      delete normalized[key];
    else return null;
  }
  if (Object.keys(normalized).some((key) => !Object.hasOwn(properties, key))) return null;
  if (
    Array.isArray(schema.required) &&
    schema.required.some((key) => typeof key !== "string" || !Object.hasOwn(normalized, key))
  )
    return null;
  for (const [key, value] of Object.entries(normalized)) {
    const property = properties[key];
    if (!object(property)) return null;
    const multi = property.type === "array";
    const choices = multi ? property.items : property;
    if (!object(choices)) return null;
    if (
      [choices.enum, choices.oneOf, choices.anyOf].some(
        (value) => value != null && !Array.isArray(value),
      )
    )
      return null;
    const options = Array.isArray(choices.enum)
      ? choices.enum
      : (Array.isArray(choices.oneOf)
          ? choices.oneOf
          : Array.isArray(choices.anyOf)
            ? choices.anyOf
            : []
        ).map((option: unknown) => (object(option) ? option.const : undefined));
    const constrained =
      Array.isArray(choices.enum) || Array.isArray(choices.oneOf) || Array.isArray(choices.anyOf);
    const matches = (item: unknown) => !constrained || options.includes(item);
    if (property.type === "string") {
      if (typeof value !== "string" || !matches(value)) return null;
      const length = [...value].length;
      if (typeof property.minLength === "number" && length < property.minLength) return null;
      if (typeof property.maxLength === "number" && length > property.maxLength) return null;
      if (property.format === "email" && !/^[^\s@]+@[^\s@]+$/.test(value)) return null;
      if (property.format === "uri") {
        try {
          new URL(value);
        } catch {
          return null;
        }
      }
      if (property.format === "date") {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
        const date = new Date(`${value}T00:00:00Z`);
        if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
      }
      if (property.format === "date-time") {
        if (
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ||
          Number.isNaN(Date.parse(value))
        )
          return null;
        const day = value.slice(0, 10);
        const date = new Date(`${day}T00:00:00Z`);
        if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
      }
      if (
        property.format != null &&
        !["email", "uri", "date", "date-time"].includes(String(property.format))
      )
        return null;
      if (typeof property.pattern === "string") {
        try {
          if (!new RegExp(property.pattern, "u").test(value)) return null;
        } catch {
          return null;
        }
      }
    } else if (multi) {
      if (
        !Array.isArray(value) ||
        value.some((item) => typeof item !== "string" || !matches(item)) ||
        new Set(value).size !== value.length
      )
        return null;
      if (typeof property.minItems === "number" && value.length < property.minItems) return null;
      if (typeof property.maxItems === "number" && value.length > property.maxItems) return null;
    } else if (property.type === "boolean") {
      if (typeof value !== "boolean" || !matches(value)) return null;
    } else if (property.type === "number" || property.type === "integer") {
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        (property.type === "integer" && !Number.isInteger(value)) ||
        !matches(value)
      )
        return null;
      if (typeof property.minimum === "number" && value < property.minimum) return null;
      if (typeof property.maximum === "number" && value > property.maximum) return null;
    } else return null;
  }
  return normalized as Record<string, Value>;
}
