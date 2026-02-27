// acquireVsCodeApi() singleton wrapper.
// Returns a no-op stub when running outside VS Code (e.g. during `vite dev`).

let _api;

function getVsCodeApi() {
  if (!_api) {
    if (typeof acquireVsCodeApi !== 'undefined') {
      _api = acquireVsCodeApi();
    } else {
      // Stub for local dev
      _api = {
        postMessage: (msg) => console.log('[vscode stub] postMessage:', msg),
        getState:    ()    => undefined,
        setState:    ()    => undefined,
      };
    }
  }
  return _api;
}

export const vscode = {
  postMessage: (msg) => getVsCodeApi().postMessage(msg),
  getState:    ()    => getVsCodeApi().getState(),
  setState:    (s)   => getVsCodeApi().setState(s),
};
