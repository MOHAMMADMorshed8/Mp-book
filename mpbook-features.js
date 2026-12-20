
/* MP book Features Module
   Profile Presence + Privacy + Marketing Center
*/
export function initMPBookFeatures(sb, user) {
  if (!sb || !user || document.getElementById("mpbook-features-ready")) return;

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  }[c]));

  const style = document.createElement("style");
  style.id = "mpbook-features-style";
  style.textContent = `
    .mp-feature-panel {
      background:#15243a;
      border:1px solid #bd8b28;
      border-radius:14px;
      padding:14px;
      margin:12px 0;
      color:#edf2fa;
    }
    .mp-feature-panel input,
    .mp-feature-panel textarea,
    .mp-feature-panel select {
      box-sizing:border-box;
      width:100%;
      padding:10px;
      margin:5px 0 10px;
      background:#101c30;
      color:white;
      border:1px solid #455773;
      border-radius:8px;
    }
    .mp-feature-panel button {
      padding:9px 12px;
      border:0;
      border-radius:8px;
      background:#f5c85b;
      color:#101827;
      font-weight:bold;
      margin:4px;
      cursor:pointer;
    }
    .mp-feature-panel .muted {
      color:#a9b6c9;
      font-size:13px;
    }
    .mp-feature-panel .item {
      padding:10px;
      border-bottom:1px solid #344763;
    }
  `;
  document.head.appendChild(style);

  const ready = document.createElement("span");
  ready.id = "mpbook-features-ready";
  ready.hidden = true;
  document.body.appendChild(ready);

  const say = (id, msg) => {
    const el = $(id);
    if (el) el.textContent = msg;
  };

  /* PROFILE: Active Status and Privacy */
  const profilePage = $("profilePage");

  if (profilePage && !$("mp-profile-presence")) {
    const panel = document.createElement("section");
    panel.id = "mp-profile-presence";
    panel.className = "mp-feature-panel";

    panel.innerHTML = `
      <h3>🟢 Active Status & Last Seen</h3>
      <p id="mp-presence-status" class="muted">
        স্ট্যাটাস লোড হচ্ছে…
      </p>

      <label>
        <input id="mp-active-toggle" type="checkbox"
          checked style="width:auto">
        Active Status দেখান
      </label>

      <label>
        <input id="mp-lastseen-toggle" type="checkbox"
          style="width:auto">
        Last Seen লুকান
      </label>

      <button id="mp-save-privacy" type="button">
        Privacy Save
      </button>
    `;

    profilePage.querySelector(".card")?.appendChild(panel);
  }

  /* MARKETING CENTER */
  const marketingMount = $("mp-marketing-mount");

  if (marketingMount && !$("mp-marketing-panel")) {
    const marketing = document.createElement("div");
    marketing.id = "mp-marketing-panel";
    marketing.className = "mp-feature-panel";

    marketing.innerHTML = `
      <h3>📢 Marketing Center</h3>

      <p class="muted">
        বিজ্ঞাপন ও Boost পোস্ট Admin অনুমোদনের আগে Pending থাকবে।
      </p>

      <form id="mp-ad-form">
        <input id="mp-ad-title"
          required maxlength="100"
          placeholder="Campaign / পণ্যের নাম">

        <textarea id="mp-ad-desc"
          required maxlength="1000"
          placeholder="বিজ্ঞাপনের বিবরণ"></textarea>

        <input id="mp-ad-url"
          type="url"
          placeholder="Website / পণ্যের লিংক (ঐচ্ছিক)">

        <select id="mp-ad-type">
          <option value="boost">Post Boost</option>
          <option value="ad">Ads Manager</option>
          <option value="business">Business Promotion</option>
        </select>

        <input id="mp-ad-budget"
          type="number" min="0" step="0.01"
          value="0" placeholder="Budget">

        <input id="mp-ad-days"
          type="number" min="1" max="90"
          value="7" required>

        <button type="submit">
          Review-এর জন্য পাঠান
        </button>
      </form>

      <p id="mp-ad-message" class="muted"></p>

      <h3>আমার Campaign</h3>
      <div id="mp-my-ads"></div>

      <hr>

      <h3>🛡️ Admin Ad Review</h3>
      <div id="mp-admin-ads" class="muted">
        Admin account হলে Pending বিজ্ঞাপন দেখা যাবে।
      </div>
    `;

    marketingMount.appendChild(marketing);
  }

  /* PRESENCE */
  async function presenceBeat() {
    const now = new Date().toISOString();

    const r = await sb.from("user_presence").upsert({
      user_id: user.id,
      is_online: true,
      last_seen: now,
      updated_at: now
    }, {
      onConflict: "user_id"
    });

    if (r.error) {
      say("mp-presence-status",
        "Presence error: " + r.error.message);
    } else {
      say("mp-presence-status", "🟢 আপনি Active আছেন");
    }
  }

  /* PRIVACY SETTINGS */
  async function loadPrivacy() {
    const p = await sb.from("profiles")
      .select("show_active_status,hide_last_seen")
      .eq("id", user.id)
      .maybeSingle();

    if (p.error) {
      say("mp-presence-status",
        "Privacy load error: " + p.error.message);
      return;
    }

    if (p.data) {
      if ($("mp-active-toggle")) {
        $("mp-active-toggle").checked =
          p.data.show_active_status !== false;
      }

      if ($("mp-lastseen-toggle")) {
        $("mp-lastseen-toggle").checked =
          p.data.hide_last_seen === true;
      }
    }
  }

  $("mp-save-privacy")?.addEventListener("click", async () => {
    const r = await sb.from("profiles")
      .update({
        show_active_status: $("mp-active-toggle").checked,
        hide_last_seen: $("mp-lastseen-toggle").checked
      })
      .eq("id", user.id);

    say("mp-presence-status",
      r.error
        ? "Privacy save error: " + r.error.message
        : "Privacy settings সংরক্ষণ হয়েছে।"
    );
  });

  /* MARKETING CAMPAIGNS */
  async function loadAds() {
    const mine = await sb.from("marketing_ads")
      .select("*")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: false });

    const mineBox = $("mp-my-ads");

    if (mineBox) {
      mineBox.innerHTML = mine.error
        ? esc(mine.error.message)
        : (mine.data || []).map(a => `
          <div class="item">
            <b>${esc(a.title)}</b> — ${esc(a.status)}
            <div class="muted">
              Budget: ${esc(a.budget)}
              | ${esc(a.duration_days)} দিন
              | Impressions: ${esc(a.impressions)}
              | Clicks: ${esc(a.clicks)}
            </div>
            ${a.status === "approved"
              ? `<button data-pause="${esc(a.id)}">Pause</button>`
              : ""}
          </div>
        `).join("") || "এখনো কোনো Campaign নেই।";
    }

    const prof = await sb.from("profiles")
      .select("is_admin")
      .eq("id", user.id)
      .maybeSingle();

    const adminBox = $("mp-admin-ads");
    if (!adminBox) return;

    if (prof.error) {
      adminBox.textContent = prof.error.message;
      return;
    }

    if (!prof.data?.is_admin) {
      adminBox.textContent = "Admin access প্রয়োজন।";
      return;
    }

    const pending = await sb.from("marketing_ads")
      .select("*")
      .eq("status", "pending")
      .order("created_at");

    adminBox.innerHTML = pending.error
      ? esc(pending.error.message)
      : (pending.data || []).map(a => `
        <div class="item">
          <b>${esc(a.title)}</b>
          <p>${esc(a.description)}</p>
          <small>
            ${esc(a.campaign_type)}
            · Budget ${esc(a.budget)}
          </small>
          <br>
          <button data-approve="${esc(a.id)}">
            Approve
          </button>
          <button data-reject="${esc(a.id)}">
            Reject
          </button>
        </div>
      `).join("") || "Pending বিজ্ঞাপন নেই।";
  }

  /* CREATE CAMPAIGN */
  $("mp-ad-form")?.addEventListener("submit", async e => {
    e.preventDefault();

    const r = await sb.from("marketing_ads").insert({
      owner_id: user.id,
      title: $("mp-ad-title").value.trim(),
      description: $("mp-ad-desc").value.trim(),
      destination_url:
        $("mp-ad-url").value.trim() || null,
      campaign_type: $("mp-ad-type").value,
      budget: Number($("mp-ad-budget").value),
      duration_days: Number($("mp-ad-days").value),
      status: "pending"
    });

    say("mp-ad-message",
      r.error
        ? "Ad submit error: " + r.error.message
        : "Campaign Pending — Admin approval না হওয়া পর্যন্ত বিজ্ঞাপন চালু হবে না।"
    );

    if (!r.error) {
      e.target.reset();
      await loadAds();
    }
  });

  /* PAUSE / APPROVE / REJECT */
  marketingMount?.addEventListener("click", async e => {
    const b = e.target.closest("button");
    if (!b) return;

    if (b.dataset.pause) {
      const r = await sb.from("marketing_ads")
        .update({ status: "paused" })
        .eq("id", b.dataset.pause)
        .eq("owner_id", user.id);

      if (r.error) alert(r.error.message);
      await loadAds();
    }

    for (const [key, status] of [
      ["approve", "approved"],
      ["reject", "rejected"]
    ]) {
      if (b.dataset[key]) {
        const r = await sb.from("marketing_ads")
          .update({
            status,
            reviewed_at: new Date().toISOString()
          })
          .eq("id", b.dataset[key])
          .eq("status", "pending");

        if (r.error) alert(r.error.message);
        await loadAds();
      }
    }
  });

  /* START MODULE */
  async function boot() {
    await presenceBeat();
    await loadPrivacy();
    await loadAds();

    sb.channel("mp-presence-" + user.id)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "user_presence"
        },
        () => {}
      )
      .subscribe();

    setInterval(() => {
      if (!document.hidden) presenceBeat();
    }, 30000);

    document.addEventListener("visibilitychange", async () => {
      if (document.hidden) {
        await sb.from("user_presence")
          .update({
            is_online: false,
            last_seen: new Date().toISOString()
          })
          .eq("user_id", user.id);
      } else {
        await presenceBeat();
      }
    });

    window.addEventListener("beforeunload", () => {
      sb.from("user_presence")
        .update({
          is_online: false,
          last_seen: new Date().toISOString()
        })
        .eq("user_id", user.id);
    });
  }

  boot();
}
