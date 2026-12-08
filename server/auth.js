export async function exchangeCode(code, clientId, clientSecret) {
  if (typeof code !== "string" || !code || code.length > 4096) {
    return Response.json({ error: "invalid_code" }, { status: 400 });
  }
  if (!clientId || !clientSecret) {
    return Response.json({ error: "server_not_configured" }, { status: 503 });
  }
  try {
    const response = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json();
    if (!response.ok || !data.access_token) {
      return Response.json({ error: "token_failed" }, { status: 400 });
    }
    return Response.json({ access_token: data.access_token }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("Discord token exchange failed:", err);
    return Response.json({ error: "server_error" }, { status: 502 });
  }
}

export async function verifyDiscordToken(token, devAuth = false) {
  if (token.startsWith("dev.")) {
    const match = devAuth && /^dev[.]([A-Za-z0-9_-]{1,32})[.]([^.]{1,32})$/.exec(token);
    return match ? { id: match[1], username: match[2], global_name: match[2], avatar: null } : null;
  }
  try {
    const response = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
