/**
 * Validates a tool's `answer.json` against `schema/answer.schema.json` and verifies that its `bundle_id` matches the
 * open bundle (RG-015). Does not classify suspects in version 0.1.
 */

import validateAnswer from '../generated/answer-schema.validate.js';
import type { ToolAnswer } from './types.ts';
import { decodeUtf8NoBom, GardenError } from './utf8.ts';

const MAX_ANSWER_BYTES = 5 * 1000 * 1000;
const KNOWN_ANSWER_VERSIONS = new Set(['0.1']);

export function parseToolAnswer(bytes: Uint8Array, expectedBundleId: string): ToolAnswer {
  if (bytes.length > MAX_ANSWER_BYTES) {
    throw new GardenError('invalid_answer', `the answer file is ${bytes.length} bytes, more than ${MAX_ANSWER_BYTES}`);
  }
  const text = decodeUtf8NoBom(bytes, 'answer file', 'invalid_answer');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new GardenError('invalid_answer', 'the answer file is not valid JSON');
  }
  if (!validateAnswer(parsed)) {
    const first = validateAnswer.errors?.[0];
    const where = first?.instancePath ? ` at ${first.instancePath}` : '';
    const detail = first?.message ? `: ${first.message}` : '';
    throw new GardenError('invalid_answer', `answer is not valid against answer.schema.json${where}${detail}`);
  }
  const answer = parsed as ToolAnswer;
  if (!KNOWN_ANSWER_VERSIONS.has(answer.answer_version)) {
    throw new GardenError('invalid_answer', `unknown answer_version "${answer.answer_version}"`);
  }
  if (answer.bundle_id !== expectedBundleId) {
    throw new GardenError(
      'invalid_answer',
      `bundle_id mismatch: answer is for bundle ${answer.bundle_id}, open bundle is ${expectedBundleId}`,
    );
  }
  return answer;
}
