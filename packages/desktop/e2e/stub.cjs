// SPDX-License-Identifier: Apache-2.0
const { app, dialog } = require("electron");
const { writeFileSync } = require("node:fs");
app.setPath("userData", process.env.STINTWORK_E2E_USER_DATA);
const state = { answers: JSON.parse(process.env.STINTWORK_E2E_ANSWERS), chooser: 0, messages: [] };
global.desktopTest = state;
dialog.showOpenDialog = async () => {
  state.chooser++;
  writeFileSync(process.env.STINTWORK_E2E_CALLS, JSON.stringify(state));
  const answer = state.answers.shift();
  if (answer === undefined) throw new Error("No scripted chooser answer");
  return { canceled: answer === "cancel", filePaths: answer === "cancel" ? [] : [answer] };
};
dialog.showMessageBox = async (options) => {
  state.messages.push(options.message);
  writeFileSync(process.env.STINTWORK_E2E_CALLS, JSON.stringify(state));
  return { response: 0, checkboxChecked: false };
};
