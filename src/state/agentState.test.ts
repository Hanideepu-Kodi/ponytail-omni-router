import assert from "node:assert/strict";
import test from "node:test";
import { settleAgentState } from "./agentState.ts";

const idleFlags = {
  requestActive: false,
  pendingSpeechCount: 0,
  pendingSynthesisCount: 0,
  activeAudioCount: 0,
  configured: true,
  micActive: false,
};

test("stays unchanged while a chat request is active", () => {
  assert.equal(settleAgentState({ ...idleFlags, requestActive: true }), null);
});

test("stays unchanged while speech is pending or synthesizing", () => {
  assert.equal(settleAgentState({ ...idleFlags, pendingSpeechCount: 1 }), null);
  assert.equal(settleAgentState({ ...idleFlags, pendingSynthesisCount: 1 }), null);
});

test("stays unchanged while audio is still playing", () => {
  assert.equal(settleAgentState({ ...idleFlags, activeAudioCount: 1 }), null);
});

test("falls back to idle once everything settles and OmniRoute is configured", () => {
  assert.equal(settleAgentState(idleFlags), "idle");
});

test("falls back to offline once everything settles and OmniRoute is unconfigured", () => {
  assert.equal(settleAgentState({ ...idleFlags, configured: false }), "offline");
});

test("falls back to listening instead of idle while hands-free mic capture is open", () => {
  assert.equal(settleAgentState({ ...idleFlags, micActive: true }), "listening");
});

test("offline still wins over an open mic when OmniRoute is unconfigured", () => {
  assert.equal(settleAgentState({ ...idleFlags, configured: false, micActive: true }), "offline");
});
