// QR Mascotas - Cloudflare Worker for m.qrcrea.com.ar.
// The publishable key is public; never put a service-role or Resend key here.
const API = "https://seapkqflohatmjixfftu.supabase.co/functions/v1/resolver-medalla";
const PUBLIC_KEY = "sb_publishable_aqhd5fsqMo5y7_gOvv6pig_5QZCuOas";
const PROFILE = "https://cristinaraimondo.github.io/qr-mascotas/mascota.html";
const ORIGIN = "https://cristinaraimondo.github.io";

async function resolve(code) {
  const url = new URL(API);
  url.searchParams.set("code", code);
  const r = await fetch(url, {headers:{apikey:PUBLIC_KEY},signal:AbortSignal.timeout(10000)});
  const data = await r.json();
  if (r.status === 404 && data.status === "not_found") return null;
  if (r.ok && data.status === "ok" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.id)) return data.id;
  throw new Error("Resolver unavailable");
}
function message(text, status) {
  return new Response(text, {status,headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
}
export default {
  async fetch(request) {
    if (request.method !== "GET" && request.method !== "HEAD") return message("Método no permitido.",405);
    const path = new URL(request.url).pathname;
    if (path === "/health") {
      let healthy = false;
      try { await resolve("000000000000"); healthy = true; } catch {}
      return new Response(JSON.stringify({ok:healthy,mode:"qr-v2-m"}),{status:healthy?200:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Access-Control-Allow-Origin":ORIGIN,"X-Content-Type-Options":"nosniff"}});
    }
    if (path === "/") return Response.redirect("https://cristinaraimondo.github.io/qr-mascotas/",302);
    const code = path.slice(1).toUpperCase();
    if (!/^[A-F0-9]{12}$/.test(code)) return message("Código QR no válido.",404);
    try {
      const id = await resolve(code);
      if (!id) return message("Medallita no encontrada. Revisá que el QR esté completo.",404);
      const target = new URL(PROFILE);
      target.searchParams.set("id", id);
      return new Response(null,{status:302,headers:{Location:target.href,"Cache-Control":"no-store"}});
    } catch {
      return message("El servicio no está disponible en este momento. Volvé a escanear en unos minutos.",503);
    }
  }
};
