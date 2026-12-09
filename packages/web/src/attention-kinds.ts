// SPDX-License-Identifier: Apache-2.0
import {
  Brain,
  History,
  KeyRound,
  Shield,
  MessageCircleQuestion,
  TriangleAlert,
} from "lucide-react";

export const kinds = {
  permission: { label: "permission", icon: Shield, tone: "attention" },
  "login-required": { label: "loginRequired", icon: KeyRound, tone: "attention" },
  "gate-ready": { label: "gateReady", icon: Shield, tone: "attention" },
  "handoff-unresolved": { label: "handoff", icon: MessageCircleQuestion, tone: "attention" },
  "memory-proposal": { label: "memoryProposal", icon: Brain, tone: "attention" },
  "checkpoint-warning": { label: "checkpoint", icon: TriangleAlert, tone: "attention" },
  "approval-stale": { label: "approvalStale", icon: History, tone: "attention" },
} as const;

export const requestKinds = {
  permission: { icon: Shield, text: "waitingApproval" },
  plan: { icon: Shield, text: "waitingApproval" },
  "close-stage": { icon: Shield, text: "waitingApproval" },
  question: { icon: MessageCircleQuestion, text: "waitingAnswer" },
  "memory-proposal": { icon: Brain, text: "waitingApproval" },
} as const;
