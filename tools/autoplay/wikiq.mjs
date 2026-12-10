// usage: node wikiq.mjs "<page title>"  -> prints wikitext
const API = 'https://nekowiz.fandom.com/zh/api.php';
export async function page(title) {
  const u = `${API}?action=query&prop=revisions&rvslots=main&rvprop=content&format=json&titles=${encodeURIComponent(title)}`;
  const j = await (await fetch(u)).json();
  const p = Object.values(j.query.pages)[0];
  return p.revisions?.[0]?.slots?.main?.['*'] ?? null;
}
if (process.argv[1].endsWith('wikiq.mjs') && process.argv[2]) console.log(await page(process.argv[2]));
