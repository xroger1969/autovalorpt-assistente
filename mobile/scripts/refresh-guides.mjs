// The app now follows EletriGO's public editorial pages, including CMS content.
// See qa/README-componentes.md for isolated QA dependencies; set
// ELETRIGO_QA_REQUIRE_FROM to that environment's package.json.
if (!process.argv.includes('--write')) process.argv.push('--write');
await import('../qa/sync-offline-editorial.mjs');
