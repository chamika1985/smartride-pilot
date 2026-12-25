import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  getFirestore, doc, setDoc, getDoc, collection, addDoc, getDocs,
  query, where, serverTimestamp, updateDoc
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = id => document.getElementById(id);
let currentProfile = null;

function message(id, text, isError = false) {
  const el = $(id); el.textContent = text; el.style.color = isError ? "#b42318" : "#137a60";
}
function setSignedInUI(user, profile) {
  currentProfile = profile;
  if (!user) {
    $("authStatus").textContent = "You are signed out.";
    $("logoutBtn").hidden = true;
    $("registerForm").hidden = false;
    $("loginForm").hidden = false;
    $("adminCard").hidden = true;
    return;
  }
  $("logoutBtn").hidden = false;
  $("registerForm").hidden = true;
  $("loginForm").hidden = true;
  const status = profile?.status || "pending";
  $("authStatus").textContent = `${user.email} · Account status: ${status}`;
  $("adminCard").hidden = !profile?.isAdmin;
  if (status !== "approved" && !profile?.isAdmin) {
    message("accountMessage", "Your account is awaiting administrator approval. You cannot publish or request rides yet.");
  } else {
    message("accountMessage", profile?.isAdmin ? "Administrator access active." : "Your account is approved. You can use SmartRide.");
  }
}

$("registerForm").addEventListener("submit", async e => {
  e.preventDefault(); message("accountMessage", "Creating your account…");
  try {
    const name = $("regName").value.trim();
    const email = $("regEmail").value.trim();
    const credential = await createUserWithEmailAndPassword(auth, email, $("regPassword").value);
    await setDoc(doc(db, "users", credential.user.uid), {
      uid: credential.user.uid, name, email,
      status: "pending", role: "member", createdAt: serverTimestamp()
    });
    const profileSnap = await getDoc(doc(db, "users", credential.user.uid));
    setSignedInUI(credential.user, profileSnap.exists() ? profileSnap.data() : null);
    message("accountMessage", "Registration successful. Your account is pending administrator approval.");
  } catch (err) { message("accountMessage", err.message, true); }
});

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault(); message("accountMessage", "Signing in…");
  try { await signInWithEmailAndPassword(auth, $("loginEmail").value.trim(), $("loginPassword").value); }
  catch (err) { message("accountMessage", err.message, true); }
});

$("logoutBtn").addEventListener("click", async () => {
  await signOut(auth); message("accountMessage", "You have signed out.");
});

onAuthStateChanged(auth, async user => {
  if (!user) { setSignedInUI(null, null); return; }
  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    const profile = snap.exists() ? snap.data() : null;
    const adminSnap = await getDoc(doc(db, "admins", user.uid));
    if (profile) profile.isAdmin = adminSnap.exists();
    setSignedInUI(user, profile);
    if (profile?.isAdmin) await loadPendingUsers();
    if (profile?.status === "approved" || profile?.isAdmin) await loadRides();
  } catch (err) {
    setSignedInUI(user, null);
    message("accountMessage", `Could not load account profile: ${err.message}`, true);
  }
});

$("rideType").addEventListener("change", () => {
  $("driverFields").hidden = $("rideType").value !== "offer";
});

$("rideForm").addEventListener("submit", async e => {
  e.preventDefault();
  const user = auth.currentUser;
  if (!user || (!currentProfile?.isAdmin && currentProfile?.status !== "approved")) {
    message("rideMessage", "Please sign in with an approved SmartRide account first.", true); return;
  }
  const type = $("rideType").value;
  const payload = {
    ownerUid: user.uid, ownerEmail: user.email,
    from: $("from").value.trim(), to: $("to").value.trim(),
    travelDate: $("travelDate").value, status: "open", createdAt: serverTimestamp()
  };
  try {
    if (type === "offer") {
      payload.seatsAvailable = Number($("seats").value);
      payload.contributionLkr = Number($("contribution").value || 0);
      await addDoc(collection(db, "rides"), payload);
      message("rideMessage", "Ride offer published successfully.");
    } else {
      payload.requesterUid = user.uid;
      await addDoc(collection(db, "rideRequests"), payload);
      message("rideMessage", "Ride request submitted successfully.");
    }
    e.target.reset(); $("driverFields").hidden = true; await loadRides();
  } catch (err) { message("rideMessage", err.message, true); }
});

async function loadRides() {
  const user = auth.currentUser;
  if (!user || (!currentProfile?.isAdmin && currentProfile?.status !== "approved")) return;
  try {
    const snap = await getDocs(query(collection(db, "rides"), where("status", "==", "open")));
    const list = $("ridesList"); list.replaceChildren();
    if (snap.empty) { list.textContent = "No open rides yet."; return; }
    const docs = snap.docs.slice().sort((a, b) => String(a.data().travelDate).localeCompare(String(b.data().travelDate)));
    docs.forEach(d => {
      const r = d.data(); const item = document.createElement("div"); item.className = "ride-item";
      const title = document.createElement("strong"); title.textContent = `${r.from} → ${r.to}`;
      const detail = document.createElement("p"); detail.textContent = `${r.travelDate} · ${r.seatsAvailable ?? "—"} seat(s) · LKR ${r.contributionLkr ?? 0} contribution`;
      item.append(title, detail); list.append(item);
    });
  } catch (err) { $("ridesList").textContent = `Unable to load rides: ${err.message}`; }
}
$("refreshRides").addEventListener("click", loadRides);

async function loadPendingUsers() {
  const area = $("pendingUsers"); area.textContent = "Loading pending users…";
  try {
    const snap = await getDocs(query(collection(db, "users"), where("status", "==", "pending")));
    area.replaceChildren();
    if (snap.empty) { area.textContent = "No pending users."; return; }
    snap.forEach(userDoc => {
      const u = userDoc.data(); const row = document.createElement("div"); row.className = "ride-item";
      const label = document.createElement("p"); label.textContent = `${u.name} · ${u.email}`;
      const btn = document.createElement("button"); btn.textContent = "Approve user";
      btn.addEventListener("click", async () => {
        try { await updateDoc(doc(db, "users", userDoc.id), { status: "approved", approvedAt: serverTimestamp() }); await loadPendingUsers(); }
        catch (err) { message("accountMessage", err.message, true); }
      });
      row.append(label, btn); area.append(row);
    });
  } catch (err) { area.textContent = `Unable to load pending users: ${err.message}`; }
}
