/**
 * Data-driven OpenTelemetry GenAI semantic convention mapping table (RP-GEN-020, RP-GEN-021, L1-008).
 * Adding a future semconv version requires only adding a table entry here.
 */

import type { SemconvVersion } from './types.ts';

export interface SemconvMapping {
  version: SemconvVersion;
  schemaUrl: string;
  operations: {
    invokeAgent: string;
    chat: string;
    executeTool: string;
  };
  spanNamePrefix: {
    invokeAgent: string;
    chat: string;
    executeTool: string;
  };
  keys: {
    operationName: string;
    agentId: string;
    agentName: string;
    toolName: string;
    toolType?: string;
    providerName: string;
    requestModel: string;
    responseModel: string;
    inputTokens: string;
    outputTokens: string;
    finishReasons: string;
  };
  requiredByOperation: {
    invoke_agent: string[];
    chat: string[];
    execute_tool: string[];
  };
  forbiddenKeys: string[];
}

export const SEMCONV_PROFILES: Record<SemconvVersion, SemconvMapping> = {
  '1.37.0': {
    version: '1.37.0',
    schemaUrl: 'https://opentelemetry.io/schemas/1.37.0',
    operations: {
      invokeAgent: 'invoke_agent',
      chat: 'chat',
      executeTool: 'execute_tool',
    },
    spanNamePrefix: {
      invokeAgent: 'invoke_agent',
      chat: 'chat',
      executeTool: 'execute_tool',
    },
    keys: {
      operationName: 'gen_ai.operation.name',
      agentId: 'gen_ai.agent.id',
      agentName: 'gen_ai.agent.name',
      toolName: 'gen_ai.tool.name',
      providerName: 'gen_ai.provider.name',
      requestModel: 'gen_ai.request.model',
      responseModel: 'gen_ai.response.model',
      inputTokens: 'gen_ai.usage.input_tokens',
      outputTokens: 'gen_ai.usage.output_tokens',
      finishReasons: 'gen_ai.response.finish_reasons',
    },
    requiredByOperation: {
      invoke_agent: ['gen_ai.operation.name', 'gen_ai.agent.id', 'gen_ai.agent.name'],
      chat: [
        'gen_ai.operation.name',
        'gen_ai.provider.name',
        'gen_ai.request.model',
        'gen_ai.response.model',
        'gen_ai.usage.input_tokens',
        'gen_ai.usage.output_tokens',
        'gen_ai.response.finish_reasons',
      ],
      execute_tool: ['gen_ai.operation.name', 'gen_ai.tool.name'],
    },
    forbiddenKeys: ['gen_ai.system'],
  },
  '1.40.0': {
    version: '1.40.0',
    schemaUrl: 'https://opentelemetry.io/schemas/1.40.0',
    operations: {
      invokeAgent: 'invoke_agent',
      chat: 'chat',
      executeTool: 'execute_tool',
    },
    spanNamePrefix: {
      invokeAgent: 'invoke_agent',
      chat: 'chat',
      executeTool: 'execute_tool',
    },
    keys: {
      operationName: 'gen_ai.operation.name',
      agentId: 'gen_ai.agent.id',
      agentName: 'gen_ai.agent.name',
      toolName: 'gen_ai.tool.name',
      toolType: 'gen_ai.tool.type',
      providerName: 'gen_ai.provider.name',
      requestModel: 'gen_ai.request.model',
      responseModel: 'gen_ai.response.model',
      inputTokens: 'gen_ai.usage.input_tokens',
      outputTokens: 'gen_ai.usage.output_tokens',
      finishReasons: 'gen_ai.response.finish_reasons',
    },
    requiredByOperation: {
      invoke_agent: ['gen_ai.operation.name', 'gen_ai.agent.id', 'gen_ai.agent.name'],
      chat: [
        'gen_ai.operation.name',
        'gen_ai.provider.name',
        'gen_ai.request.model',
        'gen_ai.response.model',
        'gen_ai.usage.input_tokens',
        'gen_ai.usage.output_tokens',
        'gen_ai.response.finish_reasons',
      ],
      execute_tool: ['gen_ai.operation.name', 'gen_ai.tool.name'],
    },
    forbiddenKeys: ['gen_ai.system'],
  },
};

export function getSemconvProfile(version: SemconvVersion): SemconvMapping {
  const profile = SEMCONV_PROFILES[version];
  if (!profile) {
    throw new Error(`Unsupported semconv_version: "${version}"`);
  }
  return profile;
}
