import { BadRequestException } from '@nestjs/common';
import type { AgentToolContext, ToolInput } from './agent-tool';

/**
 * The wallet every tool acts on: the one the request proved it owns. Model
 * output (including text injected through tool results) never chooses it.
 */
export function connectedWallet(context: AgentToolContext): string {
  if (!context.walletAddress)
    throw new BadRequestException(
      'A connected wallet is required for this tool',
    );
  return context.walletAddress;
}

export function asRecord(value: unknown): ToolInput {
  return value && typeof value === 'object'
    ? // Any object is a bag of untrusted fields; each reader checks its type.
      (value as ToolInput)
    : {};
}

export function required(input: ToolInput, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestException(`${key} is required`);
  }
  return value.trim();
}

export function optional(input: ToolInput, key: string): unknown {
  return input[key];
}

export function optionalNumber(
  input: ToolInput,
  key: string,
): number | undefined {
  const value = input[key];
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

export function requiredNumber(input: ToolInput, key: string): number {
  const value = input[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new BadRequestException(`${key} is required`);
  }
  return value;
}

export function optionalString(
  input: ToolInput,
  key: string,
): string | undefined {
  const value = input[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function clampLimit(
  value: number | undefined,
  fallback: number,
  max: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  const floored = Math.floor(value);
  if (floored < 1) return fallback;
  return Math.min(max, floored);
}
