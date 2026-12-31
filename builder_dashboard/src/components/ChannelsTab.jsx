import React, { useEffect, useState } from "react";
import { Copy, Eye, EyeOff, Instagram, MessageCircle, QrCode, RefreshCw, Send } from "lucide-react";
import { whatsapp } from "../api/studioClient";

const upcoming = [[Send, "Telegram"], [Instagram, "Instagram DMs"], [QrCode, "Hosted Link / QR"]];
const date = (value) => value ? new Date(value).toLocaleString() : "Never";

function Secret({ label, saved, value, change }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="field-group">
      <span>{label} {saved && <small className="wa-pill verified">Saved</small>}</span>
      <div className="wa-row">
        <input aria-label={label} type={visible ? "text" : "password"} autoComplete="new-password"
          placeholder={saved ? "Leave blank to keep saved " + (label.includes("Token") ? "token" : "secret") : label}
          value={value || ""} onChange={(e) => change(e.target.value)} />
        <button type="button" className="btn btn-secondary" aria-label={(visible ? "Hide " : "Show ") + label}
          onClick={() => setVisible(!visible)}><Icon size={16} /></button>
      </div>
    </div>
  );
}

function CopyField({ label, value }) {
  const [hint, setHint] = useState("Copy");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setHint("Copied");
    } catch {
      setHint("Select and copy manually");
    }
    setTimeout(() => setHint("Copy"), 2200);
  }
  return (
    <div className="field-group">
      <span>{label}</span>
      <div className="wa-row">
        <input aria-label={label} readOnly value={value} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn-secondary" onClick={copy}><Copy size={14} />{hint}</button>
      </div>
    </div>
  );
}

export default function ChannelsTab({ projectId }) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState({});
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [test, setTest] = useState("");

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const result = await whatsapp(projectId);
        if (active) setSaved(result);
      } catch (err) {
        if (active) setError(err.message);
      }
    }
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [projectId]);

  if (!saved) return <div className="section-card" role="status">{error || "Loading channels…"}</div>;
  const form = { ...saved, ...draft };
  const status = saved.last_error ? "Error" : !saved.enabled ? "Disabled"
    : saved.webhook_verified_at && saved.phone_number_id && saved.has_access_token && saved.has_app_secret
      ? "Verified" : "Needs Setup";
  const pill = <small className={"wa-pill " + status.toLowerCase().split(" ")[0]}>{status}</small>;
  function change(key, value) {
    setDraft({ ...draft, [key]: value });
    setNotice("");
    setTest("");
  }
  function toggle(key, label) {
    return <label className="wa-toggle">
      <input type="checkbox" role="switch" checked={form[key]} onChange={(e) => change(key, e.target.checked)} />
      {label}
    </label>;
  }
  async function submit(action) {
    if (action === "rotate" && !window.confirm("Replace the verify token? Verify the webhook again in Meta using the new token.")) return;
    setBusy(action);
    setError("");
    setNotice("");
    setTest("");
    try {
      if (action === "test") {
        await whatsapp(projectId, "/test", { to });
        setTest("Test message accepted by Meta.");
        setSaved({ ...saved, last_error: null });
      } else if (action === "rotate") {
        setSaved(await whatsapp(projectId, "/regenerate-verify-token"));
        setNotice("New token generated. Verify again in Meta.");
      } else {
        setSaved(await whatsapp(projectId, "", draft));
        setDraft({});
        setNotice("WhatsApp settings saved.");
      }
    } catch (err) {
      if (action === "test") setTest(err.message);
      else setError(err.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="wa">
      <div className="wa-cards">
        <div className="wa-selected"><MessageCircle size={19} />WhatsApp Business{pill}</div>
        {upcoming.map(([Icon, name]) => (
          <button disabled key={name}><Icon size={19} />{name}<small>Coming Soon</small></button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); submit("save"); }}>
        <fieldset disabled={!!busy}>
          <section className="section-card">
            <div className="wa-row">{toggle("enabled", "Enable WhatsApp")}{pill}</div>
            <div className="wa-grid field-help">
              <span>Webhook verified<br />{date(saved.webhook_verified_at)}</span>
              <span>Last event received<br />{date(saved.last_webhook_at)}</span>
            </div>
            {saved.last_error && <p role="alert">{saved.last_error}</p>}
            <details>
              <summary>Setup checklist · 4 steps</summary>
              <ol>
                <li>In Meta App → WhatsApp → API Setup, copy the Phone Number ID and test or permanent token.</li>
                <li>In Business Settings → System Users, generate a permanent token with whatsapp_business_messaging and whatsapp_business_management.</li>
                <li>Copy the App Secret from App Settings → Basic. Save your credentials below.</li>
                <li>In WhatsApp → Configuration → Webhook, paste the callback URL and verify token. Click Verify and save, then subscribe to messages.</li>
              </ol>
            </details>
          </section>
          <section className="section-card">
            <h3>Webhook setup</h3>
            <CopyField label="Callback URL" value={saved.callback_url} />
            <CopyField label="Verify Token" value={saved.verify_token} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => submit("rotate")}>
              <RefreshCw size={14} /> Regenerate token
            </button>
          </section>
          <section className="section-card">
            <h3>Meta credentials</h3>
            <div className="wa-grid">
              {[["phone_number_id", "Phone Number ID"], ["waba_id", "WhatsApp Business Account ID (WABA ID, optional)"]].map(([key, label]) =>
                <label key={key} className="field-group"><span>{label}</span>
                  <input inputMode="numeric" pattern="[0-9]*" maxLength={64} value={form[key] || ""}
                    onChange={(e) => change(key, e.target.value.trim())} />
                </label>)}
            </div>
            <Secret label="Permanent Access Token" saved={saved.has_access_token} value={draft.access_token}
              change={(value) => change("access_token", value)} />
            <Secret label="Meta App Secret" saved={saved.has_app_secret} value={draft.app_secret}
              change={(value) => change("app_secret", value)} />
            {toggle("send_read_receipt", "Send read receipts")}
            {toggle("show_starter_buttons", "Use starter questions as quick buttons")}
            <div className="wa-row">
              <button className="btn btn-primary">{busy === "save" ? "Saving…" : "Save WhatsApp settings"}</button>
              <span role="status">{notice || (Object.keys(draft).length ? "Unsaved changes" : "")}</span>
            </div>
            {error && <p role="alert">{error}</p>}
          </section>
        </fieldset>
      </form>
      <form className="section-card" onSubmit={(e) => { e.preventDefault(); submit("test"); }}>
        <h3>Quick test</h3>
        <p className="field-help">Uses saved credentials. Message your business number first to open the 24-hour reply window.</p>
        <div className="field-group">
          <span>Recipient phone</span>
          <div className="wa-row">
            <input type="tel" required aria-label="Recipient phone" placeholder="91XXXXXXXXXX" value={to} onChange={(e) => setTo(e.target.value)} />
            <button className="btn btn-secondary" disabled={!!busy}><Send size={15} />{busy === "test" ? "Sending…" : "Send Test Message"}</button>
          </div>
        </div>
        <div role="status">{test}</div>
      </form>
    </div>
  );
}
