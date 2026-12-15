export function isJupiterSlippageFailure(
  error: unknown,
  program?: string,
): boolean {
  if (
    program !== 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4' ||
    !error ||
    typeof error !== 'object' ||
    !('InstructionError' in error)
  )
    return false;
  const detail: unknown = error.InstructionError;
  if (!Array.isArray(detail) || !Number.isSafeInteger(detail[0])) return false;
  const reason: unknown = detail[1];
  return (
    typeof reason === 'object' &&
    reason !== null &&
    'Custom' in reason &&
    reason.Custom === 6001
  );
}
