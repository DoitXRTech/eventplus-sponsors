import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Backend del panel de admin de plataforma: crear organizaciones nuevas (con su primer
// evento y su primer usuario de equipo), sumar otros admins de plataforma, y entrar como
// el equipo de una organizacion para editarla. Corre server-side porque todo esto necesita
// la Admin API (crear usuarios de auth, generar un link de acceso), que nunca puede llegar
// al navegador. Valida is_platform_admin() con el JWT de quien llama antes de tocar nada --
// nunca confia en un flag que mande el cliente.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...CORS_HEADERS } });
}

// Fuentes que se pueden elegir por organizacion: las mismas de src/lib/fonts.js y de
// public.brand_font_ok() (migracion 0016).
const FONTS = ["inter", "roboto", "open-sans", "montserrat", "poppins", "lato", "nunito", "dm-sans", "plus-jakarta-sans", "raleway", "work-sans", "lora", "playfair-display"];

// El link de cada organizacion (/<slug>/) sale de su nombre: minusculas, sin tildes y con
// guiones en lugar de espacios y simbolos ("Café Norte" -> "cafe-norte"). No se elige a mano.
// La misma regla esta en orgSlug() de src/lib/tenant.jsx, que la usa para mostrar el link
// antes de guardar; la que decide es esta.
function orgSlug(name: string) {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").slice(0, 60).replace(/^-+|-+$/g, "");
}

function randomPassword() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

async function uploadOrgAsset(
  admin: ReturnType<typeof createClient>,
  opts: { id: string; folder: "logo" | "favicon"; column: "logo_path" | "favicon_path"; filename: string; contentType?: string; dataBase64: string },
) {
  const bytes = Uint8Array.from(atob(opts.dataBase64), (c) => c.charCodeAt(0));
  if (bytes.byteLength > 5 * 1024 * 1024) return { error: "El archivo pesa más de 5 MB" };
  const safeName = opts.filename.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
  const path = `${opts.id}/${opts.folder}/${Date.now()}-${safeName}`;
  const { error: upErr } = await admin.storage.from("org-logos").upload(path, bytes, { contentType: opts.contentType || "application/octet-stream", upsert: false });
  if (upErr) return { error: upErr.message };
  const { data, error } = await admin.from("organizations").update({ [opts.column]: path }).eq("id", opts.id).select().single();
  if (error) return { error: error.message };
  return { organization: data };
}

// Busca que es HOY un email, antes de tocarlo: si ya es admin de plataforma o ya pertenece
// a una organizacion, crear/resetear esa cuenta a ciegas pisaria quien es sin avisar (y
// la rompe: hoy "soy admin de plataforma" y "tengo perfil" son mutuamente excluyentes en
// App.jsx -- alguien con las dos cosas queda atrapado en una sola pantalla para siempre).
async function findExistingIdentity(admin: ReturnType<typeof createClient>, email: string) {
  const { data: list, error } = await admin.auth.admin.listUsers({ perPage: 200 });
  if (error) throw error;
  const user = list.users.find((u) => u.email === email);
  if (!user) return null;
  const { data: adminRow } = await admin.from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle();
  const { data: profile } = await admin.from("profiles").select("*").eq("id", user.id).maybeSingle();
  return { userId: user.id, isPlatformAdmin: Boolean(adminRow), profile };
}

async function ensureAuthUser(admin: ReturnType<typeof createClient>, email: string, fullName: string | undefined, password: string) {
  const { data: list, error: listErr } = await admin.auth.admin.listUsers({ perPage: 200 });
  if (listErr) throw listErr;
  let user = list.users.find((u) => u.email === email);
  if (user) {
    const { error } = await admin.auth.admin.updateUserById(user.id, { password, email_confirm: true });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName || email } });
    if (error) throw error;
    user = data.user;
  }
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "no_autorizado" }, 401);

  const userClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser(jwt);
  if (userErr || !userData?.user) return json({ error: "no_autorizado" }, 401);

  const { data: isAdmin, error: adminErr } = await userClient.rpc("is_platform_admin");
  if (adminErr || !isAdmin) return json({ error: "no_autorizado" }, 403);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const body = await req.json().catch(() => ({} as Record<string, unknown>));

  try {
    if (body.action === "create_org") {
      const { event, team } = body as {
        event: { name: string; city?: string; venue?: string; start: string; end: string };
        team: { email: string; name?: string };
      };
      const name = String(body.name || "").trim();
      if (!name || !event?.name || !event?.start || !event?.end || !team?.email) {
        return json({ error: "faltan_datos" }, 400);
      }
      const slug = orgSlug(name);
      if (!slug) return json({ error: "nombre_invalido" }, 400);

      // Se valida el email del equipo ANTES de tocar organizations/events: si se rechaza
      // aca abajo, no puede quedar una organizacion (y su evento) huerfana sin nadie que
      // pueda entrar a ella. existingOrg (por slug, no por insert) es lo que permite que
      // volver a correr esto con el MISMO nombre y el MISMO email siga siendo idempotente.
      const { data: existingOrg } = await admin.from("organizations").select("id").eq("slug", slug).maybeSingle();
      const identity = await findExistingIdentity(admin, team.email);
      if (identity?.isPlatformAdmin) return json({ error: "ese_email_ya_es_admin_de_plataforma" }, 400);
      if (identity?.profile && identity.profile.organization_id !== existingOrg?.id) return json({ error: "ese_email_ya_pertenece_a_otra_organizacion" }, 400);

      // Como el link sale del nombre, dos organizaciones con el mismo nombre chocan: sin esto
      // la segunda alta se meteria en la primera. Solo se reusa una existente si es esta misma
      // alta repetida (el email ya es de esa organizacion) o si quedo a medio crear, sin nadie
      // de equipo (el perfil temporal de un admin que la esta viendo no cuenta).
      if (existingOrg && identity?.profile?.organization_id !== existingOrg.id) {
        const { data: admins } = await admin.from("platform_admins").select("user_id");
        const adminIds = new Set((admins || []).map((a) => a.user_id));
        const { data: members } = await admin.from("profiles").select("id").eq("organization_id", existingOrg.id).eq("kind", "team");
        if ((members || []).some((m) => !adminIds.has(m.id))) return json({ error: "ya_existe_una_organizacion_con_ese_nombre" }, 400);
      }

      const { data: org, error: orgErr } = await admin.from("organizations")
        .upsert({ name, slug }, { onConflict: "slug" }).select().single();
      if (orgErr) return json({ error: orgErr.message }, 400);

      const { data: existingEvents } = await admin.from("events").select("id").eq("organization_id", org.id).limit(1);
      let ev = existingEvents?.[0];
      if (!ev) {
        const { data: newEv, error: evErr } = await admin.from("events")
          .insert({ organization_id: org.id, name: event.name, city: event.city || "", venue: event.venue || "", start_date: event.start, end_date: event.end })
          .select().single();
        if (evErr) return json({ error: evErr.message }, 400);
        ev = newEv;
      }

      const password = randomPassword();
      const user = await ensureAuthUser(admin, team.email, team.name, password);
      const { error: profErr } = await admin.from("profiles")
        .upsert({ id: user.id, full_name: team.name || team.email, title: "Equipo", kind: "team", sponsor_id: null, organization_id: org.id }, { onConflict: "id" });
      if (profErr) return json({ error: profErr.message }, 400);

      return json({ organization: org, event: ev, team: { email: team.email, password } });
    }

    if (body.action === "add_platform_admin") {
      const { email, full_name } = body as { email: string; full_name?: string };
      if (!email) return json({ error: "faltan_datos" }, 400);

      const identity = await findExistingIdentity(admin, email);
      if (identity?.profile) return json({ error: "ese_email_ya_pertenece_a_una_organizacion" }, 400);

      const password = randomPassword();
      const user = await ensureAuthUser(admin, email, full_name, password);
      const { error } = await admin.from("platform_admins").upsert({ user_id: user.id }, { onConflict: "user_id" });
      if (error) return json({ error: error.message }, 400);
      return json({ email, password });
    }

    if (body.action === "list_orgs") {
      const { data: orgs, error: orgsErr } = await admin.from("organizations").select("*").order("created_at", { ascending: false });
      if (orgsErr) return json({ error: orgsErr.message }, 400);

      const { data: profiles, error: profErr } = await admin.from("profiles").select("id, full_name, title, organization_id").eq("kind", "team");
      if (profErr) return json({ error: profErr.message }, 400);

      // Si el admin esta "viendo como equipo" alguna organizacion ahora mismo, tiene un
      // perfil temporal ahi -- no lo mostramos como si fuera un miembro de equipo real.
      const { data: admins } = await admin.from("platform_admins").select("user_id");
      const adminIds = new Set((admins || []).map((a) => a.user_id));

      const { data: userList, error: listErr } = await admin.auth.admin.listUsers({ perPage: 200 });
      if (listErr) return json({ error: listErr.message }, 400);
      const emailById = new Map(userList.users.map((u) => [u.id, u.email]));

      const teamByOrg = new Map<string, { email: string; full_name: string; title: string }[]>();
      for (const p of (profiles || []).filter((p) => !adminIds.has(p.id))) {
        const list = teamByOrg.get(p.organization_id) || [];
        list.push({ email: emailById.get(p.id) || "(sin email)", full_name: p.full_name, title: p.title });
        teamByOrg.set(p.organization_id, list);
      }

      return json({ organizations: (orgs || []).map((o) => ({ ...o, team: teamByOrg.get(o.id) || [] })) });
    }

    if (body.action === "update_org") {
      const { id, color_primary, color_accent, font_family, font_size, show_eventplus_login, show_eventplus_portal, show_org_logo, show_org_name, show_app_name, color_opacity } = body as {
        id: string; color_primary?: string | null; color_accent?: string | null;
        font_family?: string | null; font_size?: number | null; show_eventplus_login?: boolean; show_eventplus_portal?: boolean;
        show_org_logo?: boolean; show_org_name?: boolean; show_app_name?: boolean; color_opacity?: number | null;
      };
      const name = String(body.name || "").trim();
      if (!id || !name) return json({ error: "faltan_datos" }, 400);
      // Todo se valida antes de escribir. La base tambien lo controla (checks de 0016), pero
      // asi el error llega con un codigo que humanEdgeError sabe explicar.
      const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
      if ((color_primary && !HEX.test(color_primary)) || (color_accent && !HEX.test(color_accent))) return json({ error: "color_invalido" }, 400);
      if (font_family && !FONTS.includes(font_family)) return json({ error: "fuente_invalida" }, 400);
      if (font_size != null && !(Number.isInteger(font_size) && font_size >= 14 && font_size <= 18)) return json({ error: "tamano_invalido" }, 400);
      // Opacidad de los colores (0020): 10 a 100; 20 es la de EventPlus.
      if (color_opacity != null && !(Number.isInteger(color_opacity) && color_opacity >= 10 && color_opacity <= 100)) return json({ error: "opacidad_invalida" }, 400);
      // El link solo cambia si cambia el nombre: guardar colores no le mueve el link a una
      // organizacion vieja cuyo slug no coincide con su nombre.
      const { data: current } = await admin.from("organizations").select("name, slug").eq("id", id).maybeSingle();
      if (!current) return json({ error: "organizacion_no_existe" }, 400);
      const slug = name === current.name ? current.slug : orgSlug(name);
      if (!slug) return json({ error: "nombre_invalido" }, 400);
      if (slug !== current.slug) {
        const { data: clash } = await admin.from("organizations").select("id").eq("slug", slug).neq("id", id).maybeSingle();
        if (clash) return json({ error: "ya_existe_una_organizacion_con_ese_nombre" }, 400);
      }
      // Solo se tocan los campos que llegan: un panel viejo que no manda fuente ni logo de
      // EventPlus no los borra.
      const update: Record<string, unknown> = { name, slug, color_primary: color_primary || null, color_accent: color_accent || null };
      if (font_family !== undefined) update.font_family = font_family || null;
      if (font_size !== undefined) update.font_size = font_size ?? null;
      if (typeof show_eventplus_login === "boolean") update.show_eventplus_login = show_eventplus_login;
      if (typeof show_eventplus_portal === "boolean") update.show_eventplus_portal = show_eventplus_portal;
      // Ocultar el logo de la organizacion no lo borra: logo_path queda para volver a mostrarlo.
      if (typeof show_org_logo === "boolean") update.show_org_logo = show_org_logo;
      // Ocultar el nombre (0021) solo lo saca de al lado del logo; el nombre no cambia.
      if (typeof show_org_name === "boolean") update.show_org_name = show_org_name;
      // Ocultar "Patrocinios" (0022) solo lo saca de al lado del logo.
      if (typeof show_app_name === "boolean") update.show_app_name = show_app_name;
      // La columna es NOT NULL: si no llega (o llega null), queda la que tenia.
      if (color_opacity != null) update.color_opacity = color_opacity;
      const { data, error } = await admin.from("organizations")
        .update(update)
        .eq("id", id).select().single();
      if (error) return json({ error: error.message }, 400);
      return json({ organization: data });
    }

    if (body.action === "upload_org_logo" || body.action === "upload_org_favicon") {
      const { id, filename, contentType, dataBase64 } = body as {
        id: string; filename: string; contentType?: string; dataBase64: string;
      };
      if (!id || !filename || !dataBase64) return json({ error: "faltan_datos" }, 400);
      const isFavicon = body.action === "upload_org_favicon";
      const result = await uploadOrgAsset(admin, {
        id, filename, contentType, dataBase64,
        folder: isFavicon ? "favicon" : "logo",
        column: isFavicon ? "favicon_path" : "logo_path",
      });
      if (result.error) return json({ error: result.error }, 400);
      return json({ organization: result.organization });
    }

    if (body.action === "start_impersonation") {
      // No crea una identidad nueva ni cambia el login: le da a la MISMA cuenta del admin
      // un perfil de equipo temporal en esa organizacion (upsert por id, asi que si ya
      // estaba viendo otra organizacion, pasa a esta -- un admin ve una a la vez). Hace
      // falta service_role porque is_team() todavia es falso para el admin en este momento
      // (no tiene perfil aun), asi que profiles_team_insert lo rechazaria por RLS.
      const { organization_id } = body as { organization_id: string };
      if (!organization_id) return json({ error: "faltan_datos" }, 400);
      const { error } = await admin.from("profiles").upsert(
        { id: userData.user.id, full_name: "Admin de plataforma", title: "Viendo como equipo", kind: "team", sponsor_id: null, organization_id },
        { onConflict: "id" },
      );
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: "accion_invalida" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
