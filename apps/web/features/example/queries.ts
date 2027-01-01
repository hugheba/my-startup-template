import 'server-only';

/** Queries read data on the server. Check here what the visitor may see. */
export async function getExampleTitle(): Promise<string> {
  return 'Example';
}
