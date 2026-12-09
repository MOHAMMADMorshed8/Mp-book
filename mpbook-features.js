/*
 * MP book feature add-on.
 * In the existing index.html module, after start(user) has completed, call:
 *   window.initMPBookFeatures(sb, user);
 * Also add <script> support by importing this file as a module.
 */
export function initMPBookFeatures(sb, user) {
  if (!sb || !user || document.getElementById("mpbook-extra")) return;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
  const style = document.createElement("style");
  style.textContent = `
  #mpbook-extra{margin:14px 0} #mpbook-extra .mp-panel{background:#15243a;border:1px solid #344763;border-radius:14px;padding:14px;margin:12px 0;color:#edf2fa}
  #mpbook-extra input,#mpbook-extra textarea,#mpbook-extra select{box-sizing:border-box;width:100%;padding:10px;margin:5px 0 10px;background:#101c30;color:white;border:1px solid #455773;border-radius:8px}
  #mpbook-extra button{padding:9px 12px;border:0;border-radius:8px;background:#f5c85b;color:#101827;font-weight:bold;margin:4px;cursor:pointer}
  #mpbook-extra .mp-muted{color:#a9b6c9;font-size:13px} #mpbook-extra .mp-online{color:#5ce09a}
  #mpbook-extra .mp-item{padding:10px;border-bottom:1px solid #344763}
  `;
  document.head.appendChild(style);
  const host = document.createElement("section");
  host.id = "mpbook-extra";
  host.innerHTML = `
    <div class="mp-panel">
      <h3>🟢 Online / Last Seen</h3>
      <p id="mp-presence-status" class="mp-muted">স্ট্যাটাস লোড হচ্ছে…</p>
      <label><input id="mp-active-toggle" type="checkbox" checked style="width:auto"> Active Status দেখান</label>
      <label><input id="mp-lastseen-toggle" type="checkbox" style="width:auto"> Last Seen লুকান</label>
      <button id="mp-save-privacy">Privacy Save</button>
    </div>
    <div class="mp-panel">
      <h3>📢 Marketing Center</h3>
      <p class="mp-muted">সব বিজ্ঞাপন ও Boost পোস্ট Admin অনুমোদনের আগে Pending থাকবে।</p>
      <form id="mp-ad-form">
        <input id="mp-ad-title" required maxlength="100" placeholder="Campaign / পণ্যের নাম">
        <textarea id="mp-ad-desc" required maxlength="1000" placeholder="বিজ্ঞাপনের বিবরণ"></textarea>
        <input id="mp-ad-url" type="url" placeholder="Website / পণ্যের লিংক (ঐচ্ছিক)">
        <select id="mp-ad-type"><option value="boost">Post Boost</option><option value="ad">Ads Manager</option><option value="business">Business Promotion</option></select>
        <input id="mp-ad-budget" type="number" min="0" step="0.01" value="0" placeholder="Budget">
        <input id="mp-ad-days" type="number" min="1" max="90" value="7" required>
        <button type="submit">Review-এর জন্য পাঠান</button>
      </form>
      <div id="mp-ad-message" class="mp-muted"></div>
      <div id="mp-my-ads"></div>
    </div>
    <div class="mp-panel">
      <h3>🛡️ Admin Ad Review</h3>
      <div id="mp-admin-ads" class="mp-muted">Admin account হলে Pending বিজ্ঞাপন দেখা যাবে।</div>
    </div>
    <div class="mp-panel">
      <h3>📞 Messenger Voice Call</h3>
      <p class="mp-muted">শুধু Accepted Friends-কে কল করা যাবে। Friends তালিকা থেকে User ID নিয়ে কল শুরু করুন।</p>
      <input id="mp-call-user" placeholder="বন্ধুর User ID">
      <button id="mp-call-start">Call</button>
      <button id="mp-call-accept">Accept</button>
      <button id="mp-call-reject">Reject</button>
      <button id="mp-call-mute">Mute / Unmute</button>
      <button id="mp-call-speaker">Speaker On / Off</button>
      <button id="mp-call-end">End Call</button>
      <p id="mp-call-status" class="mp-muted">কোনো কল নেই</p>
      <audio id="mp-remote-audio" autoplay playsinline></audio>
    </div>`;
  const app = document.getElementById("app");
  (app || document.body).appendChild(host);
  const $ = id => document.getElementById(id);
  let presenceChannel, callChannel, pc, activeCall, localStream, muted = false;
  const say = (id, msg) => { $(id).textContent = msg; };

  async function presenceBeat() {
    const now = new Date().toISOString();
    const r = await sb.from("user_presence").upsert({
      user_id:user.id, is_online:true, last_seen:now, updated_at:now
    }, {onConflict:"user_id"});
    if (r.error) say("mp-presence-status", "Presence setup হয়নি: " + r.error.message);
  }
  async function loadPrivacy() {
    const p = await sb.from("profiles").select("show_active_status,hide_last_seen").eq("id",user.id).maybeSingle();
    if (p.data) {
      $("mp-active-toggle").checked = p.data.show_active_status !== false;
      $("mp-lastseen-toggle").checked = p.data.hide_last_seen === true;
    }
  }
  $("mp-save-privacy").onclick = async () => {
    const r = await sb.from("profiles").update({
      show_active_status:$("mp-active-toggle").checked,
      hide_last_seen:$("mp-lastseen-toggle").checked
    }).eq("id",user.id);
    say("mp-presence-status", r.error ? r.error.message : "Privacy settings সংরক্ষণ হয়েছে।");
  };
  async function displayPresence() {
    const r = await sb.from("user_presence").select("user_id,is_online,last_seen").neq("user_id",user.id).limit(100);
    if (r.error) return;
    const ids = r.data.map(x=>x.user_id);
    if (!ids.length) { say("mp-presence-status","আপনি অনলাইন আছেন 🟢"); return; }
    const prof = await sb.from("profiles").select("id,full_name,show_active_status,hide_last_seen").in("id",ids);
    const byId = Object.fromEntries((prof.data||[]).map(x=>[x.id,x]));
    const lines = r.data.map(x=>{
      const p=byId[x.user_id]||{};
      const name=p.full_name||"User";
      if (p.show_active_status === false) return `${name}: Status hidden`;
      if (x.is_online) return `${name}: 🟢 Online`;
      if (p.hide_last_seen) return `${name}: Offline`;
      return `${name}: Last Seen ${new Date(x.last_seen).toLocaleString()}`;
    });
    say("mp-presence-status","আপনি অনলাইন আছেন 🟢\n"+lines.join(" • "));
  }
  async function loadAds() {
    const mine=await sb.from("marketing_ads").select("*").eq("owner_id",user.id).order("created_at",{ascending:false});
    $("mp-my-ads").innerHTML = mine.error ? esc(mine.error.message) : (mine.data||[]).map(a=>
      `<div class="mp-item"><b>${esc(a.title)}</b> — ${esc(a.status)}<div class="mp-muted">Budget: ${esc(a.budget)} | ${esc(a.duration_days)} দিন | Impressions: ${esc(a.impressions)} | Clicks: ${esc(a.clicks)}</div>
      ${a.status==="approved" ? `<button data-pause="${esc(a.id)}">Pause</button>` : ""}</div>`).join("") || "এখনো কোনো Campaign নেই।";
    const prof=await sb.from("profiles").select("is_admin").eq("id",user.id).maybeSingle();
    if (!prof.data?.is_admin) { $("mp-admin-ads").textContent="Admin access প্রয়োজন।"; return; }
    const pending=await sb.from("marketing_ads").select("*").eq("status","pending").order("created_at");
    $("mp-admin-ads").innerHTML = pending.error ? esc(pending.error.message) : (pending.data||[]).map(a=>
      `<div class="mp-item"><b>${esc(a.title)}</b><p>${esc(a.description)}</p><small>${esc(a.campaign_type)} · Budget ${esc(a.budget)}</small><br>
      <button data-approve="${esc(a.id)}">Approve</button><button data-reject="${esc(a.id)}">Reject</button></div>`).join("") || "Pending বিজ্ঞাপন নেই।";
  }
  $("mp-ad-form").onsubmit=async e=>{
    e.preventDefault();
    const r=await sb.from("marketing_ads").insert({
      owner_id:user.id,title:$("mp-ad-title").value.trim(),description:$("mp-ad-desc").value.trim(),
      destination_url:$("mp-ad-url").value.trim()||null,campaign_type:$("mp-ad-type").value,
      budget:Number($("mp-ad-budget").value),duration_days:Number($("mp-ad-days").value),status:"pending"
    });
    say("mp-ad-message",r.error ? r.error.message : "Campaign Pending — Admin approval না হওয়া পর্যন্ত বিজ্ঞাপন চালু হবে না।");
    if(!r.error){e.target.reset();loadAds();}
  };
  host.addEventListener("click",async e=>{
    const b=e.target.closest("button"); if(!b)return;
    if(b.dataset.pause){
      const r=await sb.from("marketing_ads").update({status:"paused"}).eq("id",b.dataset.pause).eq("owner_id",user.id);
      if(r.error)alert(r.error.message); loadAds();
    }
    for(const [key,status] of [["approve","approved"],["reject","rejected"]]){
      if(b.dataset[key]){
        const r=await sb.from("marketing_ads").update({status,reviewed_at:new Date().toISOString()}).eq("id",b.dataset[key]).eq("status","pending");
        if(r.error)alert(r.error.message); loadAds();
      }
    }
  });

  // WebRTC voice call signaling. Supabase RLS migration restricts calls to accepted friends.
  async function ensurePeer() {
    if(pc) return pc;
    pc=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
    pc.ontrack=e=>{ $("mp-remote-audio").srcObject=e.streams[0]; };
    pc.onicecandidate=async e=>{
      if(!e.candidate||!activeCall)return;
      const field=activeCall.caller_id===user.id?"caller_candidate":"callee_candidate";
      await sb.from("voice_calls").update({[field]:e.candidate.toJSON()}).eq("id",activeCall.id);
    };
    localStream=await navigator.mediaDevices.getUserMedia({audio:true});
    localStream.getTracks().forEach(t=>pc.addTrack(t,localStream));
    return pc;
  }
  async function watchCall(callId) {
    if(callChannel) await sb.removeChannel(callChannel);
    callChannel=sb.channel("mp-call-"+callId).on("postgres_changes",{
      event:"UPDATE",schema:"public",table:"voice_calls",filter:"id=eq."+callId
    },async payload=>{
      const c=payload.new; activeCall=c;
      try {
        if(c.status==="accepted" && c.answer && pc && !pc.currentRemoteDescription && c.caller_id===user.id)
          await pc.setRemoteDescription(c.answer);
        const remote=c.caller_id===user.id?c.callee_candidate:c.caller_candidate;
        if(remote && pc) await pc.addIceCandidate(new RTCIceCandidate(remote));
        if(["rejected","ended","missed"].includes(c.status)) cleanupCall(c.status);
      } catch(err){say("mp-call-status","Call signaling error: "+err.message);}
    }).subscribe();
  }
  $("mp-call-start").onclick=async()=>{
    try{
      const friend=$("mp-call-user").value.trim();
      if(!friend) throw Error("বন্ধুর User ID দিন");
      const f=await sb.rpc("mpbook_are_friends",{a:user.id,b:friend});
      if(f.error) throw f.error;
      if(!f.data) throw Error("শুধু Accepted Friend-কে কল করা যাবে");
      const p=await ensurePeer();
      const offer=await p.createOffer(); await p.setLocalDescription(offer);
      const r=await sb.from("voice_calls").insert({caller_id:user.id,callee_id:friend,offer:p.localDescription,status:"ringing"}).select().single();
      if(r.error)throw r.error;
      activeCall=r.data; await watchCall(activeCall.id);
      say("mp-call-status","কল করা হচ্ছে…");
    }catch(err){say("mp-call-status",err.message);}
  };
  $("mp-call-accept").onclick=async()=>{
    try{
      if(!activeCall || activeCall.callee_id!==user.id) throw Error("গ্রহণ করার মতো incoming call নেই");
      const p=await ensurePeer(); await p.setRemoteDescription(activeCall.offer);
      const answer=await p.createAnswer(); await p.setLocalDescription(answer);
      const r=await sb.from("voice_calls").update({answer:p.localDescription,status:"accepted"}).eq("id",activeCall.id);
      if(r.error)throw r.error;
      await watchCall(activeCall.id); say("mp-call-status","কল চালু হয়েছে");
    }catch(err){say("mp-call-status",err.message);}
  };
  $("mp-call-reject").onclick=async()=>{
    if(activeCall) await sb.from("voice_calls").update({status:"rejected",ended_at:new Date().toISOString()}).eq("id",activeCall.id);
    cleanupCall("rejected");
  };
  $("mp-call-end").onclick=async()=>{
    if(activeCall) await sb.from("voice_calls").update({status:"ended",ended_at:new Date().toISOString()}).eq("id",activeCall.id);
    cleanupCall("ended");
  };
  $("mp-call-mute").onclick=()=>{
    if(!localStream)return;
    muted=!muted; localStream.getAudioTracks().forEach(t=>t.enabled=!muted);
    say("mp-call-status",muted?"Microphone muted":"Microphone unmuted");
  };
  $("mp-call-speaker").onclick=()=>{
    const a=$("mp-remote-audio"); a.muted=!a.muted;
    say("mp-call-status",a.muted?"Speaker off":"Speaker on");
  };
  function cleanupCall(reason){
    if(pc){pc.close();pc=null;} if(localStream){localStream.getTracks().forEach(t=>t.stop());localStream=null;}
    $("mp-remote-audio").srcObject=null; activeCall=null;
    say("mp-call-status","Call "+reason);
  }
  async function findIncoming(){
    const r=await sb.from("voice_calls").select("*").eq("callee_id",user.id).eq("status","ringing").order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(r.data){activeCall=r.data; await watchCall(r.data.id); say("mp-call-status","Incoming call! Accept বা Reject চাপুন।");}
  }
  async function boot(){
    await presenceBeat(); await loadPrivacy(); await displayPresence(); await loadAds(); await findIncoming();
    presenceChannel=sb.channel("mp-presence-"+user.id).on("postgres_changes",{
      event:"*",schema:"public",table:"user_presence"
    },displayPresence).subscribe();
    setInterval(presenceBeat,30000);
    document.addEventListener("visibilitychange",async()=>{
      if(document.hidden) await sb.from("user_presence").update({is_online:false,last_seen:new Date().toISOString()}).eq("user_id",user.id);
      else await presenceBeat();
    });
    window.addEventListener("beforeunload",()=>{sb.from("user_presence").update({is_online:false,last_seen:new Date().toISOString()}).eq("user_id",user.id);});
  }
  boot();
}
