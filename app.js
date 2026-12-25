import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";

import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  collection,
  addDoc,
  getDocs,
  query,
  where,
  serverTimestamp,
  updateDoc,
  runTransaction
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = id => document.getElementById(id);

let currentProfile = null;
let currentUser = null;
let matchingRides = [];

// --------------------------------------------------
// GENERAL HELPERS
// --------------------------------------------------

function message(id, text, isError = false) {
  const el = $(id);
  if (!el) return;

  el.textContent = text;
  el.style.color = isError ? "#b42318" : "#137a60";
}

function element(tag, text = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

function isAdmin() {
  return currentProfile?.isAdmin === true;
}

function isApproved() {
  return currentProfile?.status === "approved";
}

function canBrowse() {
  return Boolean(currentUser && (isApproved() || isAdmin()));
}

// --------------------------------------------------
// USER PROFILE
// --------------------------------------------------

async function loadProfile(user) {
  const userSnap = await getDoc(
    doc(db, "users", user.uid)
  );

  const adminSnap = await getDoc(
    doc(db, "admins", user.uid)
  );

  let profile = userSnap.exists()
    ? userSnap.data()
    : null;

  if (!profile && adminSnap.exists()) {
    profile = {
      status: "admin",
      isAdmin: true
    };
  } else if (profile) {
    profile.isAdmin = adminSnap.exists();
  }

  currentUser = user;
  currentProfile = profile;

  updateAccountScreen();

  if (isAdmin()) {
    await loadPendingUsers();
  }

  if (canBrowse()) {
    await loadRides();
    await loadMyRideRequests();
  }
}

function updateAccountScreen() {
  if (!currentUser) {
    $("authStatus").textContent =
      "Register or sign in with your email address.";

    $("logoutBtn").hidden = true;
    $("registerForm").hidden = false;
    $("loginForm").hidden = false;
    $("adminCard").hidden = true;

    return;
  }

  $("logoutBtn").hidden = false;
  $("registerForm").hidden = true;
  $("loginForm").hidden = true;

  const status = currentProfile?.status || "profile missing";

  $("authStatus").textContent =
    `${currentUser.email} · Account status: ${status}`;

  $("adminCard").hidden = !isAdmin();

  if (isAdmin()) {
    message(
      "accountMessage",
      "Administrator access active."
    );
  } else if (isApproved()) {
    message(
      "accountMessage",
      "Your account is approved. You can use SmartRide."
    );
  } else {
    message(
      "accountMessage",
      "Your account is awaiting administrator approval."
    );
  }
}

// --------------------------------------------------
// REGISTRATION
// --------------------------------------------------

$("registerForm").addEventListener("submit", async event => {
  event.preventDefault();

  message("accountMessage", "Creating your account...");

  try {
    const name = $("regName").value.trim();
    const email = $("regEmail").value.trim().toLowerCase();
    const password = $("regPassword").value;

    if (name.length < 2) {
      throw new Error("Please enter your full name.");
    }

    const credential =
      await createUserWithEmailAndPassword(
        auth,
        email,
        password
      );

    await setDoc(
      doc(db, "users", credential.user.uid),
      {
        uid: credential.user.uid,
        name,
        email,
        role: "member",
        status: "pending",
        createdAt: serverTimestamp()
      }
    );

    await loadProfile(credential.user);

    message(
      "accountMessage",
      "Registration successful. Please wait for administrator approval."
    );

  } catch (error) {
    message("accountMessage", error.message, true);
  }
});

// --------------------------------------------------
// LOGIN
// --------------------------------------------------

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  message("accountMessage", "Signing in...");

  try {
    await signInWithEmailAndPassword(
      auth,
      $("loginEmail").value.trim().toLowerCase(),
      $("loginPassword").value
    );

  } catch (error) {
    message("accountMessage", error.message, true);
  }
});

// --------------------------------------------------
// LOGOUT
// --------------------------------------------------

$("logoutBtn").addEventListener("click", async () => {
  try {
    await signOut(auth);

    currentUser = null;
    currentProfile = null;

    updateAccountScreen();

    $("ridesList").textContent =
      "Sign in with an approved account to view rides.";

  } catch (error) {
    message("accountMessage", error.message, true);
  }
});

// --------------------------------------------------
// AUTHENTICATION LISTENER
// --------------------------------------------------

onAuthStateChanged(auth, async user => {
  if (!user) {
    currentUser = null;
    currentProfile = null;

    updateAccountScreen();

    $("ridesList").textContent =
      "Sign in with an approved account to view rides.";

    return;
  }

  try {
    await loadProfile(user);

  } catch (error) {
    currentUser = user;
    currentProfile = null;

    updateAccountScreen();

    message(
      "accountMessage",
      "Unable to load your account: " + error.message,
      true
    );
  }
});

// --------------------------------------------------
// JOURNEY TYPE
// --------------------------------------------------

function getMatchingPanel() {
  let panel = $("matchingRidePanel");

  if (!panel) {
    panel = element("div");
    panel.id = "matchingRidePanel";

    $("rideForm").append(panel);
  }

  return panel;
}

$("rideType").addEventListener("change", () => {
  $("driverFields").hidden =
    $("rideType").value !== "offer";

  getMatchingPanel().replaceChildren();

  message("rideMessage", "");
});

// --------------------------------------------------
// SUBMIT JOURNEY
// --------------------------------------------------

$("rideForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser || !isApproved()) {
    message(
      "rideMessage",
      "Only approved members can offer or request rides.",
      true
    );
    return;
  }

  const type = $("rideType").value;
  const from = $("from").value.trim();
  const to = $("to").value.trim();
  const travelDate = $("travelDate").value;

  if (!from || !to || !travelDate) {
    message(
      "rideMessage",
      "Please complete all journey details.",
      true
    );
    return;
  }

  if (from.toLowerCase() === to.toLowerCase()) {
    message(
      "rideMessage",
      "Starting location and destination must be different.",
      true
    );
    return;
  }

  if (type === "request") {
    await findMatchingRides(from, to, travelDate);
    return;
  }

  try {
    const seats = Number($("seats").value);
    const contribution = Number(
      $("contribution").value || 0
    );

    if (
      !Number.isInteger(seats) ||
      seats < 1 ||
      seats > 8
    ) {
      throw new Error("Available seats must be between 1 and 8.");
    }

    if (!Number.isFinite(contribution) || contribution < 0) {
      throw new Error("Enter a valid contribution amount.");
    }

    await addDoc(collection(db, "rides"), {
      ownerUid: currentUser.uid,
      ownerEmail: currentUser.email,
      from,
      to,
      travelDate,
      seatsAvailable: seats,
      contributionLkr: contribution,
      status: "open",
      createdAt: serverTimestamp()
    });

    message(
      "rideMessage",
      "Your ride offer has been published successfully."
    );

    event.target.reset();
    $("driverFields").hidden = true;
    getMatchingPanel().replaceChildren();

    await loadRides();
    await loadMyRideRequests();

  } catch (error) {
    message("rideMessage", error.message, true);
  }
});

// --------------------------------------------------
// SEARCH FOR MATCHING RIDES
// --------------------------------------------------

async function findMatchingRides(from, to, travelDate) {
  message("rideMessage", "Searching for available rides...");

  const panel = getMatchingPanel();
  panel.replaceChildren();

  try {
    const snapshot = await getDocs(
      query(
        collection(db, "rides"),
        where("status", "==", "open")
      )
    );

    matchingRides = snapshot.docs
      .map(d => ({
        id: d.id,
        ...d.data()
      }))
      .filter(ride =>
        ride.ownerUid !== currentUser.uid &&
        ride.travelDate === travelDate &&
        ride.seatsAvailable > 0 &&
        ride.from.trim().toLowerCase() === from.toLowerCase() &&
        ride.to.trim().toLowerCase() === to.toLowerCase()
      );

    if (matchingRides.length === 0) {
      message(
        "rideMessage",
        "No matching rides found for this route and date.",
        true
      );
      return;
    }

    message(
      "rideMessage",
      "Select a ride to request a seat."
    );

    const select = element("select");
    select.id = "matchingRideSelect";
    select.required = true;

    matchingRides.forEach(ride => {
      const option = element(
        "option",
        `${ride.from} → ${ride.to} | ${ride.travelDate} | ${ride.seatsAvailable} seats | LKR ${ride.contributionLkr || 0}`
      );

      option.value = ride.id;
      select.append(option);
    });

    const button = element(
      "button",
      "Request selected ride"
    );

    button.type = "button";

    button.addEventListener("click", async () => {
      button.disabled = true;

      try {
        const ride = matchingRides.find(
          r => r.id === select.value
        );

        if (!ride) {
          throw new Error("Please select a valid ride.");
        }

        // Prevent duplicate pending requests.

        const existing = await getDocs(
          query(
            collection(db, "rideRequests"),
            where("requesterUid", "==", currentUser.uid)
          )
        );

        const duplicate = existing.docs.some(d => {
          const data = d.data();

          return data.rideId === ride.id &&
            data.status === "pending";
        });

        if (duplicate) {
          throw new Error(
            "You already have a pending request for this ride."
          );
        }

        // IMPORTANT:
        // Include the real ride ID and driver's UID.

        await addDoc(
          collection(db, "rideRequests"),
          {
            rideId: ride.id,
            requesterUid: currentUser.uid,
            requesterEmail: currentUser.email,
            ownerUid: ride.ownerUid,
            status: "pending",
            createdAt: serverTimestamp()
          }
        );

        message(
          "rideMessage",
          "Your seat request has been sent to the driver."
        );

        panel.replaceChildren();

        await loadMyRideRequests();

      } catch (error) {
        message("rideMessage", error.message, true);
        button.disabled = false;
      }
    });

    panel.append(
      element("h3", "Matching rides"),
      select,
      button
    );

  } catch (error) {
    message("rideMessage", error.message, true);
  }
}

// --------------------------------------------------
// LOAD AVAILABLE RIDES
// --------------------------------------------------

async function loadRides() {
  if (!canBrowse()) return;

  const list = $("ridesList");
  list.replaceChildren();

  try {
    const snapshot = await getDocs(
      query(
        collection(db, "rides"),
        where("status", "==", "open")
      )
    );

    const rides = snapshot.docs
      .map(d => ({
        id: d.id,
        ...d.data()
      }))
      .sort((a, b) =>
        String(a.travelDate).localeCompare(
          String(b.travelDate)
        )
      );

    list.append(element("h3", "Available rides"));

    if (rides.length === 0) {
      list.append(element("p", "No open rides yet."));
      return;
    }

    rides.forEach(ride => {
      const item = element("div");
      item.className = "ride-item";

      item.append(
        element(
          "strong",
          `${ride.from} → ${ride.to}`
        ),
        element(
          "p",
          `${ride.travelDate} · ${ride.seatsAvailable} seat(s) · LKR ${ride.contributionLkr || 0}`
        )
      );

      list.append(item);
    });

  } catch (error) {
    list.textContent =
      "Unable to load rides: " + error.message;
  }
}

// --------------------------------------------------
// LOAD PASSENGER AND DRIVER REQUESTS
// --------------------------------------------------

async function loadMyRideRequests() {
  if (!canBrowse()) return;

  const list = $("ridesList");

  try {
    const [sent, received] = await Promise.all([
      getDocs(
        query(
          collection(db, "rideRequests"),
          where("requesterUid", "==", currentUser.uid)
        )
      ),

      getDocs(
        query(
          collection(db, "rideRequests"),
          where("ownerUid", "==", currentUser.uid)
        )
      )
    ]);

    const requests = new Map();

    sent.forEach(d => {
      requests.set(d.id, {
        id: d.id,
        ...d.data(),
        side: "sent"
      });
    });

    received.forEach(d => {
      requests.set(d.id, {
        id: d.id,
        ...d.data(),
        side: "received"
      });
    });

    list.append(
      element("h3", "My ride requests and driver requests")
    );

    if (requests.size === 0) {
      list.append(element("p", "No ride requests yet."));
      return;
    }

    for (const request of requests.values()) {
      const item = element("div");
      item.className = "ride-item";

      const rideSnap = await getDoc(
        doc(db, "rides", request.rideId)
      );

      let route = "Ride details unavailable";

      if (rideSnap.exists()) {
        const ride = rideSnap.data();
        route = `${ride.from} → ${ride.to} · ${ride.travelDate}`;
      }

      item.append(
        element("strong", route),
        element(
          "p",
          `${request.side === "sent" ? "Your request" : "Passenger request"} · Status: ${request.status}`
        )
      );

      if (
        request.status === "pending" &&
        request.side === "received"
      ) {
        const accept = element("button", "Accept");
        accept.type = "button";

        accept.addEventListener("click", () =>
          changeRequestStatus(request, "accepted")
        );

        const reject = element("button", "Reject");
        reject.type = "button";

        reject.addEventListener("click", () =>
          changeRequestStatus(request, "rejected")
        );

        item.append(accept, reject);
      }

      if (
        request.status === "pending" &&
        request.side === "sent"
      ) {
        const cancel = element("button", "Cancel request");
        cancel.type = "button";

        cancel.addEventListener("click", () =>
          changeRequestStatus(request, "cancelled")
        );

        item.append(cancel);
      }

      list.append(item);
    }

  } catch (error) {
    list.append(
      element("p", "Unable to load requests: " + error.message)
    );
  }
}

// --------------------------------------------------
// ACCEPT, REJECT OR CANCEL REQUEST
// --------------------------------------------------

async function changeRequestStatus(request, newStatus) {
  try {
    const requestRef = doc(
      db,
      "rideRequests",
      request.id
    );

    if (newStatus === "accepted") {
      const rideRef = doc(
        db,
        "rides",
        request.rideId
      );

      // Transaction prevents accepting more passengers
      // than the available seat count.

      await runTransaction(db, async transaction => {
        const requestSnap = await transaction.get(requestRef);
        const rideSnap = await transaction.get(rideRef);

        if (!requestSnap.exists() || !rideSnap.exists()) {
          throw new Error("Ride or request no longer exists.");
        }

        const requestData = requestSnap.data();
        const rideData = rideSnap.data();

        if (requestData.status !== "pending") {
          throw new Error("This request is no longer pending.");
        }

        if (requestData.ownerUid !== currentUser.uid) {
          throw new Error("Only the driver can accept this request.");
        }

        if (
          rideData.ownerUid !== currentUser.uid ||
          rideData.status !== "open" ||
          Number(rideData.seatsAvailable) < 1
        ) {
          throw new Error("No seats are currently available.");
        }

        const remaining = Number(rideData.seatsAvailable) - 1;

        transaction.update(requestRef, {
          status: "accepted"
        });

        transaction.update(rideRef, {
          seatsAvailable: remaining,
          status: remaining === 0 ? "full" : "open"
        });
      });

    } else {
      await updateDoc(requestRef, {
        status: newStatus
      });
    }

    message(
      "rideMessage",
      "Request updated: " + newStatus
    );

    await loadRides();
    await loadMyRideRequests();

  } catch (error) {
    message("rideMessage", error.message, true);
  }
}

// --------------------------------------------------
// ADMIN: LOAD PENDING USERS
// --------------------------------------------------

async function loadPendingUsers() {
  if (!isAdmin()) return;

  const area = $("pendingUsers");

  area.textContent = "Loading pending users...";

  try {
    const snapshot = await getDocs(
      query(
        collection(db, "users"),
        where("status", "==", "pending")
      )
    );

    area.replaceChildren();

    if (snapshot.empty) {
      area.textContent = "No pending users.";
      return;
    }

    snapshot.forEach(userDoc => {
      const user = userDoc.data();

      const row = element("div");
      row.className = "ride-item";

      row.append(
        element(
          "p",
          `${user.name || "Unnamed"} · ${user.email || ""}`
        )
      );

      const approve = element("button", "Approve user");
      approve.type = "button";

      approve.addEventListener("click", async () => {
        approve.disabled = true;

        try {
          await updateDoc(
            doc(db, "users", userDoc.id),
            {
              status: "approved",
              approvedAt: serverTimestamp()
            }
          );

          await loadPendingUsers();

        } catch (error) {
          approve.disabled = false;

          message(
            "accountMessage",
            error.message,
            true
          );
        }
      });

      row.append(approve);
      area.append(row);
    });

  } catch (error) {
    area.textContent =
      "Unable to load pending users: " + error.message;
  }
}

// --------------------------------------------------
// REFRESH BUTTON
// --------------------------------------------------

$("refreshRides").addEventListener("click", async () => {
  await loadRides();
  await loadMyRideRequests();
});

// INITIAL SCREEN SETUP

$("driverFields").hidden =
  $("rideType").value !== "offer";
