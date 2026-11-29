// SPDX-License-Identifier: Apache-2.0
export async function lastProject(read: () => Promise<string>, gitRoot: (path: string) => string) {
  try {
    const value: unknown = JSON.parse(await read());
    if (
      typeof value !== "object" ||
      value === null ||
      !("lastProject" in value) ||
      typeof value.lastProject !== "string"
    )
      return undefined;
    return gitRoot(value.lastProject) === value.lastProject ? value.lastProject : undefined;
  } catch {
    return undefined;
  }
}

export async function rememberProject(root: string, write: (contents: string) => Promise<void>) {
  await write(JSON.stringify({ lastProject: root }));
}
