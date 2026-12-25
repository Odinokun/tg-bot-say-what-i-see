/**
 * Workers Logs keep only the stack of an error object and drop its message, so
 * the message goes into the text.
 */
export function logError(problem: string, error: unknown): void {
  console.error(`${problem}: ${String(error)}`, error);
}
