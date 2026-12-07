// Helpers for optional peer dependencies that routecov imports by name on first use.

// Matches Node's error for the package itself, not for a missing dependency of it, whose
// message names the package only inside the importing file's path.
export function isMissingPackage(error: unknown, packageName: string): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return code === 'ERR_MODULE_NOT_FOUND' && typeof message === 'string' && message.includes(`'${packageName}'`);
}
