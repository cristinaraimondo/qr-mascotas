const PUBLIC_KEY = "sb_publishable_aqhd5fsqMo5y7_gOvv6pig_5QZCuOas";
function json(body: unknown, status=200) {
  return new Response(JSON.stringify(body), {status, headers:{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
}
Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({status:"method_not_allowed"},405);
  if (req.headers.get("apikey") !== PUBLIC_KEY) return json({status:"unauthorized"},401);
  const code = new URL(req.url).searchParams.get("code") || "";
  if (!/^[A-F0-9]{12}$/.test(code)) return json({status:"invalid_code"},400);
  try {
    let secret = "";
    try { secret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch {}
    secret ||= Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!secret) return json({status:"unavailable"},503);
    const headers: Record<string,string> = {apikey:secret};
    if (!secret.startsWith("sb_secret_")) headers.Authorization = "Bearer " + secret;
    const endpoint = new URL("/rest/v1/medallas", Deno.env.get("SUPABASE_URL"));
    endpoint.searchParams.set("select","id");
    endpoint.searchParams.set("codigo_corto","eq."+code);
    endpoint.searchParams.set("limit","1");
    const result = await fetch(endpoint, {headers, signal:AbortSignal.timeout(8000)});
    if (!result.ok) return json({status:"unavailable"},503);
    const rows = await result.json();
    if (!Array.isArray(rows)) return json({status:"unavailable"},503);
    if (!rows.length) return json({status:"not_found"},404);
    const id = rows[0].id;
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) return json({status:"unavailable"},503);
    return json({status:"ok",id});
  } catch { return json({status:"unavailable"},503); }
});