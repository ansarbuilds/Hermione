const key = "hermione.spotlight";

/** "Show in Spotlight" (C15), on unless turned off. */
export function spotlightOn(): boolean {
  try {
    return localStorage.getItem(key) !== "off";
  } catch {
    return true;
  }
}

export function setSpotlight(on: boolean) {
  try {
    localStorage.setItem(key, on ? "on" : "off");
  } catch {
    // The default (on) stays.
  }
  window.dispatchEvent(new Event("hermione:spotlight"));
}
