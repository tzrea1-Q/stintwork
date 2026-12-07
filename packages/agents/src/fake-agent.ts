// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { isAbsolute, resolve } from "node:path";
import { Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import {
  AgentSideConnection,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type SessionUpdate,
  type ElicitationSchema,
} from "@agentclientprotocol/sdk";
import type { FakeAgentStep } from "./testing.js";
import { toAcpReadable } from "./stdio.js";
import { fakeAgentProfiles } from "./profiles.js";

const script: FakeAgentStep[] = JSON.parse(process.env.STINTWORK_FAKE_SCRIPT ?? "[]");
const handoff: FakeAgentStep[] = JSON.parse(process.env.STINTWORK_FAKE_HANDOFF ?? "[]");
const options = JSON.parse(process.env.STINTWORK_FAKE_OPTIONS ?? "{}");
if (options.ignoreSigterm) {
  process.on("SIGTERM", () => {});
  setInterval(() => {}, 1000);
}
const profile = fakeAgentProfiles[(options.profile ?? "codex") as keyof typeof fakeAgentProfiles];
const briefs = new Map<
  string,
  {
    cwd: string;
    prompts: number;
    mode: string | null;
    model?: string;
    reasoning_effort?: string;
    speed?: string;
  }
>();
const settings = (brief: {
  mode: string | null;
  model?: string;
  reasoning_effort?: string;
  speed?: string;
}) => [
  {
    id: options.settingsCategories ? "vendor-mode" : "mode",
    ...(options.settingsCategories ? { category: "mode" } : {}),
    name: "Mode",
    type: "select" as const,
    currentValue: brief.mode ?? "workspace-write",
    options: ["read-only", "workspace-write", "agent"].map((value) => ({ value, name: value })),
  },
  {
    id: options.settingsCategories ? "vendor-model" : "model",
    ...(options.settingsCategories ? { category: "model" } : {}),
    name: "Model",
    type: "select" as const,
    currentValue: brief.model ?? "model-a",
    options: ["model-a", "model-b"].map((value) => ({ value, name: value })),
  },
  {
    id: options.settingsCategories ? "vendor-effort" : "reasoning_effort",
    ...(options.settingsCategories ? { category: "thought_level" } : {}),
    name: "Effort",
    type: "select" as const,
    currentValue: brief.reasoning_effort ?? "low",
    options: ["low", "high"].map((value) => ({ value, name: value })),
  },
  {
    id: "fast-mode",
    name: "Speed",
    type: "select" as const,
    currentValue: brief.speed ?? "off",
    options: ["off", "on"].map((value) => ({ value, name: value })),
  },
];
const turns = new Map<string, AbortController>();
const modes =
  profile.capabilities.defaultMode === null
    ? undefined
    : {
        currentModeId: profile.capabilities.defaultMode,
        availableModes: profile.capabilities.modes.map((id) => ({ id, name: id })),
      };

new AgentSideConnection(
  (client) => ({
    async initialize(request) {
      assert.equal(request.protocolVersion, PROTOCOL_VERSION);
      if (options.expectElicitation)
        assert.deepEqual(request.clientCapabilities?.elicitation, { form: {} });
      return {
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: !(
          options.additionalDirectories ?? profile.capabilities.additionalDirectories
        )
          ? {}
          : { sessionCapabilities: { additionalDirectories: {} } },
        authMethods: [],
        agentInfo: { name: "scriptable-fake", version: "1.0.0" },
      };
    },
    async authenticate() {
      throw new Error("Stintwork must never authenticate agents.");
    },
    async newSession({ cwd, mcpServers, additionalDirectories }) {
      assert.ok(isAbsolute(cwd));
      assert.deepEqual(mcpServers, []);
      if (options.authRequired) throw RequestError.authRequired();
      if (options.startupError) throw RequestError.internalError(undefined, options.startupError);
      if (options.verifyGitDirectories) {
        const directories = execFileSync(
          "git",
          ["rev-parse", "--path-format=absolute", "--git-common-dir", "--git-dir"],
          { cwd, encoding: "utf8" },
        )
          .trim()
          .split("\n");
        assert.deepEqual(additionalDirectories, [...new Set(directories)]);
        assert.ok(additionalDirectories?.every(isAbsolute));
      }
      const id = randomUUID();
      briefs.set(id, {
        cwd,
        prompts: 0,
        mode: profile.capabilities.defaultMode,
        ...(options.settingsControls
          ? { model: "model-a", reasoning_effort: "low", speed: "off" }
          : {}),
      });
      return {
        sessionId: id,
        ...(modes ? { modes } : {}),
        configOptions: [
          ...(options.settingsControls ? settings({ mode: profile.capabilities.defaultMode }) : []),
          ...(options.collaborationMode
            ? [
                {
                  id: "collaboration_mode",
                  name: "Collaboration mode",
                  type: "select" as const,
                  currentValue: "default",
                  options: [
                    { value: "default", name: "Default" },
                    { value: "plan", name: "Plan" },
                  ],
                },
              ]
            : []),
        ],
      };
    },
    async setSessionConfigOption({ sessionId, configId, value }) {
      if ((configId === "model" || configId === "vendor-model") && options.modelProbeDelayMs)
        await delay(options.modelProbeDelayMs);
      if (
        options.settingsControls &&
        [
          "mode",
          "model",
          "reasoning_effort",
          "fast-mode",
          "vendor-mode",
          "vendor-model",
          "vendor-effort",
        ].includes(configId)
      ) {
        const brief = briefs.get(sessionId);
        assert.ok(brief);
        assert.equal(typeof value, "string");
        if (configId === "mode" || configId === "vendor-mode") brief.mode = value as string;
        else if (configId === "model" || configId === "vendor-model") brief.model = value as string;
        else if (configId === "reasoning_effort" || configId === "vendor-effort")
          brief.reasoning_effort = value as string;
        else brief.speed = value as string;
        return { configOptions: settings(brief) };
      }
      assert.equal(configId, "collaboration_mode");
      assert.equal(value, "plan");
      const brief = briefs.get(sessionId);
      assert.ok(brief);
      brief.mode = "plan";
      return { configOptions: [] };
    },
    async setSessionMode({ sessionId, modeId }) {
      assert.ok(profile.capabilities.modes.includes(modeId), "Agent must offer the selected mode.");
      const brief = briefs.get(sessionId);
      assert.ok(brief);
      brief.mode = modeId;
      return {};
    },
    async prompt({ sessionId, prompt }) {
      assert.ok(prompt.some((content) => content.type === "text" && content.text.length));
      const brief = briefs.get(sessionId);
      assert.ok(brief, "Follow-up prompts must use the same ACP identifier.");
      const controller = new AbortController();
      turns.set(sessionId, controller);
      try {
        const turn = brief.prompts++;
        if (turn > 0 && turn <= (options.handoffFailures ?? 0))
          throw RequestError.internalError(undefined, "Fake handoff prompt failed.");
        const steps: readonly FakeAgentStep[] | undefined =
          turn === 0
            ? script
            : options.afterTurnRequests
              ? options.afterTurnRequests[turn - 1]
              : handoff;
        assert.ok(steps, "Unexpected after-turn prompt.");
        for (const step of steps) {
          if (controller.signal.aborted) return { stopReason: "cancelled" };
          if (step.type === "delay")
            await delay(step.milliseconds, undefined, { signal: controller.signal });
          else if (step.type === "end")
            return { stopReason: step.stopReason ?? "end_turn" } as { stopReason: "end_turn" };
          else if (step.type === "crash") process.exit(1);
          else if (step.type === "error") throw RequestError.internalError(undefined, step.message);
          else if (step.type === "hang")
            await new Promise<void>((resolveHang) => {
              if (!step.ignoreCancellation)
                controller.signal.addEventListener("abort", () => resolveHang(), { once: true });
            });
          else if (step.type === "expect-mode") assert.equal(brief.mode, step.mode);
          else if (step.type === "expect-setting") assert.equal(brief[step.setting], step.value);
          else if (step.type === "expect-prompt")
            assert.ok(
              prompt.some(
                (content) => content.type === "text" && content.text.includes(step.includes),
              ),
            );
          else if (step.type === "write")
            await client.writeTextFile({
              sessionId,
              path: resolve(brief.cwd, step.path),
              content: step.content,
            });
          else if (step.type === "expect-file") {
            const { content } = await client.readTextFile({
              sessionId,
              path: resolve(brief.cwd, step.path),
            });
            assert.ok(content.includes(step.includes));
          } else if (step.type === "commit") {
            execFileSync("git", ["add", "--all"], { cwd: brief.cwd });
            execFileSync(
              "git",
              [
                "-c",
                `user.name=Fake ${profile.displayName}`,
                "-c",
                "user.email=fake@example.invalid",
                "commit",
                "--quiet",
                "-m",
                step.message,
              ],
              { cwd: brief.cwd },
            );
          } else if (step.type === "question") {
            if (step.crashAfterMs) setTimeout(() => process.exit(23), step.crashAfterMs);
            const response = await client.createElicitation(
              step.mode === "form"
                ? {
                    sessionId,
                    mode: "form",
                    message: "Choose",
                    requestedSchema: (step.schema as ElicitationSchema | undefined) ?? {
                      type: "object",
                      properties: { choice: { type: "string", enum: ["one", "two"] } },
                      required: ["choice"],
                    },
                    _meta: { test: true },
                  }
                : {
                    sessionId,
                    mode: "url",
                    message: "Visit",
                    url: "https://example.invalid",
                    elicitationId: "url-1",
                  },
            );
            if (step.resultPath) {
              const { writeFile } = await import("node:fs/promises");
              await writeFile(resolve(brief.cwd, step.resultPath), JSON.stringify(response));
            }
            assert.deepEqual(response, step.expected);
            if (response.action === "cancel") return { stopReason: "cancelled" };
          } else if (step.type === "permission") {
            const permissionOptions = step.options ?? profile.capabilities.permissionOptions;
            assert.ok(permissionOptions?.length, "This profile needs explicit permission options.");
            const response = await client.requestPermission({
              sessionId,
              toolCall: step.toolCall,
              options: [...permissionOptions],
            });
            if (response.outcome.outcome === "cancelled") return { stopReason: "cancelled" };
            const optionId = response.outcome.optionId;
            const option = permissionOptions.find((option) => option.optionId === optionId);
            assert.ok(option);
            if (step.expectedOptionId !== undefined) assert.equal(optionId, step.expectedOptionId);
            if (option.kind.startsWith("reject") && profile.capabilities.declineEndsTurn !== false)
              return { stopReason: "cancelled" };
          } else
            await client.sessionUpdate({
              sessionId,
              update:
                step.type === "update"
                  ? (step.update as SessionUpdate)
                  : {
                      sessionUpdate:
                        step.type === "message" ? "agent_message_chunk" : "agent_thought_chunk",
                      content: { type: "text", text: step.text },
                    },
            });
        }
        return { stopReason: "end_turn" };
      } catch (error) {
        if (!controller.signal.aborted) throw error;
        return { stopReason: "cancelled" };
      } finally {
        turns.delete(sessionId);
      }
    },
    async cancel({ sessionId }) {
      turns.get(sessionId)?.abort();
    },
  }),
  ndJsonStream(Writable.toWeb(process.stdout), toAcpReadable(process.stdin)),
);
