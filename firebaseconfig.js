import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyBR7TNQ2KuurfXcHoaTB0lT2ngLkVtuP2w",
  authDomain: "comms-chatapp.firebaseapp.com",
  projectId: "comms-chatapp",
  storageBucket: "comms-chatapp.appspot.com",
  messagingSenderId: "1007242372255",
  appId: "1:1007242372255:web:9214cf49945939fca92eaa"
};

const local = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true";
const app = initializeApp(local
  ? { projectId: "demo-comms", apiKey: "demo-key", authDomain: "demo-comms.firebaseapp.com" }
  : firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

if (local && !auth.emulatorConfig) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099");
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

export { auth, db };
