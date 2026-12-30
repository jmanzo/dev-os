export function childEnv(own: Readonly<Record<string, string | undefined>> = {}): Record<string, string | undefined> {
  const shell = Object.entries(process.env).filter(([key]) => !key.startsWith('DEVOS_'));
  return { ...Object.fromEntries(shell), ...own };
}
