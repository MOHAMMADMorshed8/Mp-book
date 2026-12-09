// MP book Voice Call — audio-only WebRTC + Supabase Realtime signaling
// Requires: voice_calls table, voice_call_signals table, accepted-friend RPC.
export function initMPBookVoiceCalls(sb, user) {
  if (!sb || !user || document.getElementById("mpbook-voice-panel")) return;

  // Remove the older, incomplete call controls from mpbook-features.js.
  document.getElementById("mp-call-start")?.closest(".mp-panel")?.remove();

  const host = document.getElementById("mpbook-extra") || document.getElementById("app") || document.body;
  const panel = document.createElement("section");
  panel.id = "mpbook-voice-panel";
  panel.className = "mp-panel";
  panel.style.cssText = "background:#15243a;border:1px solid #bd8b28;border-radius:14px;padding:14px;margin:14px 0;color:#edf2fa";
  panel.innerHTML = `
    <style>
      #mpbook-voice-panel select{width:100%;padding:11px;margin:8px 0;background:#101c30;color:white;border:1px solid #455773;border-radius:8px}
      #mpbook-voice-panel button{padding:10px 13px;margin:4px;border:0;border-radius:8px;background:#f5c85b;color:#101827;font-weight:bold}
      #mpbook-voice-panel button:disabled{opacity:.5}
      #mpbook-voice-panel .vc-status{color:#b8f5d6;white-space:pre-wrap;margin:10px 0}
    </style>
    <h3>📞 MP book Voice Call</h3>
    <p style="color:#a9b6c9;font-size:13px">শুধু Accepted Friends-কে অডিও কল করতে পারবেন। কলের জন্য Microphone permission দিন।</p>
    <label for="vc-friend">বন্ধু নির্বাচন করুন</label>
    <select id="vc-friend"><option value="">বন্ধু তালিকা লোড হচ্ছে…</option></select>
    <div>
      <button id="vc-call">📞 কল করুন</button>
      <button id="vc-accept" disabled>কল রিসিভ</button>
      <button id="vc-reject" disabled>রিজেক্ট</button>
      <button id="vc-mute" disabled>Mute</button>
      <button id="vc-end" disabled>কল কাটুন</button>
    </div>
    <p id="vc-status" class="vc-status">কল করার জন্য বন্ধু নির্বাচন করুন।</p>
    <audio id="vc-remote-audio" autoplay playsinline></audio>
  `;
  host.appendChild(panel);

  const $ = id => document.getElementById(id);
  let pc = null, localStream = null, activeCall = null;
  let callChannel = null, signalChannel = null, muted = false;
  const seenCandidates = new Set();

  function status(message) { $("vc-status").textContent = message; }
  function setCallButtons({incoming=false, connected=false}={}) {
    $("vc-accept").disabled = !incoming;
    $("vc-reject").disabled = !incoming;
    $("vc-mute").disabled = !connected;
    $("vc-end").disabled = !activeCall;
    $("vc-call").disabled = !!activeCall;
  }

  async function loadFriends() {
    const select = $("vc-friend");
    const r = await sb.from("friendships").select("requester_id,receiver_id")
      .eq("status", "accepted")
      .or(`requester_id.eq.${user.id},receiver_id.eq.${user.id}`);
    if (r.error) {
      select.innerHTML = '<option value="">বন্ধু তালিকা লোড হয়নি</option>';
      status("বন্ধু তালিকা লোড হয়নি: " + r.error.message);
      return;
    }
    const ids = [...new Set((r.data || []).map(x =>
      x.requester_id === user.id ? x.receiver_id : x.requester_id
    ))];
    if (!ids.length) {
      select.innerHTML = '<option value="">এখনো Accepted Friend নেই</option>';
      return;
    }
    const p = await sb.from("profiles").select("id,full_name,username").in("id", ids);
    if (p.error) {
      status("প্রোফাইল লোড হয়নি: " + p.error.message);
      return;
    }
    select.innerHTML = '<option value="">বন্ধু নির্বাচন করুন</option>' +
      (p.data || []).map(x => {
        const label = x.full_name || x.username || "MP book User";
        return `<option value="${x.id}">${escapeHTML(label)}</option>`;
      }).join("");
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
    }[c]));
  }

  async function verifyFriend(friendId) {
    const r = await sb.rpc("mpbook_are_friends", {a:user.id, b:friendId});
    if (r.error) throw r.error;
    if (!r.data) throw new Error("শুধু Accepted Friend-কে কল করা যাবে।");
  }

  async function ensurePeer() {
    if (pc) return pc;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("এই ব্রাউজারে Microphone পাওয়া যাচ্ছে না। HTTPS-এ খুলে চেষ্টা করুন।");
    }
    localStream = await navigator.mediaDevices.getUserMedia({audio:true, video:false});
    pc = new RTCPeerConnection({
      iceServers: [{urls:"stun:stun.l.google.com:19302"}]
    });
    localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
    pc.ontrack = event => {
      $("vc-remote-audio").srcObject = event.streams[0];
      $("vc-remote-audio").play().catch(() => {});
    };
    pc.onicecandidate = event => {
      if (event.candidate && activeCall) {
        sendSignal({type:"candidate", candidate:event.candidate.toJSON()})
          .catch(err => status("Network candidate error: " + err.message));
      }
    };
    pc.onconnectionstatechange = () => {
      if (!pc) return;
      if (pc.connectionState === "connected") {
        status("🟢 কল সংযুক্ত হয়েছে। কথা বলতে পারেন।");
        setCallButtons({connected:true});
      } else if (["failed","disconnected"].includes(pc.connectionState)) {
        status("নেটওয়ার্ক সংযোগ বিচ্ছিন্ন হয়েছে।");
      }
    };
    return pc;
  }

  async function sendSignal(signal) {
    if (!activeCall) throw new Error("কোনো সক্রিয় কল নেই।");
    const recipient = activeCall.caller_id === user.id
      ? activeCall.callee_id : activeCall.caller_id;
    const r = await sb.from("voice_call_signals").insert({
      call_id:activeCall.id, sender_id:user.id, recipient_id:recipient, signal
    });
    if (r.error) throw r.error;
  }

  async function handleSignal(row) {
    if (!activeCall || row.call_id !== activeCall.id || row.sender_id === user.id) return;
    const signal = row.signal || {};
    try {
      if (signal.type === "answer" && activeCall.caller_id === user.id && pc && !pc.currentRemoteDescription) {
        await pc.setRemoteDescription(signal.description);
      } else if (signal.type === "candidate" && pc && signal.candidate) {
        const key = JSON.stringify(signal.candidate);
        if (!seenCandidates.has(key)) {
          seenCandidates.add(key);
          if (pc.remoteDescription) await pc.addIceCandidate(signal.candidate);
          else {
            pc.__pendingCandidates = pc.__pendingCandidates || [];
            pc.__pendingCandidates.push(signal.candidate);
          }
        }
      } else if (signal.type === "hangup" || signal.type === "reject") {
        cleanup(signal.type === "reject" ? "অপর পক্ষ কল রিজেক্ট করেছে।" : "অপর পক্ষ কল কেটে দিয়েছে।");
      }
    } catch (err) {
      status("Call signaling error: " + err.message);
    }
  }

  async function subscribeToCall(callId) {
    if (signalChannel) await sb.removeChannel(signalChannel);
    signalChannel = sb.channel("mpbook-call-signals-" + callId)
      .on("postgres_changes", {
        event:"INSERT", schema:"public", table:"voice_call_signals",
        filter:`recipient_id=eq.${user.id}`
      }, event => handleSignal(event.new))
      .subscribe();
  }

  async function flushCandidates() {
    if (!pc?.remoteDescription || !pc.__pendingCandidates?.length) return;
    const pending = pc.__pendingCandidates.splice(0);
    for (const candidate of pending) await pc.addIceCandidate(candidate);
  }

  async function startCall() {
    try {
      const friendId = $("vc-friend").value;
      if (!friendId) throw new Error("প্রথমে বন্ধু নির্বাচন করুন।");
      await verifyFriend(friendId);
      await ensurePeer();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const r = await sb.from("voice_calls").insert({
        caller_id:user.id, callee_id:friendId,
        offer:pc.localDescription, status:"ringing"
      }).select().single();
      if (r.error) throw r.error;
      activeCall = r.data;
      await subscribeToCall(activeCall.id);
      setCallButtons();
      status("📲 বন্ধুকে কল করা হচ্ছে…");
    } catch (err) {
      cleanup("কল শুরু হয়নি: " + err.message);
    }
  }

  async function acceptCall() {
    try {
      if (!activeCall || activeCall.callee_id !== user.id) throw new Error("কোনো Incoming Call নেই।");
      await verifyFriend(activeCall.caller_id);
      await subscribeToCall(activeCall.id);
      await ensurePeer();
      await pc.setRemoteDescription(activeCall.offer);
      await flushCandidates();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await sendSignal({type:"answer", description:pc.localDescription});
      const r = await sb.from("voice_calls").update({status:"accepted"}).eq("id", activeCall.id);
      if (r.error) throw r.error;
      status("কল সংযোগ হচ্ছে…");
      setCallButtons({connected:true});
    } catch (err) {
      status("কল রিসিভ হয়নি: " + err.message);
    }
  }

  async function rejectCall() {
    if (!activeCall) return;
    try { await sendSignal({type:"reject"}); } catch (_) {}
    await sb.from("voice_calls").update({status:"rejected", ended_at:new Date().toISOString()}).eq("id", activeCall.id);
    cleanup("কল রিজেক্ট করা হয়েছে।");
  }

  async function endCall() {
    if (!activeCall) return;
    try { await sendSignal({type:"hangup"}); } catch (_) {}
    await sb.from("voice_calls").update({status:"ended", ended_at:new Date().toISOString()}).eq("id", activeCall.id);
    cleanup("কল শেষ হয়েছে।");
  }

  function cleanup(message) {
    if (pc) { pc.onicecandidate = null; pc.close(); pc = null; }
    if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
    $("vc-remote-audio").srcObject = null;
    activeCall = null; muted = false; seenCandidates.clear();
    if (signalChannel) { sb.removeChannel(signalChannel); signalChannel = null; }
    setCallButtons();
    status(message);
  }

  async function checkIncoming() {
    const r = await sb.from("voice_calls").select("*")
      .eq("callee_id", user.id).eq("status", "ringing")
      .order("created_at", {ascending:false}).limit(1).maybeSingle();
    if (r.error) { status("Incoming call check: " + r.error.message); return; }
    if (r.data && !activeCall) {
      activeCall = r.data;
      setCallButtons({incoming:true});
      await subscribeToCall(activeCall.id);
      status("📞 Incoming Call! কল রিসিভ অথবা রিজেক্ট করুন।");
    }
  }

  $("vc-call").addEventListener("click", startCall);
  $("vc-accept").addEventListener("click", acceptCall);
  $("vc-reject").addEventListener("click", rejectCall);
  $("vc-end").addEventListener("click", endCall);
  $("vc-mute").addEventListener("click", () => {
    if (!localStream) return;
    muted = !muted;
    localStream.getAudioTracks().forEach(track => track.enabled = !muted);
    $("vc-mute").textContent = muted ? "Unmute" : "Mute";
    status(muted ? "Microphone বন্ধ (Muted)।" : "Microphone চালু।");
  });

  sb.channel("mpbook-incoming-" + user.id)
    .on("postgres_changes", {
      event:"INSERT", schema:"public", table:"voice_calls",
      filter:`callee_id=eq.${user.id}`
    }, async event => {
      if (event.new.status === "ringing" && !activeCall) {
        activeCall = event.new;
        await subscribeToCall(activeCall.id);
        setCallButtons({incoming:true});
        status("📞 Incoming Call! কল রিসিভ অথবা রিজেক্ট করুন।");
      }
    }).subscribe();

  loadFriends();
  checkIncoming();
}
