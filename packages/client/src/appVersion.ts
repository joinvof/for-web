/**
 * Every build gives the main script and stylesheet a new name, so a page is
 * out of date once the server's index.html points at files it never loaded.
 */
const ENTRY_FILE = /(?:src|href)="([^"]*\/assets\/index-[^"/]+\.(?:js|css))"/g;

/**
 * Main script and stylesheet named in an index.html
 */
export function entryFiles(html: string) {
  return [...html.matchAll(ENTRY_FILE)].map((match) => match[1]);
}

/**
 * Whether the server has a different build from the one this page loaded.
 * Anything that isn't our index.html (an error page, say) counts as "no".
 * @param html index.html as the server has it now
 * @param loaded URLs of the scripts and stylesheets this page started with
 */
export function isNewVersion(html: string, loaded: string[]) {
  return entryFiles(html).some((file) => !loaded.includes(file));
}
