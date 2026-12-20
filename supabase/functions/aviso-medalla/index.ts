// QR Mascotas: scan notices and voluntarily shared location.
// Secrets: RESEND_API_KEY, RESEND_FROM_EMAIL (verified sender).
const SITE_ORIGIN = "https://cristinaraimondo.github.io";
const PET_PAGE = SITE_ORIGIN + "/qr-mascotas/mascota.html";
const PUBLIC_KEY = "sb_publishable_aqhd5fsqMo5y7_gOvv6pig_5QZCuOas";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Vary": "Origin",
  "Cache-Control": "no-store"
};
const reply = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" }
});
function keys(name) {
  try { return JSON.parse(Deno.env.get(name) || "{}"); } catch { return {}; }
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function validNumber(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
Deno.serve(async (req) => {
  if (req.headers.get("origin") !== SITE_ORIGIN) return reply({status:"forbidden"},403);
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers:CORS});
  if (req.method !== "POST") return reply({status:"method_not_allowed"},405);
  // Publishable keys identify the app, not the anonymous user. Abuse controls are server-side.
  const allowedKeys = [PUBLIC_KEY, ...Object.values(keys("SUPABASE_PUBLISHABLE_KEYS"))];
  if (!allowedKeys.includes(req.headers.get("apikey"))) return reply({status:"forbidden"},403);
  let body;
  try {
    if (Number(req.headers.get("content-length") || 0) > 1600) return reply({status:"invalid"},413);
    const raw = await req.text();
    if (raw.length > 1600) return reply({status:"invalid"},413);
    body = JSON.parse(raw);
  } catch { return reply({status:"invalid"},400); }
  if (!body || typeof body.id !== "string" || !UUID.test(body.id) ||
      !["scan","location"].includes(body.kind)) return reply({status:"invalid"},400);
  if (body.kind === "location" && (!validNumber(body.lat,-90,90) ||
      !validNumber(body.lon,-180,180) || !validNumber(body.accuracy,0,100000))) {
    return reply({status:"invalid"},400);
  }
  const resend = Deno.env.get("RESEND_API_KEY");
  const sender = Deno.env.get("RESEND_FROM_EMAIL");
  const url = Deno.env.get("SUPABASE_URL");
  const serverKey = keys("SUPABASE_SECRET_KEYS").default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!resend || !sender || !url || !serverKey) return reply({status:"unavailable",ready:false});
  const headers = {"apikey":serverKey,"Content-Type":"application/json"};
  if (!serverKey.startsWith("sb_secret_")) headers.Authorization = "Bearer " + serverKey;
  async function admin(path, options = {}) {
    const res = await fetch(url + path, {...options,headers:{...headers,...(options.headers || {})}});
    if (!res.ok) throw new Error("database_request_failed");
    return await res.json();
  }
  try {
    const search = new URLSearchParams({
      select:"id,propietario_id,nombre,activada_en", id:"eq." + body.id, limit:"1"
    });
    const list = await admin("/rest/v1/medallas?" + search);
    const pet = list[0];
    if (!pet?.propietario_id || !pet?.activada_en) return reply({status:"not_found",ready:false});
    // Resolve the recipient on the server, never accept an email address from a visitor.
    const lookup = await admin("/auth/v1/admin/users/" + pet.propietario_id);
    const owner = lookup.user || lookup;
    if (!owner.email || !owner.email_confirmed_at) return reply({status:"unavailable",ready:false});
    const reserve = await admin("/rest/v1/rpc/reservar_aviso_medalla",{
      method:"POST",
      body:JSON.stringify({p_medalla:pet.id,p_propietario:pet.propietario_id,p_tipo:body.kind})
    });
    if (reserve === "limited") return reply({status:"limited",ready:true});
    if (reserve !== "ok") return reply({status:"not_found",ready:false});
    const hasLocation = body.kind === "location";
    const name = (pet.nombre || "tu mascota").replace(/[\r\n]/g," ").slice(0,100);
    const title = hasLocation ? "Compartieron una ubicación para " + name : "Alguien abrió la ficha QR de " + name;
    const date = new Intl.DateTimeFormat("es-AR",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Argentina/Buenos_Aires"}).format(new Date());
    const profile = PET_PAGE + "?id=" + pet.id + "&via=aviso";
    const maps = hasLocation ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(body.lat.toFixed(5)+","+body.lon.toFixed(5)) : "";
    const locationText = hasLocation
      ? "La persona compartió la ubicación de su dispositivo. Precisión estimada: " + Math.round(body.accuracy) + " m. No confirma por sí sola la posición de la mascota."
      : "La persona abrió la ficha pública de la medallita. Todavía no compartió su ubicación.";
    const plain = [title,date,locationText,maps ? "Ver en Google Maps: " + maps : "", "Ficha: " + profile, "QR Mascotas"].filter(Boolean).join("\n\n");
    const html = '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#343044"><h2 style="color:#7658a8">🐾 QR Mascotas</h2><h3>'+escapeHtml(title)+'</h3><p>'+escapeHtml(date)+'</p><p>'+escapeHtml(locationText)+'</p>'+(maps?'<p><a href="'+escapeHtml(maps)+'" style="display:inline-block;background:#7658a8;color:white;padding:13px 20px;border-radius:10px;text-decoration:none">Ver ubicación en Google Maps</a></p>':'')+'<p><a href="'+escapeHtml(profile)+'">Ver ficha de la mascota</a></p><p style="font-size:12px;color:#777">Aviso automático de QR Mascotas.</p></div>';
    const sent = await fetch("https://api.resend.com/emails",{
      method:"POST",
      headers:{"Authorization":"Bearer " + resend,"Content-Type":"application/json"},
      body:JSON.stringify({from:sender,to:[owner.email],subject:title,text:plain,html}),
      signal:AbortSignal.timeout(10000)
    });
    if (!sent.ok) { console.error("qr_mascotas_mail_failed",sent.status); return reply({status:"send_failed",ready:true}); }
    return reply({status:"sent",ready:true});
  } catch {
    // Don't log recipient addresses, coordinates, tokens or API responses.
    console.error("qr_mascotas_notice_failed");
    return reply({status:"send_failed",ready:false});
  }
});
