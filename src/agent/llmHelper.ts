import * as vscode from 'vscode';
import { logger } from '../logger';

/**
 * Call Copilot LLM, stream the response, and parse as JSON.
 * The `onChunk` callback receives each text fragment as it streams.
 */
export async function callLlmJson<T>(
  prompt: string,
  family: string,
  token: vscode.CancellationToken,
  onChunk?: (chunk: string) => void
): Promise<T> {
  const text = await callLlmText(prompt, family, token, onChunk);
  return parseJson<T>(text);
}

/**
 * Call Copilot LLM and return the full streamed text.
 */
export async function callLlmText(
  prompt: string,
  family: string,
  token: vscode.CancellationToken,
  onChunk?: (chunk: string) => void
): Promise<string> {
  // vscode.lm may be undefined in very old VS Code builds
  if (!vscode.lm) {
    throw new Error('vscode.lm API not available — requires VS Code 1.90+');
  }

  // Try Copilot first (VS Code + GitHub Copilot extension)
  let models = await vscode.lm.selectChatModels({ vendor: 'copilot', family });

  // Fall back to any Copilot model regardless of family
  if (models.length === 0) {
    models = await vscode.lm.selectChatModels({ vendor: 'copilot' });
  }

  // Fall back to ANY available language model (e.g. Cursor's built-in AI)
  if (models.length === 0) {
    models = await vscode.lm.selectChatModels({});
  }

  if (models.length === 0) {
    throw new Error(
      'No language model available. Please install the GitHub Copilot extension, ' +
      'or open this extension in an AI-enabled editor.'
    );
  }

  logger.debug(`Using LLM: ${models[0].vendor}/${models[0].family} (${models[0].id})`);

  const messages = [vscode.LanguageModelChatMessage.User(prompt)];

  let text = '';
  try {
    const response = await models[0].sendRequest(messages, {}, token);
    for await (const chunk of response.text) {
      text += chunk;
      onChunk?.(chunk);
    }
  } catch (err) {
    if (err instanceof vscode.CancellationError) throw err;
    logger.error('LLM request failed', err);
    throw err;
  }

  return text;
}

/** Strip markdown fences and parse JSON. */
function parseJson<T>(text: string): T {
  const fenced = /```(?:json)?\s*([\s\S]+?)\s*```/.exec(text);
  const raw = fenced ? fenced[1] : text;

  const start = raw.indexOf('{');
  const end   = raw.lastIndexOf('}');
  if (start === -1 || end === -1) {
    throw new Error(`LLM response has no JSON object:\n${text.substring(0, 200)}`);
  }

  return JSON.parse(raw.substring(start, end + 1)) as T;
}
