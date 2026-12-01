// Lets phones install The Door Men to the home screen. Everything still comes from the network (no offline copies of
// jobs or messages are kept on the phone).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
