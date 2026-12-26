// Retire the old page without redirecting browsers to project data.
export function GET() {
  return new Response(null, { status: 410, headers: { "Cache-Control": "no-store" } });
}
