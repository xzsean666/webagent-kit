import type { AgentToolDefinition } from "./web-search-tool.js";

export type FormattableAgentTool = Pick<
  AgentToolDefinition,
  "name" | "description" | "parameters"
>;

export interface OpenAIFunctionTool {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AnthropicTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export function toOpenAIFunctionTool(
  tool: FormattableAgentTool,
): OpenAIFunctionTool {
  return {
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  };
}

export function toAnthropicTool(tool: FormattableAgentTool): AnthropicTool {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: tool.parameters,
  };
}
