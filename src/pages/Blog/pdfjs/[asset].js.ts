import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { APIRoute } from 'astro';

export function getStaticPaths() {
  return ['pdf', 'pdf.worker'].map(asset => ({ params: { asset } }));
}

export const GET: APIRoute = async ({ params }) => {
  const file = createRequire(import.meta.url).resolve(`pdfjs-dist/build/${params.asset}.min.mjs`);
  return new Response(await readFile(file), { headers: { 'Content-Type': 'text/javascript' } });
};
