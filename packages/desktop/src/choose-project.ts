// SPDX-License-Identifier: Apache-2.0
export async function chooseProject(
  choose: () => Promise<string | undefined>,
  gitRoot: (path: string) => string,
  invalid: (error: unknown) => Promise<void>,
): Promise<string | undefined> {
  while (true) {
    const path = await choose();
    if (!path) return undefined;
    try {
      return gitRoot(path);
    } catch (error) {
      await invalid(error);
    }
  }
}
