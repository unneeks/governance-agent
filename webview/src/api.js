/**
 * Message bridge — replaces the HTTP fetch client.
 * All data flows via VS Code's webview postMessage protocol.
 */
import { vscode } from './vscode.js';

// Request a full data refresh from the extension host.
export function requestData() {
  vscode.postMessage({ type: 'requestData' });
}

// Register a callback for dataRefresh messages.
export function onDataRefresh(cb) {
  window.addEventListener('message', (e) => {
    if (e.data?.type === 'dataRefresh') {
      cb(e.data.payload);
    }
  });
}

// Register a callback for agentProgress messages.
export function onAgentProgress(cb) {
  window.addEventListener('message', (e) => {
    if (e.data?.type === 'agentProgress') {
      cb(e.data);
    }
  });
}

// Register a callback for streaming LLM chunks.
export function onStreamChunk(cb) {
  window.addEventListener('message', (e) => {
    if (e.data?.type === 'streamChunk') {
      cb(e.data);
    }
  });
}

// Register a callback for the human-in-the-loop decision prompt.
export function onAwaitDecision(cb) {
  window.addEventListener('message', (e) => {
    if (e.data?.type === 'awaitDecision') {
      cb(e.data);
    }
  });
}

// Send a recommendation decision back to the extension.
export function sendDecision(recommendationId, decision, notes) {
  vscode.postMessage({ type: 'recommendationDecision', recommendationId, decision, notes });
}

// Trigger a new agent run from the webview.
export function startRun() {
  vscode.postMessage({ type: 'run' });
}

// Cancel a running agent.
export function cancelRun() {
  vscode.postMessage({ type: 'cancel' });
}

// Register a callback for when the global PR button should be shown.
export function onShowPrButton(cb) {
  window.addEventListener('message', (e) => {
    if (e.data?.type === 'showPrButton') cb(e.data); // { changeCount, summary }
  });
}

// Register a callback for when the PR has been successfully created.
export function onPrCreated(cb) {
  window.addEventListener('message', (e) => {
    if (e.data?.type === 'prCreated') cb(e.data); // { prUrl }
  });
}

// Tell the extension to commit all approved changes and open a single PR.
export function sendCreatePr() {
  vscode.postMessage({ type: 'createPr' });
}
