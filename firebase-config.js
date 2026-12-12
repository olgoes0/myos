// === KONFIGURACJA FIREBASE (publiczna, to nie jest sekret) ===
// Firebase zapewnia logowanie i synchronizację danych. Bezpieczeństwo danych opiera się na regułach Firestore.
// Nie wpisuj tutaj kluczy Admin SDK, VAPID private keys ani plików serviceAccount.json.
export const firebaseConfig = {
  apiKey: "AIzaSyBP6hR00EcDnnC0CJRA6aSQqV3LE3UXlk0",
  authDomain: "my-os-2c0bf.firebaseapp.com",
  projectId: "my-os-2c0bf",
  storageBucket: "my-os-2c0bf.firebasestorage.app",
  messagingSenderId: "755770625728",
  appId: "1:755770625728:web:04fe72b298a72811a1a725",
  measurementId: "G-Y5HNVY2SF7"
};

// Public VAPID key from `npm run generate:vapid` in cloudflare-worker.
// It is safe to publish; the matching private key belongs only in Cloudflare Worker secrets.
export const webPushVapidKey = "BPdJUhx7tiq39SPE-OaiPlO2AcrUQKZdPbPAGldAJuOV0HptveyfwtrZmIxtY1h-moFyWNEsL0CZItWujizTMdM";

// Base URL of the Cloudflare Worker which serves both the existing AI API and Web Push routes.
// Update this if you deploy the Worker under a different workers.dev/custom domain.
export const cloudflareWorkerUrl = "https://lifeos-assistant.olekkoz6.workers.dev";

// Set true only after the Worker, D1 migration, VAPID secrets, and Cron Triggers are deployed.
// This repository change does not deploy anything or create live Cloudflare resources.
export const pushBackendDeployed = true;
